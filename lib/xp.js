'use strict';

/**
 * Experience points and levels.
 * The same numbers live in backend/supabase/migrations/*_server_money.sql:
 * the server is the source of truth, this file only shows the user what to expect.
 */

const PRIORITY_XP = Object.freeze({ low: 10, medium: 15, high: 20 });
const STREAK_BONUS_PER_DAY = 2;
const STREAK_BONUS_CAP = 20;
const PERFECT_DAY_BONUS = 10;
const CHALLENGE_XP = Object.freeze({ success: 150, fail: 0 });
const LEVEL_STEP_XP = 100;
const PRIZE_BONUS_PER_LEVEL = 0.05;
const PRIZE_MULTIPLIER_CAP = 2;

const toWhole = (value) => {
  const n = Math.floor(Number(value) || 0);
  return n > 0 ? n : 0;
};

/**
 * @param {{priority?: 'low'|'medium'|'high', streak?: number, perfectDay?: boolean}} input
 * @returns {number}
 */
function xpForCompletion({ priority, streak, perfectDay } = {}) {
  const base = PRIORITY_XP[priority] ?? PRIORITY_XP.medium;
  const streakBonus = Math.min(toWhole(streak) * STREAK_BONUS_PER_DAY, STREAK_BONUS_CAP);
  return base + streakBonus + (perfectDay ? PERFECT_DAY_BONUS : 0);
}

/** @param {'success'|'fail'|string} outcome */
function xpForChallengeOutcome(outcome) {
  return CHALLENGE_XP[outcome] ?? 0;
}

/** Total XP needed to reach `level` (level 1 = 0 XP, level 2 = 100, level 3 = 300 ...). */
function xpForLevel(level) {
  const n = Math.max(1, Math.floor(Number(level) || 1));
  return (LEVEL_STEP_XP * (n - 1) * n) / 2;
}

/**
 * @param {number} xp
 * @returns {{level:number, xp:number, currentLevelXp:number, nextLevelXp:number, progress:number}}
 */
function levelFromXP(xp) {
  const total = toWhole(xp);
  let level = Math.max(1, Math.floor((1 + Math.sqrt(1 + (8 * total) / LEVEL_STEP_XP)) / 2));
  while (xpForLevel(level + 1) <= total) level += 1;
  while (level > 1 && xpForLevel(level) > total) level -= 1;

  const currentLevelXp = xpForLevel(level);
  const nextLevelXp = xpForLevel(level + 1);
  const progress = (total - currentLevelXp) / (nextLevelXp - currentLevelXp);
  return { level, xp: total, currentLevelXp, nextLevelXp, progress };
}

/** +5% prize per level above 1, capped at x2. */
function prizeMultiplier(level) {
  const n = Math.max(1, Math.floor(Number(level) || 1));
  const raw = 1 + PRIZE_BONUS_PER_LEVEL * (n - 1);
  return Math.round(Math.min(raw, PRIZE_MULTIPLIER_CAP) * 100) / 100;
}

/** What a win pays back for a given entry fee and level. */
function payoutForWin(entryFee, level) {
  return Math.round(toWhole(entryFee) * prizeMultiplier(level));
}

module.exports = {
  CHALLENGE_XP,
  PERFECT_DAY_BONUS,
  PRIORITY_XP,
  PRIZE_MULTIPLIER_CAP,
  levelFromXP,
  payoutForWin,
  prizeMultiplier,
  xpForChallengeOutcome,
  xpForCompletion,
  xpForLevel,
};
