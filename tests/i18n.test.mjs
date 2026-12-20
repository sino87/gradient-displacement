import assert from 'node:assert/strict';
import test from 'node:test';
import { getLanguage, getPreferredLanguage, messages, setLanguage, t } from '../i18n.js';
import { controls, defaults, seedControls } from '../model.js';
import { renderCPUPixels } from '../renderers/cpu-pixels.js';
import { RenderError } from '../renderers/errors.js';

test('browser preferences select the first supported language or default to English', () => {
  const cases = [
    [['ja-JP', 'en-US'], 'ja'],
    [['en-GB', 'ja'], 'en'],
    [['fr-FR', 'ja'], 'ja'],
    [['fr-FR', 'en-US', 'ja-JP'], 'en'],
    [['JA-jp'], 'ja'],
    [['ja'], 'ja'],
    [['de-DE', 'fr'], 'en'],
    [[], 'en'],
  ];
  for (const [languages, expected] of cases) {
    assert.equal(getPreferredLanguage(languages), expected, languages.join(', '));
  }
});

test('manual language selection switches translations and rejects unsupported languages', () => {
  assert.equal(getLanguage(), 'en');
  assert.equal(t('exportPng'), 'Export PNG');
  setLanguage('ja');
  assert.equal(t('exportPng'), 'PNG書き出し');
  assert.throws(() => setLanguage('fr'), RangeError);
  assert.equal(getLanguage(), 'ja');
  setLanguage('en');
});

test('both languages provide matching translations and interpolation parameters', () => {
  assert.deepEqual(Object.keys(messages.en).sort(), Object.keys(messages.ja).sort());
  const parameters = value => [...value.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();
  for (const key of Object.keys(messages.en)) {
    assert.ok(messages.en[key].trim(), key);
    assert.ok(messages.ja[key].trim(), key);
    assert.deepEqual(parameters(messages.en[key]), parameters(messages.ja[key]), key);
  }
  assert.equal(t('exported', { width: 2048, height: 1152 }), 'Exported a 2048 × 1152 px PNG.');
  setLanguage('ja');
  assert.equal(t('exported', { width: 2048, height: 1152 }), '2048 × 1152 px のPNGを書き出しました');
  setLanguage('en');
});

test('every control has a label in each language', () => {
  for (const language of ['en', 'ja']) {
    setLanguage(language);
    for (const [key] of Object.values(controls).flat()) assert.ok(t(key).trim(), `${language}: ${key}`);
    for (const key of Object.values(seedControls)) assert.ok(t('randomSeed', { name: t(key) }).includes(t(key)));
  }
  setLanguage('en');
});

test('rendering errors retain their parameters across worker messages', () => {
  let source;
  try { renderCPUPixels(defaults, 4097, 16); } catch (error) { source = error; }
  assert.ok(source instanceof RenderError);
  const message = structuredClone({ key: source.message, params: source.params });
  const error = new RenderError(message.key, message.params);
  assert.equal(t(error.message, error.params), 'Output dimensions must be between 1 and 4096px.');
  setLanguage('ja');
  assert.equal(t(error.message, error.params), '出力サイズは1〜4096pxで指定してください。');
  setLanguage('en');
});
