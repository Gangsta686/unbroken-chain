-- Undo 20261218100000_group_bets.sql.
-- DESTRUCTIVE: drops the group bet tables with every stake, mark and payout record.
-- Run only while no real money sits in group bets: it locks the tables first (so nobody can
-- pay a fee in between) and refuses to go on if any member's stake is still held (not
-- refunded or paid out). Undo the cron file first.

begin;

do $$
begin
  if to_regclass('public.group_bets') is not null then
    lock table public.group_bets, public.group_bet_members, public.group_bet_marks
      in access exclusive mode;
    if exists (select 1 from public.group_bet_members where settled_at is null) then
      raise exception 'group bets still hold stakes: finalize or refund them before dropping';
    end if;
  end if;
end $$;

drop function if exists public.sync_due_group_bets();
drop function if exists public.sync_group_bet(uuid);
drop function if exists public.log_group_set(uuid, integer);
drop function if exists public.get_group_bet_members(uuid);
drop function if exists public.get_my_group_bets();
drop function if exists public.list_open_group_bets();
drop function if exists public.join_group_bet(text, text);
drop function if exists public.create_group_bet(integer, text);
drop function if exists public.group_bet_finalize(uuid);
drop function if exists public.group_bet_member_results(uuid, timestamptz);
drop function if exists public.group_bet_user_busy(uuid, timestamptz);
drop function if exists public.group_bet_random_code();
drop function if exists public.group_bet_clean_name(text);
drop function if exists public.group_bet_day_index(timestamptz, timestamptz);
drop function if exists public.group_bet_status(text, timestamptz, timestamptz, integer, timestamptz);

-- Dropping the tables also drops their triggers.
drop table if exists public.group_bet_marks;
drop table if exists public.group_bet_members;
drop table if exists public.group_bets;

drop function if exists public.group_bet_members_anonymize();
drop function if exists public.group_bets_anonymize_creator();

commit;
