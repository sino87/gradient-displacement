import { createGLRenderer } from './gpu.js';
import { createCPURenderer } from './cpu.js';
import { RenderError } from './errors.js';

export function createRenderController(canvas, { getPreview, onRendered, onError, onStatusChange }) {
  let renderer;
  let queued = false;
  let previewPending = false;
  let previewTask;
  let exporting = false;

  const updateStatus = () => onStatusChange({ ready: Boolean(renderer), exporting });

  function requestPreview() {
    previewPending = true;
    if (!renderer || exporting || queued || previewTask) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      if (!renderer || exporting) return;
      previewPending = false;
      const currentRenderer = renderer;
      previewTask = Promise.resolve()
        .then(() => {
          const { state, width, height } = getPreview(currentRenderer.maxPreviewSize);
          return currentRenderer.render(state, width, height);
        })
        .then(() => { if (renderer === currentRenderer) onRendered(); })
        .catch(error => { if (renderer === currentRenderer) onError(error); })
        .finally(() => {
          previewTask = null;
          if (previewPending) requestPreview();
        });
    });
  }

  async function exportPNG(state, width, height) {
    if (!renderer || exporting) return;
    const exportRenderer = renderer, snapshot = structuredClone(state);
    exporting = true;
    updateStatus();
    try {
      await previewTask;
      await new Promise(resolve => requestAnimationFrame(resolve));
      if (renderer !== exportRenderer) throw new RenderError('gpuLost');
      await exportRenderer.render(snapshot, width, height);
      const blob = await new Promise((resolve, reject) => canvas.toBlob(
        value => value ? resolve(value) : reject(new RenderError('pngFailed')), 'image/png'
      ));
      if (renderer !== exportRenderer) throw new RenderError('gpuLost');
      return blob;
    } finally {
      exporting = false;
      updateStatus();
      requestPreview();
    }
  }

  function initialize() {
    try {
      renderer = createGLRenderer(canvas) ?? createCPURenderer(canvas);
      requestPreview();
    } catch (error) {
      renderer = null;
      onError(error);
    }
    updateStatus();
  }

  canvas.addEventListener('webglcontextlost', event => {
    event.preventDefault();
    renderer = null;
    updateStatus();
    onError(new RenderError('gpuLost'));
  });
  canvas.addEventListener('webglcontextrestored', initialize);
  initialize();
  return { requestPreview, exportPNG };
}
