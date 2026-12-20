import { defaults } from '../model.js';
import { createGLRenderer } from '../renderers/gpu.js';
import { createRenderController } from '../renderers/controller.js';
import { renderCPUPixels } from '../renderers/cpu-pixels.js';

export async function testRendering() {
  let assertions = 0;
  const check = (condition, message) => {
    assertions++;
    if (!condition) throw new Error(message);
  };
  const gpuCanvas = document.createElement('canvas');
  const gpu = createGLRenderer(gpuCanvas);
  if (!gpu) throw new Error('WebGL2 unavailable for GPU verification');
  const gl = gpuCanvas.getContext('webgl2'), draw = gl.drawArrays.bind(gl);
  const createTexture = gl.createTexture.bind(gl), deleteTexture = gl.deleteTexture.bind(gl), texImage = gl.texImage2D.bind(gl);
  const textures = new Set(), images = new Map();
  let draws = 0, allocations = 0;
  gl.drawArrays = (...args) => { draws++; draw(...args); };
  gl.createTexture = () => { const texture = createTexture(); textures.add(texture); return texture; };
  gl.deleteTexture = texture => { textures.delete(texture); deleteTexture(texture); };
  gl.texImage2D = (...args) => { allocations++; texImage(...args); };
  try {
    for (const [warp, width, height, newAllocations] of [
      [false, 64, 48, 1], [false, 64, 48, 0],
      [true, 64, 48, 1], [true, 64, 48, 0], [false, 64, 48, 0],
      [false, 96, 64, 1], [true, 96, 64, 1], [true, 64, 48, 2], [false, 64, 48, 0],
    ]) {
      draws = 0;
      const previousAllocations = allocations;
      gpu.render({ ...defaults, enabled: { ...defaults.enabled, warp } }, width, height);
      check(draws === (warp ? 3 : 2), `Warp ${warp}: expected render pass count`);
      check(gl.getError() === gl.NO_ERROR, `Warp ${warp}: no WebGL error`);
      check(textures.size === (warp ? 2 : 1), `Warp ${warp}: only required textures remain allocated`);
      check(allocations - previousAllocations === newAllocations, 'Unchanged textures keep their allocation');
      const key = `${warp}:${width}:${height}`, pixels = new Uint8Array(width * height * 4), previous = images.get(key);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      if (previous) check(pixels.every((value, i) => value === previous[i]), 'Warp toggles and resizing preserve the rendered image');
      images.set(key, pixels);
    }
    const flat = structuredClone(defaults); flat.enabled.gradient = false;
    draws = 0;
    gpu.render(flat, 64, 48);
    check(draws === 2 && textures.size === 1, 'Flat rendering skips the warp pass and texture');
    const program = gl.getParameter(gl.CURRENT_PROGRAM);
    check(gl.getUniform(program, gl.getUniformLocation(program, 'blurOn')) === 0, 'Flat rendering skips blur');
    flat.enabled.gradient = true;
    gpu.render(flat, 64, 48);
    const restored = new Uint8Array(64 * 48 * 4), original = images.get('true:64:48');
    gl.readPixels(0, 0, 64, 48, gl.RGBA, gl.UNSIGNED_BYTE, restored);
    check(restored.every((value, i) => value === original[i]), 'Re-enabling gradient restores warp and blur');
    const pixelsFor = state => {
      gpu.render(state, 64, 48);
      const pixels = new Uint8Array(64 * 48 * 4);
      gl.readPixels(0, 0, 64, 48, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      return pixels;
    };
    const samePixels = (a, b) => a.every((value, i) => value === b[i]);
    const warpOnly = { ...defaults, enabled: { ...defaults.enabled, texture: false } }, warped = pixelsFor(warpOnly);
    check(samePixels(warped, pixelsFor({ ...warpOnly, noiseSeed: 42 })), 'Noise seed does not alter GPU warp');
    check(!samePixels(warped, pixelsFor({ ...warpOnly, warpSeed: 42 })), 'Warp seed changes GPU warp');
    const noiseOnly = { ...defaults, enabled: { ...defaults.enabled, warp: false } }, noisy = pixelsFor(noiseOnly);
    check(samePixels(noisy, pixelsFor({ ...noiseOnly, warpSeed: 42 })), 'Warp seed does not alter GPU noise');
    check(!samePixels(noisy, pixelsFor({ ...noiseOnly, noiseSeed: 42 })), 'Noise seed changes GPU noise');
    const noGrain = { ...defaults, grain: 0 };
    check(samePixels(pixelsFor(noGrain), pixelsFor({ ...noGrain, noiseSeed: 42 })), 'Noise seed has no effect without grain');
  } finally {
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  const canvas = document.createElement('canvas'), context = canvas.getContext.bind(canvas);
  canvas.getContext = (type, options) => type === 'webgl2' ? null : context(type, options);
  const sizeWrites = [];
  for (const key of ['width', 'height']) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, key);
    Object.defineProperty(canvas, key, {
      get: () => descriptor.get.call(canvas),
      set: value => { sizeWrites.push(key); descriptor.set.call(canvas, value); },
    });
  }
  const state = structuredClone(defaults);
  let previewWidth = 16, previewHeight = 16;
  let pending;
  const nextPreview = () => new Promise((resolve, reject) => { pending = { resolve, reject }; });
  const initialPreview = nextPreview();
  const controller = createRenderController(canvas, {
    getPreview: () => ({ state, width: previewWidth, height: previewHeight }),
    onRendered: () => { pending?.resolve(); pending = null; },
    onError: error => { pending?.reject(error); pending = null; },
    onStatusChange() {},
  });
  await initialPreview;
  sizeWrites.length = 0;
  let updated = nextPreview(); state.warpSeed = 21; controller.requestPreview(); await updated;
  check(sizeWrites.length === 0, 'Same-size CPU updates do not reset the canvas');
  updated = nextPreview(); previewWidth = 20; controller.requestPreview(); await updated;
  check(sizeWrites.join(',') === 'width', 'Width-only changes leave canvas height untouched');
  sizeWrites.length = 0;
  updated = nextPreview(); previewHeight = 18; controller.requestPreview(); await updated;
  check(sizeWrites.join(',') === 'height', 'Height-only changes leave canvas width untouched');
  const snapshot = structuredClone(state), restored = nextPreview();
  const task = controller.exportPNG(state, 80, 48);
  state.warpSeed = 42; state.noiseSeed = 84; state.colors[0].hex = '#112233';
  controller.requestPreview();
  const blob = await task;
  const image = await createImageBitmap(blob);
  try {
    check(image.width === 80 && image.height === 48, 'CPU export preserves requested PNG dimensions');
    const decoded = document.createElement('canvas'); decoded.width = 80; decoded.height = 48;
    const ctx = decoded.getContext('2d'); ctx.drawImage(image, 0, 0);
    const actual = ctx.getImageData(0, 0, 80, 48).data, expected = renderCPUPixels(snapshot, 80, 48);
    check(actual.every((value, i) => value === expected[i]), 'CPU worker export preserves the captured artwork');
  } finally {
    image.close();
  }
  await restored;
  const preview = canvas.getContext('2d').getImageData(0, 0, previewWidth, previewHeight).data, expected = renderCPUPixels(state, previewWidth, previewHeight);
  check(preview.every((value, i) => value === expected[i]), 'Preview resumes with edits made during export');
  return { passed: assertions, total: assertions };
}
