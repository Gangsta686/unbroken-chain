'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  levelFromXP,
  payoutForWin,
  prizeMultiplier,
  xpForChallengeOutcome,
  xpForCompletion,
  xpForLevel,
} = require('../lib/xp');

test('xpForCompletion depends on priority', () => {
  assert.equal(xpForCompletion({ priority: 'low' }), 10);
  assert.equal(xpForCompletion({ priority: 'medium' }), 15);
  assert.equal(xpForCompletion({ priority: 'high' }), 20);
  assert.equal(xpForCompletion({ priority: 'unknown' }), 15);
  assert.equal(xpForCompletion(), 15);
});

test('xpForCompletion adds a capped streak bonus and a perfect-day bonus', () => {
  assert.equal(xpForCompletion({ priority: 'low', streak: 3 }), 16);
  assert.equal(xpForCompletion({ priority: 'low', streak: 500 }), 30);
  assert.equal(xpForCompletion({ priority: 'low', streak: -4 }), 10);
  assert.equal(xpForCompletion({ priority: 'high', streak: 1, perfectDay: true }), 32);
});

test('xpForChallengeOutcome rewards only a win', () => {
  assert.equal(xpForChallengeOutcome('success'), 150);
  assert.equal(xpForChallengeOutcome('fail'), 0);
  assert.equal(xpForChallengeOutcome('whatever'), 0);
});

test('xpForLevel grows by 100 per level step', () => {
  assert.equal(xpForLevel(1), 0);
  assert.equal(xpForLevel(2), 100);
  assert.equal(xpForLevel(3), 300);
  assert.equal(xpForLevel(4), 600);
});

test('levelFromXP finds the level and progress', () => {
  assert.deepEqual(levelFromXP(0), { level: 1, xp: 0, currentLevelXp: 0, nextLevelXp: 100, progress: 0 });
  assert.equal(levelFromXP(99).level, 1);
  assert.equal(levelFromXP(100).level, 2);
  const mid = levelFromXP(450);
  assert.equal(mid.level, 3);
  assert.equal(mid.nextLevelXp, 600);
  assert.equal(mid.progress, 0.5);
});

test('levelFromXP treats bad input as zero', () => {
  assert.equal(levelFromXP(-50).level, 1);
  assert.equal(levelFromXP('abc').xp, 0);
});

test('prizeMultiplier gives +5% per level and stops at x2', () => {
  assert.equal(prizeMultiplier(1), 1);
  assert.equal(prizeMultiplier(5), 1.2);
  assert.equal(prizeMultiplier(21), 2);
  assert.equal(prizeMultiplier(400), 2);
  assert.equal(prizeMultiplier(0), 1);
});

test('payoutForWin rounds to whole roubles', () => {
  assert.equal(payoutForWin(500, 1), 500);
  assert.equal(payoutForWin(500, 4), 575);
  assert.equal(payoutForWin(500, 99), 1000);
});
