-- Weekly bet: the calendar day of a bet is fixed by the time zone the player had when
-- joining. Before, log_challenge_set / settle_weekly_challenge used profiles.timezone,
-- which the player may change at any moment: switching between UTC+14 and UTC-12 let a
-- player log a missed day up to ~26 h late or fill days of the bet ahead of time.
-- Server-only change; the app does not need an update.

begin;

-- ---------------------------------------------------------------------------
-- 1. Time zone of each bet. Kept apart from weekly_challenge_participants because that
--    table is readable by every signed-in user, while a time zone is private.
-- ---------------------------------------------------------------------------
create table if not exists public.weekly_challenge_timezones (
  participant_id uuid primary key
    references public.weekly_challenge_participants(id) on delete cascade,
  timezone text not null,
  created_at timestamptz not null default now()
);

alter table public.weekly_challenge_timezones enable row level security;
-- No policies on purpose: only the functions below read or write it.
revoke all on public.weekly_challenge_timezones from public, anon, authenticated;

-- Bets made before this change keep the player's current profile time zone.
insert into public.weekly_challenge_timezones (participant_id, timezone)
select w.id, coalesce(p.timezone, 'UTC')
  from public.weekly_challenge_participants w
  left join public.profiles p on p.id = w.user_id
on conflict (participant_id) do nothing;

-- "Today" of one bet, in the time zone fixed when the player joined.
create or replace function public.participant_today(p_participant uuid)
returns date
language sql
stable
security definer
set search_path = public
as $$
  select (now() at time zone coalesce(
    (select t.timezone from public.weekly_challenge_timezones t
      where t.participant_id = p_participant),
    (select p.timezone from public.weekly_challenge_participants w
       join public.profiles p on p.id = w.user_id
      where w.id = p_participant),
    'UTC'))::date;
$$;

-- ---------------------------------------------------------------------------
-- 2. Joining stores the time zone (read once, under the same row lock as the balance).
-- ---------------------------------------------------------------------------
create or replace function public.join_weekly_challenge(
  participant_name text,
  target_week_start date,
  required_entry_fee integer default 500,
  max_participants integer default 10
)
returns table(
  participant_id uuid,
  participant_user_id uuid,
  participant_week_start date,
  participant_display_name text,
  participant_status text,
  participant_entry_fee integer,
  participant_joined_at timestamp with time zone,
  new_balance integer
)
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  requester uuid := auth.uid();
  clean_name text := left(btrim(coalesce(participant_name, '')), 40);
  current_balance integer;
  player_tz text;
  existing_count integer;
  today date;
  monday date;
  inserted_participant public.weekly_challenge_participants%rowtype;
  fixed_entry_fee constant integer := 500;
  fixed_max_participants constant integer := 10;
begin
  if requester is null then raise exception 'auth_required'; end if;
  if clean_name = '' then raise exception 'name_required'; end if;

  select balance, coalesce(timezone, 'UTC') into current_balance, player_tz
    from public.profiles where id = requester for update;
  if not found then raise exception 'profile_not_found'; end if;

  today := (now() at time zone player_tz)::date;
  monday := today - (extract(isodow from today)::integer - 1);
  -- A bet covers all seven days: join next week, or this week only on its Monday.
  if target_week_start is null
     or not (target_week_start = monday + 7 or (target_week_start = monday and today = monday)) then
    raise exception 'week_invalid';
  end if;

  if exists (select 1 from public.weekly_challenge_participants
             where user_id = requester and week_start = target_week_start) then
    raise exception 'already_joined';
  end if;
  if exists (select 1 from public.weekly_challenge_participants
             where week_start = target_week_start and lower(display_name) = lower(clean_name)) then
    raise exception 'name_taken';
  end if;
  select count(*) into existing_count from public.weekly_challenge_participants
   where week_start = target_week_start;
  if existing_count >= fixed_max_participants then raise exception 'challenge_full'; end if;
  if current_balance < fixed_entry_fee then raise exception 'insufficient_balance'; end if;

  update public.profiles set balance = balance - fixed_entry_fee
   where id = requester returning balance into current_balance;
  insert into public.weekly_challenge_participants (user_id, week_start, display_name, entry_fee)
  values (requester, target_week_start, clean_name, fixed_entry_fee)
  returning * into inserted_participant;
  insert into public.weekly_challenge_timezones (participant_id, timezone)
  values (inserted_participant.id, player_tz);

  return query select inserted_participant.id, inserted_participant.user_id, inserted_participant.week_start,
    inserted_participant.display_name, inserted_participant.status, inserted_participant.entry_fee,
    inserted_participant.joined_at, current_balance;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 3. Daily marks and settling use the bet's own "today".
