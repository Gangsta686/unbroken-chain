# Unbroken Chain

Habit tracker on Expo / React Native. A day counts by itself once every habit planned
for it is checked; a weekly bet lets you put 500 ₽ on yourself and win it back with a
level bonus.

## Run it

1. Copy `.env.example` to `.env` and fill `EXPO_PUBLIC_SUPABASE_URL` and
   `EXPO_PUBLIC_SUPABASE_ANON_KEY` (public values only).
2. `npm install`
   If `registry.npmjs.org` is unreachable from your network, install through a mirror
   and point the lockfile back to the official registry afterwards:
   `npm install --registry=https://repo.huaweicloud.com/repository/npm/`
3. `npm start` and open the app in Expo Go, or `npm run android`.
4. `npm test` runs the unit tests (`node --test`, no React Native needed).

## Project layout

```
App.js                 fonts, providers, error boundary
src/Root.js            config check → session restore → sign-in → app
src/MainShell.js       5 tabs + pushed screens (top-up, security), Android back button
src/state/             SessionContext (auth, language), DataContext (profile, habits, checks),
                       BetContext (weekly bet), ToastContext, reminders
src/screens/           Today, Habits, Bet, Rating, Profile, TopUp, Security, Auth
src/components/        design-system pieces (text, buttons, controls, sheets, tab bar)
src/theme.js           colors, radii, spacing, type scale of the approved pastel design
lib/                   pure logic with tests (streak, habits, xp, bet, payments, csv, i18n)
                       + thin wrappers (supabase, storage, notifications, export, haptics)
backend/               server code (Supabase), deployed from this folder
  supabase/migrations/ database changes (security hardening, server-side money)
  supabase/functions/  Edge Functions: create-invoice, payments-webhook
tests/                 unit tests
legacy/                the previous single-file App.js, kept for reference only
```

## Security model

- The app ships only the public Supabase URL and anon key. Row Level Security and
  column grants decide what a signed-in user may touch.
- Balance, XP, level, streaks and bet results are written **only** by server functions:
  `complete_habit`, `uncomplete_habit`, `join_weekly_challenge`, `log_challenge_set`,
  `settle_weekly_challenge` (see `backend/supabase/migrations/20261127200000_server_money.sql`).
  A profile update from the app can change only name, language, notifications and time zone.
- Top-ups: `create-invoice` creates the invoice, the provider pays, `payments-webhook`
  verifies the provider (CryptoCloud JWT + API re-check, Cryptomus signature, YooKassa API
  re-check) and calls the idempotent `confirm_payment`.
- On the device the session (refresh token) is kept in the iOS Keychain / Android Keystore
  (`lib/secureSessionStorage.js`), never in plain AsyncStorage; Android backups are off
  (`allowBackup: false`) and a reinstall on iOS wipes a session left in the Keychain.
- Optional app lock with fingerprint / Face ID / phone passcode (Profile → Security):
  locks on start and after a chosen time in the background, hides the screen in the app
  switcher (FLAG_SECURE on Android, blur on iOS) and always offers "sign in with password".
  Face ID needs a development or store build: Expo Go on iPhone cannot use it.
- `test-topup.ps1` runs a real small payment end to end; it asks for your password in the
  terminal and stores nothing.

## Deploying server code

```
cd backend
supabase db push                                   # migrations
supabase functions deploy create-invoice
supabase functions deploy payments-webhook --no-verify-jwt
```

Edge Function secrets are listed in `.env.example` (never put them in the app).
