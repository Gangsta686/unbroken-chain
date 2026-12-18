# Unbroken Chain: project map

Habit tracker: Expo SDK 54, React Native 0.81.5 (old architecture), React 19, plain JS.
Backend: Supabase (Postgres, RLS, SQL functions, pg_cron). Interface in Russian (ru + en).
Working branch: `design/unslop`.

## Where things are

| Area | Files |
|---|---|
| Entry and shell | `App.js`, `src/Root.js`, `src/MainShell.js` (tabs and overlays) |
| Screens | `src/screens/*Screen.js`; large screens split into `*Parts.js` |
| State (React context) | `src/state/*Context.js` (session, data, bet, group bets, theme, toasts, lock) |
| Pure logic (tested) | `lib/*.js`: habits, streak, xp, achievements, heatmap, groupBetUtils |
| Server calls | `lib/api.js` (all `rpc(...)` calls), `lib/supabase.js` |
| Texts | `lib/strings.js` (ru and en side by side), `lib/i18n.js` |
| Theme | `src/theme.js`: `colors`, `space`, `radius`, `createStyles`, `themed`; light and dark |
| Shared UI | `src/components/` (Button, Sheet, Controls, Medal, TabBar, ...) |
| Tests | `tests/*.test.js` (`node --test`, no React Native) |
| Database | `supabase/migrations/` (one file per change), `supabase/rollbacks/`, `supabase/checks/` |
| Edge functions | `supabase/functions/` (payments: create-invoice, payments-webhook) |
| Invite web page | `pages/` (published from branch `gh-pages`) |

Features:
- **Weekly bet:** `src/screens/BetScreen.js`, `BetParts.js`, `src/state/BetContext.js`.
- **Group bets:**
  - logic in `lib/groupBetUtils.js`;
  - state in `src/state/GroupBetContext.js`;
  - UI in `src/screens/GroupBetTab.js` and `GroupBetParts.js`;
  - notifications in `lib/groupBetNotifications.js`;
  - invite links in `lib/groupBetLinks.js`;
  - SQL in migrations `20261218100000` to `20261218140000`.
- **Camera rep counting:** `src/screens/CoachScreen.js`, `CoachGate.js`, `lib/exerciseCoach.js`, `modules/pose-landmarks/`.

## Reading cheaply

- Search first (`grep -n`), then read only the lines you need.
- These files are large, so read them in ranges:
  - `lib/exerciseCoach.js` (1300 lines);
  - `lib/strings.js` (1200);
  - `src/screens/GroupBetParts.js` (1000);
  - `lib/groupBetUtils.js` and `src/state/GroupBetContext.js` (650 each);
  - `supabase/migrations/20261218100000_group_bets.sql` (900).
- Ignore `node_modules/`, `.preview/`, `assets/`, the `*.ps1` and `*.bat` scripts (old Windows helpers), and `docs/project/` (not maintained).

## Commands

- Unit tests: `npm test`
- Bundle check: `npx expo export --platform android`. Afterwards, revert `metro.config.js` with `git checkout` if it was touched.
- Group-bet SQL checks run against a throwaway local Postgres only, never against production:
  `service postgresql start; bash supabase/checks/group_bets/run.sh`
- APK (cloud session):
  `EXPO_TOKEN=proxy-injected NODE_USE_ENV_PROXY=1 CI=1 npx -y eas-cli@latest build -p android --profile preview --non-interactive --no-wait`

## Rules

- **Money:**
  - Balance changes happen only in SQL `security definer` functions with `set search_path`, with row locks.
  - The client never writes balances.
  - Tables have RLS on.
  - Users call functions; they never read the tables directly.
- **Migrations:**
  - A new change gets a new migration file.
  - Never edit a migration that is already applied in production.
  - Every migration must be safe to run twice.
  - Add a rollback in `supabase/rollbacks/`.
- **Texts:**
  - Every text goes in `lib/strings.js`, in both ru and en.
  - Address the user with «вы».
  - No «!», and no period at the end of short labels.
- **Design (unslop):**
  - Quiet neutral surfaces and one accent.
  - No gradients, glows or emoji in the interface.
  - Spacing on a 4px grid.
  - Font weights 400 to 600.
- **Secrets:**
  - Do not read or print `.env` or `.supabase-token.local`.
  - Do not commit personal emails or tokens.
