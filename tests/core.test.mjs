import assert from 'node:assert/strict';
import test from 'node:test';
import { controls, defaults, isValidState, randomizeState, seedControls } from '../model.js';
import { builtins, MAX_CUSTOM_PRESETS, parseCustomPresets } from '../presets.js';
import { renderCPUPixels } from '../renderers/cpu-pixels.js';

test('built-in presets satisfy the saved-state schema', () => {
  for (const preset of builtins) assert.equal(isValidState(preset.state), true, preset.name);
});

test('invalid colors, missing toggles and invalid seeds are rejected', () => {
  const mutations = [
    state => { state.colors = [null, null]; },
    state => { state.colors[0].hex = '#GGGGGG'; },
    state => { state.colors[0].x = NaN; },
    state => { state.colors[0].y = 1.1; },
    state => { state.colors.length = 1; },
    state => { state.colors = Array.from({ length: 9 }, () => defaults.colors[0]); },
    state => { state.enabled = null; },
    state => { delete state.enabled.warp; },
    state => { state.enabled.blur = 'true'; },
    state => { state.warpSeed = -1; },
    state => { state.noiseSeed = 1000000; },
    state => { state.warpSeed = 1.5; },
    state => { state.levels = 8.5; },
  ];
  for (const mutate of mutations) {
    const state = structuredClone(defaults);
    mutate(state);
    assert.equal(isValidState(state), false, mutate.toString());
  }
  for (const value of [null, [], {}, 'invalid']) assert.equal(isValidState(value), false);
});

test('every control rejects missing, non-finite and out-of-range saved values', () => {
  for (const [key, min, max] of Object.values(controls).flat()) {
    for (const value of [undefined, NaN, Infinity, String(min), min - 1, max + 1]) {
      assert.equal(isValidState({ ...defaults, [key]: value }), false, `${key}: ${value}`);
    }
  }
  for (const key of Object.values(seedControls)) {
    for (const value of [undefined, NaN, Infinity, '1709', -1, 1000000, 1.5]) {
      assert.equal(isValidState({ ...defaults, [key]: value }), false, `${key}: ${value}`);
    }
  }
});

test('parameter randomization preserves palette bindings, seeds and disabled sections', () => {
  const state = structuredClone(defaults);
  state.enabled.warp = false;
  const original = structuredClone(state);
  const randomized = randomizeState(state, 'parameters', new Set(), () => 0);
  assert.deepEqual(state, original);
  assert.equal(randomized.colors, state.colors);
  assert.equal(randomized.enabled, state.enabled);
  for (const key of Object.values(seedControls)) assert.equal(randomized[key], state[key]);
  for (const [group, entries] of Object.entries(controls)) {
    for (const [key, min] of entries) {
      assert.equal(randomized[key], state.enabled[group] ? min : state[key], key);
    }
  }
});

test('randomized parameters stay within valid ranges and slider steps', () => {
  for (const value of [0, .17, .5, 1 - Number.EPSILON]) {
    const state = randomizeState(defaults, 'parameters', new Set(), () => value);
    assert.equal(isValidState(state), true);
    for (const [key, min, max, step] of Object.values(controls).flat()) {
      const tick = (state[key] - min) / step;
      assert.ok(Math.abs(tick - Math.round(tick)) < 1e-8, key);
      if (value === 0) assert.equal(state[key], min, key);
      if (value === 1 - Number.EPSILON) assert.equal(state[key], max, key);
    }
  }
});

test('all and parameter randomization respect locks and disabled sections', () => {
  const state = structuredClone(defaults);
  state.enabled.warp = false;
  const original = structuredClone(state);
  const locked = new Set(['warpSeed', 'noiseSeed', 'softness', 'gloss']);
  for (const scope of ['all', 'parameters']) {
    const randomized = randomizeState(state, scope, locked, () => 0);
    assert.deepEqual(state, original);
    for (const key of Object.values(seedControls)) assert.equal(randomized[key], state[key]);
    assert.equal(randomized.enabled, state.enabled);
    assert.equal(isValidState(randomized), true);
    for (const [group, entries] of Object.entries(controls)) {
      for (const [key, min] of entries) {
        assert.equal(randomized[key], locked.has(key) || !state.enabled[group] ? state[key] : min, key);
      }
    }
  }
});

