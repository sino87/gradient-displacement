export const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
export const MIN_COLORS = 2;
export const MAX_COLORS = 8;
export const MAX_SEED = 999999;

export const defaults = {
  colors: [
    { hex: '#7853C6', x: .15, y: .12 },
    { hex: '#E494CF', x: .86, y: .26 },
    { hex: '#CEC5E1', x: .56, y: .57 },
    { hex: '#7956BD', x: .22, y: .78 },
    { hex: '#9CA8D0', x: .91, y: .94 },
    { hex: '#C78BD4', x: .03, y: .99 },
  ],
  softness: .53, saturation: 1.04, warpAmount: .66, scale: 1.75, detail: 2.2,
  colorWarp: .32, angle: 28, blurAmount: .38, gloss: .35,
  levels: 100, grain: .016, grainSize: 1.0, warpSeed: 1709, noiseSeed: 1709,
  enabled: { gradient: true, warp: true, blur: true, texture: true },
};

export const controls = {
  gradient: [
    ['softness', 0, 1, .01, 'percent'],
    ['saturation', 0, 1.7, .01, 'percent'],
  ],
  warp: [
    ['warpAmount', 0, 1, .01, 'percent'],
    ['scale', .7, 8, .05, 'decimal'],
    ['detail', 1, 5, .1, 'decimal'],
    ['colorWarp', 0, 1, .01, 'percent'],
    ['angle', 0, 360, 1, 'angle'],
  ],
  blur: [
    ['blurAmount', 0, 1, .01, 'percent'],
    ['gloss', 0, 1, .01, 'percent'],
  ],
  texture: [
    ['levels', 8, 256, 1, 'integer'],
    ['grain', 0, .16, .001, 'percent'],
    ['grainSize', .5, 4, .1, 'decimal'],
  ],
};

export const seedControls = { warp: 'warpSeed', texture: 'noiseSeed' };

export function getActiveEffects(state) {
  return {
    warp: state.enabled.gradient && state.enabled.warp && (state.warpAmount > 0 || state.colorWarp > 0),
    blur: state.enabled.gradient && state.enabled.blur && (state.blurAmount > 0 || state.gloss > 0),
    grain: state.enabled.texture && state.grain > 0,
  };
}

export function randomSeed(random = Math.random) { return Math.floor(random() * (MAX_SEED + 1)); }

export function randomColor(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
}

export function randomizeState(state, scope, locked = new Set(), random = Math.random) {
  const next = { ...state };
  const all = scope === 'all';
  if (all || scope === 'parameters') {
    for (const [group, entries] of Object.entries(controls)) {
      if (!state.enabled[group]) continue;
      for (const [key, min, max, step] of entries) {
        if (locked.has(key)) continue;
        const steps = Math.round((max - min) / step);
        const precision = step.toString().split('.')[1]?.length ?? 0;
        const value = min + Math.floor(random() * (steps + 1)) * step;
        next[key] = Number(value.toFixed(precision));
      }
    }
  }
  const changeColors = all || scope === 'colors';
  const changePositions = all || scope === 'positions';
  if (changeColors || changePositions) {
    const hue = changeColors ? random() * 360 : 0;
    next.colors = state.colors.map((color, i) => {
      const nextColor = { ...color };
      if (changeColors) nextColor.hex = randomColor((hue + i * 45 + random() * 45) % 360, .44 + random() * .42, .46 + random() * .35);
      if (changePositions) { nextColor.x = .1 + random() * .8; nextColor.y = .1 + random() * .8; }
      return nextColor;
    });
  }
  if (all) {
    for (const [group, key] of Object.entries(seedControls)) {
      if (state.enabled[group] && !locked.has(key)) next[key] = randomSeed(random);
    }
  }
  return next;
}

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const inRange = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;

export function isValidState(value) {
  return isObject(value)
    && Array.isArray(value.colors)
    && value.colors.length >= MIN_COLORS && value.colors.length <= MAX_COLORS
    && value.colors.every(color => isObject(color)
      && typeof color.hex === 'string' && /^#[\da-f]{6}$/i.test(color.hex)
      && inRange(color.x, 0, 1) && inRange(color.y, 0, 1))
    && Object.values(controls).flat().every(([key, min, max]) => inRange(value[key], min, max))
    && Number.isInteger(value.levels)
    && Object.values(seedControls).every(key => Number.isInteger(value[key]) && inRange(value[key], 0, MAX_SEED))
    && isObject(value.enabled)
    && Object.keys(controls).every(group => typeof value.enabled[group] === 'boolean');
}
