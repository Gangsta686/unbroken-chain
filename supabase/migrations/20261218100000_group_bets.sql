-- Group bets ("групповое пари").
-- Anyone opens a group, others join for 3 or 4 hours (by invite code or from the public
-- list), then the group closes by itself and the 7-day bet starts right away, so nobody
-- waits for the next Monday.
--
-- Rules:
--   * entry fee is always 500, the creator joins (and pays) at once; at most 10 members;
--   * closes_at = created_at + join_hours, starts_at = closes_at, ends_at = starts_at + 168 h;
--   * fewer than 2 members at closes_at: the group is cancelled and every fee is refunded;
--   * day d (0..6) is [starts_at + d*24h, starts_at + (d+1)*24h); a member needs 3 sets a day
--     and is out after any past day with fewer than 3; sets are logged for the current day only;
--   * shared pot: everyone who did all 7 days gets the own fee back plus an equal share of the
--     fees of those who did not (integer division, the remainder stays with the app);
--     nobody did it: the fees stay with the app; winners also get 150 XP;
--   * a user is an active member of at most one recruiting or running group at a time; a member
--     who is already out may open or join a new group (the weekly bet is apart);
--   * a user opens at most 3 groups in any 24 hours;
--   * sets go up by one per call, at least 10 seconds apart; every increase is timestamped.
--
-- Closing does not depend on a scheduler: the effective status is computed from the clock
-- (joining after closes_at is refused, the public list filters by time), and starting,
-- cancelling with refunds and paying out are done by group_bet_finalize, which is idempotent
-- and called from sync_group_bet (the app) and sync_due_group_bets (pg_cron, separate file).
--
-- Money is moved only here, under row locks. Lock order everywhere: group row(s), then the
-- profile, then member rows. Clients cannot read or write the new tables directly: every
-- read and write goes through the SECURITY DEFINER functions below.

begin;

-- ---------------------------------------------------------------------------
-- 1. Tables.
-- ---------------------------------------------------------------------------
create table if not exists public.group_bets (
  id uuid primary key default gen_random_uuid(),
  invite_code text not null unique check (invite_code ~ '^[A-HJKMNP-Z2-9]{6}$'),
  -- A deleted creator must not take everybody's stakes with them, hence "set null".
  creator_id uuid references auth.users(id) on delete set null,
  creator_name text not null,
  join_hours smallint not null check (join_hours in (3, 4)),
  entry_fee integer not null default 500 check (entry_fee > 0),
  max_participants smallint not null default 10 check (max_participants between 2 and 10),
  status text not null default 'recruiting'
    check (status in ('recruiting', 'running', 'cancelled', 'finished')),
  created_at timestamptz not null default now(),
  closes_at timestamptz not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  settled_at timestamptz,
  -- Filled when the group is cancelled or finished (bookkeeping for admins).
  winners_count integer,
  prize_pool integer,   -- fees of the members who did not win, shared among the winners
  house_take integer,   -- what stayed with the app: division remainder, or every fee if nobody won
  constraint group_bets_closes_at_check
    check (extract(epoch from (closes_at - created_at)) = join_hours * 3600),
  constraint group_bets_starts_at_check check (starts_at = closes_at),
  constraint group_bets_ends_at_check
    check (extract(epoch from (ends_at - starts_at)) = 7 * 24 * 3600),
  constraint group_bets_settled_check
    check ((status in ('cancelled', 'finished')) = (settled_at is not null))
);

create index if not exists group_bets_open_idx
  on public.group_bets (closes_at) where status = 'recruiting';
create index if not exists group_bets_running_idx
  on public.group_bets (ends_at) where status = 'running';
create index if not exists group_bets_creator_idx
  on public.group_bets (creator_id, created_at);

create table if not exists public.group_bet_members (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.group_bets(id) on delete cascade,
  -- Kept (with a null user) when the account is deleted, so the money trail stays.
  user_id uuid references auth.users(id) on delete set null,
  display_name text not null,
  entry_fee integer not null check (entry_fee > 0),
  -- 'out' is never stored: it is derived from the marks while the bet runs.
  status text not null default 'active' check (status in ('active', 'won', 'lost', 'refunded')),
  payout integer not null default 0 check (payout >= 0),
  xp_awarded integer not null default 0 check (xp_awarded >= 0),
  joined_at timestamptz not null default now(),
  settled_at timestamptz,
  constraint group_bet_members_group_user_key unique (group_id, user_id)
);

create index if not exists group_bet_members_user_idx on public.group_bet_members (user_id);

