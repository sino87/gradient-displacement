import { createAppFrame, settleFrames } from './app-fixture.browser.js';

export async function testControlLayout() {
  const languageKey = 'chromatic-flow-language', savedLanguage = localStorage.getItem(languageKey);
  const app = createAppFrame(), { frame } = app;
  frame.style.height = '1024px';
  let assertions = 0;
  const check = (condition, message) => {
    assertions++;
    if (!condition) throw new Error(message);
  };

  try {
    const { win, doc } = await app.load();
    const randomPanel = doc.querySelector('.random-panel'); randomPanel.open = true;
    const ctx = doc.createElement('canvas').getContext('2d');
    for (const language of ['en', 'ja']) {
      doc.querySelector('#language').value = language;
      doc.querySelector('#language').dispatchEvent(new win.Event('change', { bubbles: true }));
      await doc.fonts.ready;
      for (const width of [320, 390, 640, 641, 768, 900, 1280]) {
        frame.style.width = `${width}px`;
        win.scrollTo(0, 0); doc.querySelector('.inspector').scrollTop = 0;
        await settleFrames();
        const palette = doc.querySelector('#palette'), rows = [...palette.children];
        const first = rows[0].getBoundingClientRect();
        const columns = rows.filter(row => Math.abs(row.getBoundingClientRect().top - first.top) < 1).length;
        check(doc.documentElement.scrollWidth <= width, `${language}/${width}: page fits`);
        if (width === 390) check(columns === 2, `${language}: phone palette keeps two columns`);
        if (width >= 640 && width <= 900) check(columns >= 3, `${language}/${width}: wider palette keeps multiple columns`);
        if (width <= 900) {
          check(Math.abs(doc.querySelector('.stage').getBoundingClientRect().left - doc.querySelector('.palette-panel').getBoundingClientRect().left) < 1, `${language}/${width}: preview and cards align`);
          const input = rows[0].querySelector('.hex'), remove = rows[0].querySelector('.remove-color');
          const h = input.getBoundingClientRect(), r = remove.getBoundingClientRect();
          check(doc.elementFromPoint(r.left + 43, r.top + r.height / 2) === remove, `${language}/${width}: delete target stays 44px wide`);
          check(doc.elementFromPoint(h.right - 2, h.top + h.height / 2) === input, `${language}/${width}: delete target does not cover the hex field`);
        }
        for (const row of rows) {
          const input = row.querySelector('.hex'), style = win.getComputedStyle(input);
          ctx.font = style.font;
          const widest = Math.max(...[...'0123456789ABCDEF'].map(digit => ctx.measureText('#' + digit.repeat(6)).width));
          check(widest <= input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), `${language}/${width}: full hex code fits`);
          const remove = row.querySelector('.remove-color');
          const button = remove.getBoundingClientRect(), icon = remove.querySelector('.icon').getBoundingClientRect();
          check(button.width === button.height && button.width >= 24, `${language}/${width}: delete button stays square`);
          check(Math.abs(icon.left + icon.width / 2 - button.left - button.width / 2) < .5 && Math.abs(icon.top + icon.height / 2 - button.top - button.height / 2) < .5, `${language}/${width}: delete icon stays centered`);
        }
        const heading = doc.querySelector('.random-heading'), button = doc.querySelector('#randomize');
        const hr = heading.getBoundingClientRect(), br = button.getBoundingClientRect();
        check(doc.elementFromPoint(br.left + br.width / 2, hr.bottom - 3)?.closest('.random-heading') === heading, `${language}/${width}: random action does not cover the disclosure heading`);
        const footer = doc.querySelector('.random-footer'), reset = doc.querySelector('#reset');
        const range = doc.createRange(); range.selectNodeContents(reset);
        const text = range.getBoundingClientRect(), f = footer.getBoundingClientRect(), p = randomPanel.getBoundingClientRect();
        const above = text.top - f.top - 1, below = p.bottom - 1 - text.bottom;
        check(Math.abs(above - below) < 2, `${language}/${width}: footer text has balanced vertical space`);
      }
    }
    return { passed: assertions, total: assertions };
  } finally {
    app.dispose();
    if (savedLanguage === null) localStorage.removeItem(languageKey);
    else localStorage.setItem(languageKey, savedLanguage);
  }
}
