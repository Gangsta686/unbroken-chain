'use strict';

/**
 * Badges. Each badge follows one stat and has three medals: bronze, silver and gold,
 * earned when the stat reaches goals[0], goals[1] and goals[2].
 * Titles are translated in lib/strings (achievements.<code>.title); `title` here is the English fallback.
 */

const TIERS = Object.freeze(['bronze', 'silver', 'gold']);

const ACHIEVEMENTS = Object.freeze([
  { code: 'habits', icon: 'leaf-outline', title: 'Habits', stat: 'habitsCount', goals: [1, 5, 10] },
  { code: 'checks', icon: 'checkmark-circle-outline', title: 'Checks', stat: 'totalDone', goals: [10, 100, 1000] },
  { code: 'chain', icon: 'link-outline', title: 'Chain', stat: 'streak', goals: [7, 30, 100] },
  { code: 'level', icon: 'trending-up-outline', title: 'Level', stat: 'level', goals: [5, 10, 20] },
  { code: 'wins', icon: 'trophy-outline', title: 'Bet wins', stat: 'challengeWins', goals: [1, 5, 20] },
  { code: 'friends', icon: 'people-outline', title: 'Friends', stat: 'friendsCount', goals: [1, 5, 20] },
  { code: 'photos', icon: 'camera-outline', title: 'Photo proofs', stat: 'photoCount', goals: [1, 10, 50] },
  { code: 'own_bets', icon: 'key-outline', title: 'Own bets', stat: 'privateBets', goals: [1, 5, 20] },
  { code: 'areas', icon: 'color-palette-outline', title: 'Areas', stat: 'categoriesUsed', goals: [2, 3, 4] },
  { code: 'early_bird', icon: 'sunny-outline', title: 'Early bird', stat: 'earlyChecks', goals: [1, 10, 50] },
  { code: 'night_owl', icon: 'moon-outline', title: 'Night owl', stat: 'lateChecks', goals: [1, 10, 50] },
].map((a) => Object.freeze({ ...a, goals: Object.freeze(a.goals) })));

const ACHIEVEMENT_BY_CODE = Object.freeze(
  Object.fromEntries(ACHIEVEMENTS.map((a) => [a.code, a]))
);

/** Medals across all badges. */
const MEDALS_TOTAL = ACHIEVEMENTS.length * TIERS.length;

const EARLY_BEFORE_HOUR = 7;
const LATE_FROM_HOUR = 23;

const toCount = (v) => {
  const n = Math.floor(Number(v) || 0);
  return n > 0 ? n : 0;
};

function normalizeStats(stats = {}) {
  const hours = Array.isArray(stats.doneAtHours)
    ? stats.doneAtHours.filter((h) => Number.isInteger(h) && h >= 0 && h <= 23)
    : [];
  return {
    habitsCount: toCount(stats.habitsCount),
    totalDone: toCount(stats.totalDone),
    streak: toCount(stats.streak),
    level: toCount(stats.level),
    challengeWins: toCount(stats.challengeWins),
    friendsCount: toCount(stats.friendsCount),
    photoCount: toCount(stats.photoCount),
    privateBets: toCount(stats.privateBets),
    categoriesUsed: toCount(stats.categoriesUsed),
    earlyChecks: hours.filter((h) => h < EARLY_BEFORE_HOUR).length,
    lateChecks: hours.filter((h) => h >= LATE_FROM_HOUR).length,
  };
}

/**
 * Where each badge stands, in list order.
 * `earned` is how many medals of the badge are won (0–3), `tier` the best one (null when none),
 * `goal` the next goal, or the gold one once every medal is won.
 * @param {object} stats
 * @returns {{code: string, icon: string, value: number, earned: number, tier: string | null, goal: number}[]}
 */
function achievementProgress(stats) {
  const s = normalizeStats(stats);
  return ACHIEVEMENTS.map((a) => {
    const value = s[a.stat];
    const earned = a.goals.filter((g) => value >= g).length;
    return {
      code: a.code,
      icon: a.icon,
      value,
      earned,
      tier: earned > 0 ? TIERS[earned - 1] : null,
      goal: a.goals[Math.min(earned, a.goals.length - 1)],
    };
  });
}

module.exports = { ACHIEVEMENTS, ACHIEVEMENT_BY_CODE, MEDALS_TOTAL, TIERS, achievementProgress };
