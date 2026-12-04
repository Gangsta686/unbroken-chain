import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from './AppText';
import { colors, TAB_BAR_HEIGHT } from '../theme';

export const TABS = Object.freeze([
  { id: 'today', icon: 'home-outline', activeIcon: 'home', pill: colors.violet },
  { id: 'habits', icon: 'list-outline', activeIcon: 'list', pill: colors.violet },
  { id: 'bet', icon: 'trophy-outline', activeIcon: 'trophy', pill: colors.amber },
  { id: 'rating', icon: 'people-outline', activeIcon: 'people', pill: colors.violet },
  { id: 'profile', icon: 'person-outline', activeIcon: 'person', pill: colors.violet },
]);

export function TabBar({ current, onChange, t }) {
  const insets = useSafeAreaInsets();
  return (
    <View accessibilityRole="tablist" style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      {TABS.map((tab) => {
        const selected = tab.id === current;
        return (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={t(`tabs.${tab.id}`)}
            onPress={() => onChange(tab.id)}
            style={styles.item}
          >
            <View style={[styles.iconWrap, selected && { backgroundColor: tab.pill }]}>
              <Ionicons name={selected ? tab.activeIcon : tab.icon} size={22} color={selected ? colors.text : colors.text2} />
            </View>
            <AppText variant="tab" weight={selected ? 700 : 600} color={selected ? colors.text : colors.text2}>
              {t(`tabs.${tab.id}`)}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    minHeight: TAB_BAR_HEIGHT,
    paddingTop: 6,
    paddingHorizontal: 6,
    flexDirection: 'row',
    backgroundColor: colors.white,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  item: { flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center', gap: 3 },
  iconWrap: { width: 52, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
});
