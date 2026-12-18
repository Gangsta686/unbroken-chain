-- Group bets: look at a group by its invite code before joining.
-- The join sheet needs the fee and the mode of the group behind a code: a test group
-- (20261218130000_group_bets_test_mode.sql) costs 10, not 500, and may be joined while the
-- user plays in a normal group. Shows only what list_open_group_bets already shows for
-- normal groups (creator name, member count, closing time) plus the mode; never member names.
-- Knowing the code is the invitation, as in join_group_bet.
-- Undo: supabase/rollbacks/20261218140000_group_bets_peek_down.sql
begin;

create or replace function public.peek_group_bet(p_code text)
returns table(
  group_id uuid,
  invite_code text,
  creator_name text,
  status text,              -- recruiting | running | finished | cancelled, by the clock
  participants integer,
  max_participants integer,
  closes_at timestamptz,
  entry_fee integer,        -- 500, or 10 in a test group
  is_test boolean,
  day_seconds integer,      -- 86400, or 300 in a test group
  is_member boolean,
  server_now timestamptz
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  requester uuid := auth.uid();
  clean_code text := upper(btrim(coalesce(p_code, '')));
begin
  if requester is null then raise exception 'auth_required'; end if;
  if clean_code !~ '^[A-HJKMNP-Z2-9]{6}$' then raise exception 'group_not_found'; end if;
  return query
    select g.id, g.invite_code, g.creator_name,
           public.group_bet_status(g.status, g.closes_at, g.ends_at, c.n, now()),
           c.n, g.max_participants::integer, g.closes_at, g.entry_fee, g.is_test, g.day_seconds,
           exists (select 1 from public.group_bet_members m
                    where m.group_id = g.id and m.user_id = requester),
           clock_timestamp()
      from public.group_bets g
     cross join lateral (
       select count(*)::integer as n from public.group_bet_members x where x.group_id = g.id
     ) c
     where g.invite_code = clean_code;
  if not found then raise exception 'group_not_found'; end if;
end;
$$;

revoke all on function public.peek_group_bet(text) from public, anon;
grant execute on function public.peek_group_bet(text) to authenticated;

commit;
