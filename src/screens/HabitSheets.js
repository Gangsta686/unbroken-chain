// Sheets for creating a habit and for the actions of an existing one.

import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { ChoiceChips, TextField } from '../components/Controls';
import { ListRow } from '../components/Layout';
import { Sheet } from '../components/Sheet';
import { TimeStepper } from '../components/TimeStepper';
import { CATEGORY_IDS, FREQUENCY_IDS, PRIORITY_IDS, TITLE_MAX_LENGTH } from '../../lib/habits';
import { PRIORITY_XP } from '../../lib/xp';
import { categoryColors, colors, space } from '../theme';
import { formatTime } from '../format';

const DEFAULT_REMINDER = Object.freeze({ enabled: false, hour: 9, minute: 0 });

function ReminderEditor({ t, reminder, onChange }) {
  const labels = {
    hour: t('editor.timeLabels.hour'),
    minute: t('editor.timeLabels.minute'),
    hourMinus: t('editor.timeLabels.hourMinus'),
    hourPlus: t('editor.timeLabels.hourPlus'),
    minuteMinus: t('editor.timeLabels.minuteMinus'),
    minutePlus: t('editor.timeLabels.minutePlus'),
  };
  return (
    <View style={styles.gap}>
      <View style={styles.switchRow}>
        <AppText variant="bodyStrong" weight={600}>
          {t('editor.reminder')}
        </AppText>
        <Switch
          accessibilityLabel={t('editor.reminder')}
          value={reminder.enabled}
          onValueChange={(enabled) => onChange({ ...reminder, enabled })}
          trackColor={{ true: colors.green, false: colors.dashed }}
          thumbColor={colors.white}
        />
      </View>
      {reminder.enabled ? (
        <TimeStepper hour={reminder.hour} minute={reminder.minute} labels={labels} onChange={(time) => onChange({ ...reminder, ...time })} />
      ) : null}
    </View>
  );
}

export function HabitEditorSheet({ isOpen, onClose, onCreate, t }) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('health');
  const [frequency, setFrequency] = useState('daily');
  const [priority, setPriority] = useState('medium');
  const [reminder, setReminder] = useState(DEFAULT_REMINDER);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!isOpen) return;
    setTitle('');
    setCategory('health');
    setFrequency('daily');
    setPriority('medium');
    setReminder(DEFAULT_REMINDER);
    setError(null);
  }, [isOpen]);

  const submit = async () => {
    const result = await onCreate({ title, category, frequency, priority, reminder });
    if (!result.ok) {
      setError(t(`editor.errors.${result.error}`));
      return;
    }
    onClose();
  };

  return (
    <Sheet isOpen={isOpen} onClose={onClose} title={t('editor.title')} closeLabel={t('common.close')}>
      <TextField
        label={t('editor.nameLabel')}
        value={title}
        onChangeText={(v) => {
          setTitle(v);
          if (error) setError(null);
        }}
        placeholder={t('editor.namePlaceholder')}
        maxLength={TITLE_MAX_LENGTH}
        error={error}
        returnKeyType="done"
      />
      <AppText variant="label">
        {t('editor.category')}
      </AppText>
      <ChoiceChips
        label={t('editor.category')}
        value={category}
        onChange={setCategory}
        options={CATEGORY_IDS.map((id) => ({ id, label: t(`categories.${id}`), tint: categoryColors[id].pastel }))}
      />
      <AppText variant="label">
        {t('editor.frequency')}
      </AppText>
      <ChoiceChips
        label={t('editor.frequency')}
        value={frequency}
        onChange={setFrequency}
        options={FREQUENCY_IDS.map((id) => ({ id, label: t(`frequencies.${id}`) }))}
      />
      <AppText variant="label">
        {t('editor.priority')}
      </AppText>
      <ChoiceChips
        label={t('editor.priority')}
        value={priority}
        onChange={setPriority}
        options={PRIORITY_IDS.map((id) => ({
          id,
          label: t(`priorities.${id}`),
          hint: t('editor.priorityXp', { xp: PRIORITY_XP[id] }),
        }))}
      />
      <ReminderEditor t={t} reminder={reminder} onChange={setReminder} />
      <Button label={t('editor.create')} onPress={submit} style={styles.submit} />
    </Sheet>
  );
}

export function HabitActionsSheet({ habit, onClose, onDelete, onReminderChange, t }) {
  const [reminder, setReminder] = useState(DEFAULT_REMINDER);

  useEffect(() => {
    if (habit) setReminder(habit.reminder ?? DEFAULT_REMINDER);
  }, [habit]);

  if (!habit) return null;

  const close = () => {
    const before = habit.reminder ?? DEFAULT_REMINDER;
    const changed = before.enabled !== reminder.enabled || before.hour !== reminder.hour || before.minute !== reminder.minute;
    if (changed) onReminderChange(habit.id, reminder.enabled ? reminder : null);
    onClose();
  };

  const confirmDelete = () => {
    Alert.alert(t('habits.deleteHabit'), t('habits.deleteConfirm', { title: habit.title }), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: () => {
          onDelete(habit.id);
          onClose();
        },
      },
    ]);
  };

  const meta = `${t(`categories.${habit.category}`)} · ${t(`frequencies.${habit.frequency}`)}`;
  const reminderValue = reminder.enabled ? formatTime(reminder.hour, reminder.minute) : t('habits.reminderOff');

  return (
    <Sheet isOpen onClose={close} title={habit.title} subtitle={meta} closeLabel={t('common.close')}>
      <AppText variant="label" color={colors.text2}>
        {`${t('habits.reminder')}: ${reminderValue}`}
      </AppText>
      <ReminderEditor t={t} reminder={reminder} onChange={setReminder} />
      <ListRow icon="trash-outline" title={t('habits.deleteHabit')} isDanger onPress={confirmDelete} />
      <Button label={t('common.done')} onPress={close} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  gap: { gap: space.md },
  switchRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  submit: { marginTop: space.sm },
});
