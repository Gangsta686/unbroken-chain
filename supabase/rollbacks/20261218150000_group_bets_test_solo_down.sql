-- Undo 20261218150000_group_bets_test_solo.sql: every group needs 2 members again.
-- The status function keeps its 6-argument signature (callers pass p_min_members) but ignores
-- it. A lone test group that already started keeps running until it is finalized.
create or replace function public.group_bet_status(
  p_status text,
  p_closes_at timestamptz,
  p_ends_at timestamptz,
  p_members integer,
  p_now timestamptz,
  p_min_members integer default 2
)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_status in ('cancelled', 'finished') then p_status
    when p_now < p_closes_at then 'recruiting'
    when coalesce(p_members, 0) < 2 then 'cancelled'
    when p_now < p_ends_at then 'running'
    else 'finished'
  end;
$$;
