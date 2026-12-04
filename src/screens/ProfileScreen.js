import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { Segmented } from '../components/Controls';
import { ListGroup, ListRow, Screen, ScreenHeader, SectionTitle } from '../components/Layout';
import { BadgeGrid, Heatmap, LevelHeader, StatTiles } from './ProfileParts';
import { useSession } from '../state/SessionContext';
import { useData } from '../state/DataContext';
import { useBet } from '../state/BetContext';
import { useToast } from '../state/ToastContext';
import { diffNewAchievements, ACHIEVEMENTS } from '../../lib/achievements';
import { prizeMultiplier } from '../../lib/xp';
import { exportMyData } from '../exportData';
import { categoryColors, colors, radius, space } from '../theme';
import { rub } from '../format';

const PROFILE_GAP = 18;

export function ProfileScreen({ onOpenTopUp, onOpenSecurity }) {
  const { t, user, language, setLanguage, signOut } = useSession();
  const data = useData();
  const bet = useBet();
  const { showToast } = useToast();
  const { profile, habits, completions, todayKey, completeKeys, chain, bestChain, levelInfo } = data;

  const wins = bet.myBets.filter((b) => b.status === 'success').length;
  const unlocked = useMemo(
    () =>
      diffNewAchievements([], {
        habitsCount: habits.length,
        totalDone: completions.length,
        streak: bestChain,
        level: levelInfo.level,
        challengeWins: wins,
        categoriesUsed: new Set(completions.map((c) => c.habit_category)).size,
        doneAtHours: completions.map((c) => (c.created_at ? new Date(c.created_at).getHours() : null)).filter((h) => h !== null),
      }),
    [habits, completions, bestChain, levelInfo, wins]
  );

  const exportData = async () => {
    const res = await exportMyData({ habits, completions, todayKey });
    if (res.ok) showToast('success', t('profile.exportDone'));
    else showToast('error', t('common.errorGeneric'));
  };

  const changeLanguage = (lang) => {
    setLanguage(lang);
    data.updateProfileFields({ language: lang });
  };

  // This account's reminders must not keep firing on the device after sign-out.
  const handleSignOut = async () => {
    await data.cancelAllReminders();
    const res = await signOut('local');
    if (!res.ok) showToast('error', t(res.errorKey));
  };

  const name = profile?.display_name || user?.email?.split('@')[0] || '';

  return (
    <Screen onRefresh={data.reload} isRefreshing={data.status === 'loading'} gap={PROFILE_GAP}>
      <ScreenHeader title={t('profile.title')} />
      <LevelHeader t={t} name={name} levelInfo={levelInfo} multiplier={prizeMultiplier(levelInfo.level)} />

      <StatTiles
        items={[
          { value: chain.current, label: t('profile.streak'), color: categoryColors.health.pastel },
          { value: bestChain, label: t('profile.best'), color: categoryColors.sport.pastel },
          { value: wins, label: t('profile.wins'), color: colors.mint },
          { value: completeKeys.length, label: t('profile.days'), color: colors.blue },
        ]}
      />

      <Heatmap t={t} todayKey={todayKey} completeKeys={completeKeys} completions={completions} habits={habits} />

      <View style={styles.balance}>
        <View style={styles.flex}>
          <AppText variant="meta" color={colors.text2}>
            {t('profile.balance')}
          </AppText>
          <AppText variant="h1" weight={800}>
            {rub(profile?.balance ?? 0)}
          </AppText>
        </View>
        <Button label={t('profile.topUp')} onPress={onOpenTopUp} style={styles.topUp} />
      </View>

      <View style={styles.section}>
        <SectionTitle
          size="md"
          title={t('profile.badges')}
          right={t('profile.badgesCount', { have: unlocked.length, total: ACHIEVEMENTS.length })}
        />
        <BadgeGrid t={t} unlocked={unlocked} />
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('profile.security')}, ${t('profile.securityHint')}`}
        onPress={onOpenSecurity}
        style={({ pressed }) => [styles.securityCard, pressed && styles.securityPressed]}
      >
        <View style={styles.securityIcon}>
          <Ionicons name="shield-checkmark-outline" size={24} color={colors.amberDark} />
        </View>
        <View style={styles.flex}>
          <AppText variant="bodyStrong">{t('profile.security')}</AppText>
          <AppText variant="label" weight={400} color={colors.amberText}>
            {t('profile.securityHint')}
          </AppText>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.text} />
      </Pressable>

      <ListGroup>
        <ListRow
          title={t('profile.reminders')}
          hint={t('profile.remindersHint')}
          switchValue={profile?.notifications_enabled !== false}
          onSwitch={(value) => data.updateProfileFields({ notifications_enabled: value })}
          isFirst
        />
        <View style={styles.languageRow}>
          <AppText variant="bodyStrong" weight={500}>
            {t('profile.language')}
          </AppText>
          <Segmented
            label={t('profile.language')}
            value={language}
            onChange={changeLanguage}
            options={[
              { id: 'ru', label: 'Русский' },
              { id: 'en', label: 'English' },
            ]}
          />
        </View>
        <ListRow title={t('profile.export')} onPress={exportData} />
      </ListGroup>

      <Button label={t('profile.signOut')} variant="danger" onPress={handleSignOut} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  section: { gap: space.md },
  balance: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingVertical: space.lg,
    paddingLeft: 18,
    paddingRight: space.lg,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
  },
  topUp: { minHeight: 48, paddingHorizontal: space.xl },
  securityCard: {
    minHeight: 72,
    paddingVertical: space.md,
    paddingLeft: space.lg,
    paddingRight: 14,
    borderRadius: radius.card,
    backgroundColor: colors.amber,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  securityPressed: { transform: [{ scale: 0.98 }] },
  securityIcon: { width: 44, height: 44, borderRadius: radius.tile, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  languageRow: { gap: space.sm, paddingVertical: space.md, borderTopWidth: 1, borderTopColor: colors.line },
});