create table if not exists public.group_bet_marks (
  member_id uuid not null references public.group_bet_members(id) on delete cascade,
  day_index smallint not null check (day_index between 0 and 6),
  sets_done smallint not null default 0 check (sets_done between 0 and 3),
  completed boolean generated always as (sets_done >= 3) stored,
  -- When each increase happened (server clock, latest 50), for manual review of suspicious days.
  set_times timestamptz[] not null default '{}',
  updated_at timestamptz not null default now(),
  constraint group_bet_marks_pkey primary key (member_id, day_index)
);

-- ---------------------------------------------------------------------------
-- 2. No direct access for clients: RLS on, no grants, no policies on purpose. The app
--    reads and writes only through the RPCs below (they run as the table owner).
-- ---------------------------------------------------------------------------
alter table public.group_bets enable row level security;
alter table public.group_bet_members enable row level security;
alter table public.group_bet_marks enable row level security;

revoke all on public.group_bets from public, anon, authenticated;
revoke all on public.group_bet_members from public, anon, authenticated;
revoke all on public.group_bet_marks from public, anon, authenticated;

drop policy if exists group_bet_members_select_own on public.group_bet_members;
drop policy if exists group_bets_select_member on public.group_bets;
drop policy if exists group_bet_marks_select_own on public.group_bet_marks;

-- ---------------------------------------------------------------------------
-- 2a. Deleted accounts: the rows stay for the money trail (user_id / creator_id become
--     null through "on delete set null"), the name they chose does not.
-- ---------------------------------------------------------------------------
create or replace function public.group_bet_members_anonymize()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is null and old.user_id is not null then
    new.display_name := 'Удалённый игрок';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_group_bet_members_anonymize on public.group_bet_members;
create trigger trg_group_bet_members_anonymize
  before update of user_id on public.group_bet_members
  for each row execute function public.group_bet_members_anonymize();

create or replace function public.group_bets_anonymize_creator()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.creator_id is null and old.creator_id is not null then
    new.creator_name := 'Удалённый игрок';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_group_bets_anonymize_creator on public.group_bets;
create trigger trg_group_bets_anonymize_creator
  before update of creator_id on public.group_bets
  for each row execute function public.group_bets_anonymize_creator();

-- ---------------------------------------------------------------------------
-- 3. Internal helpers (not callable by clients).
-- ---------------------------------------------------------------------------

