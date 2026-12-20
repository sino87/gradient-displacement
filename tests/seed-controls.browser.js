import { defaults } from '../model.js';
import { createAppFrame, settleFrames as settle } from './app-fixture.browser.js';

export async function testSeedControls() {
  const storageKeys = ['chromatic-flow-presets', 'chromatic-flow-random-locks'];
  const saved = storageKeys.map(key => localStorage.getItem(key));
  const app = createAppFrame();
  let assertions = 0;
  const check = (condition, message) => {
    assertions++;
    if (!condition) throw new Error(message);
  };

  try {
    const legacy = structuredClone(defaults);
    legacy.seed = 31415; delete legacy.warpSeed; delete legacy.noiseSeed;
    localStorage.setItem(storageKeys[0], JSON.stringify([{ name: 'Legacy seed', state: legacy }]));
    localStorage.setItem(storageKeys[1], JSON.stringify(['seed']));
    let { win, doc } = await app.load();
    const input = key => doc.getElementById(key);
    const regenerate = key => doc.querySelector(`[data-random-seed="${key}"]`);
    const lock = key => doc.querySelector(`[data-lock="${key}"]`);
    const seeds = () => [input('warpSeed').value, input('noiseSeed').value].join(':');
    const applyPreset = name => {
      doc.querySelector('#open-presets').click();
      doc.querySelector(`[data-preset="${name}"]`).click();
    };
    const enter = (key, value) => {
      input(key).value = value;
      input(key).dispatchEvent(new win.Event('change', { bubbles: true }));
    };

    check(!doc.querySelector('.stage-footer .seed') && !doc.querySelector('#seed'), 'Shared seed is removed from preview controls');
    for (const [group, key] of [['warp', 'warpSeed'], ['texture', 'noiseSeed']]) {
      check(input(key).closest('[data-controls]').dataset.controls === group, `${key}: placed with its effect`);
      check(!input(key).parentElement.contains(regenerate(key)), `${key}: regenerate button stays outside the field`);
      check(win.getComputedStyle(input(key)).textAlign === 'center', `${key}: centered digits`);
      check(lock(key).getAttribute('aria-pressed') === 'true' && regenerate(key).disabled && !input(key).disabled, `${key}: legacy shared lock is preserved`);
    }
    for (const key of ['warpSeed', 'noiseSeed']) {
      enter(key, '1709.9');
      check(input(key).value === '1709', `${key}: unchanged input is normalized`);
      check(doc.querySelector('.preset[aria-pressed=true]')?.dataset.preset === 'Soft Haze', `${key}: unchanged input preserves the selected preset`);
    }
    applyPreset('Legacy seed');
    check(seeds() === '31415:31415', 'Legacy preset restores both seeds');
    doc.querySelector('#clear-random-locks').click();
    win.Math.random = () => (31415 + .5) / (Number(input('warpSeed').max) + 1);
    for (const key of ['warpSeed', 'noiseSeed']) {
      regenerate(key).click();
      check(seeds() === '31415:31415' && doc.querySelector('.preset[aria-pressed=true]')?.dataset.preset === 'Legacy seed', `${key}: regenerating the same value preserves the selected preset`);
    }
    win.Math.random = () => .25;
    regenerate('warpSeed').click();
    check(seeds() === '250000:31415', 'Warp regeneration preserves noise seed');
    win.Math.random = () => .5;
    regenerate('noiseSeed').click();
    check(seeds() === '250000:500000', 'Noise regeneration preserves warp seed');
    doc.querySelector('#randomize-parameters').click();
    check(seeds() === '250000:500000', 'Parameter-only randomization preserves seeds');

    for (const key of ['warpSeed', 'noiseSeed']) {
      lock(key).click();
      const before = seeds(); regenerate(key).click();
      check(seeds() === before && regenerate(key).disabled, `${key}: independent lock blocks regeneration`);
      enter(key, key === 'warpSeed' ? 123 : 456);
      check(input(key).value === (key === 'warpSeed' ? '123' : '456') && !input(key).disabled, `${key}: locked input remains editable`);
    }
    for (const [group, key, other] of [['warp', 'warpSeed', 'noiseSeed'], ['texture', 'noiseSeed', 'warpSeed']]) {
      doc.querySelector(`[data-toggle="${group}"]`).click();
      check(input(key).disabled && regenerate(key).disabled && !input(other).disabled, `${key}: disabling an effect disables only its controls`);
      doc.querySelector(`[data-toggle="${group}"]`).click();
      check(!input(key).disabled && regenerate(key).disabled, `${key}: re-enabling an effect preserves its lock`);
    }
    check(seeds() === '123:456', 'Effect toggles preserve separate values');
    win.prompt = () => 'Separate seeds';
    doc.querySelector('#open-presets').click();
    doc.querySelector('#save-preset').click();
    doc.querySelector('#close-presets').click();
    const stored = JSON.parse(localStorage.getItem(storageKeys[0]));
    check(stored.every(preset => !Object.hasOwn(preset.state, 'seed')), 'Saving writes the new preset schema');
    check(stored.at(-1).state.warpSeed === 123 && stored.at(-1).state.noiseSeed === 456, 'Custom preset saves both seeds');
    doc.querySelector('#reset').click();
    check(seeds() === '1709:1709', 'Reset restores both default seeds');
    applyPreset('Separate seeds');
    check(seeds() === '123:456', 'Applying a saved preset restores separate seeds');
    ({ win, doc } = await app.reload());
    applyPreset('Separate seeds');
    check(seeds() === '123:456', 'Saved separate seeds survive reload');
    await settle();
    check(doc.querySelector('#error').hidden, 'Separate seed edits render without errors');
    return { passed: assertions, total: assertions };
  } finally {
    app.dispose();
    storageKeys.forEach((key, i) => saved[i] === null ? localStorage.removeItem(key) : localStorage.setItem(key, saved[i]));
  }
}
