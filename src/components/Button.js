import React from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from './AppText';
import { colors, createStyles, PRESS_SCALE, radius, space, themed, TOUCH } from '../theme';

// Normal, pressed and disabled looks per variant. `outline` variants carry a hairline.
const VARIANTS = themed(() => ({
  primary: { bg: colors.text, fg: colors.onInk, pressedBg: colors.pressedDark, offBg: colors.track, offFg: colors.muted },
  soft: { bg: colors.raised, fg: colors.text, pressedBg: colors.pressed, offBg: colors.raised, offFg: colors.disabledText },
  pill: { bg: colors.raised, fg: colors.text, pressedBg: colors.pressed, offBg: colors.raised, offFg: colors.disabledText },
  dashed: { bg: 'transparent', fg: colors.text, pressedBg: colors.raised, offBg: 'transparent', offFg: colors.disabledText },
  danger: { bg: colors.surface, fg: colors.redText, pressedBg: colors.redSoft, offBg: colors.surface, offFg: colors.disabledText, outline: true },
  white: { bg: colors.surface, fg: colors.text, pressedBg: colors.raised, offBg: colors.surface, offFg: colors.disabledText, outline: true },
}));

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
        look.outline && styles.outline,
        variant === 'dashed' && styles.dashed,
        pressed && !disabled && styles.pressed,
        style,
      ]}
    >
      {isLoading ? (
        <ActivityIndicator color={look.fg} />
      ) : (
        <View style={styles.row}>
          {icon ? <Ionicons name={icon} size={18} color={fg} /> : null}
          <AppText variant="bodyStrong" color={fg}>
            {label}
          </AppText>
        </View>
      )}
    </Pressable>
  );
}

/** Round icon-only button; `label` is read by screen readers. */
export function IconButton({ icon, label, onPress, variant = 'soft', size = 44, iconSize = 20, style }) {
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

const styles = createStyles(() => ({
  base: {
    minHeight: TOUCH,
    borderRadius: radius.md,
    paddingHorizontal: space.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  withIcon: { paddingLeft: space.lg },
  outline: { borderWidth: 1, borderColor: colors.line },
  dashed: { borderWidth: 1, borderColor: colors.border, borderStyle: 'dashed' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  pressed: { transform: [{ scale: PRESS_SCALE }] },
  icon: { alignItems: 'center', justifyContent: 'center' },
}));
