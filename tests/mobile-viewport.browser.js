import { createAppFrame, settleFrames as settle } from './app-fixture.browser.js';

export async function testMobileViewport({ diagnostics = false } = {}) {
  const savedLanguage = localStorage.getItem('chromatic-flow-language');
  const results = [];
  const url = new URL('../index.html', import.meta.url);
  if (diagnostics) url.searchParams.set('debugViewport', '1');
  const app = createAppFrame(url), { frame } = app;

  try {
    const { win, doc } = await app.load(), viewport = win.visualViewport;
    let height = 844;
    let offsetTop = 0;
    let visualClientRects = false;
    Object.defineProperty(viewport, 'height', { get: () => height, configurable: true });
    Object.defineProperty(viewport, 'offsetTop', { get: () => offsetTop, configurable: true });
    Object.defineProperty(viewport, 'pageTop', { get: () => win.scrollY + offsetTop, configurable: true });
    const originalRect = win.Element.prototype.getBoundingClientRect;
    win.Element.prototype.getBoundingClientRect = function () {
      const rect = originalRect.call(this);
      return visualClientRects ? new win.DOMRect(rect.x, rect.y - offsetTop, rect.width, rect.height) : rect;
    };
    const originalHitTest = doc.elementFromPoint.bind(doc);
    doc.elementFromPoint = (x, y) => originalHitTest(x, y + (visualClientRects ? offsetTop : 0));
    const originalScrollBy = win.scrollBy.bind(win);
    win.scrollBy = (x, y) => {
      if (!visualClientRects) return originalScrollBy(x, y);
      const nextOffset = Math.max(0, Math.min(win.innerHeight - height, offsetTop + y));
      const consumed = nextOffset - offsetTop;
      offsetTop = nextOffset;
      originalScrollBy(x, y - consumed);
      viewport.dispatchEvent(new win.Event('scroll'));
    };

    const resize = value => {
      height = value;
      viewport.dispatchEvent(new win.Event('resize'));
    };
    const mark = detail => {
      if (diagnostics) win.dispatchEvent(new win.CustomEvent('viewport-test-case', { detail }));
    };
    const focusField = input => {
      input.focus({ preventScroll: true });
      input.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }));
    };

    function layout(input) {
      const rect = input.getBoundingClientRect(), preview = doc.querySelector('.preview');
      const bounds = preview.getBoundingClientRect();
      const hit = doc.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      const visibleTop = visualClientRects ? 0 : offsetTop;
      return {
        inputTop: rect.top,
        previewHeight: bounds.height,
        visible: rect.top >= Math.max(visibleTop, bounds.bottom) - 1 && rect.bottom <= visibleTop + height + 1,
        previewVisible: bounds.top >= visibleTop - 1 && bounds.bottom <= visibleTop + height + 1,
        covered: preview.contains(hit),
        sticky: win.getComputedStyle(preview).position === 'sticky',
        overflow: doc.documentElement.scrollWidth > win.innerWidth + 1,
      };
    }

    for (const language of ['en', 'ja']) {
      doc.querySelector('#language').value = language;
      doc.querySelector('#language').dispatchEvent(new win.Event('change', { bubbles: true }));
      await doc.fonts.ready;

      for (const width of [320, 390, 460, 768]) {
        frame.style.width = `${width}px`;
        resize(844);
        await settle();
        const fields = [...doc.querySelectorAll('.seed input'), doc.querySelector('.hex'), [...doc.querySelectorAll('.hex')].at(-1)];

        for (const input of fields) {
          mark({ language, width, field: input.id || input.getAttribute('aria-label'), phase: 'focus' });
          resize(844);
          await settle();
          focusField(input);
          win.scrollTo(0, win.scrollY + input.getBoundingClientRect().top - 120);
          resize(844);
          await settle();
          const focused = layout(input);
          mark({ language, width, field: input.id || input.getAttribute('aria-label'), phase: 'keyboard opens' });
          resize(330);
          await settle();
          const opened = layout(input);
          input.blur();
          mark({ language, width, field: input.id || input.getAttribute('aria-label'), phase: 'keyboard closes' });
          await settle();
          const blurred = layout(input);
          const closing = [];

          for (const nextHeight of [400, 550, 844]) {
            resize(nextHeight);
            await settle();
            closing.push(layout(input));
          }

          const states = [focused, opened, blurred, ...closing];
          const pass = states.every(value => value.visible && !value.covered && value.sticky && !value.overflow)
            && Math.abs(opened.inputTop - blurred.inputTop) < 1
            && Math.abs(opened.previewHeight - blurred.previewHeight) < 1;
          results.push({ language, width, field: input.id || input.getAttribute('aria-label'), pass, states });
        }
      }
    }

    frame.style.width = '390px';
    const input = [...doc.querySelectorAll('.hex')].at(-2);
    for (const scenario of ['late opening scroll', 'visual viewport pan', 'deferred viewport pan', 'late closing scroll', 'deferred keyboard resize']) {
      input.blur();
      doc.body.dispatchEvent(new win.PointerEvent('pointerdown', { bubbles: true }));
      offsetTop = 0;
      resize(844);
      win.scrollTo(0, 0);
      await settle();
      const fullPreviewHeight = layout(input).previewHeight;
      focusField(input);
      resize(330);
      await settle();

      if (scenario === 'late opening scroll') win.scrollBy(0, -80);
      else if (scenario === 'visual viewport pan') {
        offsetTop = 160;
        viewport.dispatchEvent(new win.Event('scroll'));
      } else if (scenario === 'deferred viewport pan') {
        viewport.dispatchEvent(new win.Event('scroll'));
        offsetTop = 160;
      } else if (scenario === 'deferred keyboard resize') {
        input.blur();
        viewport.dispatchEvent(new win.Event('resize'));
        height = 844;
      } else {
        input.blur();
        for (const nextHeight of [400, 550, 844]) {
          resize(nextHeight);
          await settle();
        }
        win.scrollBy(0, 120);
      }
      await settle();
      const state = layout(input);
      results.push({
        scenario,
        pass: state.visible && state.previewVisible && !state.covered && state.sticky
          && (scenario !== 'deferred keyboard resize' || Math.abs(state.previewHeight - fullPreviewHeight) < 1),
        state,
      });
    }

    visualClientRects = true;
    frame.style.height = '645px';
    offsetTop = 342;
    focusField(input);
    resize(303);
    await settle();
    const safariState = layout(input);
    results.push({ scenario: 'Safari client coordinates during keyboard pan', pass: safariState.visible && safariState.previewVisible && !safariState.covered, state: safariState });

    visualClientRects = false;
    frame.style.height = '844px';
    offsetTop = 0;
    resize(844);
    await settle();
    doc.body.dispatchEvent(new win.WheelEvent('wheel', { bubbles: true, deltaY: 200 }));
    win.scrollBy(0, 200);
    const manualScroll = win.scrollY;
    await settle();
    results.push({ scenario: 'manual scroll is preserved', pass: Math.abs(win.scrollY - manualScroll) < 1 });

    focusField(input);
    resize(330);
    await settle();
    input.dispatchEvent(new win.Event('touchmove', { bubbles: true }));
    win.scrollBy(0, -80);
    const manualTouchScroll = win.scrollY;
    await settle();
    results.push({ scenario: 'manual touch scroll is preserved', pass: Math.abs(win.scrollY - manualTouchScroll) < 1 });

    resize(844);
    await settle();
    input.dispatchEvent(new win.PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', isPrimary: true }));
    resize(330);
    win.scrollTo(0, win.scrollY + input.getBoundingClientRect().top - 50);
    await settle();
    const retapped = layout(input);
    results.push({ scenario: 'retap focused input without another focusin', pass: retapped.visible && !retapped.covered, state: retapped });

    const failures = results.filter(result => !result.pass);
    if (failures.length) throw new Error(JSON.stringify(failures));
    return { passed: results.length, total: results.length };
  } finally {
    app.dispose();
    if (savedLanguage === null) localStorage.removeItem('chromatic-flow-language');
    else localStorage.setItem('chromatic-flow-language', savedLanguage);
  }
}
