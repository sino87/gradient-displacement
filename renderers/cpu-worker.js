import { renderCPUPixels } from './cpu-pixels.js';
import { RenderError } from './errors.js';

self.addEventListener('message', ({ data: { state, width, height } }) => {
  try {
    const pixels = renderCPUPixels(state, width, height);
    self.postMessage({ pixels }, [pixels.buffer]);
  } catch (error) {
    self.postMessage({ error: {
      key: error instanceof RenderError ? error.message : 'renderFailed',
      params: error instanceof RenderError ? error.params : {},
    } });
  }
});
