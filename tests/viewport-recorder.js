(() => {
  const session = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const viewport = window.visualViewport;
  const preview = document.querySelector('.preview');
  const pending = [];
  const events = [];
  let lastField;
  let queued = false;
  let lastActivity = 0;

  function identify(element) {
    if (!(element instanceof Element)) return null;
    if (element.id) return `#${element.id}`;
    if (element.matches('.hex')) return `.hex:${[...document.querySelectorAll('.hex')].indexOf(element) + 1}`;
    return element.tagName.toLowerCase() + (element.classList.length ? '.' + [...element.classList].join('.') : '');
  }

  function rect(element) {
    if (!element?.isConnected) return null;
    const bounds = element.getBoundingClientRect();
    return { top: bounds.top, bottom: bounds.bottom, height: bounds.height };
  }

  function snapshot() {
    queued = false;
    pending.push({
      session,
      time: performance.now(),
      events: events.splice(0),
      active: identify(document.activeElement),
      hasFocus: document.hasFocus(),
      activeBounds: document.activeElement.matches('.seed input,.hex') ? rect(document.activeElement) : null,
      field: identify(lastField),
      fieldBounds: rect(lastField),
      preview: rect(preview),
      previewTop: getComputedStyle(preview).top,
      previewPosition: getComputedStyle(preview).position,
      scrollY,
      innerHeight,
      bodyTop: document.body.getBoundingClientRect().top,
      viewport: { height: viewport.height, width: viewport.width, top: viewport.offsetTop, pageTop: viewport.pageTop, scale: viewport.scale },
      cssHeight: document.documentElement.style.getPropertyValue('--visual-viewport-height'),
      cssOffset: document.documentElement.style.getPropertyValue('--visual-viewport-offset-top'),
    });
  }

  function record(type, target, detail) {
    if (type !== 'sample') lastActivity = performance.now();
    events.push({ type, target: identify(target), active: identify(document.activeElement), time: performance.now(), detail });
    if (queued) return;
    queued = true;
    requestAnimationFrame(snapshot);
  }

  function flush() {
    if (!pending.length) return;
    const batch = pending.splice(0, 100);
    navigator.sendBeacon('/__viewport-trace', new Blob([JSON.stringify(batch)], { type: 'application/json' }));
  }

  for (const type of ['focusin', 'focusout', 'pointerdown', 'pointerup', 'touchmove', 'wheel']) {
    document.addEventListener(type, event => {
      lastActivity = performance.now();
      if (event.target.matches?.('.seed input,.hex')) lastField = event.target;
      record(type, event.target);
    }, { capture: true, passive: true });
  }
  for (const type of ['resize', 'scroll', 'scrollend']) {
    viewport.addEventListener(type, () => record(`viewport:${type}`), { passive: true });
    window.addEventListener(type, () => record(`window:${type}`), { passive: true });
  }
  const originalScrollBy = window.scrollBy;
  window.addEventListener('viewport-test-case', event => record('test:phase', null, event.detail));
  window.scrollBy = function (...args) {
    record('app:scrollBy', null, args);
    return originalScrollBy.apply(window, args);
  };
  new ResizeObserver(() => record('preview:resize')).observe(preview);
  setInterval(() => {
    if (lastField && performance.now() - lastActivity < 2500) record('sample');
    flush();
  }, 150);
  document.addEventListener('visibilitychange', flush);
  window.addEventListener('pagehide', flush);
  pending.push({ session, type: 'start', time: Date.now(), userAgent: navigator.userAgent });
  record('ready');
})();
