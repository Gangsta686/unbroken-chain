import React from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from './AppText';
import { colors, createStyles, radius, space, TAB_BAR_HEIGHT } from '../theme';

export const TABS = Object.freeze([
  { id: 'today', icon: 'home-outline', activeIcon: 'home' },
  { id: 'habits', icon: 'list-outline', activeIcon: 'list' },
  { id: 'bet', icon: 'trophy-outline', activeIcon: 'trophy' },
  { id: 'rating', icon: 'people-outline', activeIcon: 'people' },
  { id: 'profile', icon: 'person-outline', activeIcon: 'person' },
]);

export function TabBar({ current, onChange, t }) {
  const insets = useSafeAreaInsets();
  return (
    <View accessibilityRole="tablist" style={[styles.bar, { paddingBottom: Math.max(insets.bottom, space.sm) }]}>
      {TABS.map((tab) => {
        const selected = tab.id === current;
        const color = selected ? colors.text : colors.text2;
        return (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={t(`tabs.${tab.id}`)}
            onPress={() => onChange(tab.id)}
            style={styles.item}
          >
            <View style={[styles.iconWrap, selected && styles.iconWrapSelected]}>
              <Ionicons name={selected ? tab.activeIcon : tab.icon} size={20} color={color} />
            </View>
            <AppText variant="tab" color={color}>
              {t(`tabs.${tab.id}`)}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = createStyles(() => ({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    minHeight: TAB_BAR_HEIGHT,
    paddingTop: space.sm,
    paddingHorizontal: space.sm,
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  item: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: space.xs },
  iconWrap: { width: 48, height: 28, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center' },
  iconWrapSelected: { backgroundColor: colors.raised },
}));
