import React from 'react';
import { Text } from 'react-native';
import { colors, fontFamilies, typeScale } from '../theme';

// Set once by App after fonts load; when Onest failed to load we use the system font.
let customFontsReady = false;
export const setCustomFontsReady = (ready) => {
  customFontsReady = Boolean(ready);
};

const MAX_SCALE = 1.6;

/**
 * Text in the design's type scale.
 * @param {{variant?: keyof typeScale, weight?: 400|500|600|700|800, color?: string}} props
 */
export function AppText({ variant = 'body', weight, color = colors.text, style, children, ...rest }) {
  const base = typeScale[variant] ?? typeScale.body;
  const w = weight ?? base.weight;
  const font = customFontsReady ? { fontFamily: fontFamilies[w] } : { fontWeight: String(w) };
  const spacing = 'letterSpacing' in base ? { letterSpacing: base.letterSpacing } : null;
  return (
    <Text
      maxFontSizeMultiplier={MAX_SCALE}
      {...rest}
      style={[{ fontSize: base.fontSize, lineHeight: base.lineHeight, color }, spacing, font, style]}
    >
      {children}
    </Text>
  );
}
