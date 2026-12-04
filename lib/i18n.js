'use strict';

/**
 * Tiny translator.
 *   t('today.doneOf', { done: 2, total: 4 })
 * Placeholders: {name}. Plurals: {count|день|дня|дней} (ru) or {count|day|days} (en).
 */

const { STRINGS } = require('./strings');

const SUPPORTED_LANGUAGES = Object.freeze(['ru', 'en']);

function normalizeLanguage(lang) {
  const code = String(lang ?? '').slice(0, 2).toLowerCase();
  return SUPPORTED_LANGUAGES.includes(code) ? code : 'en';
}

/** Index of the plural form: ru has one/few/many, en has one/other. */
function pluralIndex(lang, n) {
  const abs = Math.abs(Math.trunc(Number(n) || 0));
  if (lang !== 'ru') return abs === 1 ? 0 : 1;
  const m10 = abs % 10;
  const m100 = abs % 100;
  if (m10 === 1 && m100 !== 11) return 0;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 1;
  return 2;
}

function lookup(dict, key) {
  return key.split('.').reduce((node, part) => (node && typeof node === 'object' ? node[part] : undefined), dict);
}

function format(lang, template, params) {
  const withPlurals = template.replace(/\{(\w+)\|([^}]+)\}/g, (_, name, forms) => {
    const options = forms.split('|');
    const index = Math.min(pluralIndex(lang, params[name]), options.length - 1);
    return options[index];
  });
  return withPlurals.replace(/\{(\w+)\}/g, (match, name) =>
    params[name] === undefined || params[name] === null ? match : String(params[name])
  );
}

/**
 * @param {string} lang
 * @returns {((key: string, params?: object) => string) & {list: (key: string) => string[], language: string}}
 */
function createTranslator(lang) {
  const language = normalizeLanguage(lang);
  const primary = STRINGS[language];
  const fallback = STRINGS.en;
  const find = (key) => lookup(primary, key) ?? lookup(fallback, key);
  function t(key, params = {}) {
    const value = find(key);
    if (typeof value !== 'string') return key;
    return format(language, value, params);
  }
  /** Arrays of strings (weekday names, month names, rule lines). */
  t.list = (key) => {
    const value = find(key);
    return Array.isArray(value) ? value : [];
  };
  t.language = language;
  return t;
}

module.exports = { SUPPORTED_LANGUAGES, createTranslator, normalizeLanguage, pluralIndex };
