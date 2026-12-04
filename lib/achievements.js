'use strict';

/**
 * Badges. Each rule reads the stats object passed to diffNewAchievements.
 * Titles are translated in lib/i18n (achievements.<code>.title); `title` here is the English fallback.
 */

const ACHIEVEMENTS = Object.freeze([
  { code: 'first_habit', icon: 'leaf-outline', title: 'First habit', test: (s) => s.habitsCount >= 1 },
  { code: 'five_habits', icon: 'layers-outline', title: 'Five habits', test: (s) => s.habitsCount >= 5 },
  { code: 'first_done', icon: 'checkmark-circle-outline', title: 'First check', test: (s) => s.totalDone >= 1 },
  { code: 'done_50', icon: 'ribbon-outline', title: '50 checks', test: (s) => s.totalDone >= 50 },
  { code: 'done_200', icon: 'medal-outline', title: '200 checks', test: (s) => s.totalDone >= 200 },
  { code: 'streak_3', icon: 'link-outline', title: '3-day chain', test: (s) => s.streak >= 3 },
  { code: 'streak_7', icon: 'flame-outline', title: '7-day chain', test: (s) => s.streak >= 7 },
  { code: 'streak_30', icon: 'trophy-outline', title: '30-day chain', test: (s) => s.streak >= 30 },
  { code: 'level_5', icon: 'trending-up-outline', title: 'Level 5', test: (s) => s.level >= 5 },
  { code: 'level_10', icon: 'rocket-outline', title: 'Level 10', test: (s) => s.level >= 10 },
  { code: 'first_win', icon: 'star-outline', title: 'First win', test: (s) => s.challengeWins >= 1 },
  { code: 'wins_5', icon: 'diamond-outline', title: 'Five wins', test: (s) => s.challengeWins >= 5 },
  { code: 'first_friend', icon: 'people-outline', title: 'First friend', test: (s) => s.friendsCount >= 1 },
  { code: 'photo_proof', icon: 'camera-outline', title: 'Photo proof', test: (s) => Boolean(s.hasPhoto) },
  { code: 'private_room', icon: 'key-outline', title: 'Own bet', test: (s) => Boolean(s.hasPrivate) },
  { code: 'all_categories', icon: 'color-palette-outline', title: 'All four areas', test: (s) => s.categoriesUsed >= 4 },
  { code: 'early_bird', icon: 'sunny-outline', title: 'Early bird', test: (s) => s.doneAtHours.some((h) => h < 7) },
  { code: 'night_owl', icon: 'moon-outline', title: 'Night owl', test: (s) => s.doneAtHours.some((h) => h >= 23) },
].map((a) => Object.freeze(a)));

const ACHIEVEMENT_BY_CODE = Object.freeze(
  Object.fromEntries(ACHIEVEMENTS.map((a) => [a.code, a]))
);

const toCount = (v) => {
  const n = Math.floor(Number(v) || 0);
  return n > 0 ? n : 0;
};

function normalizeStats(stats = {}) {
  return {
    habitsCount: toCount(stats.habitsCount),
    totalDone: toCount(stats.totalDone),
    streak: toCount(stats.streak),
    level: toCount(stats.level),
    challengeWins: toCount(stats.challengeWins),
    friendsCount: toCount(stats.friendsCount),
    hasPhoto: Boolean(stats.hasPhoto),
    hasPrivate: Boolean(stats.hasPrivate),
    categoriesUsed: toCount(stats.categoriesUsed),
    doneAtHours: Array.isArray(stats.doneAtHours)
      ? stats.doneAtHours.filter((h) => Number.isInteger(h) && h >= 0 && h <= 23)
      : [],
  };
}

/**
 * Codes that the stats unlock and that are not unlocked yet, in list order.
 * @param {string[]} existingCodes
 * @param {object} stats
 * @returns {string[]}
 */
function diffNewAchievements(existingCodes, stats) {
  const have = new Set(Array.isArray(existingCodes) ? existingCodes : []);
  const s = normalizeStats(stats);
  return ACHIEVEMENTS.filter((a) => !have.has(a.code) && a.test(s)).map((a) => a.code);
}

module.exports = { ACHIEVEMENTS, ACHIEVEMENT_BY_CODE, diffNewAchievements };
