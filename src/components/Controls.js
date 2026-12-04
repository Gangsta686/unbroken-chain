// Small interactive controls: segmented tabs, choice chips, the round check button, text field.

import React, { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from './AppText';
import { colors, fontFamilies, radius, space } from '../theme';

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
            <AppText variant="label" weight={700}>
              {o.label}
              {o.count !== undefined ? <AppText variant="label" color={colors.text2}>{`  ${o.count}`}</AppText> : null}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Wrapping group of selectable chips (single choice). */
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
            style={[styles.chip, { backgroundColor: selected ? colors.text : o.tint ?? colors.soft }]}
          >
            <AppText variant="label" weight={700} color={selected ? colors.white : colors.text}>
              {o.label}
            </AppText>
            {o.hint ? (
              <AppText variant="small" color={selected ? colors.white : colors.text2}>
                {o.hint}
              </AppText>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** The 44px round check used on habit rows. */
export function CheckButton({ isDone, onPress, label, isDisabled = false }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked: isDone, disabled: isDisabled }}
      accessibilityLabel={label}
      disabled={isDisabled}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => [
        styles.check,
        { backgroundColor: isDone ? colors.text : colors.glass, opacity: isDisabled ? 0.4 : 1 },
        pressed && { transform: [{ scale: 0.92 }] },
      ]}
    >
      {isDone ? <Ionicons name="checkmark" size={24} color={colors.white} /> : null}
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

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: radius.md, backgroundColor: colors.soft },
  segmentItem: { flex: 1, minHeight: 40, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  segmentSelected: {
    backgroundColor: colors.white,
    shadowColor: colors.shadow,
    shadowOpacity: 0.12,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { minHeight: 44, paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: radius.sm, justifyContent: 'center' },
  check: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: colors.text,
    alignItems: 'center',
    justifyContent: 'center',
  },
  field: { gap: space.sm },
  input: {
    minHeight: 52,
    borderRadius: radius.tile,
    borderWidth: 1.5,
    borderColor: colors.track,
    backgroundColor: colors.white,
    paddingHorizontal: space.lg,
    fontSize: 16,
    fontFamily: fontFamilies[500],
    color: colors.text,
  },
  inputFocused: { borderWidth: 2, borderColor: colors.text },
  inputError: { borderWidth: 2, borderColor: colors.red },
});
