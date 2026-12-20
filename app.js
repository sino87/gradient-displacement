import { clamp, controls, defaults, MAX_COLORS, MAX_SEED, MIN_COLORS, randomColor, randomSeed, randomizeState, seedControls } from './model.js';
import { builtins, loadCustomPresets, MAX_CUSTOM_PRESETS, saveCustomPresets } from './presets.js';
import { createRenderController } from './renderers/controller.js';
import { RenderError } from './renderers/errors.js';
import { getLanguage, getPreferredLanguage, setLanguage, t } from './i18n.js';

setLanguage(getPreferredLanguage(navigator.languages));
try {
  const savedLanguage = localStorage.getItem('chromatic-flow-language');
  if (savedLanguage) setLanguage(savedLanguage);
} catch {}

const $ = selector => document.querySelector(selector);
const canvas = $('#canvas');
const artwork = $('#artwork');
const stage = $('#stage');
const presetDialog = $('#preset-dialog');
const presetTrigger = $('#open-presets');
const lockableParameters = [...Object.values(seedControls), ...Object.values(controls).flat().map(([key]) => key)];
const lockedParameters = new Set();
const iconPaths = {
  add: 'M12 4v16M4 12h16',
  close: 'M5 5l14 14M19 5 5 19',
  refresh: 'M20 3v5h-5M19.1 7A8 8 0 1 0 20 14',
  download: 'M12 3v12m-5-5 5 5 5-5M5 17v4h14v-4',
};

try {
  const saved = JSON.parse(localStorage.getItem('chromatic-flow-random-locks') ?? '[]');
  if (Array.isArray(saved)) {
    for (const key of saved.flatMap(key => key === 'seed' ? Object.values(seedControls) : [key])) {
      if (lockableParameters.includes(key)) lockedParameters.add(key);
    }
  }
} catch {}

for (const type of ['gesturestart', 'gesturechange']) {
  document.addEventListener(type, event => event.preventDefault(), { capture: true, passive: false });
}

document.addEventListener('pointerdown', () => document.documentElement.classList.add('pointer-input'), { capture: true });
document.addEventListener('keydown', () => document.documentElement.classList.remove('pointer-input'), { capture: true });

let state = structuredClone(defaults);
let customPresets = loadCustomPresets();
let activePreset = 'Soft Haze';
let showPoints = false;
let rendering;
let lastArtworkFit;
let toastTimer;
let toastMessage;
let currentError;

function icon(name) {
  return `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="${iconPaths[name]}"></path></svg>`;
}

function applyLanguage() {
  document.documentElement.lang = getLanguage();
  $('#language').value = getLanguage();
  for (const element of document.querySelectorAll('[data-i18n]')) {
    element.textContent = t(element.dataset.i18n);
  }
  for (const attribute of ['title', 'aria-label', 'content']) {
    const marker = `data-i18n-${attribute}`;
    for (const element of document.querySelectorAll(`[${marker}]`)) {
      element.setAttribute(attribute, t(element.getAttribute(marker)));
    }
  }
  syncPalette(); syncHandles(); syncPresets();
  syncRandomizationControls();
  if (toastMessage) {
    for (const element of document.querySelectorAll('[role="status"]')) element.textContent = t(toastMessage.key, toastMessage.params);
  }
  if (currentError) $('#error').textContent = errorMessage(currentError);
}

function notify(key, params = {}) {
  toastMessage = { key, params };
  for (const element of document.querySelectorAll('[role="status"]')) element.hidden = true;
  const el = presetDialog.open ? $('#preset-status') : $('#toast'); el.textContent = t(key, params); el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 2800);
}

function errorMessage(error) {
  return error instanceof RenderError ? t(error.message, error.params) : t('renderFailed');
}

function showError(error) {
  currentError = error;
  $('#error').textContent = errorMessage(error);
  $('#error').hidden = false;
  console.error(error);
}

function updateExportStatus({ ready, exporting }) {
  $('#export').disabled = !ready || exporting;
  const label = $('#export-label');
  label.dataset.i18n = exporting ? 'exporting' : 'exportPng';
  label.textContent = t(label.dataset.i18n);
}

