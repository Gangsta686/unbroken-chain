-- Security hardening, part 2.
-- Balance, XP, level, streaks and bet results are written only by the server.
-- Needs app v1.1.0 (Unbroken Chain), which calls the functions below instead of
-- writing these columns itself. Older app builds will lose XP/payout writes.

begin;

-- ---------------------------------------------------------------------------
-- 1. The user's own calendar day ("today" depends on the time zone).
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists timezone text not null default 'UTC';

create or replace function public.normalize_profile_fields()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.timezone is null
     or not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    new.timezone := 'UTC';
  end if;
  if new.display_name is not null then
    new.display_name := nullif(left(btrim(new.display_name), 40), '');
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_normalize on public.profiles;
create trigger trg_profiles_normalize
  before insert or update of timezone, display_name on public.profiles
  for each row execute function public.normalize_profile_fields();

create or replace function public.user_today(p_user uuid)
returns date
language sql
stable
security definer
set search_path = public
as $$
  select (now() at time zone coalesce((select timezone from public.profiles where id = p_user), 'UTC'))::date;
$$;

-- ---------------------------------------------------------------------------
-- 2. XP and level math (mirrors lib/xp.js).
-- ---------------------------------------------------------------------------
create or replace function public.level_for_xp(p_xp integer)
returns integer
language plpgsql
immutable
as $$
declare
  total integer := greatest(coalesce(p_xp, 0), 0);
  lvl integer := greatest(1, floor((1 + sqrt(1 + 8 * total / 100.0)) / 2)::integer);
begin
  while 50 * (lvl + 1) * lvl <= total loop lvl := lvl + 1; end loop;
  while lvl > 1 and 50 * lvl * (lvl - 1) > total loop lvl := lvl - 1; end loop;
  return lvl;
end;
$$;

create or replace function public.prize_multiplier(p_level integer)
returns numeric
language sql
immutable
as $$
  select round(least(1 + 0.05 * (greatest(coalesce(p_level, 1), 1) - 1), 2.0), 2);
$$;

-- Days in a row with at least one done habit, ending at p_until.
-- With p_grace, an unfinished p_until does not break the chain (the day is still going).
create or replace function public.completion_streak(p_user uuid, p_until date, p_grace boolean default true)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  d date := p_until;
  n integer := 0;
begin
  if p_grace and not exists (
    select 1 from public.habit_completions
    where user_id = p_user and done_date = d and status = 'done'
  ) then
    d := d - 1;
  end if;
  while n < 3650 and exists (
    select 1 from public.habit_completions
    where user_id = p_user and done_date = d and status = 'done'
  ) loop
    n := n + 1;
    d := d - 1;
  end loop;
  return n;
end;
$$;

create or replace function public.refresh_profile_progress(p_user uuid, p_xp_delta integer)
returns table(total_xp integer, new_level integer, streak integer)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  s integer := public.completion_streak(p_user, public.user_today(p_user), true);
  t integer;
  l integer;
begin
  update public.profiles
     set xp = greatest(0, xp + p_xp_delta),
         level = public.level_for_xp(greatest(0, xp + p_xp_delta)),
         current_streak = s,
         best_streak = greatest(best_streak, s)
   where id = p_user
  returning xp, level into t, l;
  return query select t, l, s;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Habit checks go through the server, which awards XP with daily caps.
-- ---------------------------------------------------------------------------
create or replace function public.complete_habit(
  p_habit_id text,
  p_habit_title text,
  p_habit_category text,
  p_priority text,
  p_done_date date,
  p_note text default null,
  p_photo_url text default null
)
returns table(completion_id uuid, xp_awarded integer, total_xp integer, new_level integer, current_streak integer)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  requester uuid := auth.uid();
  today date;
  prior_streak integer;
  earned integer;
  earned_today integer;
  checks_today integer;
  new_row public.habit_completions%rowtype;
  progress record;
  max_xp_per_day constant integer := 300;
  max_checks_per_day constant integer := 30;
