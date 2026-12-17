'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ACHIEVEMENTS, ACHIEVEMENT_BY_CODE, MEDALS_TOTAL, TIERS, achievementProgress } = require('../lib/achievements');

const byCode = (list) => Object.fromEntries(list.map((p) => [p.code, p]));

test('every badge has a unique code, an icon and three rising goals', () => {
  const codes = ACHIEVEMENTS.map((a) => a.code);
  assert.equal(new Set(codes).size, codes.length);
  for (const a of ACHIEVEMENTS) {
    assert.equal(typeof a.icon, 'string');
    assert.equal(typeof a.stat, 'string');
    assert.equal(a.goals.length, TIERS.length);
    assert.ok(a.goals[0] >= 1 && a.goals[0] < a.goals[1] && a.goals[1] < a.goals[2], a.code);
    assert.equal(ACHIEVEMENT_BY_CODE[a.code], a);
  }
  assert.equal(MEDALS_TOTAL, ACHIEVEMENTS.length * 3);
});

test('empty or missing stats win no medals', () => {
  for (const stats of [{}, undefined]) {
    for (const p of achievementProgress(stats)) {
      assert.equal(p.earned, 0);
      assert.equal(p.tier, null);
      assert.equal(p.goal, ACHIEVEMENT_BY_CODE[p.code].goals[0]);
    }
  }
});

test('each goal reached adds the next metal', () => {
  const at = (habitsCount) => byCode(achievementProgress({ habitsCount })).habits;
  assert.deepEqual(at(0), { code: 'habits', icon: 'leaf-outline', value: 0, earned: 0, tier: null, goal: 1 });
  assert.equal(at(1).tier, 'bronze');
  assert.equal(at(1).goal, 5);
  assert.equal(at(5).tier, 'silver');
  assert.equal(at(5).goal, 10);
  assert.equal(at(10).tier, 'gold');
  assert.equal(at(10).earned, 3);
  assert.equal(at(250).goal, 10, 'after gold the goal stays the gold one');
});

test('check hours count early and late checks, bad hours are ignored', () => {
  const p = byCode(achievementProgress({ doneAtHours: [5, 6, 12, 23, -1, 24, 'x', 3.5] }));
  assert.equal(p.early_bird.value, 2);
  assert.equal(p.early_bird.tier, 'bronze');
  assert.equal(p.night_owl.value, 1);
  assert.equal(p.night_owl.tier, 'bronze');
});

test('every stat feeds its badge', () => {
  const p = byCode(achievementProgress({
    totalDone: 100, streak: 100, level: 10, challengeWins: 1, friendsCount: 5, photoCount: 50, privateBets: 1, categoriesUsed: 4,
  }));
  assert.equal(p.checks.tier, 'silver');
  assert.equal(p.chain.tier, 'gold');
  assert.equal(p.level.tier, 'silver');
  assert.equal(p.wins.tier, 'bronze');
  assert.equal(p.friends.tier, 'silver');
  assert.equal(p.photos.tier, 'gold');
  assert.equal(p.own_bets.tier, 'bronze');
  assert.equal(p.areas.tier, 'gold');
});
