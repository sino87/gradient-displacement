import en from './locales/en.js';
import ja from './locales/ja.js';

export const messages = { en, ja };

let language = 'en';

export function getPreferredLanguage(languages) {
  for (const locale of languages) {
    const value = locale.split('-')[0].toLowerCase();
    if (Object.hasOwn(messages, value)) return value;
  }
  return 'en';
}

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
