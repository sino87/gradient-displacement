import { createAppFrame, settleFrames as settle } from './app-fixture.browser.js';

export async function testRandomization() {
  const storageKey = 'chromatic-flow-random-locks';
  const savedLocks = localStorage.getItem(storageKey);
  const app = createAppFrame();
  let assertions = 0;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  function check(condition, message) {
    assertions++;
    if (!condition) throw new Error(message);
  }

  try {
    localStorage.removeItem(storageKey);
    let { win, doc } = await app.load();
    win.Math.random = () => .25;

    const unchangedHex = doc.querySelector('.hex');
    for (const value of ['7853c6', '#7853c6', '#7853C6']) {
      unchangedHex.value = value;
      unchangedHex.dispatchEvent(new win.Event('change', { bubbles: true }));
      check(unchangedHex.value === '#7853C6' && doc.querySelector('.preset[aria-pressed=true]')?.dataset.preset === 'Soft Haze', 'Equivalent hex input is normalized without deselecting the preset');
    }
    doc.querySelector('input[type=color]').dispatchEvent(new win.Event('input', { bubbles: true }));
    check(doc.querySelector('.preset[aria-pressed=true]')?.dataset.preset === 'Soft Haze', 'An unchanged color picker preserves the selected preset');

    const snapshot = () => ({
      numbers: Object.fromEntries([...doc.querySelectorAll('input[type=range]')].map(input => [input.id, input.value])),
      colors: [...doc.querySelectorAll('.hex')].map(input => input.value),
      positions: [...doc.querySelectorAll('.handle')].map(handle => [handle.style.left, handle.style.top]),
      seeds: [...doc.querySelectorAll('.seed input')].map(input => input.value),
      flags: [...doc.querySelectorAll('.toggle')].map(toggle => toggle.getAttribute('aria-pressed')),
    });

    for (const scope of ['all', 'parameters', 'positions', 'colors']) {
      doc.querySelector('#clear-random-locks').click();
      doc.querySelector('#reset').click();
      for (const key of ['warpSeed', 'noiseSeed', 'softness', 'gloss']) doc.querySelector(`[data-lock="${key}"]`).click();
      check(doc.querySelector('.preset[aria-pressed=true]') !== null, 'Locking does not edit artwork');
      doc.querySelector('[data-toggle=warp]').click();
      const before = snapshot();
      const paletteRow = doc.querySelector('.color-row'), handle = doc.querySelector('.handle'), preset = doc.querySelector('.preset');
      doc.querySelector(`[data-randomize="${scope}"]`).click();
      await settle();
      const after = snapshot();
      check(doc.querySelector('.color-row') === paletteRow && doc.querySelector('.handle') === handle && doc.querySelector('.preset') === preset, `${scope}: unchanged UI nodes are reused`);
      check(same(before.seeds, after.seeds) && same(before.flags, after.flags), `${scope}: seeds and switches preserved`);
      check(['softness', 'gloss', 'warpAmount', 'scale', 'detail', 'colorWarp', 'angle'].every(key => before.numbers[key] === after.numbers[key]), `${scope}: locks and disabled parameters preserved`);
      check((!same(before.numbers, after.numbers)) === ['all', 'parameters'].includes(scope), `${scope}: numeric scope`);
      check((!same(before.colors, after.colors)) === ['all', 'colors'].includes(scope), `${scope}: color scope`);
      check((!same(before.positions, after.positions)) === ['all', 'positions'].includes(scope), `${scope}: position scope`);
    }

    const softnessLock = doc.querySelector('[data-lock=softness]');
    const lockLabel = softnessLock.getAttribute('aria-label');
    softnessLock.click();
    check(softnessLock.getAttribute('aria-label') === lockLabel && softnessLock.getAttribute('aria-pressed') === 'false', 'Lock labels remain stable when toggled');
    softnessLock.click();

    const canvas = doc.querySelector('#canvas'), beforeColorEdit = canvas.toDataURL();
    const hex = doc.querySelector('.hex');
    hex.value = '#112233';
    hex.dispatchEvent(new win.Event('change', { bubbles: true }));
    await settle();
    check(canvas.toDataURL() !== beforeColorEdit, 'Palette editing still renders after randomization');

    const handle = doc.querySelector('.handle'), left = parseFloat(handle.style.left);
    handle.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    check(Math.abs(parseFloat(handle.style.left) - left - 1) < 1e-8, 'Reused position handles edit the latest randomized colors');
    for (let i = 0; i < 20; i++) for (const key of ['ArrowRight', 'ArrowDown']) {
      handle.dispatchEvent(new win.KeyboardEvent('keydown', { key, shiftKey: true, bubbles: true, cancelable: true }));
    }
    const observer = new win.MutationObserver(() => {});
    observer.observe(handle, { attributes: true });
    handle.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    check(observer.takeRecords().length === 0, 'Keyboard movement at the boundary leaves the handle unchanged');
    const bounds = doc.querySelector('#artwork').getBoundingClientRect();
    handle.hasPointerCapture = () => true;
    handle.dispatchEvent(new win.PointerEvent('pointermove', {
      pointerId: 1, clientX: bounds.right + 20, clientY: bounds.bottom + 20, bubbles: true,
    }));
    check(observer.takeRecords().length === 0, 'Dragging beyond the boundary leaves the handle unchanged');
    delete handle.hasPointerCapture;
    observer.disconnect();
    doc.querySelector('#open-presets').click();
    doc.querySelector('.preset').click();
    const restoredHex = doc.querySelector('.hex');
    restoredHex.value = '#AABBCC';
    restoredHex.dispatchEvent(new win.Event('change', { bubbles: true }));
    doc.querySelector('#randomize-parameters').click();
    check(doc.querySelector('.hex') === restoredHex && restoredHex.value === '#AABBCC', 'Reused palette inputs edit the current preset state');

    doc.querySelector('#softness').value = '.77';
    doc.querySelector('#softness').dispatchEvent(new win.Event('input', { bubbles: true }));
    doc.querySelector('#randomize-parameters').click();
    check(doc.querySelector('#softness').value === '0.77' && !doc.querySelector('#softness').disabled, 'Locked parameters remain manually editable');
    for (const key of ['warpSeed', 'noiseSeed']) {
      const input = doc.getElementById(key), button = doc.querySelector(`[data-random-seed="${key}"]`), value = input.value;
      button.click();
      check(button.disabled && input.value === value, `${key}: shortcut respects its lock`);
    }

    ({ win, doc } = await app.reload());
    win.Math.random = () => .25;
    check(['warpSeed', 'noiseSeed', 'softness', 'gloss'].every(key => doc.querySelector(`[data-lock="${key}"]`).getAttribute('aria-pressed') === 'true'), 'Locks survive reload');
    const beforeReloadRandom = snapshot();
    doc.querySelector('#randomize').click();
    const afterReloadRandom = snapshot();
    check(same(beforeReloadRandom.seeds, afterReloadRandom.seeds) && beforeReloadRandom.numbers.softness === afterReloadRandom.numbers.softness, 'Restored locks still protect their values');

    doc.querySelector('#clear-random-locks').click();
    doc.querySelector('#reset').click();
    for (const lock of doc.querySelectorAll('[data-lock]')) lock.click();
    check(doc.querySelector('#randomize-parameters').disabled && [...doc.querySelectorAll('[data-random-seed]')].every(button => button.disabled) && !doc.querySelector('#randomize').disabled, 'All numeric locks disable only numeric randomization');
    const beforeAllLocked = snapshot();
    doc.querySelector('#randomize').click();
    const afterAllLocked = snapshot();
    check(same(beforeAllLocked.numbers, afterAllLocked.numbers) && same(beforeAllLocked.seeds, afterAllLocked.seeds), 'All numeric locks hold during all randomization');
    check(!same(beforeAllLocked.colors, afterAllLocked.colors) && !same(beforeAllLocked.positions, afterAllLocked.positions), 'Colors and positions still randomize with all numeric values locked');
    doc.querySelector('#clear-random-locks').click();
    check([...doc.querySelectorAll('[data-lock]')].every(button => button.getAttribute('aria-pressed') === 'false'), 'Unlock all clears each lock');
    check(!doc.querySelector('#randomize-parameters').disabled && [...doc.querySelectorAll('[data-random-seed]')].every(button => !button.disabled), 'Unlock all restores numeric randomization');
    check(JSON.parse(localStorage.getItem(storageKey)).length === 0, 'Unlock all saves the cleared locks');
    check(doc.querySelector('#error').hidden, 'No rendering error');
    return { passed: assertions, total: assertions };
  } finally {
    app.dispose();
    if (savedLocks === null) localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, savedLocks);
  }
}
