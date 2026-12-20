import { defaults, isValidState } from './model.js';

export const MAX_CUSTOM_PRESETS = 12;
const STORAGE_KEY = 'chromatic-flow-presets';

const makePreset = (name, colors, settings = {}) => ({ name, state: { ...structuredClone(defaults), ...settings, colors: colors.map((hex, i) => ({ ...defaults.colors[i % defaults.colors.length], hex })) } });
export const builtins = [
  { name: 'Soft Haze', state: structuredClone(defaults) },
  makePreset('Solar Wind', ['#EF733E', '#FED5A0', '#F17F9B', '#A64881', '#493C85'], { warpSeed: 8829, noiseSeed: 8829, warpAmount: .52, scale: 2.3, gloss: .34, softness: .48 }),
  makePreset('Glacier', ['#283D98', '#81E0DF', '#D2F2E6', '#5669C4', '#98CDE5'], { warpSeed: 1293, noiseSeed: 1293, warpAmount: .58, scale: 3.1, colorWarp: .34, softness: .7 }),
  makePreset('Acid Field', ['#4B1E87', '#D8F586', '#F7D9F2', '#E662A9', '#7B98F6'], { warpSeed: 3012, noiseSeed: 3012, warpAmount: .6, scale: 3.0, colorWarp: .48, softness: .48, gloss: .30, levels: 45 }),
];

export function parseCustomPresets(value) {
  if (!Array.isArray(value)) return [];
  const names = new Set(builtins.map(preset => preset.name));
  const presets = [];
  for (const preset of value) {
    if (!preset || typeof preset.name !== 'string' || !preset.name.trim()
      || preset.name.length > 32 || names.has(preset.name)) continue;
    let state = preset.state;
    if (state && Object.hasOwn(state, 'seed')) {
      const { seed, ...settings } = state;
      state = { warpSeed: seed, noiseSeed: seed, ...settings };
    }
    if (!isValidState(state)) continue;
    names.add(preset.name);
    presets.push({ name: preset.name, state: structuredClone(state) });
    if (presets.length === MAX_CUSTOM_PRESETS) break;
  }
  return presets;
}

export function loadCustomPresets() {
  try {
    return parseCustomPresets(JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'));
  } catch {
    return [];
  }
}

export function saveCustomPresets(presets) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(presets));
}
