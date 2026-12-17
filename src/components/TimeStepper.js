// Hour/minute picker with +/- buttons (no native picker dependency).

import React from 'react';
import { View } from 'react-native';
import { AppText } from './AppText';
import { IconButton } from './Button';
import { colors, createStyles, radius, space } from '../theme';

const MINUTE_STEP = 5;
const wrap = (value, size) => ((value % size) + size) % size;

export function TimeStepper({ hour, minute, onChange, labels }) {
  const set = (h, m) => onChange({ hour: wrap(h, 24), minute: wrap(m, 60) });
  return (
    <View style={styles.row}>
      <Unit
        value={String(hour).padStart(2, '0')}
        onMinus={() => set(hour - 1, minute)}
        onPlus={() => set(hour + 1, minute)}
        minusLabel={labels.hourMinus}
        plusLabel={labels.hourPlus}
        label={labels.hour}
      />
      <AppText variant="h2">:</AppText>
      <Unit
        value={String(minute).padStart(2, '0')}
        onMinus={() => set(hour, minute - MINUTE_STEP)}
        onPlus={() => set(hour, minute + MINUTE_STEP)}
        minusLabel={labels.minuteMinus}
        plusLabel={labels.minutePlus}
        label={labels.minute}
      />
    </View>
  );
}

function Unit({ value, onMinus, onPlus, minusLabel, plusLabel, label }) {
  return (
    <View style={styles.unit}>
      <IconButton icon="remove" label={minusLabel} onPress={onMinus} size={40} iconSize={18} />
      <AppText variant="h2" accessibilityLabel={`${label}: ${value}`} style={styles.value} isNumeric>
        {value}
      </AppText>
      <IconButton icon="add" label={plusLabel} onPress={onPlus} size={40} iconSize={18} />
    </View>
  );
}

const styles = createStyles(() => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.raised, borderRadius: radius.md, padding: space.sm },
  unit: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  value: { minWidth: 32, textAlign: 'center' },
}));
