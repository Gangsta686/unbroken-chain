-- Undo 20261218101000_group_bets_cron.sql: stop the sweeper job.
-- The pg_cron extension itself is left installed (other jobs may use it later).
select cron.unschedule(jobid) from cron.job where jobname = 'sync-due-group-bets';
