'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ACHIEVEMENTS, ACHIEVEMENT_BY_CODE, diffNewAchievements } = require('../lib/achievements');

test('every achievement has a unique code, an icon and a rule', () => {
  const codes = ACHIEVEMENTS.map((a) => a.code);
  assert.equal(new Set(codes).size, codes.length);
  for (const a of ACHIEVEMENTS) {
    assert.equal(typeof a.icon, 'string');
    assert.equal(typeof a.test, 'function');
    assert.equal(ACHIEVEMENT_BY_CODE[a.code], a);
  }
});

test('empty stats unlock nothing', () => {
  assert.deepEqual(diffNewAchievements([], {}), []);
  assert.deepEqual(diffNewAchievements(undefined, undefined), []);
});

test('stats unlock badges in list order', () => {
  const codes = diffNewAchievements([], { habitsCount: 1, totalDone: 1, streak: 7, doneAtHours: [6, 23] });
  assert.deepEqual(codes, ['first_habit', 'first_done', 'streak_3', 'streak_7', 'early_bird', 'night_owl']);
});

test('already unlocked badges are not returned again', () => {
  const codes = diffNewAchievements(['first_habit', 'streak_3'], { habitsCount: 2, streak: 3 });
  assert.deepEqual(codes, []);
});

test('bad hour values are ignored', () => {
  assert.deepEqual(diffNewAchievements([], { doneAtHours: [-1, 24, 'x', 3.5] }), []);
});

test('level, wins, friends and flags unlock their badges', () => {
  const codes = diffNewAchievements([], {
    level: 10, challengeWins: 5, friendsCount: 1, hasPhoto: true, hasPrivate: true, categoriesUsed: 4,
  });
  assert.deepEqual(codes, [
    'level_5', 'level_10', 'first_win', 'wins_5', 'first_friend', 'photo_proof', 'private_room', 'all_categories',
  ]);
});
