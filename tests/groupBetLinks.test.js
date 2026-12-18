'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createTranslator } = require('../lib/i18n');
const links = require('../lib/groupBetLinks');

test('parseGroupLink reads the app link in its forms', () => {
  assert.deepEqual(links.parseGroupLink('bellum://group/K7M2QX'), { code: 'K7M2QX' });
  assert.deepEqual(links.parseGroupLink('bellum:///group/K7M2QX'), { code: 'K7M2QX' });
  assert.deepEqual(links.parseGroupLink('bellum://group/k7m2qx/'), { code: 'K7M2QX' });
  assert.deepEqual(links.parseGroupLink('BELLUM://GROUP/K7M2QX'), { code: 'K7M2QX' });
  assert.deepEqual(links.parseGroupLink('bellum://group/K7M2QX?utm=chat#x'), { code: 'K7M2QX' });
  // Expo Go during development.
  assert.deepEqual(links.parseGroupLink('exp://192.168.1.5:8081/--/group/R4T8PW'), { code: 'R4T8PW' });
});

test('parseGroupLink reads the invite page link', () => {
  assert.deepEqual(links.parseGroupLink('https://gangsta686.github.io/unbroken-chain/join/?c=K7M2QX'), { code: 'K7M2QX' });
  assert.deepEqual(links.parseGroupLink('https://gangsta686.github.io/unbroken-chain/join?c=k7m2-qx'), { code: 'K7M2QX' });
  assert.deepEqual(links.parseGroupLink('https://Gangsta686.GitHub.io/unbroken-chain/join/?c=K7M2QX'), { code: 'K7M2QX' });
  assert.deepEqual(links.parseGroupLink('https://gangsta686.github.io/unbroken-chain/join/'), { code: null });
  assert.equal(links.parseGroupLink('https://gangsta686.github.io/unbroken-chain/'), null);
});

test('parseGroupLink takes https links only from the invite page host and path', () => {
  for (const url of [
    'https://evil.example/unbroken-chain/join/?c=K7M2QX',
    'https://evil.example/join/?c=K7M2QX',
    'https://gangsta686.github.io.evil.example/unbroken-chain/join/?c=K7M2QX',
    'https://user@gangsta686.github.io/unbroken-chain/join/?c=K7M2QX',
    'https://gangsta686.github.io:8443/unbroken-chain/join/?c=K7M2QX',
    'https://gangsta686.github.io/other/join/?c=K7M2QX',
    'https://gangsta686.github.io/unbroken-chain/join/more?c=K7M2QX',
    'http://gangsta686.github.io/unbroken-chain/join/?c=K7M2QX',
  ]) {
    assert.equal(links.parseGroupLink(url), null, url);
  }
});

test('parseGroupLink: a group link with a wrong code, and links that are not about groups', () => {
  for (const url of ['bellum://group/K7M2Q', 'bellum://group/K7M2QXX', 'bellum://group/K7M2Q0', 'bellum://group/IIIIII',
    'bellum://group/%3Cscript%3E', 'bellum://group', 'bellum://group/K7M2Q%ZZ']) {
    assert.deepEqual(links.parseGroupLink(url), { code: null }, url);
  }
  for (const url of ['bellum://bet', 'bellum://', 'other://group/K7M2QX', 'exp://host:8081/group/K7M2QX', 'K7M2QX',
    '', null, undefined, 42, `bellum://group/${'A'.repeat(3000)}`]) {
    assert.equal(links.parseGroupLink(url), null, String(url).slice(0, 40));
  }
});

test('isInviteCode follows the server alphabet (no I, L, O, 0, 1)', () => {
  assert.equal(links.isInviteCode('K7M2QX'), true);
  assert.equal(links.isInviteCode('ABCDEF'), true);
  assert.equal(links.isInviteCode('ABCDEL'), false);
  assert.equal(links.isInviteCode('ABCDE0'), false);
  assert.equal(links.isInviteCode('abcdef'), false);
  assert.equal(links.isInviteCode(null), false);
});

test('invite links: the web page to share and the app link', () => {
  assert.equal(links.inviteUrl('k7m2qx'), 'https://gangsta686.github.io/unbroken-chain/join/?c=K7M2QX');
  assert.equal(links.appInviteUrl('K7M2QX'), 'bellum://group/K7M2QX');
  assert.deepEqual(links.parseGroupLink(links.inviteUrl('K7M2QX')), { code: 'K7M2QX' });
  assert.deepEqual(links.parseGroupLink(links.appInviteUrl('K7M2QX')), { code: 'K7M2QX' });
});

test('the share text has the link, the code and the time left', () => {
  const ru = createTranslator('ru');
  const text = ru('groupBet.shareMessage', { url: links.inviteUrl('K7M2QX'), code: 'K7M2QX', time: '2 ч 14 мин' });
  assert.equal(
    text,
    'Вступайте в мою группу в Unbroken Chain: https://gangsta686.github.io/unbroken-chain/join/?c=K7M2QX — или введите код K7M2QX во вкладке «Пари» → «Группы». Набор закроется через 2 ч 14 мин.\n' +
      'Условия: взнос 500 ₽, 7 дней по 3 подхода в день. Кто дойдёт до конца, вернёт взнос и поровну разделит взносы выбывших.'
  );
  const en = createTranslator('en');
  const enText = en('groupBet.shareMessage', { url: links.inviteUrl('K7M2QX'), code: 'K7M2QX', time: '2 h 14 min' });
  assert.match(enText, /join\/\?c=K7M2QX .*code K7M2QX .*2 h 14 min/);
  assert.match(enText, /500 ₽ entry fee, 7 days, 3 sets a day/);
});
