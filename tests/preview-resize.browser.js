import { createAppFrame, settleFrames } from './app-fixture.browser.js';

export async function testPreviewResize() {
  const app = createAppFrame(), { frame } = app;
  frame.style.width = '1280px'; frame.style.height = '720px';
  let assertions = 0;
  const check = (condition, message) => {
    assertions++;
    if (!condition) throw new Error(message);
  };
  try {
    const { win, doc } = await app.load();
    Object.defineProperty(win, 'devicePixelRatio', { value: 1, writable: true, configurable: true });
    const aspect = doc.querySelector('#aspect');
    aspect.value = '1.7777777778';
    aspect.dispatchEvent(new win.Event('change', { bubbles: true }));
    await settleFrames();
    const canvas = doc.querySelector('#canvas'), artwork = doc.querySelector('#artwork'), gl = canvas.getContext('webgl2');
    if (!gl) throw new Error('WebGL2 unavailable for resize verification');
    const draw = gl.drawArrays.bind(gl);
    let draws = 0;
    gl.drawArrays = (...args) => { draws++; draw(...args); };
    const originalSize = [canvas.width, canvas.height].join('x');
    frame.style.height = '900px';
    await settleFrames();
    check([canvas.width, canvas.height].join('x') === originalSize, 'Height-only resize keeps the same artwork dimensions');
    check(draws === 0, 'Unchanged artwork dimensions skip GPU rendering');

    frame.style.height = '600px';
    await settleFrames();
    check([canvas.width, canvas.height].join('x') !== originalSize, 'Smaller preview changes artwork dimensions');
    check(draws > 0, 'Changed artwork dimensions render again');

    frame.style.height = '900px';
    await settleFrames();
    const cssSize = artwork.style.cssText, previousSize = [canvas.width, canvas.height].join('x');
    win.devicePixelRatio = 1.7;
    draws = 0;
    frame.style.height = '920px';
    await settleFrames();
    check(artwork.style.cssText === cssSize, 'Pixel density changes preserve CSS dimensions');
    check(draws > 0 && [canvas.width, canvas.height].join('x') !== previousSize, 'Pixel density changes still update rendering resolution');
    return { passed: assertions, total: assertions };
  } finally {
    app.dispose();
  }
}
