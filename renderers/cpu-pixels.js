import { clamp, getActiveEffects } from '../model.js';
import { RenderError } from './errors.js';

const fract = n => n - Math.floor(n);
// Adapted from Hash without Sine by David Hoskins (MIT); see THIRD_PARTY_NOTICES.md.
function hash(x, y) {
  let a = fract(x * .1031), b = fract(y * .1031), c = fract(x * .1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fract((a + b) * c);
}
function noise(x, y) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}
function fractal(x, y, detail) {
  let value = 0, total = 0, amplitude = .5;
  for (let i = 0; i < Math.ceil(detail); i++) {
    const weight = Math.min(1, detail - i) * amplitude;
    value += noise(x, y) * weight; total += weight;
    const nx = (.8 * x - .6 * y) * 2.07 + 7.3;
    y = (.6 * x + .8 * y) * 2.07 + 11.1; x = nx; amplitude *= .5;
  }
  return value / total;
}
function hue(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return h * Math.PI / 3;
}
function sample(src, width, height, u, v, out) {
  const x = clamp(u * width - .5, 0, width - 1), y = clamp(v * height - .5, 0, height - 1);
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const a = (y0 * width + x0) * 3, b = a + (x0 < width - 1 ? 3 : 0);
  const c = a + (y0 < height - 1 ? width * 3 : 0), d = c + (x0 < width - 1 ? 3 : 0);
  for (let k = 0; k < 3; k++) out[k] = ((src[a + k] + (src[b + k] - src[a + k]) * fx) * (1 - fy) + (src[c + k] + (src[d + k] - src[c + k]) * fx) * fy) / 255;
}
function lum(c) { return c[0] * .3 + c[1] * .59 + c[2] * .11; }
export function renderCPUPixels(s, w, h) {
  if (![w, h].every(size => Number.isInteger(size) && size > 0 && size <= 4096)) {
    throw new RenderError('invalidDimensions', { max: 4096 });
  }
  const ratioX = Math.max(1, w / h), ratioY = Math.max(1, h / w);
  const { warp: useWarp, blur: useBlur, grain: useGrain } = getActiveEffects(s);
  const base = new Uint8ClampedArray(w * h * 3);
  const warp = useWarp ? new Uint8ClampedArray(base.length) : base;
  const colors = s.colors.map(c => ({ ...c, rgb: [1, 3, 5].map(i => Number.parseInt(c.hex.slice(i, i + 2), 16) / 255) }));
  const p = 5.5 - s.softness * 4.4, steps = s.levels - 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + .5) / w, v = (y + .5) / h;
    let r = 0, g = 0, b = 0, total = 0;
    if (s.enabled.gradient) {
      for (const c of colors) {
        const dx = u - c.x, dy = v - c.y, weight = Math.pow(.025 + dx * dx + dy * dy, -p);
        r += c.rgb[0] * weight; g += c.rgb[1] * weight; b += c.rgb[2] * weight; total += weight;
      }
      r /= total; g /= total; b /= total;
    } else [r, g, b] = colors[0].rgb;
    const gray = r * .2126 + g * .7152 + b * .0722;
    const offset = (y * w + x) * 3;
    r = clamp(gray + (r - gray) * s.saturation, 0, 1);
    g = clamp(gray + (g - gray) * s.saturation, 0, 1);
    b = clamp(gray + (b - gray) * s.saturation, 0, 1);
    if (s.enabled.texture) {
      r = Math.round(r * steps) / steps;
      g = Math.round(g * steps) / steps;
      b = Math.round(b * steps) / steps;
    }
    base[offset] = r * 255; base[offset + 1] = g * 255; base[offset + 2] = b * 255;
  }

  const angle = s.angle * Math.PI / 180, co = Math.cos(angle), si = Math.sin(angle), ref = new Float32Array(3);
  const amount = s.warpAmount * 1.55, offsetX = s.warpSeed * .017, offsetY = s.warpSeed * .031;
  if (useWarp) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x + .5) / w, v = (y + .5) / h;
      let ux = u, vy = v;
      if (amount > 0) {
        const px = (u - .5) * ratioX, py = (.5 - v) * ratioY;
        const qx = (co * px - si * py) * s.scale + offsetX, qy = (si * px + co * py) * s.scale + offsetY;
        const nx = fractal(qx + 5.7, qy + 17.2, s.detail) - .5, ny = fractal(qx + 21.8, qy + 3.9, s.detail) - .5;
        const bx = qx + nx * 1.4, by = qy + ny * 1.4;
        const dx = (nx * .9 + (fractal(bx + 13, by + 4, s.detail) - .5) * .55) * amount;
        const dy = (ny * .9 + (fractal(bx + 2, by + 32, s.detail) - .5) * .55) * amount;
        ux = u + (co * dx - si * dy) / ratioX; vy = v - (si * dx + co * dy) / ratioY;
      }
      if (s.colorWarp > 0) {
        sample(base, w, h, ux, vy, ref);
        const maxChannel = Math.max(ref[0], ref[1], ref[2]), sat = maxChannel > 0 ? (maxChannel - Math.min(ref[0], ref[1], ref[2])) / maxChannel : 0;
        const direction = hue(ref[0], ref[1], ref[2]) + angle, displacement = (.25 + sat * .75) * s.colorWarp * .24;
        ux += Math.cos(direction) * displacement / ratioX; vy -= Math.sin(direction) * displacement / ratioY;
      }
      sample(base, w, h, ux, vy, ref);
      const index = (y * w + x) * 3;
      for (let k = 0; k < 3; k++) warp[index + k] = ref[k] * 255;
    }
  }

  const data = new Uint8ClampedArray(w * h * 4);
  const left = new Float32Array(3), right = new Float32Array(3), top = new Float32Array(3), bottom = new Float32Array(3);
  const weights = [.135335, .606531, 1, .606531, .135335], blurTotal = weights.reduce((a, b) => a + b, 0);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = (x + .5) / w, v = (y + .5) / h, i = (y * w + x), j = i * 3;
    let r = warp[j] / 255, g = warp[j + 1] / 255, b = warp[j + 2] / 255;
    if (useBlur) {
      sample(warp, w, h, u - .004 / ratioX, v, left); sample(warp, w, h, u + .004 / ratioX, v, right);
      sample(warp, w, h, u, v - .004 / ratioY, top); sample(warp, w, h, u, v + .004 / ratioY, bottom);
      const gx = lum(right) - lum(left), gy = lum(bottom) - lum(top), norm = Math.hypot(gx, gy) || .00001;
      if (s.blurAmount > 0) {
        const dx = -gy / norm / ratioX * s.blurAmount * .045, dy = gx / norm / ratioY * s.blurAmount * .045;
        r = g = b = 0;
        for (let k = 0; k < 5; k++) { const t = (k - 2) / 2; sample(warp, w, h, u + dx * t, v + dy * t, ref); r += ref[0] * weights[k]; g += ref[1] * weights[k]; b += ref[2] * weights[k]; }
        r /= blurTotal; g /= blurTotal; b /= blurTotal;
      }
      if (s.gloss > 0) {
        const ridge = Math.min(.21, Math.hypot(right[0] - left[0], right[1] - left[1], right[2] - left[2]) + Math.hypot(top[0] - bottom[0], top[1] - bottom[1], top[2] - bottom[2])) * 4.45;
        const gloss = s.gloss * ridge * (.12 + .20 * ((-.6 * gx - .8 * gy) / norm));
        r += gloss; g += gloss; b += gloss;
      }
    }
    data[i * 4] = r * 255; data[i * 4 + 1] = g * 255; data[i * 4 + 2] = b * 255; data[i * 4 + 3] = 255;
  }

  if (useGrain) {
    let rng = (s.noiseSeed + 1) | 0;
    const random = () => { rng ^= rng << 13; rng ^= rng >>> 17; rng ^= rng << 5; return (rng >>> 0) / 4294967296; };
    const size = Math.max(1, Math.round(s.grainSize));
    for (let y = 0; y < h; y += size) for (let x = 0; x < w; x += size) {
      const n = (random() + random() - 1) * s.grain * 255;
      for (let yy = y; yy < Math.min(y + size, h); yy++) for (let xx = x; xx < Math.min(x + size, w); xx++) {
        const j = (yy * w + xx) * 4; data[j] += n; data[j + 1] += n; data[j + 2] += n;
      }
    }
  }
  return data;
}

