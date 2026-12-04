// Design tokens of the approved light pastel design ("Unbroken Chain").
// Every color, radius, spacing and type size used by the UI lives here.

export const colors = Object.freeze({
  bg: '#FFFFFF',
  text: '#1C1C1E',
  // Secondary text: 5.3:1 on white, 4.8:1 on `block`.
  text2: '#6B6B73',
  textOnPastel: '#4A4A52',
  // 3.4:1 on white: icons, borders and disabled states only, never body text.
  muted: '#8A8A93',
  line: '#ECECF0',
  block: '#F4F4F7',
  board: '#F7F7F9',
  soft: '#F1F1F4',
  pill: '#F3F3F6',
  track: '#E2E2E8',
  cellEmpty: '#E4E4EA',
  dashed: '#D5D5DC',
  white: '#FFFFFF',
  scrim: 'rgba(20,20,24,0.45)',
  shadow: '#141418',
  glass: 'rgba(255,255,255,0.7)',
  glassSoft: 'rgba(255,255,255,0.65)',
  hairline: 'rgba(28,28,30,0.12)',
  faint: 'rgba(28,28,30,0.06)',
  mint: '#DDF5E6',
  green: '#1F8A4C',
  greenText: '#2F4F3A',
  greenDark: '#1F6B3C',
  rose: '#FDE2E2',
  red: '#C93C3C',
  redText: '#A32F2F',
  amber: '#FFEBC2',
  amberText: '#5A4A2A',
  amberDark: '#7A4D00',
  blue: '#DCEBFF',
  blueText: '#2459A8',
  violet: '#E9E2FF',
  // Pressed and disabled looks of buttons (Components mockup).
  pressedDark: '#3A3A40',
  pressedSoft: '#E4E4EA',
  pressedRose: '#F9CFCF',
  disabledSoft: '#F6F6F8',
  disabledText: '#A1A1AA',
  disabledRose: '#FDF1F1',
  disabledRoseText: '#D99A9A',
});

/** Activity heatmap, from "nothing" to "day counted". */
export const heatColors = Object.freeze(['#EEEEF2', '#B7E4C7', '#5CC08A', colors.green]);

export const categoryColors = Object.freeze({
  health: Object.freeze({ pastel: '#FFE3DC', strong: '#E0603F' }),
  sport: Object.freeze({ pastel: '#FFEBC2', strong: '#D99A00' }),
  focus: Object.freeze({ pastel: '#DCEBFF', strong: '#3B7BDB' }),
  sleep: Object.freeze({ pastel: '#E9E2FF', strong: '#7B5CE0' }),
});

export const radius = Object.freeze({ sm: 12, tile: 14, md: 16, set: 18, lg: 22, card: 24, xl: 28, round: 999 });

export const space = Object.freeze({ xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 });

export const fontFamilies = Object.freeze({
  400: 'Onest_400Regular',
  500: 'Onest_500Medium',
  600: 'Onest_600SemiBold',
  700: 'Onest_700Bold',
  800: 'Onest_800ExtraBold',
});

export const typeScale = Object.freeze({
  display: { fontSize: 42, lineHeight: 48, weight: 800, letterSpacing: -0.84 },
  figure: { fontSize: 34, lineHeight: 40, weight: 800 },
  h1: { fontSize: 28, lineHeight: 34, weight: 700, letterSpacing: -0.28 },
  title: { fontSize: 26, lineHeight: 32, weight: 700, letterSpacing: -0.26 },
  headline: { fontSize: 24, lineHeight: 30, weight: 700 },
  h2: { fontSize: 21, lineHeight: 27, weight: 700 },
  numeral: { fontSize: 20, lineHeight: 24, weight: 800 },
  section: { fontSize: 19, lineHeight: 25, weight: 700 },
  h3: { fontSize: 17, lineHeight: 23, weight: 700 },
  bodyStrong: { fontSize: 16, lineHeight: 22, weight: 700 },
  body: { fontSize: 15, lineHeight: 22, weight: 400 },
  label: { fontSize: 14, lineHeight: 20, weight: 600 },
  meta: { fontSize: 13, lineHeight: 18, weight: 400 },
  small: { fontSize: 12, lineHeight: 16, weight: 500 },
  tab: { fontSize: 11, lineHeight: 14, weight: 600 },
});

/** Minimum touch target (iOS 44pt / Android 48dp). */
export const TOUCH = 48;

export const SCREEN_PADDING = 20;
export const TAB_BAR_HEIGHT = 64;
