-- Group bets: a test group starts with a single member.
-- Admins check the whole cycle alone, without a second account. Normal groups still need 2
-- people and are cancelled with refunds otherwise. A lone test member who finishes the week
-- gets the 10 back (nobody lost, so no share); one who drops out loses it, as in any group.
-- group_bet_status gains p_min_members (default 2): every existing 5-argument call keeps
-- meaning "at least 2"; the functions that may see a test group pass 1 for it.
-- Undo: supabase/rollbacks/20261218150000_group_bets_test_solo_down.sql
begin;

-- Function bodies are not tracked as dependencies, so the old signature can be swapped.
drop function if exists public.group_bet_status(text, timestamptz, timestamptz, integer, timestamptz);

-- Status as the clock sees it, whether or not group_bet_finalize has run yet.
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
    when coalesce(p_members, 0) < coalesce(p_min_members, 2) then 'cancelled'
    when p_now < p_ends_at then 'running'
    else 'finished'
  end;
$$;

-- Every member with the result as of p_now; a lone test group runs (see 20261218130000).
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
    select gb.id, gb.starts_at, gb.day_seconds, gb.is_test,
           public.group_bet_status(
             gb.status, gb.closes_at, gb.ends_at,
             (select count(*)::integer from public.group_bet_members x where x.group_id = gb.id),
             p_now,
             case when gb.is_test then 1 else 2 end) as eff
      from public.group_bets gb
     where gb.id = p_group_id
  ),
  gp as (
    -- Days already over: all 7 once the bet is finished, none before it starts.
    select g.*,
           case g.eff
             when 'finished' then 7
             when 'running' then least(greatest(public.group_bet_day_index(g.starts_at, p_now, g.day_seconds), 0), 7)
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
    select m.*, gp.eff, gp.is_test,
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
           when e.is_test then 0
           when e.eff = 'finished' and not e.missed and e.user_id is not null then 150
           else 0
         end,
         e.settled_at is not null
    from e cross join w;
$$;


-- Starts, cancels (with refunds) or pays out a group, once; a lone test group starts.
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
  win_xp integer;
begin
  select * into g from public.group_bets where id = p_group_id for update;
  if not found then raise exception 'group_not_found'; end if;
  if g.status in ('cancelled', 'finished') then return g.status; end if;
  if t < g.closes_at then return 'recruiting'; end if;

  win_xp := case when g.is_test then 0 else 150 end;

  select count(*)::integer, coalesce(sum(entry_fee), 0)::integer into n, total_fees
    from public.group_bet_members where group_id = g.id;

  -- Not enough people (a test group may run alone): cancel and give every fee back.
  if n < (case when g.is_test then 1 else 2 end) then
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


create or replace function public.get_my_group_bets()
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
  server_now timestamptz,   -- server clock, for countdowns on a phone with a wrong clock
  is_test boolean,          -- admin test group: 120 s recruitment, 300 s days, fee 10, no XP
  day_seconds integer,      -- length of one bet day: 86400, or 300 in a test group
  entry_fee integer         -- 500, or 10 in a test group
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
           public.group_bet_status(g.status, g.closes_at, g.ends_at, c.n, t,
                                   case when g.is_test then 1 else 2 end),
           g.created_at, g.closes_at, g.starts_at, g.ends_at,
           c.n, g.max_participants::integer,
           r.status, r.payout, to_jsonb(r.days),
           r.settled, clock_timestamp(),
           g.is_test, g.day_seconds, g.entry_fee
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
  if public.group_bet_status(g.status, g.closes_at, g.ends_at, n, t,
                              case when g.is_test then 1 else 2 end) <> 'running' then
    raise exception 'group_not_running';
  end if;

  d := public.group_bet_day_index(g.starts_at, t, g.day_seconds);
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
           public.group_bet_status(g.status, g.closes_at, g.ends_at, c.n, now(),
                                   case when g.is_test then 1 else 2 end),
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


revoke all on function public.group_bet_status(text, timestamptz, timestamptz, integer, timestamptz, integer) from public, anon, authenticated;
revoke all on function public.group_bet_member_results(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.group_bet_finalize(uuid) from public, anon, authenticated;
revoke all on function public.get_my_group_bets() from public, anon;
grant execute on function public.get_my_group_bets() to authenticated;
revoke all on function public.log_group_set(uuid, integer) from public, anon;
grant execute on function public.log_group_set(uuid, integer) to authenticated;
revoke all on function public.peek_group_bet(text) from public, anon;
grant execute on function public.peek_group_bet(text) to authenticated;

commit;