test('color and position randomization change only their selected properties', () => {
  for (const scope of ['colors', 'positions']) {
    const state = structuredClone(defaults), original = structuredClone(state);
    const randomized = randomizeState(state, scope, new Set(), () => .25);
    const { colors: originalColors, ...originalSettings } = state;
    const { colors, ...settings } = randomized;
    assert.deepEqual(settings, originalSettings);
    assert.deepEqual(state, original);
    assert.equal(colors.length, originalColors.length);
    assert.equal(isValidState(randomized), true);
    colors.forEach((color, index) => {
      const previous = originalColors[index];
      if (scope === 'colors') {
        assert.equal(color.x, previous.x);
        assert.equal(color.y, previous.y);
        assert.notEqual(color.hex, previous.hex);
      } else {
        assert.equal(color.hex, previous.hex);
        assert.ok(color.x >= .1 && color.x <= .9);
        assert.ok(color.y >= .1 && color.y <= .9);
        assert.notDeepEqual([color.x, color.y], [previous.x, previous.y]);
      }
    });
  }
});

test('all randomization includes both seeds and every enabled numeric parameter', () => {
  for (const value of [0, .17, .5, 1 - Number.EPSILON]) {
    const state = randomizeState(defaults, 'all', new Set(), () => value);
    assert.equal(isValidState(state), true);
    for (const key of Object.values(seedControls)) assert.equal(state[key], Math.floor(value * 1000000));
    for (const [key, min, max, step] of Object.values(controls).flat()) {
      const tick = (state[key] - min) / step;
      assert.ok(Math.abs(tick - Math.round(tick)) < 1e-8, key);
      if (value === 0) assert.equal(state[key], min, key);
      if (value === 1 - Number.EPSILON) assert.equal(state[key], max, key);
    }
  }
});

test('seed randomization respects independent locks and disabled effects', () => {
  for (const [group, key] of Object.entries(seedControls)) {
    const other = Object.values(seedControls).find(value => value !== key);
    const locked = randomizeState(defaults, 'all', new Set([key]), () => .25);
    assert.equal(locked[key], defaults[key]);
    assert.equal(locked[other], 250000);
    const state = structuredClone(defaults); state.enabled[group] = false;
    const disabled = randomizeState(state, 'all', new Set(), () => .5);
    assert.equal(disabled[key], state[key]);
    assert.equal(disabled[other], 500000);
  }
});

test('locking every numeric parameter prevents any parameter changes', () => {
  const locked = new Set([...Object.values(seedControls), ...Object.values(controls).flat().map(([key]) => key)]);
  const parameters = randomizeState(defaults, 'parameters', locked, () => { throw new Error('No unlocked parameters'); });
  assert.deepEqual(parameters, defaults);
  const all = randomizeState(defaults, 'all', locked, () => .25);
  for (const key of locked) assert.equal(all[key], defaults[key], key);
  assert.notDeepEqual(all.colors, defaults.colors);
});

test('invalid saved entries do not hide valid presets', () => {
  const valid = { name: 'Saved', state: structuredClone(defaults) };
  const parsed = parseCustomPresets([
    null, {}, { name: 'Broken', state: { colors: [null, null] } },
    { name: ' ', state: defaults }, { name: 'x'.repeat(33), state: defaults },
    { name: builtins[0].name, state: defaults }, valid, valid,
  ]);
  assert.deepEqual(parsed, [valid]);
  parsed[0].state.colors[0].hex = '#FFFFFF';
  assert.notEqual(valid.state.colors[0].hex, '#FFFFFF');
  assert.deepEqual(parseCustomPresets({ presets: [valid] }), []);
});

test('saved preset limits count only valid entries', () => {
  const entries = Array.from({ length: 20 }, (_, i) => ({ name: `Saved ${i}`, state: defaults }));
  assert.equal(parseCustomPresets([null, ...entries]).length, MAX_CUSTOM_PRESETS);
});

test('saved presets migrate a shared seed without changing independent seeds', () => {
  const { warpSeed, noiseSeed, ...settings } = structuredClone(defaults);
  const legacy = { name: 'Legacy', state: { ...settings, seed: 31415 } };
  const separate = { name: 'Separate', state: { ...defaults, warpSeed: 42, noiseSeed: 84 } };
  const snapshot = structuredClone(legacy);
  const migrated = parseCustomPresets([legacy, separate]);
  assert.deepEqual(migrated[0].state, { ...settings, warpSeed: 31415, noiseSeed: 31415 });
  assert.deepEqual(migrated[1], separate);
  assert.deepEqual(legacy, snapshot);
  assert.deepEqual(parseCustomPresets([{ name: 'Invalid legacy', state: { ...settings, seed: -1 } }]), []);
  assert.deepEqual(parseCustomPresets([{ name: 'Invalid separate', state: { ...legacy.state, noiseSeed: null } }]), []);
});

