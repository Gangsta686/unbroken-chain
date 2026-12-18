-- Group bets: sweep overdue groups every 5 minutes with pg_cron.
-- OPTIONAL. The group bet logic is correct without it (status follows the clock and the app
-- calls sync_group_bet); this only makes refunds and payouts arrive even if nobody opens the
-- app. Needs 20261218100000_group_bets.sql. Whether and when to apply it is decided separately.
-- Undo: supabase/rollbacks/20261218101000_group_bets_cron_down.sql

-- As in the Supabase docs (Integrations -> Cron does the same from the dashboard).
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

-- cron.schedule with a job name updates the job if it already exists, so this is re-runnable.
select cron.schedule(
  'sync-due-group-bets',
  '*/5 * * * *',
  $$select public.sync_due_group_bets()$$
);