begin
  if requester is null then raise exception 'auth_required'; end if;
  if coalesce(btrim(p_habit_id), '') = '' or char_length(p_habit_id) > 64 then
    raise exception 'habit_invalid';
  end if;
  if p_photo_url is not null and p_photo_url !~ '^https://' then
    raise exception 'photo_invalid';
  end if;

  -- One check at a time per user, so the caps hold under parallel calls.
  perform 1 from public.profiles where id = requester for update;
  if not found then raise exception 'profile_not_found'; end if;

  today := public.user_today(requester);
  if p_done_date is null or p_done_date > today or p_done_date < today - 1 then
    raise exception 'date_invalid';
  end if;

  select count(*), coalesce(sum(hc.xp_awarded), 0)
    into checks_today, earned_today
    from public.habit_completions hc
   where hc.user_id = requester and hc.done_date = p_done_date;
  if checks_today >= max_checks_per_day then raise exception 'daily_limit'; end if;

  prior_streak := public.completion_streak(requester, p_done_date - 1, false);
  earned := (case p_priority when 'low' then 10 when 'high' then 20 else 15 end)
            + least(prior_streak * 2, 20);
  earned := greatest(0, least(earned, max_xp_per_day - earned_today));

  insert into public.habit_completions (
    user_id, habit_id, habit_title, habit_category, done_date, status, note, photo_url, xp_awarded
  )
  values (
    requester,
    btrim(p_habit_id),
    left(btrim(coalesce(p_habit_title, '')), 80),
    case when p_habit_category in ('health', 'sport', 'focus', 'sleep') then p_habit_category else 'health' end,
    p_done_date,
    'done',
    nullif(left(btrim(coalesce(p_note, '')), 280), ''),
    p_photo_url,
    earned
  )
  on conflict (user_id, habit_id, done_date) do nothing
  returning * into new_row;

  if new_row.id is null then raise exception 'already_done'; end if;

  select * into progress from public.refresh_profile_progress(requester, earned);
  return query select new_row.id, earned, progress.total_xp, progress.new_level, progress.streak;
end;
$$;

create or replace function public.uncomplete_habit(p_habit_id text, p_done_date date)
returns table(total_xp integer, new_level integer, current_streak integer)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  requester uuid := auth.uid();
  today date;
  removed public.habit_completions%rowtype;
  progress record;
begin
  if requester is null then raise exception 'auth_required'; end if;
  perform 1 from public.profiles where id = requester for update;
  if not found then raise exception 'profile_not_found'; end if;

  today := public.user_today(requester);
  if p_done_date is null or p_done_date > today or p_done_date < today - 1 then
    raise exception 'date_invalid';
  end if;

  delete from public.habit_completions
   where user_id = requester and habit_id = p_habit_id and done_date = p_done_date
  returning * into removed;
  if removed.id is null then raise exception 'not_found'; end if;

  select * into progress from public.refresh_profile_progress(requester, -coalesce(removed.xp_awarded, 0));
  return query select progress.total_xp, progress.new_level, progress.streak;
end;
$$;

-- ---------------------------------------------------------------------------
-- 4. Weekly bet: daily marks, joining, settling.
-- ---------------------------------------------------------------------------
alter table public.weekly_challenge_participants
  add column if not exists settled_at timestamptz,
  add column if not exists payout integer not null default 0;

create table if not exists public.weekly_challenge_marks (
  participant_id uuid not null references public.weekly_challenge_participants(id) on delete cascade,
  mark_date date not null,
  sets_done smallint not null default 0 check (sets_done between 0 and 3),
  completed boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (participant_id, mark_date)
);

alter table public.weekly_challenge_marks enable row level security;
drop policy if exists weekly_marks_select_authenticated on public.weekly_challenge_marks;
create policy weekly_marks_select_authenticated on public.weekly_challenge_marks
  for select to authenticated using (true);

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
  existing_count integer;
  today date;
  monday date;
  inserted_participant public.weekly_challenge_participants%rowtype;
  fixed_entry_fee constant integer := 500;
  fixed_max_participants constant integer := 10;
