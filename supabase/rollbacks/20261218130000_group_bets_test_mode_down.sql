-- Undo 20261218130000_group_bets_test_mode.sql: back to the functions and constraints of
-- 20261218100000_group_bets.sql (copied from it verbatim below).
-- Refuses while any test group exists: the old constraints cannot hold them. Settled test
-- groups (stakes of 10) have to be removed by hand first, after a decision to do so.

begin;

do $$
begin
  if to_regclass('public.group_bets') is null then
    raise exception 'group bets are not installed';
  end if;
  lock table public.group_bets, public.group_bet_members, public.group_bet_marks
    in access exclusive mode;
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'group_bets' and column_name = 'is_test')
     and exists (select 1 from public.group_bets where is_test) then
    raise exception 'test groups exist: remove them before undoing the test mode';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Functions as in 20261218100000_group_bets.sql.
-- ---------------------------------------------------------------------------
create or replace function public.group_bet_day_index(p_starts_at timestamptz, p_now timestamptz)
returns integer
language sql
immutable
set search_path = ''
as $$
  select floor(extract(epoch from (p_now - p_starts_at)) / 86400)::integer;
$$;

create or replace function public.group_bet_user_busy(p_user uuid, p_now timestamptz)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
      from public.group_bet_members m
      join public.group_bets g on g.id = m.group_id
     cross join lateral (
       select public.group_bet_status(
                g.status, g.closes_at, g.ends_at,
                (select count(*)::integer from public.group_bet_members x where x.group_id = g.id),
                p_now) as eff
     ) s
     where m.user_id = p_user
       and m.settled_at is null
       and g.status in ('recruiting', 'running')
       and s.eff in ('recruiting', 'running')
       -- Out: a day already over with fewer than 3 sets (same rule as log_group_set).
       and not (
         s.eff = 'running'
         and exists (
           select 1
             from generate_series(0, public.group_bet_day_index(g.starts_at, p_now) - 1) d
             left join public.group_bet_marks mk on mk.member_id = m.id and mk.day_index = d
            where coalesce(mk.sets_done, 0) < 3
         )
       )
  );
$$;

