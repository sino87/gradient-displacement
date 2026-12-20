import en from './locales/en.js';
import ja from './locales/ja.js';

export const messages = { en, ja };

let language = 'en';

export function getLanguage() {
  return language;
}

export function setLanguage(value) {
  if (!Object.hasOwn(messages, value)) throw new RangeError('Unsupported language: ' + value);
  language = value;
}

export function t(key, params = {}) {
  return messages[language][key].replace(/\{(\w+)\}/g, (_, name) => String(params[name]));
}
