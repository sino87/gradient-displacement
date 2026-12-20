import { RenderError } from './errors.js';

export function createCPURenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new RenderError('canvasUnavailable');
  const worker = new Worker(new URL('./cpu-worker.js', import.meta.url), { type: 'module' });
  let pending;
  let failure;

  worker.addEventListener('message', ({ data }) => {
    if (!pending) return;
    const { resolve, reject } = pending;
    pending = null;
    if (data.error) reject(new RenderError(data.error.key, data.error.params));
    else resolve(data.pixels);
  });
  worker.addEventListener('error', event => {
    event.preventDefault();
    failure = new RenderError('rendererUnavailable');
    pending?.reject(failure);
    pending = null;
    worker.terminate();
  });

  async function render(state, width, height) {
    if (failure) throw failure;
    const pixels = await new Promise((resolve, reject) => {
      pending = { resolve, reject };
      worker.postMessage({ state, width, height });
    });
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx.putImageData(new ImageData(pixels, width, height), 0, 0);
  }

  return { render, maxPreviewSize: 380 };
}
