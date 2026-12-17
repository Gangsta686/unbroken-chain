// Bottom sheet built on Modal: scrim to close, grabber, optional title.

import React from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from './AppText';
import { colors, createStyles, radius, space } from '../theme';

export function Sheet({ isOpen, onClose, title, subtitle, closeLabel, children }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={isOpen} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      {/* Android draws edge-to-edge (app.json), so the window does not resize: pad on both platforms. */}
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} style={styles.scrim} />
        <View accessibilityViewIsModal style={[styles.panel, { paddingBottom: insets.bottom + space.xl }]}>
          <View style={styles.grabber} />
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
            {title ? (
              <AppText variant="h2" accessibilityRole="header">
                {title}
              </AppText>
            ) : null}
            {subtitle ? (
              <AppText variant="meta" color={colors.text2}>
                {subtitle}
              </AppText>
            ) : null}
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = createStyles(() => ({
  fill: { flex: 1, justifyContent: 'flex-end' },
  scrim: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.scrim },
  panel: {
    maxHeight: '88%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    paddingTop: space.md,
    paddingHorizontal: space.xl,
  },
  grabber: { width: 36, height: 4, borderRadius: 2, backgroundColor: colors.border, alignSelf: 'center', marginBottom: space.lg },
  body: { gap: space.md, paddingBottom: space.sm },
}));
