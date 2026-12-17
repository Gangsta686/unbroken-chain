// Small interactive controls: segmented tabs, choice chips, the round check button, text field.

import React, { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from './AppText';
import { colors, createStyles, fontFamilies, isDarkTheme, PRESS_SCALE, radius, space } from '../theme';

/** @param {{options: {id:string,label:string,count?:number}[], value:string, onChange:(id:string)=>void, label:string}} props */
export function Segmented({ options, value, onChange, label }) {
  return (
    <View accessibilityRole="tablist" accessibilityLabel={label} style={styles.segment}>
      {options.map((o) => {
        const selected = o.id === value;
        return (
          <Pressable
            key={o.id}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            onPress={() => onChange(o.id)}
            style={[styles.segmentItem, selected && styles.segmentSelected]}
          >
            <AppText variant="label" color={selected ? colors.text : colors.text2}>
              {o.label}
              {o.count !== undefined ? (
                <AppText variant="label" weight={400} color={colors.text2} isNumeric>{`  ${o.count}`}</AppText>
              ) : null}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Wrapping group of selectable chips (single choice). An option's `dot` is a small marker color. */
export function ChoiceChips({ options, value, onChange, label }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.chips}>
      {options.map((o) => {
        const selected = o.id === value;
        return (
          <Pressable
            key={o.id}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={o.hint ? `${o.label}, ${o.hint}` : o.label}
            onPress={() => onChange(o.id)}
            style={[styles.chip, selected && styles.chipSelected]}
          >
            <View style={styles.chipLabel}>
              {o.dot ? <View style={[styles.chipDot, { backgroundColor: o.dot }]} /> : null}
              <AppText variant="label" color={selected ? colors.onInk : colors.text}>
                {o.label}
              </AppText>
            </View>
            {o.hint ? (
              <AppText variant="small" color={selected ? colors.onInk : colors.text2}>
                {o.hint}
              </AppText>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** The 40px round check used on habit rows (44px touch area). */
export function CheckButton({ isDone, onPress, label, isDisabled = false }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: isDone, disabled: isDisabled }}
      accessibilityLabel={label}
      disabled={isDisabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.check,
        isDone ? styles.checkDone : null,
        isDisabled && styles.checkOff,
        pressed && styles.pressed,
      ]}
    >
      {isDone ? <Ionicons name="checkmark" size={20} color={colors.onInk} /> : null}
    </Pressable>
  );
}

/** Labelled input: white field with a thin border, dark border on focus, red border and message on error. */
export function TextField({ label, value, onChangeText, error, style, onFocus, onBlur, ...inputProps }) {
  const [isFocused, setFocused] = useState(false);
  const handleFocus = (e) => {
    setFocused(true);
    onFocus?.(e);
  };
  const handleBlur = (e) => {
    setFocused(false);
    onBlur?.(e);
  };
  return (
    <View style={[styles.field, style]}>
      <AppText variant="label">{label}</AppText>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        placeholderTextColor={colors.text2}
        keyboardAppearance={isDarkTheme() ? 'dark' : 'light'}
        onFocus={handleFocus}
        onBlur={handleBlur}
        style={[styles.input, isFocused && styles.inputFocused, error ? styles.inputError : null]}
        {...inputProps}
      />
      {error ? (
        <AppText variant="label" weight={400} color={colors.redText} accessibilityLiveRegion="polite">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

const styles = createStyles(() => ({
  // Track 12 with 4 padding: selected item takes radius 8 (nested).
  segment: { flexDirection: 'row', gap: space.xs, padding: space.xs, borderRadius: radius.md, backgroundColor: colors.raised },
  segmentItem: { flex: 1, minHeight: 40, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  segmentSelected: {
    backgroundColor: colors.selected,
    shadowColor: colors.shadow,
    shadowOpacity: 0.06,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: {
    minHeight: 44,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    justifyContent: 'center',
  },
  chipSelected: { backgroundColor: colors.text, borderColor: colors.text },
  chipLabel: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  chipDot: { width: 8, height: 8, borderRadius: 4 },
  check: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkDone: { backgroundColor: colors.text, borderColor: colors.text },
  checkOff: { opacity: 0.4 },
  pressed: { transform: [{ scale: PRESS_SCALE }] },
  field: { gap: space.sm },
  input: {
    minHeight: 48,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: space.lg,
    fontSize: 16,
    fontFamily: fontFamilies[400],
    color: colors.text,
  },
  inputFocused: { borderColor: colors.text },
  inputError: { borderColor: colors.red },
}));
