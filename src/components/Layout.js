// Screen scaffolding and static building blocks.

import React from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from './AppText';
import { colors, radius, SCREEN_PADDING, space, TAB_BAR_HEIGHT } from '../theme';

const DEFAULT_GAP = 14;

/** Scrollable screen body that clears the status bar and the tab bar. `gap` is the space between blocks. */
export function Screen({ children, onRefresh, isRefreshing = false, hasTabBar = true, gap = DEFAULT_GAP }) {
  const insets = useSafeAreaInsets();
  const bottom = (hasTabBar ? TAB_BAR_HEIGHT : 0) + insets.bottom + space.xxl;
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + space.lg, paddingBottom: bottom, gap }]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? <RefreshControl refreshing={isRefreshing} onRefresh={onRefresh} tintColor={colors.text2} /> : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

/** Large screen title; `isSpaced` adds the extra 6px the Today mockup has under its header. */
export function ScreenHeader({ title, subtitle, eyebrow, right, isSpaced = false }) {
  return (
    <View style={[styles.header, isSpaced && styles.headerSpaced]}>
      <View style={styles.headerText}>
        {eyebrow ? (
          <AppText variant="label" weight={400} color={colors.text2}>
            {eyebrow}
          </AppText>
        ) : null}
        <AppText variant="h1" accessibilityRole="header">
          {title}
        </AppText>
        {subtitle ? (
          <AppText variant="label" weight={400} color={colors.text2}>
            {subtitle}
          </AppText>
        ) : null}
      </View>
      {right}
    </View>
  );
}

export function Card({ children, color = colors.block, style, accessibilityLabel }) {
  return (
    <View accessibilityLabel={accessibilityLabel} style={[styles.card, { backgroundColor: color }, style]}>
      {children}
    </View>
  );
}

const TITLE_VARIANTS = { lg: 'h2', md: 'section', sm: 'h3' };

/**
 * Section heading with an optional note on the right.
 * @param {{title: string, right?: string, size?: 'lg'|'md'|'sm', style?: object}} props
 */
export function SectionTitle({ title, right, size = 'lg', style }) {
  return (
    <View style={[styles.sectionTitle, style]}>
      <AppText variant={TITLE_VARIANTS[size] ?? 'h2'} accessibilityRole="header" style={styles.sectionText}>
        {title}
      </AppText>
      {right ? (
        <AppText variant={size === 'lg' ? 'label' : 'meta'} weight={400} color={colors.text2}>
          {right}
        </AppText>
      ) : null}
    </View>
  );
}

/** Rounded frame around settings rows (Profile, Security). */
export function ListGroup({ children, style }) {
  return <View style={[styles.group, style]}>{children}</View>;
}

/**
 * Row in a settings-style list. Pass `onPress` for a link, `switchValue` for a toggle.
 * With `iconTint` the icon sits on a pastel tile (Security); without it the icon is bare (sheets);
 * without `icon` the row is the compact text-only kind (Profile settings).
 */
export function ListRow({ icon, iconTint, title, hint, value, onPress, switchValue, onSwitch, isDanger = false, isFirst = false }) {
  const hasTile = Boolean(icon && iconTint);
  const tint = isDanger ? (hasTile ? colors.redText : colors.red) : colors.text;
  const iconNode = hasTile ? (
    <View style={[styles.iconTile, { backgroundColor: iconTint }]}>
      <Ionicons name={icon} size={20} color={tint} />
    </View>
  ) : icon ? (
    <Ionicons name={icon} size={22} color={tint} />
  ) : null;
  const body = (
    <>
      {iconNode}
      <View style={styles.rowText}>
        <AppText variant="bodyStrong" weight={icon ? 600 : 500} color={tint}>
          {title}
        </AppText>
        {hint ? (
          <AppText variant="meta" color={colors.text2}>
            {hint}
          </AppText>
        ) : null}
      </View>
      {value ? (
        <AppText variant="body" color={colors.text2}>
          {value}
        </AppText>
      ) : null}
      {switchValue !== undefined ? (
        <Switch
          value={switchValue}
          onValueChange={onSwitch}
          accessibilityLabel={title}
          trackColor={{ true: colors.green, false: colors.dashed }}
          thumbColor={colors.white}
        />
      ) : null}
      {onPress && switchValue === undefined ? <Ionicons name="chevron-forward" size={18} color={colors.text2} /> : null}
    </>
  );
  const rowStyle = [styles.row, hasTile ? styles.rowTall : styles.rowCompact, !isFirst && styles.rowBorder];
  if (!onPress) return <View style={rowStyle}>{body}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={hint ? `${title}, ${hint}` : title}
      onPress={onPress}
      style={({ pressed }) => [rowStyle, pressed && styles.rowPressed]}
    >
      {body}
    </Pressable>
  );
}

export function EmptyState({ title, text, color = colors.mint, textColor = colors.greenText }) {
  return (
    <View style={[styles.empty, { backgroundColor: color }]}>
      <AppText variant="h3" style={styles.center}>
        {title}
      </AppText>
      {text ? (
        <AppText variant="body" color={textColor} style={styles.center}>
          {text}
        </AppText>
      ) : null}
    </View>
  );
}

export function BalancePill({ amountText, onPress, label }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, pressed && styles.pillPressed]}
    >
      <Ionicons name="wallet-outline" size={18} color={colors.text} />
      <AppText variant="body" weight={700}>
        {amountText}
      </AppText>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: SCREEN_PADDING },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  headerSpaced: { marginBottom: 6 },
  headerText: { flex: 1, gap: 2 },
  card: { borderRadius: radius.xl, padding: space.xl, gap: space.lg },
  sectionTitle: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.sm },
  sectionText: { flexShrink: 1 },
  group: { borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, paddingHorizontal: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm },
  rowTall: { minHeight: 64, gap: space.md },
  rowCompact: { minHeight: 56, gap: 14 },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.line },
  rowPressed: { opacity: 0.6 },
  rowText: { flex: 1, gap: 2 },
  iconTile: { width: 36, height: 36, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  empty: { borderRadius: radius.card, paddingVertical: space.xxl, paddingHorizontal: space.lg, alignItems: 'center', gap: 6 },
  center: { textAlign: 'center' },
  pill: {
    minHeight: 44,
    paddingHorizontal: space.lg,
    borderRadius: 22,
    backgroundColor: colors.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  pillPressed: { backgroundColor: colors.pressedSoft, transform: [{ scale: 0.96 }] },
});
