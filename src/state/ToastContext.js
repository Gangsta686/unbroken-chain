import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppText } from '../components/AppText';
import { colors, radius, space, themed } from '../theme';

const ToastContext = createContext({ showToast: () => {} });

const DURATION_MS = 3200;
const KIND_STYLES = themed(() => ({
  success: { backgroundColor: colors.greenSoft, color: colors.greenText },
  error: { backgroundColor: colors.redSoft, color: colors.redText },
  info: { backgroundColor: colors.text, color: colors.onInk },
}));

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const timer = useRef(null);
  const insets = useSafeAreaInsets();

  const hide = useCallback(() => {
    // Only clear when the fade really finished: a newer toast interrupts it with finished=false.
    Animated.timing(opacity, { toValue: 0, duration: 160, useNativeDriver: true }).start(({ finished }) => {
      if (finished) setToast(null);
    });
  }, [opacity]);

  const showToast = useCallback(
    (kind, message) => {
      if (!message) return;
      clearTimeout(timer.current);
      setToast({ kind: KIND_STYLES[kind] ? kind : 'info', message });
      AccessibilityInfo.announceForAccessibility(message);
      Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }).start();
      timer.current = setTimeout(hide, DURATION_MS);
    },
    [hide, opacity]
  );

  useEffect(() => () => clearTimeout(timer.current), []);

  const value = useMemo(() => ({ showToast }), [showToast]);
  const look = toast ? KIND_STYLES[toast.kind] : null;

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toast ? (
        <View pointerEvents="none" style={[styles.wrap, { top: insets.top + space.sm }]}>
          <Animated.View
            accessibilityLiveRegion="polite"
            style={[styles.toast, { backgroundColor: look.backgroundColor, opacity }]}
          >
            <AppText variant="label" style={{ color: look.color }}>
              {toast.message}
            </AppText>
          </Animated.View>
        </View>
      ) : null}
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: space.lg, right: space.lg, alignItems: 'center' },
  toast: {
    maxWidth: 480,
    paddingVertical: space.md,
    paddingHorizontal: space.lg,
    borderRadius: radius.md,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
});