function sizeFor(max) {
  const aspect = Number($('#aspect').value);
  return aspect >= 1 ? [max, Math.round(max / aspect)] : [Math.round(max * aspect), max];
}

function fitArtwork() {
  const aspect = Number($('#aspect').value);
  const pad = stage.clientWidth < 420 || stage.clientHeight < 160 ? 10 : 26;
  const availableW = Math.max(1, stage.clientWidth - pad * 2), availableH = Math.max(1, stage.clientHeight - pad * 2);
  const w = Math.min(availableW, availableH * aspect), width = Math.floor(w), height = Math.floor(w / aspect);
  const fit = `${width}:${height}:${aspect}:${Math.min(devicePixelRatio || 1, 1.7)}`;
  if (fit === lastArtworkFit) return;
  lastArtworkFit = fit;
  artwork.style.width = `${width}px`; artwork.style.height = `${height}px`;
  rendering.requestPreview();
}

function edited() {
  if (activePreset !== null) {
    activePreset = null;
    syncPresets();
  }
  rendering.requestPreview();
}

function formatValue(value, format) {
  if (format === 'percent') return `${Math.round(value * 100)}%`;
  if (format === 'angle') return `${Math.round(value)}°`;
  if (format === 'integer') return `${Math.round(value)}`;
  return value.toFixed(1);
}

