// Design tokens of Unbroken Chain. Every color, radius, spacing and type size used by the UI lives here.
//
// Direction: a paper wall calendar where days are crossed off in a row (the dark scheme: the same
// calendar at night, under a desk lamp). The chrome stays quiet and near-neutral with a faint warm
// tint; color is kept for what means something:
//   - green: a counted day, and the links of the chain between counted days in a row;
//   - amber: the weekly bet, the one warm surface in the app;
//   - category colors: a small marker next to a habit, never a whole card.
//
// The person switches the scheme in Profile; EXPO_PUBLIC_THEME=dark only sets the default.
// `colors` and every sheet made with createStyles read the active scheme when they are used,
// so a switch needs only a re-render, not a restart.

import { StyleSheet } from 'react-native';

const LIGHT = Object.freeze({
  // Neutral ramp, faintly warm.
  bg: '#F7F7F5', // page
  surface: '#FFFFFF', // cards, sheets, tab bar
  raised: '#EFEFEB', // segmented track, neutral tiles, active tab
  selected: '#FFFFFF', // the chosen item of a segmented control
  pressed: '#E6E6E1',
  track: '#E4E4DF', // empty progress, upcoming cells
  // Hairlines and input borders.
  line: 'rgba(27,27,25,0.09)',
  border: '#D6D6D0',
  // Text roles. text2 is 6.3:1 on the page; muted is for icons and disabled states only.
  text: '#1B1B19',
  text2: '#5C5C57',
  muted: '#8A8A84',
  // Text and icons on an ink fill (primary button, done check, selected chip).
  onInk: '#FFFFFF',
  white: '#FFFFFF',
  scrim: 'rgba(20,20,18,0.45)',
  shadow: '#141412',
  // A counted day and the chain.
  green: '#1F8A4C',
  greenSoft: '#E3F1E8',
  greenText: '#22603B',
  // Semantic.
  red: '#C93C3C',
  redSoft: '#FAE6E4',
  redText: '#A32F2F',
  blueText: '#2459A8',
  // The weekly bet.
  amber: '#FCE8BF',
  amberSoft: '#FBF3E1',
  amberText: '#5E4B24',
  amberDark: '#7A4D00',
  ticketLine: 'rgba(94,75,36,0.35)',
  ticketDivider: 'rgba(94,75,36,0.18)',
  // Pressed and disabled looks of buttons.
  pressedDark: '#3A3A37',
  disabledText: '#A3A39D',
});

const DARK = Object.freeze({
  // Graphite with the same faint warmth; depth from surface steps and hairlines, not shadows.
  bg: '#141413',
  surface: '#1C1C1A',
  raised: '#262624',
  selected: '#3A3A37',
  pressed: '#30302D',
  track: '#2F2F2C',
  line: 'rgba(237,236,232,0.08)',
  border: '#3C3C38',
  // text2 is 6.6:1 on cards.
  text: '#EDECE8',
  text2: '#A3A29C',
  muted: '#7A7974',
  // The primary fill is the off-white text color, so what sits on it is dark.
  onInk: '#141413',
  white: '#FFFFFF',
  scrim: 'rgba(0,0,0,0.6)',
  shadow: '#000000',
  green: '#2F9A5B',
  greenSoft: '#1D3326',
  greenText: '#7FD1A0',
  red: '#E5534B',
  redSoft: '#3A1F1D',
  redText: '#F2A19A',
  blueText: '#8DB4F0',
  // The bet ticket turns into deep amber card stock.
  amber: '#2E2618',
  amberSoft: '#2A2419',
  amberText: '#CDB68A',
  amberDark: '#E7B95A',
  ticketLine: 'rgba(231,185,90,0.32)',
  ticketDivider: 'rgba(231,185,90,0.16)',
  pressedDark: '#D6D5D0',
  disabledText: '#6E6D68',
});

const PALETTES = Object.freeze({ light: LIGHT, dark: DARK });

export const DEFAULT_THEME = process.env.EXPO_PUBLIC_THEME === 'dark' ? 'dark' : 'light';
let active = DEFAULT_THEME;

/** @returns {'light' | 'dark'} */
export const getTheme = () => active;
export const isDarkTheme = () => active === 'dark';