-- Status as the clock sees it, whether or not group_bet_finalize has run yet.
create or replace function public.group_bet_status(
  p_status text,
  p_closes_at timestamptz,
  p_ends_at timestamptz,
  p_members integer,
  p_now timestamptz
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

-- Day of the bet (0-based, 24-hour windows from starts_at); negative before the start.
create or replace function public.group_bet_day_index(p_starts_at timestamptz, p_now timestamptz)
returns integer
language sql
immutable
set search_path = ''
as $$
  select floor(extract(epoch from (p_now - p_starts_at)) / 86400)::integer;
$$;

-- Display name as others will see it: no zero-width or bidi-override characters (they can
-- flip or hide text), no control characters, single spaces, at most 24 characters.
-- Null when nothing readable is left (no letter or digit): the caller falls back.
-- Character classes use the ICU root collation, so letters of every script count the same
-- whatever the database locale is.
create or replace function public.group_bet_clean_name(p_name text)
returns text
language sql
immutable
set search_path = ''
as $$
  with cleaned as (
    select btrim(left(btrim(
             regexp_replace(
               regexp_replace(
                 regexp_replace(left(coalesce(p_name, ''), 200) collate "und-x-icu",
                   '[\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0]', '', 'g'),
                 '[[:cntrl:]]', '', 'g'),
               '\s+', ' ', 'g')), 24)) collate "und-x-icu" as v
  )
  select case when v ~ '[[:alnum:]]' then v end from cleaned;
$$;

-- 6 characters from A-Z and 2-9 without look-alikes (0/O, 1/I/L): 31 symbols.
create or replace function public.group_bet_random_code()
returns text
language plpgsql
volatile
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  -- The first 6 bytes of a v4 UUID are fully random (strong random source).
  raw bytea := pg_catalog.uuid_send(pg_catalog.gen_random_uuid());
  code text := '';
begin
  for i in 0..5 loop
    code := code || substr(alphabet, (get_byte(raw, i) % 31) + 1, 1);
  end loop;
  return code;
end;
$$;

-- Is the user still playing somewhere: an active member (not out) of a group that is
-- recruiting or running by the clock? Out, refunded, won or lost members are free.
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

-- Every member of a group with the result as of p_now: stored values once settled,
-- otherwise what group_bet_finalize would decide now. One source of truth for the
-- lists and for the payout itself.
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

-- Starts, cancels (with refunds) or pays out a group, once. Safe to call any number of
-- times and from parallel sessions: the group row lock serialises callers, and a settled
-- group is returned as is. Returns the status after the call.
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

-- ---------------------------------------------------------------------------
-- 4. RPCs for the app.
-- ---------------------------------------------------------------------------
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

-- The result type grew (my_settled, server_now); replace any earlier version.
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

create or replace function public.get_group_bet_members(p_group_id uuid)
returns table(display_name text, days_completed integer, status text, is_me boolean)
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
  if not exists (select 1 from public.group_bets g where g.id = p_group_id) then
    raise exception 'group_not_found';
  end if;
  if not exists (select 1 from public.group_bet_members m
                  where m.group_id = p_group_id and m.user_id = requester) then
    raise exception 'not_a_member';
  end if;
  return query
    select r.display_name, r.days_completed, r.status, coalesce(r.user_id = requester, false)
      from public.group_bet_member_results(p_group_id, now()) r
     order by r.days_completed desc, r.joined_at asc, r.member_id;
end;
$$;

-- p_sets_done is the new total for the current day (0..3). It may go down freely; it may go
-- up only by one per call, and at least 10 seconds after the member's previous increase.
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

-- Idempotent: starts, cancels with refunds or pays out the group when its time has come.
create or replace function public.sync_group_bet(p_group_id uuid)
returns table(status text, my_payout integer, new_balance integer)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  requester uuid := auth.uid();
  st text;
  mem public.group_bet_members%rowtype;
  bal integer;
begin
  if requester is null then raise exception 'auth_required'; end if;
  if not exists (select 1 from public.group_bets g where g.id = p_group_id) then
    raise exception 'group_not_found';
  end if;
  if not exists (select 1 from public.group_bet_members m
                  where m.group_id = p_group_id and m.user_id = requester) then
    raise exception 'not_a_member';
  end if;

  st := public.group_bet_finalize(p_group_id);

  select * into mem from public.group_bet_members m
   where m.group_id = p_group_id and m.user_id = requester;
  select p.balance into bal from public.profiles p where p.id = requester;

  return query select st,
    case when mem.settled_at is not null then mem.payout else 0 end,
    bal;
end;
$$;

-- For pg_cron: finalizes groups whose recruitment or week is over. Not for clients.
create or replace function public.sync_due_group_bets()
returns integer
language plpgsql
security definer
set search_path = public
set lock_timeout = '5s'
as $$
declare
  gid uuid;
  done integer := 0;
begin
  for gid in
    select g.id
      from public.group_bets g
     where (g.status = 'recruiting' and g.closes_at <= now())
        or (g.status = 'running' and g.ends_at <= now())
     order by g.closes_at
     limit 500
  loop
    begin
      perform public.group_bet_finalize(gid);
      done := done + 1;
    exception when others then
      -- One bad or busy group must not stop the others; the next run retries it.
      raise warning 'group bet % not finalized: %', gid, sqlerrm;
    end;
  end loop;
  return done;
end;
$$;

-- ---------------------------------------------------------------------------
-- 5. Who may call what. Supabase grants EXECUTE on new functions to anon and
--    authenticated by default, so every function is set explicitly.
-- ---------------------------------------------------------------------------
revoke all on function public.group_bet_members_anonymize() from public, anon, authenticated;
revoke all on function public.group_bets_anonymize_creator() from public, anon, authenticated;
revoke all on function public.group_bet_status(text, timestamptz, timestamptz, integer, timestamptz) from public, anon, authenticated;
revoke all on function public.group_bet_day_index(timestamptz, timestamptz) from public, anon, authenticated;
revoke all on function public.group_bet_clean_name(text) from public, anon, authenticated;
revoke all on function public.group_bet_random_code() from public, anon, authenticated;
revoke all on function public.group_bet_user_busy(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.group_bet_member_results(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.group_bet_finalize(uuid) from public, anon, authenticated;
revoke all on function public.sync_due_group_bets() from public, anon, authenticated;

revoke all on function public.create_group_bet(integer, text) from public, anon;
grant execute on function public.create_group_bet(integer, text) to authenticated;
revoke all on function public.join_group_bet(text, text) from public, anon;
grant execute on function public.join_group_bet(text, text) to authenticated;
revoke all on function public.list_open_group_bets() from public, anon;
grant execute on function public.list_open_group_bets() to authenticated;
revoke all on function public.get_my_group_bets() from public, anon;
grant execute on function public.get_my_group_bets() to authenticated;
revoke all on function public.get_group_bet_members(uuid) from public, anon;
grant execute on function public.get_group_bet_members(uuid) to authenticated;
revoke all on function public.log_group_set(uuid, integer) from public, anon;
grant execute on function public.log_group_set(uuid, integer) to authenticated;
revoke all on function public.sync_group_bet(uuid) from public, anon;
grant execute on function public.sync_group_bet(uuid) to authenticated;

commit;