begin
  if requester is null then raise exception 'auth_required'; end if;
  if clean_name = '' then raise exception 'name_required'; end if;

  today := public.user_today(requester);
  monday := today - (extract(isodow from today)::integer - 1);
  -- A bet covers all seven days: join next week, or this week only on its Monday.
  if target_week_start is null
     or not (target_week_start = monday + 7 or (target_week_start = monday and today = monday)) then
    raise exception 'week_invalid';
  end if;

  select balance into current_balance from public.profiles where id = requester for update;
  if not found then raise exception 'profile_not_found'; end if;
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

  return query select inserted_participant.id, inserted_participant.user_id, inserted_participant.week_start,
    inserted_participant.display_name, inserted_participant.status, inserted_participant.entry_fee,
    inserted_participant.joined_at, current_balance;
end;
$function$;

-- Days of the week (before p_until) that the participant did not finish.
create or replace function public.challenge_missed_days(p_participant uuid, p_week_start date, p_until date)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::integer
    from generate_series(p_week_start::timestamp, least(p_until, p_week_start + 6)::timestamp, interval '1 day') d
   where not exists (
     select 1 from public.weekly_challenge_marks m
      where m.participant_id = p_participant and m.mark_date = d::date and m.completed
   );
$$;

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
  today := public.user_today(requester);

  select * into part from public.weekly_challenge_participants
   where user_id = requester and week_start = p_week_start
   for update;
  if not found then raise exception 'not_joined'; end if;
  if part.status <> 'in_progress' or part.settled_at is not null then raise exception 'challenge_closed'; end if;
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
  today := public.user_today(requester);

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
-- 5. Close direct writes to money and progress.
-- ---------------------------------------------------------------------------
revoke insert, update on public.profiles from anon, authenticated;
grant insert (id, display_name, language, theme, push_token, notifications_enabled, timezone)
  on public.profiles to authenticated;
grant update (display_name, language, theme, push_token, notifications_enabled, timezone)
  on public.profiles to authenticated;

revoke insert, update, delete on public.habit_completions from anon, authenticated;
drop policy if exists habit_completions_insert_own on public.habit_completions;
drop policy if exists habit_completions_update_own on public.habit_completions;
drop policy if exists habit_completions_delete_own on public.habit_completions;

revoke insert, update, delete on public.weekly_challenge_participants from anon, authenticated;
drop policy if exists weekly_participants_update_own on public.weekly_challenge_participants;

revoke all on public.weekly_challenge_marks from anon, authenticated;
grant select on public.weekly_challenge_marks to authenticated;

-- Private bets: joining must go through join_private_challenge_by_code (it charges the fee),
-- and the terms of a room cannot change after people have paid.
revoke insert, update, delete on public.private_challenge_participants from anon, authenticated;
drop policy if exists pcp_insert_self on public.private_challenge_participants;
drop policy if exists pcp_update_self on public.private_challenge_participants;
revoke insert, update, delete on public.private_challenges from anon, authenticated;
drop policy if exists private_challenges_insert_owner on public.private_challenges;
drop policy if exists private_challenges_update_owner on public.private_challenges;

-- ---------------------------------------------------------------------------
-- 6. Who may call what. Supabase grants EXECUTE on new functions to anon and
--    authenticated by default, so every function is set explicitly.
-- ---------------------------------------------------------------------------
revoke all on function public.user_today(uuid) from public, anon, authenticated;
revoke all on function public.completion_streak(uuid, date, boolean) from public, anon, authenticated;
revoke all on function public.refresh_profile_progress(uuid, integer) from public, anon, authenticated;
revoke all on function public.challenge_missed_days(uuid, date, date) from public, anon, authenticated;
revoke all on function public.level_for_xp(integer) from public, anon;
revoke all on function public.prize_multiplier(integer) from public, anon;

revoke all on function public.complete_habit(text, text, text, text, date, text, text) from public, anon;
grant execute on function public.complete_habit(text, text, text, text, date, text, text) to authenticated;
revoke all on function public.uncomplete_habit(text, date) from public, anon;
grant execute on function public.uncomplete_habit(text, date) to authenticated;
revoke all on function public.log_challenge_set(date, integer) from public, anon;
grant execute on function public.log_challenge_set(date, integer) to authenticated;
revoke all on function public.settle_weekly_challenge(date) from public, anon;
grant execute on function public.settle_weekly_challenge(date) to authenticated;
revoke all on function public.join_weekly_challenge(text, date, integer, integer) from public, anon;
grant execute on function public.join_weekly_challenge(text, date, integer, integer) to authenticated;

commit;
