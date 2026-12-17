// Screen scaffolding and static building blocks.

import React from 'react';
import { Pressable, RefreshControl, ScrollView, Switch, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from './AppText';
import { colors, createStyles, PRESS_SCALE, radius, SCREEN_PADDING, space, TAB_BAR_HEIGHT } from '../theme';

const DEFAULT_GAP = space.lg;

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

/** Page title with an optional line above (`eyebrow`) or below (`subtitle`) and an action on the right. */
export function ScreenHeader({ title, subtitle, eyebrow, right }) {
  return (
    <View style={styles.header}>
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

/** White card with a hairline. Pass `color` only for the few surfaces that mean something (the bet). */
export function Card({ children, color = colors.surface, style, accessibilityLabel }) {
  const hasLine = color === colors.surface;
  return (
    <View accessibilityLabel={accessibilityLabel} style={[styles.card, hasLine && styles.cardLine, { backgroundColor: color }, style]}>
      {children}
    </View>
  );
}

const TITLE_VARIANTS = { lg: 'h2', md: 'h3', sm: 'label' };

/**
 * Section heading with an optional note on the right.
 * @param {{title: string, right?: string, size?: 'lg'|'md'|'sm', style?: object}} props
 */
export function SectionTitle({ title, right, size = 'lg', style }) {
  const isSmall = size === 'sm';
  return (
    <View style={[styles.sectionTitle, style]}>
      <AppText
        variant={TITLE_VARIANTS[size] ?? 'h2'}
        color={isSmall ? colors.text2 : colors.text}
        accessibilityRole="header"
        style={styles.sectionText}
      >
        {title}
      </AppText>
      {right ? (
        <AppText variant="meta" color={colors.text2} isNumeric>
          {right}
        </AppText>
      ) : null}
    </View>
  );
}

/** White frame around settings rows (Profile, Security). */
export function ListGroup({ children, style }) {
  return <View style={[styles.group, style]}>{children}</View>;
}

/**
 * Row in a settings-style list. Pass `onPress` for a link, `switchValue` for a toggle.
 * With `iconTint` the icon sits on a neutral tile (Security); without it the icon is bare (sheets);
 * without `icon` the row is the compact text-only kind (Profile settings).
 */
export function ListRow({ icon, iconTint, title, hint, value, onPress, switchValue, onSwitch, isDanger = false, isFirst = false }) {
  const hasTile = Boolean(icon && iconTint);
  const tint = isDanger ? colors.redText : colors.text;
  const iconNode = hasTile ? (
    <View style={styles.iconTile}>
      <Ionicons name={icon} size={18} color={isDanger ? colors.redText : colors.text2} />
    </View>
  ) : icon ? (
    <Ionicons name={icon} size={18} color={isDanger ? colors.redText : colors.text2} />
  ) : null;
  const body = (
    <>
      {iconNode}
      <View style={styles.rowText}>
        <AppText variant="bodyStrong" weight={icon ? 500 : 400} color={tint}>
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
          trackColor={{ true: colors.green, false: colors.border }}
          thumbColor={colors.white}
        />
      ) : null}
      {onPress && switchValue === undefined ? <Ionicons name="chevron-forward" size={18} color={colors.muted} /> : null}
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

/** Calm empty state on a dashed frame. */
export function EmptyState({ title, text }) {
  return (
    <View style={styles.empty}>
      <AppText variant="h3" style={styles.center}>
        {title}
      </AppText>
      {text ? (
        <AppText variant="body" color={colors.text2} style={styles.center}>
          {text}
        </AppText>
      ) : null}
    </View>
  );
}

/** Balance in the Today header: a quiet bordered button that opens top-up. */
export function BalancePill({ amountText, onPress, label }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [styles.balance, pressed && styles.balancePressed]}
    >
      <Ionicons name="wallet-outline" size={18} color={colors.text2} />
      <AppText variant="label" isNumeric>
        {amountText}
      </AppText>
    </Pressable>
  );
}

const styles = createStyles(() => ({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: SCREEN_PADDING },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, marginBottom: space.xs },
  headerText: { flex: 1, gap: space.xs },
  card: { borderRadius: radius.lg, padding: space.xl, gap: space.lg },
  cardLine: { borderWidth: 1, borderColor: colors.line },
  sectionTitle: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.sm },
  sectionText: { flexShrink: 1 },
  group: { borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, paddingHorizontal: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm },
  rowTall: { minHeight: 64, gap: space.md },
  rowCompact: { minHeight: 56, gap: space.md },
  rowBorder: { borderTopWidth: 1, borderTopColor: colors.line },
  rowPressed: { opacity: 0.6 },
  rowText: { flex: 1, gap: 2 },
  iconTile: { width: 36, height: 36, borderRadius: radius.sm, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  empty: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    paddingVertical: space.xxl,
    paddingHorizontal: space.lg,
    alignItems: 'center',
    gap: space.sm,
  },
  center: { textAlign: 'center' },
  balance: {
    minHeight: 44,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
  },
  balancePressed: { backgroundColor: colors.raised, transform: [{ scale: PRESS_SCALE }] },
}));
