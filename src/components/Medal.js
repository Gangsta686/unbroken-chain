// A badge medal: a milled rim and an embossed face in one metal, with the badge icon pressed in.

import React from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Stop } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { colors, createStyles, isDarkTheme, medalColors } from '../theme';

const VIEW = 56;
const CENTER = VIEW / 2;
const RIM = 27;
const FACE = 20.5;
const TICKS = 44;

// Short radial strokes around the rim, like the milled edge of a coin.
const TICK_LINES = Array.from({ length: TICKS }, (_, i) => {
  const angle = (i / TICKS) * Math.PI * 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x1: CENTER + cos * 23.5, y1: CENTER + sin * 23.5, x2: CENTER + cos * 26, y2: CENTER + sin * 26 };
});

/** The filled twin of an outline Ionicons name ("leaf-outline" → "leaf"). */
const filledIcon = (name) => String(name).replace(/-outline$/, '');

export function Medal({ tier = 'bronze', icon, size = VIEW }) {
  const metal = medalColors[tier] ?? medalColors.bronze;
  const rimId = `medal-rim-${tier}`;
  const faceId = `medal-face-${tier}`;
  return (
    <View style={[styles.medal, { width: size, height: size, borderRadius: size / 2, backgroundColor: metal.face }, !isDarkTheme() && styles.lift]}>
      <Svg width={size} height={size} viewBox={`0 0 ${VIEW} ${VIEW}`} style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={rimId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={metal.light} />
            <Stop offset="0.5" stopColor={metal.face} />
            <Stop offset="1" stopColor={metal.dark} />
          </LinearGradient>
          <LinearGradient id={faceId} x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor={metal.face} />
            <Stop offset="1" stopColor={metal.light} />
          </LinearGradient>
        </Defs>
        <Circle cx={CENTER} cy={CENTER} r={RIM} fill={`url(#${rimId})`} />
        {TICK_LINES.map((l, i) => (
          <Line key={i} {...l} stroke={metal.dark} strokeOpacity={0.35} strokeWidth={1} />
        ))}
        <Circle cx={CENTER} cy={CENTER} r={FACE + 1.5} fill={metal.dark} fillOpacity={0.45} />
        <Circle cx={CENTER} cy={CENTER} r={FACE} fill={`url(#${faceId})`} />
        <Circle cx={CENTER} cy={CENTER} r={FACE - 0.5} fill="none" stroke={metal.light} strokeOpacity={0.7} strokeWidth={1} />
      </Svg>
      <Ionicons name={filledIcon(icon)} size={Math.round(size * 0.39)} color={metal.ink} />
    </View>
  );
}

/** The empty place of a badge not earned yet. */
export function MedalSlot({ icon, size = VIEW }) {
  return (
    <View style={[styles.slot, { width: size, height: size, borderRadius: size / 2 }]}>
      <Ionicons name={icon} size={Math.round(size * 0.36)} color={colors.muted} />
    </View>
  );
}

const styles = createStyles(() => ({
  medal: { alignItems: 'center', justifyContent: 'center' },
  lift: {
    shadowColor: colors.shadow,
    shadowOpacity: 0.14,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  slot: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.border,
  },
}));