test('CPU output preserves quantized edges at the requested resolution', () => {
  const state = {
    ...structuredClone(defaults), softness: 1, saturation: 1, levels: 8, grain: 0,
    colors: [{ hex: '#000000', x: 0, y: .5 }, { hex: '#FFFFFF', x: 1, y: .5 }],
    enabled: { gradient: true, warp: false, blur: false, texture: true },
  };
  const pixels = renderCPUPixels(state, 2048, 16);
  const levels = new Set([0, 36, 73, 109, 146, 182, 219, 255]);
  const observed = new Set();
  assert.equal(pixels.length, 2048 * 16 * 4);
  for (let i = 0; i < pixels.length; i += 4) {
    assert.ok(levels.has(pixels[i]), `unexpected interpolated level: ${pixels[i]}`);
    assert.equal(pixels[i + 3], 255);
    observed.add(pixels[i]);
  }
  assert.ok(observed.size > 2);
});

test('CPU output remains deterministic with warp, blur and grain enabled', () => {
  const first = renderCPUPixels(defaults, 48, 32);
  const second = renderCPUPixels(defaults, 48, 32);
  const differentSeed = renderCPUPixels({ ...defaults, warpSeed: 42 }, 48, 32);
  assert.deepEqual(first, second);
  assert.notDeepEqual(first, differentSeed);
});

test('CPU warp and noise seeds affect only their own effects', () => {
  const same = (a, b) => assert.deepEqual(renderCPUPixels(a, 48, 32), renderCPUPixels(b, 48, 32));
  const different = (a, b) => assert.notDeepEqual(renderCPUPixels(a, 48, 32), renderCPUPixels(b, 48, 32));
  const warpOnly = { ...defaults, enabled: { ...defaults.enabled, texture: false } };
  same(warpOnly, { ...warpOnly, noiseSeed: 42 });
  different(warpOnly, { ...warpOnly, warpSeed: 42 });
  const noiseOnly = { ...defaults, enabled: { ...defaults.enabled, warp: false } };
  same(noiseOnly, { ...noiseOnly, warpSeed: 42 });
  different(noiseOnly, { ...noiseOnly, noiseSeed: 42 });
  const noGrain = { ...defaults, grain: 0 };
  same(noGrain, { ...noGrain, noiseSeed: 42 });
});

test('CPU color displacement and blur stay active when their paired effect is zero', () => {
  const colorOnly = { ...defaults, warpAmount: 0, enabled: { gradient: true, warp: true, blur: false, texture: false } };
  const colorPixels = renderCPUPixels(colorOnly, 64, 48);
  assert.deepEqual(colorPixels, renderCPUPixels({ ...colorOnly, warpSeed: 42 }, 64, 48));
  assert.notDeepEqual(colorPixels, renderCPUPixels({ ...colorOnly, colorWarp: 0 }, 64, 48));
  assert.notDeepEqual(colorPixels, renderCPUPixels({ ...colorOnly, angle: colorOnly.angle + 90 }, 64, 48));
  const blurOnly = { ...defaults, gloss: 0, enabled: { gradient: true, warp: false, blur: true, texture: false } };
  assert.notDeepEqual(renderCPUPixels(blurOnly, 64, 48), renderCPUPixels({ ...blurOnly, blurAmount: 0 }, 64, 48));
});

test('flat CPU rendering preserves pixels, grain and effect settings', () => {
  for (const preset of builtins) for (const texture of [false, true]) for (const [width, height] of [[64, 48], [96, 64], [64, 96]]) {
    const state = structuredClone(preset.state);
    state.enabled.gradient = false; state.enabled.texture = texture;
    const snapshot = structuredClone(state), skipped = { ...state, enabled: { ...state.enabled, warp: false, blur: false } };
    assert.deepEqual(renderCPUPixels(state, width, height), renderCPUPixels(skipped, width, height));
    assert.deepEqual(state, snapshot);
  }
});

test('CPU output supports the maximum edge and rejects invalid sizes', () => {
  const state = { ...defaults, enabled: { gradient: false, warp: false, blur: false, texture: false } };
  assert.equal(renderCPUPixels(state, 1, 4096).length, 4096 * 4);
  for (const [width, height] of [[0, 16], [16, -1], [4097, 1], [1.5, 16], [16, NaN]]) {
    assert.throws(() => renderCPUPixels(state, width, height));
  }
});
