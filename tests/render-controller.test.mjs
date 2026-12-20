import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { defaults } from '../model.js';
import { createRenderController } from '../renderers/controller.js';

function fixture(t) {
  const frames = [], workers = [], statuses = [], errors = [], images = [], encoders = [], sizeWrites = [];
  let rendered = 0;
  const state = structuredClone(defaults);
  const globals = {
    requestAnimationFrame: callback => frames.push(callback),
    ImageData: class { constructor(pixels, width, height) { Object.assign(this, { pixels, width, height }); } },
    Worker: class extends EventTarget {
      constructor() { super(); this.requests = []; workers.push(this); }
      postMessage(message) { this.requests.push(structuredClone(message)); }
      terminate() {}
      finish() { this.dispatchEvent(new MessageEvent('message', { data: { pixels: new Uint8ClampedArray(4) } })); }
    },
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : delete globalThis[key]);
  }
  const canvas = new EventTarget();
  for (const [key, initial] of [['width', 300], ['height', 150]]) {
    let value = initial;
    Object.defineProperty(canvas, key, {
      get: () => value,
      set: next => { value = next; sizeWrites.push([key, next]); },
    });
  }
  canvas.getContext = type => type === '2d' ? { putImageData: image => images.push(image) } : null;
  canvas.toBlob = callback => encoders.push(callback);
  const controller = createRenderController(canvas, {
    getPreview: () => ({ state, width: 16, height: 16 }),
    onRendered: () => rendered++,
    onError: error => errors.push(error),
    onStatusChange: status => statuses.push(status),
  });
  return {
    controller, canvas, state, statuses, errors, images, encoders, sizeWrites,
    worker: workers[0],
    get rendered() { return rendered; },
    async frame() {
      for (const callback of frames.splice(0)) callback(0);
      await setImmediate();
    },
    async finish() { workers[0].finish(); await setImmediate(); },
  };
}

test('preview requests coalesce and asynchronous rendering keeps the latest state', async t => {
  const f = fixture(t);
  f.controller.requestPreview();
  f.state.warpSeed = 20;
  f.controller.requestPreview();
  await f.frame();
  assert.equal(f.worker.requests.length, 1);
  assert.equal(f.worker.requests[0].state.warpSeed, 20);
  f.state.warpSeed = 30;
  f.controller.requestPreview();
  f.controller.requestPreview();
  await f.frame();
  assert.equal(f.worker.requests.length, 1);
  await f.finish();
  await f.frame();
  assert.equal(f.worker.requests.length, 2);
  assert.equal(f.worker.requests[1].state.warpSeed, 30);
  await f.finish();
  assert.equal(f.rendered, 2);
  assert.deepEqual(f.errors, []);
});

test('CPU preview updates pixels without resetting an unchanged canvas size', async t => {
  const f = fixture(t);
  await f.frame(); await f.finish();
  assert.deepEqual(f.sizeWrites, [['width', 16], ['height', 16]]);
  f.sizeWrites.length = 0;
  f.state.warpSeed = 42;
  f.controller.requestPreview();
  await f.frame(); await f.finish();
  assert.deepEqual(f.sizeWrites, []);
  assert.equal(f.images.length, 2);
});

test('export waits for preview, snapshots state and excludes preview until PNG encoding finishes', async t => {
  const f = fixture(t);
  await f.frame();
  const originalWarpSeed = f.state.warpSeed, originalNoiseSeed = f.state.noiseSeed, originalHex = f.state.colors[0].hex;
  const task = f.controller.exportPNG(f.state, 64, 32);
  f.state.warpSeed = 40;
  f.state.noiseSeed = 80;
  f.state.colors[0].hex = '#112233';
  f.controller.requestPreview();
  assert.equal(await f.controller.exportPNG(f.state, 128, 128), undefined);
  await f.frame();
  assert.equal(f.worker.requests.length, 1);
  assert.equal(f.statuses.at(-1).exporting, true);
  await f.finish();
  await f.frame();
  assert.equal(f.worker.requests.length, 2);
  const request = f.worker.requests[1];
  assert.deepEqual([request.width, request.height], [64, 32]);
  assert.equal(request.state.warpSeed, originalWarpSeed);
  assert.equal(request.state.noiseSeed, originalNoiseSeed);
  assert.equal(request.state.colors[0].hex, originalHex);
  await f.finish();
  f.controller.requestPreview();
  await f.frame();
  assert.equal(f.worker.requests.length, 2);
  const blob = new Blob(['png'], { type: 'image/png' });
  f.encoders.shift()(blob);
  assert.equal(await task, blob);
  assert.equal(f.statuses.at(-1).exporting, false);
  await f.frame();
  assert.equal(f.worker.requests.length, 3);
  assert.equal(f.worker.requests[2].state.warpSeed, 40);
  assert.equal(f.worker.requests[2].state.noiseSeed, 80);
  await f.finish();
});

test('failed PNG encoding releases export and restores preview rendering', async t => {
  const f = fixture(t);
  await f.frame(); await f.finish();
  const task = f.controller.exportPNG(f.state, 64, 32);
  const rejected = assert.rejects(task, { message: 'pngFailed' });
  await f.frame();
  await f.frame();
  await f.finish();
  f.encoders.shift()(null);
  await rejected;
  assert.deepEqual(f.statuses.at(-1), { ready: true, exporting: false });
  await f.frame();
  assert.equal(f.worker.requests.length, 3);
  await f.finish();
});

test('losing the context cancels an export before it renders', async t => {
  const f = fixture(t);
  await f.frame(); await f.finish();
  const task = f.controller.exportPNG(f.state, 64, 32);
  const rejected = assert.rejects(task, { message: 'gpuLost' });
  f.canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
  await f.frame();
  await f.frame();
  await rejected;
  assert.equal(f.worker.requests.length, 1);
  assert.deepEqual(f.statuses.at(-1), { ready: false, exporting: false });
  assert.equal(f.errors.at(-1).message, 'gpuLost');
  assert.equal(await f.controller.exportPNG(f.state, 64, 32), undefined);
});
