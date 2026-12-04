'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createTranslator, normalizeLanguage, pluralIndex } = require('../lib/i18n');
const { STRINGS } = require('../lib/strings');

test('pluralIndex follows Russian and English rules', () => {
  assert.deepEqual([1, 2, 5, 11, 12, 21, 22, 25, 111].map((n) => pluralIndex('ru', n)), [0, 1, 2, 2, 2, 0, 1, 2, 2]);
  assert.deepEqual([0, 1, 2].map((n) => pluralIndex('en', n)), [1, 0, 1]);
});

test('translator fills placeholders and plurals', () => {
  const ru = createTranslator('ru');
  assert.equal(ru('common.days', { count: 1 }), '1 день');
  assert.equal(ru('common.days', { count: 3 }), '3 дня');
  assert.equal(ru('common.days', { count: 12 }), '12 дней');
  const en = createTranslator('en-US');
  assert.equal(en('common.days', { count: 1 }), '1 day');
  assert.equal(en('today.doneOf', { done: 2, total: 4 }), '2 of 4');
});

test('unknown keys and languages fall back safely', () => {
  assert.equal(normalizeLanguage('de'), 'en');
  const t = createTranslator('ru');
  assert.equal(t('no.such.key'), 'no.such.key');
  assert.equal(t('today.greeting'), 'Привет, {name}');
  assert.deepEqual(t.list('weekdays.short').length, 7);
  assert.deepEqual(t.list('missing.list'), []);
});

function collectKeys(node, prefix = '') {
  return Object.entries(node).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return value && typeof value === 'object' && !Array.isArray(value) ? collectKeys(value, path) : [path];
  });
}

test('Russian and English dictionaries have the same keys', () => {
  assert.deepEqual(collectKeys(STRINGS.ru).sort(), collectKeys(STRINGS.en).sort());
});