create or replace function public.group_bet_member_results(p_group_id uuid, p_now timestamptz)
returns table(
  member_id uuid,
  user_id uuid,
  display_name text,
  entry_fee integer,
  joined_at timestamptz,
  days integer[],
  days_completed integer,
  status text,
  payout integer,
  xp integer,
  settled boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with g as (
    select gb.id, gb.starts_at,
           public.group_bet_status(
             gb.status, gb.closes_at, gb.ends_at,
             (select count(*)::integer from public.group_bet_members x where x.group_id = gb.id),
             p_now) as eff
      from public.group_bets gb
     where gb.id = p_group_id
  ),
  gp as (
    -- Days already over: all 7 once the bet is finished, none before it starts.
    select g.*,
           case g.eff
             when 'finished' then 7
             when 'running' then least(greatest(public.group_bet_day_index(g.starts_at, p_now), 0), 7)
             else 0
           end as past_days
      from g
  ),
  m as (
    select mb.*,
           array(
             select coalesce(mk.sets_done, 0)::integer
               from generate_series(0, 6) d
               left join public.group_bet_marks mk on mk.member_id = mb.id and mk.day_index = d
              order by d
           ) as days
      from public.group_bet_members mb
     where mb.group_id = p_group_id
  ),
  e as (
    select m.*, gp.eff,
           (select count(*)::integer from unnest(m.days) s where s >= 3) as done,
           exists (select 1 from generate_series(1, gp.past_days) i where m.days[i] < 3) as missed
      from m cross join gp
  ),
  w as (
    select count(*) filter (where e.eff = 'finished' and not e.missed and e.user_id is not null)::integer
             as winners,
           coalesce(sum(e.entry_fee) filter (where e.eff = 'finished' and (e.missed or e.user_id is null)), 0)::integer
             as pool
      from e
  )
  select e.id,
         e.user_id,
         e.display_name,
         e.entry_fee,
         e.joined_at,
         e.days,
         e.done,
         case
           when e.settled_at is not null then e.status
           when e.eff = 'recruiting' then 'active'
           when e.eff = 'cancelled' then 'refunded'
           when e.eff = 'running' then case when e.missed then 'out' else 'active' end
           when not e.missed and e.user_id is not null then 'won'
           else 'lost'
         end,
         case
           when e.settled_at is not null then e.payout
           when e.eff = 'cancelled' then case when e.user_id is null then 0 else e.entry_fee end
           when e.eff = 'finished' and not e.missed and e.user_id is not null
             then e.entry_fee + coalesce(w.pool / nullif(w.winners, 0), 0)
           else 0
         end,
         case
           when e.settled_at is not null then e.xp_awarded
           when e.eff = 'finished' and not e.missed and e.user_id is not null then 150
           else 0
         end,
         e.settled_at is not null
    from e cross join w;
$$;

create or replace function public.group_bet_finalize(p_group_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.group_bets%rowtype;
  t timestamptz := now();
  n integer;
  r record;
  paid integer;
  bonus integer;
  total_fees integer;
  total_paid integer := 0;
  winners integer := 0;
  pool integer := 0;
  win_xp constant integer := 150;
begin
  select * into g from public.group_bets where id = p_group_id for update;
  if not found then raise exception 'group_not_found'; end if;
  if g.status in ('cancelled', 'finished') then return g.status; end if;
  if t < g.closes_at then return 'recruiting'; end if;

  select count(*)::integer, coalesce(sum(entry_fee), 0)::integer into n, total_fees
    from public.group_bet_members where group_id = g.id;

  -- Not enough people: cancel and give every fee back.
  if n < 2 then
    for r in
      select m.id, m.user_id, m.entry_fee
        from public.group_bet_members m
       where m.group_id = g.id
       order by m.user_id nulls last, m.id
    loop
      paid := 0;
      if r.user_id is not null then
        update public.profiles set balance = balance + r.entry_fee where id = r.user_id;
        if found then paid := r.entry_fee; end if;
      end if;
      update public.group_bet_members
         set status = 'refunded', payout = paid, settled_at = t
       where id = r.id;
      total_paid := total_paid + paid;
    end loop;

    update public.group_bets
       set status = 'cancelled', settled_at = t,
           winners_count = 0, prize_pool = 0, house_take = total_fees - total_paid
     where id = g.id;
    return 'cancelled';
  end if;

  if g.status = 'recruiting' then
    update public.group_bets set status = 'running' where id = g.id;
  end if;
  if t < g.ends_at then return 'running'; end if;

  -- The week is over: shared pot.
  for r in
    select * from public.group_bet_member_results(g.id, t) res
     order by res.user_id nulls last, res.member_id
  loop
    paid := 0;
    bonus := 0;
    if r.status = 'won' then
      winners := winners + 1;
      update public.profiles
         set balance = balance + r.payout,
             xp = xp + win_xp,
             level = public.level_for_xp(xp + win_xp)
       where id = r.user_id;
      if found then
        paid := r.payout;
        bonus := win_xp;
      end if;
    else
      pool := pool + r.entry_fee;
    end if;
    update public.group_bet_members
       set status = case when r.status = 'won' then 'won' else 'lost' end,
           payout = paid, xp_awarded = bonus, settled_at = t
     where id = r.member_id;
    total_paid := total_paid + paid;
  end loop;

  update public.group_bets
     set status = 'finished', settled_at = t,
         winners_count = winners,
         prize_pool = case when winners > 0 then pool else 0 end,
         house_take = total_fees - total_paid
   where id = g.id;
  return 'finished';
end;
$$;

create or replace function public.create_group_bet(p_join_hours integer, p_display_name text)
returns table(group_id uuid, invite_code text, closes_at timestamptz, new_balance integer)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  requester uuid := auth.uid();
  t timestamptz := now();
  bal integer;
  profile_name text;
  clean_name text;
  new_group public.group_bets%rowtype;
  attempts integer := 0;
  fixed_entry_fee constant integer := 500;
  fixed_max_participants constant integer := 10;
  max_groups_per_day constant integer := 3;
begin
  if requester is null then raise exception 'auth_required'; end if;
  if p_join_hours is null or p_join_hours not in (3, 4) then
    raise exception 'invalid_join_hours';
  end if;

  -- One money operation per user at a time.
  select p.balance, p.display_name into bal, profile_name
    from public.profiles p where p.id = requester for update;
  if not found then raise exception 'profile_not_found'; end if;

  -- Hold the user's open memberships, so a set logged at the very end of a day
  -- (log_group_set locks the same row) cannot make them active again while we decide.
  perform 1 from public.group_bet_members m
   where m.user_id = requester and m.settled_at is null
   for update;
  if public.group_bet_user_busy(requester, t) then raise exception 'already_in_group_bet'; end if;
  if (select count(*) from public.group_bets gb
       where gb.creator_id = requester and gb.created_at > t - interval '24 hours') >= max_groups_per_day then
    raise exception 'too_many_groups';
  end if;
  if bal < fixed_entry_fee then raise exception 'insufficient_balance'; end if;

  clean_name := coalesce(public.group_bet_clean_name(p_display_name),
                         public.group_bet_clean_name(profile_name), 'Игрок');

  update public.profiles p set balance = p.balance - fixed_entry_fee
   where p.id = requester returning p.balance into bal;

  loop
    begin
      insert into public.group_bets as gb (
        invite_code, creator_id, creator_name, join_hours, entry_fee, max_participants,
        created_at, closes_at, starts_at, ends_at
      )
      values (
        public.group_bet_random_code(), requester, clean_name, p_join_hours,
        fixed_entry_fee, fixed_max_participants,
        t, t + make_interval(hours => p_join_hours), t + make_interval(hours => p_join_hours),
        t + make_interval(hours => p_join_hours + 168)
      )
      returning * into new_group;
      exit;
    exception when unique_violation then
      attempts := attempts + 1;
      if attempts >= 10 then raise; end if;
    end;
  end loop;

  insert into public.group_bet_members as gm (group_id, user_id, display_name, entry_fee, joined_at)
  values (new_group.id, requester, clean_name, fixed_entry_fee, t);

  return query select new_group.id, new_group.invite_code, new_group.closes_at, bal;
end;
$$;

create or replace function public.join_group_bet(p_code text, p_display_name text)
returns table(group_id uuid, closes_at timestamptz, new_balance integer)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  requester uuid := auth.uid();
  t timestamptz := now();
  clean_code text := upper(btrim(coalesce(p_code, '')));
  g public.group_bets%rowtype;
  n integer;
  bal integer;
  profile_name text;
  clean_name text;
begin
  if requester is null then raise exception 'auth_required'; end if;
  if clean_code !~ '^[A-HJKMNP-Z2-9]{6}$' then raise exception 'group_not_found'; end if;

  -- The group row lock serialises joins, so the last seat goes to one person only.
  select * into g from public.group_bets gb where gb.invite_code = clean_code for update;
  if not found then raise exception 'group_not_found'; end if;
  -- A member who opens the link again is told so, even after recruitment has closed.
  if exists (select 1 from public.group_bet_members m
              where m.group_id = g.id and m.user_id = requester) then
    raise exception 'already_joined';
  end if;
  if g.status <> 'recruiting' or t >= g.closes_at then raise exception 'recruitment_closed'; end if;
  select count(*)::integer into n from public.group_bet_members m where m.group_id = g.id;
  if n >= g.max_participants then raise exception 'group_full'; end if;

  select p.balance, p.display_name into bal, profile_name
    from public.profiles p where p.id = requester for update;
  if not found then raise exception 'profile_not_found'; end if;
  -- Same as in create_group_bet: no set may land in another group while we decide.
  perform 1 from public.group_bet_members m
   where m.user_id = requester and m.settled_at is null
   for update;
  if public.group_bet_user_busy(requester, t) then raise exception 'already_in_group_bet'; end if;
  if bal < g.entry_fee then raise exception 'insufficient_balance'; end if;

  clean_name := coalesce(public.group_bet_clean_name(p_display_name),
                         public.group_bet_clean_name(profile_name), 'Игрок');

  update public.profiles p set balance = p.balance - g.entry_fee
   where p.id = requester returning p.balance into bal;
  insert into public.group_bet_members as gm (group_id, user_id, display_name, entry_fee, joined_at)
  values (g.id, requester, clean_name, g.entry_fee, t);

  return query select g.id, g.closes_at, bal;
end;
$$;

create or replace function public.list_open_group_bets()
returns table(
  group_id uuid,
  invite_code text,
  creator_name text,
  participants integer,
  max_participants integer,
  closes_at timestamptz,
  is_member boolean
)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  requester uuid := auth.uid();
begin
  if requester is null then raise exception 'auth_required'; end if;
  return query
    select g.id, g.invite_code, g.creator_name, c.n, g.max_participants::integer, g.closes_at,
           exists (select 1 from public.group_bet_members m
                    where m.group_id = g.id and m.user_id = requester)
      from public.group_bets g
     cross join lateral (
       select count(*)::integer as n from public.group_bet_members x where x.group_id = g.id
     ) c
     where g.status = 'recruiting'
       and g.closes_at > now()
       and c.n < g.max_participants
     -- Groups that already have people first; lone groups sink to the bottom,
     -- newest lone groups first so a burst of old empty groups cannot hide a fresh one.
     order by c.n desc, case when c.n = 1 then g.created_at end desc nulls last, g.closes_at asc, g.id
     limit 50;
end;
$$;

drop function if exists public.get_my_group_bets();
create function public.get_my_group_bets()
returns table(
  group_id uuid,
  invite_code text,
  status text,
  created_at timestamptz,
  closes_at timestamptz,
  starts_at timestamptz,
  ends_at timestamptz,
  participants integer,
  max_participants integer,
  my_status text,
  my_payout integer,
  my_days jsonb,
  my_settled boolean,       -- my money for this group is final: paid, refunded or lost
  server_now timestamptz    -- server clock, for countdowns on a phone with a wrong clock
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  requester uuid := auth.uid();
  t timestamptz := now();
begin
  if requester is null then raise exception 'auth_required'; end if;
  return query
    select g.id, g.invite_code,
           public.group_bet_status(g.status, g.closes_at, g.ends_at, c.n, t),
           g.created_at, g.closes_at, g.starts_at, g.ends_at,
           c.n, g.max_participants::integer,
           r.status, r.payout, to_jsonb(r.days),
           r.settled, clock_timestamp()
      from public.group_bet_members me
      join public.group_bets g on g.id = me.group_id
     cross join lateral (
       select count(*)::integer as n from public.group_bet_members x where x.group_id = g.id
     ) c
     cross join lateral public.group_bet_member_results(g.id, t) r
     where me.user_id = requester
       and r.member_id = me.id
       -- Last 30 days, plus anything still waiting for its payout or refund.
       and (g.created_at > t - interval '30 days' or me.settled_at is null)
     order by g.created_at desc, g.id;
end;
$$;

create or replace function public.log_group_set(p_group_id uuid, p_sets_done integer)
returns table(day_index integer, sets_done integer, completed boolean)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  requester uuid := auth.uid();
  t timestamptz;
  g public.group_bets%rowtype;
  mem public.group_bet_members%rowtype;
  n integer;
  d integer;
  cur public.group_bet_marks%rowtype;
  cur_sets integer := 0;
  times timestamptz[] := '{}';
  last_increase timestamptz;
  saved public.group_bet_marks%rowtype;
  min_gap constant interval := interval '10 seconds';
  max_times constant integer := 50;
begin
  if requester is null then raise exception 'auth_required'; end if;
  if p_sets_done is null or p_sets_done < 0 or p_sets_done > 3 then
    raise exception 'invalid_sets';
  end if;

  -- Share lock: marks wait for a running payout, and a payout waits for marks in flight.
  select * into g from public.group_bets gb where gb.id = p_group_id for share;
  if not found then raise exception 'group_not_found'; end if;
  -- The member row lock also serialises this call with create/join_group_bet of the same user.
  select * into mem from public.group_bet_members m
   where m.group_id = g.id and m.user_id = requester
   for update;
  if not found then raise exception 'not_a_member'; end if;

  -- Read the clock only now, after the locks: a call that waited past the end of a day must
  -- not log that day (now() would still be the start of this transaction).
  t := clock_timestamp();

  select count(*)::integer into n from public.group_bet_members m where m.group_id = g.id;
  if public.group_bet_status(g.status, g.closes_at, g.ends_at, n, t) <> 'running' then
    raise exception 'group_not_running';
  end if;

  d := public.group_bet_day_index(g.starts_at, t);
  if d > 0 and exists (
    select 1
      from generate_series(0, d - 1) x
      left join public.group_bet_marks mk on mk.member_id = mem.id and mk.day_index = x
     where coalesce(mk.sets_done, 0) < 3
  ) then
    raise exception 'participant_out';
  end if;

  select * into cur from public.group_bet_marks mk where mk.member_id = mem.id and mk.day_index = d;
  if found then
    cur_sets := cur.sets_done;
    times := cur.set_times;
  end if;

  if p_sets_done > cur_sets + 1 then raise exception 'invalid_sets'; end if;
  if p_sets_done > cur_sets then
    select max(st) into last_increase
      from public.group_bet_marks mk, unnest(mk.set_times) st
     where mk.member_id = mem.id;
    if last_increase is not null and t < last_increase + min_gap then
      raise exception 'set_too_soon';
    end if;
    times := times || t;
    if cardinality(times) > max_times then
      times := times[cardinality(times) - max_times + 1:];
    end if;
  end if;

  insert into public.group_bet_marks as mk (member_id, day_index, sets_done, set_times, updated_at)
  values (mem.id, d, p_sets_done, times, t)
  on conflict on constraint group_bet_marks_pkey
  do update set sets_done = excluded.sets_done, set_times = excluded.set_times,
                updated_at = excluded.updated_at
  returning * into saved;

  return query select saved.day_index::integer, saved.sets_done::integer, saved.completed;
end;
$$;

drop function if exists public.group_bet_day_index(timestamptz, timestamptz, integer);

-- ---------------------------------------------------------------------------
-- 2. Constraints and columns as before.
-- ---------------------------------------------------------------------------
alter table public.group_bets drop constraint if exists group_bets_mode_check;
alter table public.group_bets drop constraint if exists group_bets_join_hours_check;
alter table public.group_bets add constraint group_bets_join_hours_check check (join_hours in (3, 4));
alter table public.group_bets drop constraint if exists group_bets_closes_at_check;
alter table public.group_bets add constraint group_bets_closes_at_check
  check (extract(epoch from (closes_at - created_at)) = join_hours * 3600);
alter table public.group_bets drop constraint if exists group_bets_ends_at_check;
alter table public.group_bets add constraint group_bets_ends_at_check
  check (extract(epoch from (ends_at - starts_at)) = 7 * 24 * 3600);
alter table public.group_bets drop column if exists is_test;
alter table public.group_bets drop column if exists join_seconds;
alter table public.group_bets drop column if exists day_seconds;

-- ---------------------------------------------------------------------------
-- 3. Privileges as in 20261218100000_group_bets.sql.
-- ---------------------------------------------------------------------------
revoke all on function public.group_bet_day_index(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.group_bet_user_busy(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.group_bet_member_results(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.group_bet_finalize(uuid) from public, anon, authenticated;
revoke all on function public.get_my_group_bets() from public, anon;
grant execute on function public.get_my_group_bets() to authenticated;

commit;