function bindRangePointerInput(input) {
  let drag;

  function updateValue(clientX) {
    const rect = input.getBoundingClientRect();
    const thumb = parseFloat(getComputedStyle(input).getPropertyValue('--range-thumb-size'));
    const ratio = clamp((clientX - drag.offsetX - rect.left - thumb / 2) / (rect.width - thumb), 0, 1);
    const previous = input.value;
    input.value = Number(input.min) + ratio * (Number(input.max) - Number(input.min));
    if (input.value !== previous) input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function finish(event) {
    if (drag?.pointerId !== event.pointerId) return;
    const initialValue = drag.initialValue;
    drag = null;
    if (input.hasPointerCapture(event.pointerId)) input.releasePointerCapture(event.pointerId);
    if (input.value !== initialValue) input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  input.addEventListener('pointerdown', event => {
    if (input.disabled || drag || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    input.focus({ preventScroll: true });
    const rect = input.getBoundingClientRect();
    const thumb = parseFloat(getComputedStyle(input).getPropertyValue('--range-thumb-size'));
    const ratio = (Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min));
    const center = rect.left + thumb / 2 + ratio * (rect.width - thumb);
    const onThumb = Math.abs(event.clientX - center) <= thumb / 2
      && Math.abs(event.clientY - rect.top - rect.height / 2) <= thumb / 2;
    drag = {
      pointerId: event.pointerId,
      initialValue: input.value,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: onThumb ? event.clientX - center : 0,
      moving: event.pointerType === 'mouse',
    };
    input.setPointerCapture(event.pointerId);
    if (drag.moving) updateValue(event.clientX);
  });

  input.addEventListener('pointermove', event => {
    if (drag?.pointerId !== event.pointerId) return;
    if (input.disabled) { finish(event); return; }
    if (!drag.moving) {
      const dx = Math.abs(event.clientX - drag.startX), dy = Math.abs(event.clientY - drag.startY);
      if (Math.max(dx, dy) < 6) return;
      if (dy > dx) { finish(event); return; }
      drag.moving = true;
    }
    event.preventDefault();
    updateValue(event.clientX);
  });
  input.addEventListener('pointerup', event => {
    if (drag?.pointerId !== event.pointerId) return;
    if (!input.disabled && !drag.moving) updateValue(drag.startX);
    finish(event);
  });
  input.addEventListener('pointercancel', finish);
  input.addEventListener('lostpointercapture', finish);
}

function createParameterLock(key) {
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'parameter-lock'; button.dataset.lock = key;
  button.innerHTML = '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path data-lock-shackle></path><rect x="5" y="10" width="14" height="11" rx="2"></rect><path d="M12 14v3"></path></svg>';
  button.addEventListener('click', () => {
    if (lockedParameters.has(key)) lockedParameters.delete(key);
    else lockedParameters.add(key);
    saveParameterLocks();
  });
  return button;
}

function saveParameterLocks() {
  try { localStorage.setItem('chromatic-flow-random-locks', JSON.stringify([...lockedParameters])); } catch {}
  syncRandomizationControls();
}

function syncRandomizationControls() {
  for (const button of document.querySelectorAll('[data-lock]')) {
    const key = button.dataset.lock, locked = lockedParameters.has(key);
    const label = t('lockParameter', { name: t(key) });
    button.setAttribute('aria-pressed', String(locked));
    button.setAttribute('aria-label', label); button.title = t(locked ? 'unlockParameter' : 'lockParameter', { name: t(key) });
    button.querySelector('[data-lock-shackle]').setAttribute('d', locked ? 'M8 10V7a4 4 0 0 1 8 0v3' : 'M8 10V6a4 4 0 0 1 8 0');
  }
  for (const [group, key] of Object.entries(seedControls)) {
    const button = document.querySelector(`[data-random-seed="${key}"]`);
    const label = t('randomSeed', { name: t(key) });
    button.disabled = !state.enabled[group] || lockedParameters.has(key);
    button.title = label; button.setAttribute('aria-label', label);
  }
  $('#clear-random-locks').disabled = lockedParameters.size === 0;
  $('#randomize-parameters').disabled = !Object.entries(controls).some(([group, entries]) => state.enabled[group] && entries.some(([key]) => !lockedParameters.has(key)));
}

function createSeedControl(key) {
  const row = document.createElement('div'); row.className = 'control seed';
  row.innerHTML = `<label for="${key}" data-i18n="seed">Seed</label><div class="seed-editor"><div class="seed-field"><input id="${key}" type="number" inputmode="numeric" min="0" max="${MAX_SEED}" step="1" aria-label="${t(key)}" data-i18n-aria-label="${key}"></div><button type="button" class="icon-button" data-random-seed="${key}">${icon('refresh')}</button></div>`;
  const input = row.querySelector('input');
  function applySeed(value) {
    const normalized = clamp(Math.floor(Number(value) || 0), 0, MAX_SEED);
    input.value = normalized;
    if (state[key] === normalized) return;
    state[key] = normalized; edited();
  }
  input.addEventListener('change', () => applySeed(input.value));
  row.querySelector('[data-random-seed]').addEventListener('click', () => applySeed(randomSeed()));
  row.append(createParameterLock(key));
  return row;
}

function buildControls() {
  for (const [group, entries] of Object.entries(controls)) {
    const container = document.querySelector(`[data-controls="${group}"]`);
    for (const [key, min, max, step, format] of entries) {
      const row = document.createElement('div'); row.className = 'control';
      const title = document.createElement('label'); title.htmlFor = key; title.dataset.i18n = key; title.textContent = t(key);
      const output = document.createElement('output'); output.id = `${key}-value`; output.htmlFor = key;
      const input = document.createElement('input'); input.id = key; input.type = 'range'; input.min = min; input.max = max; input.step = step;
      input.addEventListener('input', () => { state[key] = Number(input.value); updateControl(key, min, max, format); edited(); });
      bindRangePointerInput(input);
      row.append(title, output, input, createParameterLock(key)); container.append(row);
    }
    if (seedControls[group]) container.append(createSeedControl(seedControls[group]));
    document.querySelector(`[data-toggle="${group}"]`).addEventListener('click', () => {
      state.enabled[group] = !state.enabled[group]; syncControls(); edited();
    });
  }
}

function updateControl(key, min, max, format) {
  const input = $(`#${key}`); input.value = state[key]; input.style.setProperty('--fill', `${(state[key] - min) / (max - min) * 100}%`);
  $(`#${key}-value`).textContent = formatValue(state[key], format);
}

function syncControls() {
  for (const [group, entries] of Object.entries(controls)) {
    const on = state.enabled[group];
    document.querySelector(`[data-toggle="${group}"]`).setAttribute('aria-pressed', String(on));
    document.querySelector(`[data-controls="${group}"]`).classList.toggle('disabled', !on);
    for (const [key, min, max, , format] of entries) { updateControl(key, min, max, format); $(`#${key}`).disabled = !on; }
    if (seedControls[group]) {
      const input = $(`#${seedControls[group]}`); input.value = state[seedControls[group]]; input.disabled = !on;
    }
  }
  syncRandomizationControls();
}

function createColorRow(i) {
  const row = document.createElement('div'); row.className = 'color-row';
  const idx = document.createElement('span'); idx.className = 'color-index'; idx.textContent = i + 1;
  const picker = document.createElement('input'); picker.type = 'color';
  const hex = document.createElement('input'); hex.className = 'hex'; hex.maxLength = 7; hex.spellcheck = false;
  function applyColor(value) {
    const normalized = value.toUpperCase();
    picker.value = normalized; hex.value = normalized;
    if (state.colors[i].hex.toUpperCase() === normalized) return;
    state.colors[i].hex = normalized;
    syncHandle(i); edited();
  }
  picker.addEventListener('input', () => applyColor(picker.value));
  hex.addEventListener('change', () => {
    const value = hex.value.trim(), normalized = value.startsWith('#') ? value : `#${value}`;
    if (/^#[\da-f]{6}$/i.test(normalized)) applyColor(normalized);
    else { hex.value = state.colors[i].hex; notify('invalidHex'); }
  });
  const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'remove-color'; remove.innerHTML = icon('close');
  remove.addEventListener('click', () => { state.colors.splice(i, 1); syncPalette(); syncHandles(); edited(); });
  row.append(idx, picker, hex, remove);
  return row;
}

function syncPalette() {
  const list = $('#palette');
  if (list.children.length !== state.colors.length) list.replaceChildren(...state.colors.map((_, i) => createColorRow(i)));
  state.colors.forEach((color, i) => {
    const row = list.children[i], picker = row.querySelector('input[type=color]'), hex = row.querySelector('.hex'), remove = row.querySelector('button');
    picker.value = color.hex; picker.setAttribute('aria-label', t('colorLabel', { number: i + 1 }));
    hex.value = color.hex.toUpperCase(); hex.setAttribute('aria-label', t('colorHex', { number: i + 1 }));
    const label = t('removeColorLabel', { number: i + 1 });
    remove.title = label; remove.setAttribute('aria-label', label);
    remove.disabled = state.colors.length <= MIN_COLORS;
  });
  $('#add-color').disabled = state.colors.length >= MAX_COLORS;
}

function syncHandle(i) {
  const color = state.colors[i], handle = $(`#handle-${i}`);
  handle.style.background = color.hex;
  handle.style.left = `${color.x * 100}%`; handle.style.top = `${color.y * 100}%`;
  handle.setAttribute('aria-label', t('colorPosition', { number: i + 1 }));
}

function moveHandle(i, x, y) {
  const color = state.colors[i];
  x = clamp(x, .01, .99); y = clamp(y, .01, .99);
  if (color.x === x && color.y === y) return;
  color.x = x; color.y = y;
  syncHandle(i); edited();
}

function createHandle(i) {
  const handle = document.createElement('button'); handle.type = 'button'; handle.className = 'handle'; handle.id = `handle-${i}`; handle.textContent = i + 1;
  handle.addEventListener('pointerdown', event => { event.preventDefault(); handle.setPointerCapture(event.pointerId); });
  handle.addEventListener('pointermove', event => {
    if (!handle.hasPointerCapture(event.pointerId)) return;
    const rect = artwork.getBoundingClientRect();
    moveHandle(i, (event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
  });
  handle.addEventListener('keydown', event => {
    const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (!moves[event.key]) return;
    event.preventDefault();
    const color = state.colors[i], [dx, dy] = moves[event.key], step = event.shiftKey ? .05 : .01;
    moveHandle(i, color.x + dx * step, color.y + dy * step);
  });
  return handle;
}

function syncHandles() {
  const list = $('#handles'); list.hidden = !showPoints;
  if (list.children.length !== state.colors.length) list.replaceChildren(...state.colors.map((_, i) => createHandle(i)));
  state.colors.forEach((_, i) => syncHandle(i));
}

function presetBackground(p) {
  return p.state.colors.slice().reverse().map(c => `radial-gradient(ellipse at ${Math.round(c.x * 100)}% ${Math.round(c.y * 100)}%, ${c.hex} 0%, ${c.hex}00 65%)`).join(',') + `, ${p.state.colors[0].hex}`;
}

function updateCustomPresets(presets) {
  customPresets = presets;
  try {
    saveCustomPresets(customPresets);
  } catch {
    notify('saveFailed');
  }
  buildPresets();
}

function positionPresetDialog() {
  const rect = presetTrigger.getBoundingClientRect();
  const width = presetDialog.getBoundingClientRect().width;
  presetDialog.style.setProperty('--preset-left', `${clamp(rect.right - width, 12, Math.max(12, innerWidth - width - 12))}px`);
  presetDialog.style.setProperty('--preset-top', `${rect.bottom + 8}px`);
}

presetTrigger.addEventListener('click', () => {
  presetDialog.showModal();
  positionPresetDialog();
  presetTrigger.setAttribute('aria-expanded', 'true');
});
$('#close-presets').addEventListener('click', () => presetDialog.close());
presetDialog.addEventListener('close', () => {
  presetTrigger.setAttribute('aria-expanded', 'false');
  $('#preset-status').hidden = true;
  presetTrigger.focus({ preventScroll: true });
});
presetDialog.addEventListener('click', event => {
  if (event.target !== presetDialog) return;
  const rect = presetDialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) presetDialog.close();
});
window.addEventListener('resize', () => { if (presetDialog.open) positionPresetDialog(); });

function buildPresets() {
  const list = $('#preset-list'); list.replaceChildren();
  [...builtins, ...customPresets].forEach(preset => {
    const card = document.createElement('div'); card.className = 'preset-card';
    const button = document.createElement('button'); button.className = 'preset';
    button.dataset.preset = preset.name;
    const image = document.createElement('span'); image.className = 'preset-image';
    image.style.background = presetBackground(preset);
    const label = document.createElement('span'); label.className = 'preset-name'; label.textContent = preset.name;
    button.append(image, label);
    button.addEventListener('click', () => {
      state = structuredClone(preset.state); activePreset = preset.name; refresh();
      presetDialog.close();
    });
    card.append(button);
    if (customPresets.includes(preset)) {
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'preset-remove'; remove.innerHTML = icon('close');
      remove.addEventListener('click', () => {
        if (activePreset === preset.name) activePreset = null;
        updateCustomPresets(customPresets.filter(item => item !== preset));
        $('#save-preset').focus();
      });
      card.append(remove);
    }
    list.append(card);
  });
  syncPresets();
}

function syncPresets() {
  for (const button of document.querySelectorAll('.preset')) {
    button.setAttribute('aria-pressed', String(button.dataset.preset === activePreset));
    const remove = button.parentElement.querySelector('.preset-remove');
    if (remove) {
      const label = t('deletePresetLabel', { name: button.dataset.preset });
      remove.title = label; remove.setAttribute('aria-label', label);
    }
  }
}

function refresh() { syncControls(); syncPalette(); syncHandles(); syncPresets(); rendering.requestPreview(); }

for (const button of document.querySelectorAll('[data-randomize]')) {
  button.addEventListener('click', () => {
    const scope = button.dataset.randomize;
    state = randomizeState(state, scope, lockedParameters);
    if (scope === 'all' || scope === 'parameters') syncControls();
    if (scope === 'all' || scope === 'colors') syncPalette();
    if (scope !== 'parameters') syncHandles();
    edited();
  });
}

$('#clear-random-locks').addEventListener('click', () => { lockedParameters.clear(); saveParameterLocks(); });

$('#reset').addEventListener('click', () => { state = structuredClone(defaults); activePreset = 'Soft Haze'; refresh(); });
$('#add-color').addEventListener('click', () => {
  if (state.colors.length >= MAX_COLORS) return;
  state.colors.push({ hex: randomColor(Math.random() * 360, .55, .68), x: .2 + Math.random() * .6, y: .2 + Math.random() * .6 });
  syncPalette(); syncHandles(); edited();
});
$('#points').addEventListener('click', () => { showPoints = !showPoints; $('#points').setAttribute('aria-pressed', String(showPoints)); $('#handles').hidden = !showPoints; });
$('#aspect').addEventListener('change', fitArtwork);
$('#save-preset').addEventListener('click', () => {
  if (customPresets.length >= MAX_CUSTOM_PRESETS) {
    notify('presetLimit', { limit: MAX_CUSTOM_PRESETS });
    return;
  }
  const names = new Set([...builtins, ...customPresets].map(preset => preset.name));
  let number = 1;
  while (names.has(`My Gradient ${number}`)) number++;
  const name = prompt(t('presetName'), `My Gradient ${number}`)?.trim().slice(0, 32);
  if (!name) return;
  if (names.has(name)) { notify('presetExists'); return; }
  activePreset = name;
  updateCustomPresets([...customPresets, { name, state: structuredClone(state) }]);
});

$('#export').addEventListener('click', async () => {
  const { warpSeed, noiseSeed } = state;
  const [w, h] = sizeFor(Number($('#resolution').value));
  try {
    const blob = await rendering.exportPNG(state, w, h);
    if (!blob) return;
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = `gradient-displacement-w${warpSeed}-n${noiseSeed}-${w}x${h}.png`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
    notify('exported', { width: w, height: h });
  } catch (error) {
    notify(error instanceof RenderError ? error.message : 'exportFailed', error instanceof RenderError ? error.params : {});
  }
});

function initializeViewport() {
  const root = document.documentElement, preview = $('.preview'), viewport = window.visualViewport;
  let editingField;
  let queued = false;

  function updateViewport() {
    queued = false;
    root.style.setProperty('--visual-viewport-height', `${viewport.height}px`);
    root.style.setProperty('--visual-viewport-offset-top', `${Math.max(0, viewport.offsetTop)}px`);
    const previewBounds = preview.getBoundingClientRect();
    root.style.setProperty('--preview-height', `${previewBounds.height}px`);
    if (!editingField?.isConnected || getComputedStyle(preview).position !== 'sticky') return;
    const rect = editingField.getBoundingClientRect();
    const viewportTop = Math.max(0, viewport.pageTop + root.getBoundingClientRect().top);
    const top = Math.max(viewportTop, previewBounds.bottom) + 12;
    const bottom = viewportTop + viewport.height - 12;
    if (rect.bottom > bottom + 1) window.scrollBy(0, rect.bottom - bottom);
    else if (rect.top < top - 1) window.scrollBy(0, rect.top - top);
  }

  function scheduleViewportUpdate() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(updateViewport);
  }

  document.addEventListener('focusin', event => {
    editingField = event.target.matches('.seed input,.hex') ? event.target : null;
    scheduleViewportUpdate();
  });
  document.addEventListener('pointerdown', event => {
    editingField = event.target.matches('.seed input,.hex') ? event.target : null;
    if (editingField) scheduleViewportUpdate();
  }, { capture: true });
  for (const type of ['wheel', 'touchmove']) {
    document.addEventListener(type, () => { editingField = null; }, { capture: true, passive: true });
  }
  viewport.addEventListener('resize', scheduleViewportUpdate);
  viewport.addEventListener('scroll', scheduleViewportUpdate);
  window.addEventListener('scroll', scheduleViewportUpdate, { passive: true });
  new ResizeObserver(scheduleViewportUpdate).observe(preview);
  scheduleViewportUpdate();
}

$('#language').addEventListener('change', () => {
  setLanguage($('#language').value);
  try { localStorage.setItem('chromatic-flow-language', getLanguage()); } catch {}
  applyLanguage();
});

for (const element of document.querySelectorAll('[data-icon]')) element.innerHTML = icon(element.dataset.icon);
buildControls(); syncControls(); buildPresets(); applyLanguage(); initializeViewport();
rendering = createRenderController(canvas, {
  getPreview(maxSize) {
    const max = Math.max(128, Math.min(maxSize, Math.round(
      Math.max(artwork.clientWidth, artwork.clientHeight) * Math.min(devicePixelRatio || 1, 1.7)
    )));
    const [width, height] = sizeFor(max);
    return { state, width, height };
  },
  onRendered() { currentError = null; $('#error').hidden = true; },
  onError: showError,
  onStatusChange: updateExportStatus,
});
fitArtwork();
new ResizeObserver(fitArtwork).observe(stage);