/** Makes `name` the active scheme. Returns false for an unknown name. */
export function setActiveTheme(name) {
  if (!PALETTES[name]) return false;
  active = name;
  return true;
}

/**
 * A theme-dependent object or array whose entries are read live. `build` runs once per scheme
 * and must return the same keys for both.
 */
export function themed(build) {
  const built = {};
  const current = () => built[active] ?? (built[active] = build());
  const view = {};
  for (const key of Object.keys(current())) {
    Object.defineProperty(view, key, { enumerable: true, get: () => current()[key] });
  }
  return Object.freeze(view);
}

/** StyleSheet.create for styles that use colors: one sheet per scheme, picked when read. */
export const createStyles = (build) => themed(() => StyleSheet.create(build()));

export const colors = themed(() => PALETTES[active]);

const HEAT = Object.freeze({
  light: Object.freeze(['#E7E7E2', '#BCE0C8', '#6CBB8C', LIGHT.green]),
  dark: Object.freeze(['#2A2A27', '#1F4630', '#2C7448', DARK.green]),
});

/** Activity heatmap, from "nothing" to "day counted". */
export const heatColors = () => HEAT[active];

/** One marker color per habit area: a dot or a history cell, never a card background. */
export const categoryColors = themed(() =>
  active === 'dark'
    ? { health: '#E07A5C', sport: '#D9A43A', focus: '#6A98DE', sleep: '#9A86E0' }
    : { health: '#D0603F', sport: '#C08612', focus: '#3E72C2', sleep: '#7660C6' }
);

export const categoryColor = (id) => categoryColors[id] ?? categoryColors.health;

/**
 * Badge medals. The metal says how hard the badge is to earn: bronze, silver, gold.
 * Each metal is one hue in four steps: a light and a dark edge for the bevel, the face,
 * and the ink of the embossed icon. Medals are objects with their own light, so both
 * themes use the same metals.
 */
export const medalColors = Object.freeze({
  bronze: Object.freeze({ light: '#EFCBA8', face: '#D39A6A', dark: '#8C5931', ink: '#5A361C' }),
  silver: Object.freeze({ light: '#F4F5F6', face: '#CDD2D7', dark: '#8F969E', ink: '#454B53' }),
  gold: Object.freeze({ light: '#F7E4A3', face: '#E0B856', dark: '#A27A22', ink: '#5F430B' }),
});

// Nested radius: inner = outer − padding, never below 4.
export const radius = Object.freeze({ xs: 4, sm: 8, md: 12, lg: 16, xl: 20, round: 999 });

// 4px grid.
export const space = Object.freeze({ xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 });

export const fontFamilies = Object.freeze({
  400: 'Onest_400Regular',
  500: 'Onest_500Medium',
  600: 'Onest_600SemiBold',
});

// Hierarchy comes from size and color; weights stay at 400–500, 600 only for page titles.
// `numeric` variants use tabular figures (numbers that sit in columns or change in place).
export const typeScale = Object.freeze({
  // Big standalone figures keep proportional digits; tabular ones would gap a "11".
  display: { fontSize: 40, lineHeight: 44, weight: 500, letterSpacing: -0.8 },
  figure: { fontSize: 28, lineHeight: 32, weight: 500 },
  h1: { fontSize: 28, lineHeight: 34, weight: 600 },
  title: { fontSize: 22, lineHeight: 28, weight: 500 },
  h2: { fontSize: 20, lineHeight: 26, weight: 500 },
  numeral: { fontSize: 20, lineHeight: 24, weight: 500, numeric: true },
  h3: { fontSize: 17, lineHeight: 22, weight: 500 },
  bodyStrong: { fontSize: 16, lineHeight: 22, weight: 500 },
  body: { fontSize: 15, lineHeight: 22, weight: 400 },
  label: { fontSize: 14, lineHeight: 20, weight: 500 },
  meta: { fontSize: 13, lineHeight: 18, weight: 400 },
  small: { fontSize: 12, lineHeight: 16, weight: 400 },
  tab: { fontSize: 11, lineHeight: 14, weight: 500 },
});

/** Minimum touch target (iOS 44pt / Android 48dp). */
export const TOUCH = 48;

export const SCREEN_PADDING = 20;
export const TAB_BAR_HEIGHT = 64;

/** Press feedback: a small scale down, the same everywhere. */
export const PRESS_SCALE = 0.98;
