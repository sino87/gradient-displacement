export function createAppFrame(url = new URL('../index.html', import.meta.url)) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;left:0;top:0;width:390px;height:844px;border:0;opacity:0;pointer-events:none';
  frame.src = url.href;

  async function loaded(action) {
    const ready = new Promise(resolve => frame.addEventListener('load', resolve, { once: true }));
    action();
    await ready;
    const win = frame.contentWindow, doc = frame.contentDocument;
    await doc.fonts.ready;
    return { win, doc };
  }

  return {
    frame,
    load: () => loaded(() => document.body.append(frame)),
    reload: () => loaded(() => frame.contentWindow.location.reload()),
    dispose: () => frame.remove(),
  };
}

export async function settleFrames(count = 3) {
  for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame);
}