-- ---------------------------------------------------------------------------
create or replace function public.log_challenge_set(p_week_start date, p_sets_done integer)
returns table(mark_date date, sets_done integer, completed boolean)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  requester uuid := auth.uid();
  today date;
  part public.weekly_challenge_participants%rowtype;
  clean_sets integer := least(greatest(coalesce(p_sets_done, 0), 0), 3);
  saved public.weekly_challenge_marks%rowtype;
begin
  if requester is null then raise exception 'auth_required'; end if;

  select * into part from public.weekly_challenge_participants
   where user_id = requester and week_start = p_week_start
   for update;
  if not found then raise exception 'not_joined'; end if;
  if part.status <> 'in_progress' or part.settled_at is not null then raise exception 'challenge_closed'; end if;

  today := public.participant_today(part.id);
  if today < p_week_start or today > p_week_start + 6 then raise exception 'week_not_active'; end if;
  if today > p_week_start and public.challenge_missed_days(part.id, p_week_start, today - 1) > 0 then
    raise exception 'already_out';
  end if;

  insert into public.weekly_challenge_marks as m (participant_id, mark_date, sets_done, completed, updated_at)
  values (part.id, today, clean_sets, clean_sets >= 3, now())
  on conflict (participant_id, mark_date)
  do update set sets_done = excluded.sets_done, completed = excluded.completed, updated_at = now()
  returning * into saved;

  return query select saved.mark_date, saved.sets_done::integer, saved.completed;
end;
$$;

-- Pays out once. Success: all seven days done (or approved by video review).
create or replace function public.settle_weekly_challenge(p_week_start date)
returns table(outcome text, payout integer, xp_awarded integer, new_balance integer)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  requester uuid := auth.uid();
  today date;
  part public.weekly_challenge_participants%rowtype;
  days_done integer;
  result text;
  paid integer := 0;
  bonus_xp integer := 0;
  lvl integer;
  bal integer;
  win_xp constant integer := 150;
begin
  if requester is null then raise exception 'auth_required'; end if;

  select * into part from public.weekly_challenge_participants
   where user_id = requester and week_start = p_week_start
   for update;
  if not found then raise exception 'not_joined'; end if;

  if part.settled_at is not null then
    return query select part.status, part.payout,
      case when part.status = 'success' then win_xp else 0 end,
      (select balance from public.profiles where id = requester);
    return;
  end if;

  today := public.participant_today(part.id);

  select count(*) into days_done from public.weekly_challenge_marks
   where participant_id = part.id and completed
     and mark_date between p_week_start and p_week_start + 6;

  if part.status = 'success' or days_done >= 7 then
    result := 'success';
  elsif today > p_week_start + 6
     or (today > p_week_start and public.challenge_missed_days(part.id, p_week_start, today - 1) > 0) then
    result := 'fail';
  else
    raise exception 'week_not_over';
  end if;

  select level into lvl from public.profiles where id = requester for update;
  if result = 'success' then
    paid := round(part.entry_fee * public.prize_multiplier(lvl))::integer;
    bonus_xp := win_xp;
  end if;

  update public.profiles
     set balance = balance + paid,
         xp = xp + bonus_xp,
         level = public.level_for_xp(xp + bonus_xp)
   where id = requester
  returning balance into bal;

  update public.weekly_challenge_participants
     set status = result, settled_at = now(), payout = paid
   where id = part.id;

  if result = 'success' then
    begin
      insert into public.activity_feed (user_id, display_name, kind, payload)
      values (requester, part.display_name, 'challenge_win',
              jsonb_build_object('week_start', p_week_start, 'payout', paid));
    exception when others then
      null; -- the feed is decoration; never block a payout on it
    end;
  end if;

  return query select result, paid, bonus_xp, bal;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Who may call what (create or replace keeps the existing grants of the RPCs).
-- ---------------------------------------------------------------------------
revoke all on function public.participant_today(uuid) from public, anon, authenticated;

commit;
