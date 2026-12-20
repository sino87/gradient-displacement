import assert from 'node:assert/strict';
import test from 'node:test';
import { defaults } from '../model.js';
import { createGLRenderer } from '../renderers/gpu.js';

function fixture() {
  const textures = new Map(), framebuffers = new Set(), uniforms = new Map();
  let texture, framebuffer, allocations = 0, parameters = 0, draws = 0;
  const api = {
    getParameter: key => key === 'MAX_VIEWPORT_DIMS' ? [4096, 4096] : 4096,
    getShaderParameter: () => true,
    getProgramParameter: () => true,
    getUniformLocation: (_, name) => name,
    uniform1i: (name, value) => uniforms.set(name, value),
    drawArrays: () => draws++,
    createTexture() { const value = {}; textures.set(value, { width: 0, height: 0 }); return value; },
    deleteTexture: value => textures.delete(value),
    bindTexture: (_, value) => { texture = value; },
    texParameteri: () => parameters++,
    texImage2D(_, __, ___, width, height) { allocations++; textures.set(texture, { width, height }); },
    createFramebuffer() { const value = {}; framebuffers.add(value); return value; },
    deleteFramebuffer: value => framebuffers.delete(value),
    bindFramebuffer: (_, value) => { framebuffer = value; },
    framebufferTexture2D: (_, __, ___, value) => { framebuffer.texture = value; },
    checkFramebufferStatus: () => textures.get(framebuffer.texture)?.width > 0 ? 'FRAMEBUFFER_COMPLETE' : 'INCOMPLETE_ATTACHMENT',
  };
  const gl = new Proxy(api, {
    get: (target, key) => key in target ? target[key] : /^[A-Z_0-9]+$/.test(key) ? key : key.startsWith('create') ? () => ({}) : () => {},
  });
  const canvas = { getContext: () => gl }, renderer = createGLRenderer(canvas);
  return {
    renderer, canvas, textures, framebuffers, uniforms,
    get draws() { return draws; },
    get allocations() { return allocations; },
    get parameters() { return parameters; },
    get bytes() { return [...textures.values()].reduce((sum, value) => sum + value.width * value.height * 4, 0); },
  };
}

test('disabled warp uses one texture and reuses its allocation', () => {
  const f = fixture(), state = { ...defaults, enabled: { ...defaults.enabled, warp: false } };
  f.renderer.render(state, 4096, 4096);
  assert.equal(f.textures.size, 1);
  assert.equal(f.framebuffers.size, 1);
  assert.equal(f.bytes, 64 * 1024 * 1024);
  assert.equal(f.allocations, 1);
  const parameters = f.parameters;
  f.renderer.render(state, 4096, 4096);
  assert.equal(f.allocations, 1);
  assert.equal(f.parameters, parameters);
});

test('warp toggles allocate and release only its texture across size changes', () => {
  const f = fixture(), state = structuredClone(defaults);
  state.enabled.warp = false;
  f.renderer.render(state, 64, 48);
  state.enabled.warp = true;
  f.renderer.render(state, 64, 48);
  assert.equal(f.textures.size, 2);
  assert.equal(f.allocations, 2);
  state.enabled.warp = false;
  f.renderer.render(state, 64, 48);
  assert.equal(f.textures.size, 1);
  assert.equal(f.framebuffers.size, 1);
  state.enabled.warp = true;
  f.renderer.render(state, 64, 48);
  assert.equal(f.allocations, 3);
  state.enabled.warp = false;
  f.renderer.render(state, 4096, 4096);
  assert.equal(f.bytes, 64 * 1024 * 1024);
  assert.equal(f.allocations, 4);
  assert.throws(() => f.renderer.render(state, 4097, 4096), { message: 'gpuSizeLimit' });
  assert.equal(f.canvas.width, 4096);
  assert.equal(f.allocations, 4);
});

test('flat rendering skips warp and blur while keeping their settings for re-enabling gradient', () => {
  const f = fixture(), state = structuredClone(defaults);
  state.enabled.gradient = false;
  const snapshot = structuredClone(state);
  f.renderer.render(state, 64, 48);
  assert.equal(f.draws, 2);
  assert.equal(f.textures.size, 1);
  assert.equal(f.uniforms.get('blurOn'), 0);
  assert.deepEqual(state, snapshot);
  state.enabled.gradient = true;
  f.renderer.render(state, 64, 48);
  assert.equal(f.draws, 5);
  assert.equal(f.textures.size, 2);
  assert.equal(f.uniforms.get('blurOn'), 1);
});

test('zero-strength effects skip their render work and release the warp texture', () => {
  const f = fixture(), state = structuredClone(defaults);
  f.renderer.render(state, 4096, 4096);
  for (const [settings, passes, blur, grain] of [
    [{ warpAmount: 0, colorWarp: 0, blurAmount: 0, gloss: 0, grain: 0 }, 2, 0, 0],
    [{ gloss: .35 }, 2, 1, 0],
    [{ gloss: 0, blurAmount: .38 }, 2, 1, 0],
    [{ warpAmount: .66, blurAmount: 0, grain: .016 }, 3, 0, 1],
    [{ warpAmount: 0, colorWarp: .32, grain: 0 }, 3, 0, 0],
  ]) {
    Object.assign(state, settings);
    const before = f.draws, snapshot = structuredClone(state);
    f.renderer.render(state, 4096, 4096);
    assert.equal(f.draws - before, passes);
    assert.equal(f.textures.size, passes - 1);
    assert.equal(f.bytes, (passes - 1) * 64 * 1024 * 1024);
    assert.equal(f.uniforms.get('blurOn'), blur);
    assert.equal(f.uniforms.get('textureOn'), grain);
    assert.deepEqual(state, snapshot);
  }
});
