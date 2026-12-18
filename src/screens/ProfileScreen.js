import React, { useMemo } from 'react';
import { Pressable, View } from 'react-native';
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
import { useTheme } from '../state/ThemeContext';
import { achievementProgress, MEDALS_TOTAL } from '../../lib/achievements';
import { prizeMultiplier } from '../../lib/xp';
import { clearGroupNotifications } from '../../lib/notifications';
import { colors, createStyles, PRESS_SCALE, radius, space } from '../theme';
import { rub } from '../format';

const PROFILE_GAP = space.xxl;

export function ProfileScreen({ onOpenTopUp, onOpenSecurity }) {
  const { t, user, language, setLanguage, signOut } = useSession();
  const data = useData();
  const bet = useBet();
  const { showToast } = useToast();
  const { theme, setTheme } = useTheme();
  const { profile, habits, completions, todayKey, completeKeys, chain, bestChain, levelInfo } = data;

  const wins = bet.myBets.filter((b) => b.status === 'success').length;
  const badges = useMemo(
    () =>
      achievementProgress({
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

  const changeLanguage = (lang) => {
    setLanguage(lang);
    data.updateProfileFields({ language: lang });
  };

  // This account's reminders must not keep firing on the device after sign-out.
  const handleSignOut = async () => {
    await data.cancelAllReminders();
    const res = await signOut('local');
    if (!res.ok) showToast('error', t(res.errorKey));
    // Group bet notifications: the scheduled ones and the ones already shown.
    else await clearGroupNotifications().catch(() => {});
  };

  const name = profile?.display_name || user?.email?.split('@')[0] || '';

  return (
    <Screen onRefresh={data.reload} isRefreshing={data.status === 'loading'} gap={PROFILE_GAP}>
      <ScreenHeader title={t('profile.title')} />
      <LevelHeader t={t} name={name} levelInfo={levelInfo} multiplier={prizeMultiplier(levelInfo.level)} />

      <StatTiles
        items={[
          { value: chain.current, label: t('profile.streak') },
          { value: bestChain, label: t('profile.best') },
          { value: wins, label: t('profile.wins') },
          { value: completeKeys.length, label: t('profile.days') },
        ]}
      />

      <Heatmap t={t} todayKey={todayKey} completeKeys={completeKeys} completions={completions} habits={habits} />

      <View style={styles.balance}>
        <View style={styles.flex}>
          <AppText variant="meta" color={colors.text2}>
            {t('profile.balance')}
          </AppText>
          <AppText variant="figure">{rub(profile?.balance ?? 0)}</AppText>
        </View>
        <Button label={t('profile.topUp')} onPress={onOpenTopUp} style={styles.topUp} />
      </View>

      <View style={styles.section}>
        <SectionTitle
          size="md"
          title={t('profile.badges')}
          right={t('profile.badgesCount', { have: badges.reduce((sum, b) => sum + b.earned, 0), total: MEDALS_TOTAL })}
        />
        <BadgeGrid t={t} badges={badges} />
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('profile.security')}, ${t('profile.securityHint')}`}
        onPress={onOpenSecurity}
        style={({ pressed }) => [styles.securityCard, pressed && styles.securityPressed]}
      >
        <View style={styles.securityIcon}>
          <Ionicons name="shield-checkmark-outline" size={18} color={colors.text2} />
        </View>
        <View style={styles.flex}>
          <AppText variant="bodyStrong">{t('profile.security')}</AppText>
          <AppText variant="meta" color={colors.text2}>
            {t('profile.securityHint')}
          </AppText>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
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
          <AppText variant="bodyStrong" weight={400}>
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
        <ListRow title={t('profile.darkTheme')} switchValue={theme === 'dark'} onSwitch={(on) => setTheme(on ? 'dark' : 'light')} />
      </ListGroup>

      <Button label={t('profile.signOut')} variant="danger" onPress={handleSignOut} />
    </Screen>
  );
}

const styles = createStyles(() => ({
  flex: { flex: 1, minWidth: 0, gap: 2 },
  section: { gap: space.md },
  balance: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  topUp: { minHeight: 44, paddingHorizontal: space.lg },
  securityCard: {
    minHeight: 64,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
  },
  securityPressed: { backgroundColor: colors.raised, transform: [{ scale: PRESS_SCALE }] },
  securityIcon: { width: 36, height: 36, borderRadius: radius.sm, backgroundColor: colors.raised, alignItems: 'center', justifyContent: 'center' },
  languageRow: { gap: space.sm, paddingVertical: space.md, borderTopWidth: 1, borderTopColor: colors.line },
}));
