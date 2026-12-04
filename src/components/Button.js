import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from './AppText';
import { colors, radius, space, TOUCH } from '../theme';

// Normal, pressed and disabled looks per variant, as in the Components mockup.
const VARIANTS = {
  primary: { bg: colors.text, fg: colors.white, pressedBg: colors.pressedDark, offBg: colors.track, offFg: colors.muted },
  soft: { bg: colors.soft, fg: colors.text, pressedBg: colors.pressedSoft, offBg: colors.disabledSoft, offFg: colors.disabledText },
  pill: { bg: colors.pill, fg: colors.text, pressedBg: colors.pressedSoft, offBg: colors.disabledSoft, offFg: colors.disabledText },
  dashed: { bg: 'transparent', fg: colors.text, pressedBg: colors.soft, offBg: 'transparent', offFg: colors.disabledText },
  danger: { bg: colors.rose, fg: colors.redText, pressedBg: colors.pressedRose, offBg: colors.disabledRose, offFg: colors.disabledRoseText },
  white: { bg: colors.white, fg: colors.text, pressedBg: colors.soft, offBg: colors.white, offFg: colors.disabledText },
};

/**
 * @param {{label: string, onPress: () => void, variant?: keyof VARIANTS, icon?: string,
 *   isLoading?: boolean, isDisabled?: boolean, accessibilityHint?: string}} props
 */
export function Button({ label, onPress, variant = 'primary', icon, isLoading = false, isDisabled = false, accessibilityHint, style }) {
  const look = VARIANTS[variant] ?? VARIANTS.primary;
  const disabled = isDisabled || isLoading;
  // A busy button keeps its colors; only a truly unavailable one turns grey.
  const isOff = isDisabled && !isLoading;
  const fg = isOff ? look.offFg : look.fg;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled, busy: isLoading }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        icon ? styles.withIcon : null,
        { backgroundColor: isOff ? look.offBg : pressed ? look.pressedBg : look.bg },
        variant === 'dashed' && styles.dashed,
        pressed && !disabled && styles.pressed,
        style,
      ]}
    >
      {isLoading ? (
        <ActivityIndicator color={look.fg} />
      ) : (
        <View style={styles.row}>
          {icon ? <Ionicons name={icon} size={20} color={fg} /> : null}
          <AppText variant="bodyStrong" color={fg}>
            {label}
          </AppText>
        </View>
      )}
    </Pressable>
  );
}

/** Round icon-only button; `label` is read by screen readers. */
export function IconButton({ icon, label, onPress, variant = 'soft', size = TOUCH, iconSize = 22, style }) {
  const look = VARIANTS[variant] ?? VARIANTS.soft;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [
        styles.icon,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: pressed ? look.pressedBg : look.bg },
        pressed && styles.pressed,
        style,
      ]}
    >
      <Ionicons name={icon} size={iconSize} color={look.fg} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 52,
    borderRadius: radius.md,
    paddingHorizontal: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  withIcon: { paddingLeft: space.lg, paddingRight: space.xl },
  dashed: { borderWidth: 1.5, borderColor: colors.dashed, borderStyle: 'dashed', borderRadius: radius.lg, minHeight: 56 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  pressed: { transform: [{ scale: 0.96 }] },
  icon: { alignItems: 'center', justifyContent: 'center' },
});
