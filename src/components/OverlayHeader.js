import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from './AppText';
import { IconButton } from './Button';
import { space } from '../theme';

const BACK_SIZE = 44;

/** Header of a pushed screen (top-up, security) with a back button. */
export function OverlayHeader({ title, onBack, backLabel }) {
  return (
    <View style={styles.row}>
      <IconButton icon="chevron-back" label={backLabel} onPress={onBack} variant="pill" size={BACK_SIZE} />
      <AppText variant="title" accessibilityRole="header" style={styles.title} numberOfLines={1}>
        {title}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  title: { flex: 1 },
});
