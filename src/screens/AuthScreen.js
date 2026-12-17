import React, { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from '../components/AppText';
import { Button } from '../components/Button';
import { TextField } from '../components/Controls';
import { useSession } from '../state/SessionContext';
import { useLock } from '../state/LockContext';
import { colors, createStyles, radius, SCREEN_PADDING, space } from '../theme';

export function AuthScreen() {
  const { t, signIn, signUp, resetPassword } = useSession();
  const { markUnlocked } = useLock();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState('signIn');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState(null); // { kind: 'error' | 'info', text }
  const [isBusy, setBusy] = useState(false);
  const isSignUp = mode === 'signUp';

  const submit = async () => {
    setBusy(true);
    setMessage(null);
    // Typing the password proves who it is: do not ask for the fingerprint right after.
    // Done before the call because the session can arrive before the call returns.
    markUnlocked();
    const res = isSignUp ? await signUp({ name, email, password }) : await signIn({ email, password });
    setBusy(false);
    if (!res.ok) setMessage({ kind: 'error', text: t(res.errorKey) });
    else if (res.notice) setMessage({ kind: 'info', text: t(res.notice) });
  };

  const forgot = async () => {
    setMessage(null);
    const res = await resetPassword(email);
    setMessage(res.ok ? { kind: 'info', text: t('auth.resetSent', { email: email.trim() }) } : { kind: 'error', text: t(res.errorKey) });
  };

  const switchMode = () => {
    setMode(isSignUp ? 'signIn' : 'signUp');
    setMessage(null);
  };

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.fill}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 48, paddingBottom: insets.bottom + space.xxl }]}
      >
        <View style={styles.logo}>
          <Ionicons name="link" size={28} color={colors.greenText} />
        </View>
        <AppText variant="h1" accessibilityRole="header">
          Unbroken Chain
        </AppText>
        <AppText variant="body" color={colors.text2} style={styles.tagline}>
          {t('auth.tagline')}
        </AppText>

        <View style={styles.form}>
          {isSignUp ? (
            <TextField label={t('auth.name')} value={name} onChangeText={setName} autoCapitalize="words" maxLength={40} textContentType="name" />
          ) : null}
          <TextField
            label={t('auth.email')}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
          />
          <TextField
            label={t('auth.password')}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            textContentType={isSignUp ? 'newPassword' : 'password'}
            autoComplete={isSignUp ? 'new-password' : 'current-password'}
          />
          {message ? (
            <View accessibilityLiveRegion="polite" style={[styles.message, { backgroundColor: message.kind === 'error' ? colors.redSoft : colors.greenSoft }]}>
              <AppText variant="label" weight={500} color={message.kind === 'error' ? colors.redText : colors.greenText}>
                {message.text}
              </AppText>
            </View>
          ) : null}
          <Button label={isSignUp ? t('auth.signUp') : t('auth.signIn')} onPress={submit} isLoading={isBusy} />
          {!isSignUp ? (
            <Pressable accessibilityRole="button" onPress={forgot} style={styles.link}>
              <AppText variant="label" weight={400} color={colors.text2}>
                {t('auth.forgot')}
              </AppText>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" onPress={switchMode} style={styles.link}>
            <AppText variant="label">
              {isSignUp ? t('auth.toSignIn') : t('auth.toSignUp')}
            </AppText>
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = createStyles(() => ({
  fill: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: SCREEN_PADDING, gap: space.sm },
  logo: { width: 64, height: 64, borderRadius: radius.lg, backgroundColor: colors.greenSoft, alignItems: 'center', justifyContent: 'center', marginBottom: space.md },
  tagline: { marginBottom: space.lg },
  form: { gap: space.md },
  message: { borderRadius: radius.md, padding: space.md },
  link: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
}));
