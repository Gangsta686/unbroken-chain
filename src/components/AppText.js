import React from 'react';
import { Text } from 'react-native';
import { colors, fontFamilies, typeScale } from '../theme';

// Set once by App after fonts load; when Onest failed to load we use the system font.
let customFontsReady = false;
export const setCustomFontsReady = (ready) => {
  customFontsReady = Boolean(ready);
};

const MAX_SCALE = 1.6;
const MAX_WEIGHT = 600;
const TABULAR = ['tabular-nums'];

/**
 * Text in the design's type scale.
 * @param {{variant?: keyof typeScale, weight?: 400|500|600, color?: string, isNumeric?: boolean}} props
 */
export function AppText({ variant = 'body', weight, color = colors.text, isNumeric, style, children, ...rest }) {
  const base = typeScale[variant] ?? typeScale.body;
  const w = Math.min(weight ?? base.weight, MAX_WEIGHT);
  const font = customFontsReady ? { fontFamily: fontFamilies[w] } : { fontWeight: String(w) };
  const spacing = 'letterSpacing' in base ? { letterSpacing: base.letterSpacing } : null;
  const figures = (isNumeric ?? base.numeric) ? { fontVariant: TABULAR } : null;
  return (
    <Text
      maxFontSizeMultiplier={MAX_SCALE}
      {...rest}
      style={[{ fontSize: base.fontSize, lineHeight: base.lineHeight, color }, spacing, figures, font, style]}
    >
      {children}
    </Text>
  );
}
