-- Test helpers for the group bet checks (schema "t"). Local database only.
drop schema if exists t cascade;
create schema t;
grant usage on schema t to anon, authenticated;

-- Test user n -> fixed uuid.
create function t.u(n integer) returns uuid language sql immutable as $$
  select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid;
$$;

-- "Sign in" as test user n (what PostgREST does with the JWT).
create function t.login(n integer) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', t.u(n), 'role', 'authenticated')::text, false);
$$;

create function t.eq(actual text, expected text, label text) returns void language plpgsql as $$
begin
  if actual is distinct from expected then
    raise exception 'FAIL %: expected [%], got [%]', label, expected, actual;
  end if;
  raise notice 'ok   %', label;
end $$;

create function t.ok(cond boolean, label text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception 'FAIL %', label; end if;
  raise notice 'ok   %', label;
end $$;

create function t.expect_error(p_sql text, p_expected text) returns void language plpgsql as $$
declare
  msg text;
begin
  begin
    execute p_sql;
  exception when others then
    msg := sqlerrm;
  end;
  if msg is null then
    raise exception 'FAIL expected error [%] but it succeeded: %', p_expected, p_sql;
  end if;
  if msg is distinct from p_expected and msg not like p_expected then
    raise exception 'FAIL expected error [%], got [%]: %', p_expected, msg, p_sql;
  end if;
  raise notice 'ok   error [%] for %', msg, left(p_sql, 90);
end $$;

-- Pretend 11 seconds have passed since every logged increase of user n in a group, so the
-- next +1 is not "set_too_soon". Security definer: clients cannot touch the marks.
create function t.backdate_sets(p_group uuid, n integer) returns void
language sql security definer as $$
  update public.group_bet_marks mk
     set set_times = array(select x - interval '11 seconds' from unnest(mk.set_times) x)
    from public.group_bet_members m
   where m.id = mk.member_id and m.group_id = p_group and m.user_id = t.u(n);
$$;

-- Bring user n to p_target sets today the way the app does: +1 per call, 10 s apart.
create function t.log_to(p_group uuid, n integer, p_target integer) returns void language plpgsql as $$
begin
  perform t.login(n);
  for s in 1..p_target loop
    perform t.backdate_sets(p_group, n);
    perform public.log_group_set(p_group, s);
  end loop;
end $$;

-- Log sets for several users: plan = {"<user n>": sets, ...}. Runs with the caller's role.
create function t.log_many(p_group uuid, p_plan jsonb) returns void language plpgsql as $$
declare
  k text;
  v jsonb;
begin
  for k, v in select * from jsonb_each(p_plan) loop
    perform t.log_to(p_group, k::integer, v::text::integer);
  end loop;
end $$;

-- ---- superuser-only helpers (time travel and peeking at state) ----

-- Move the whole timeline of a group into the past by p_iv ("time passes").
create function t.age_group(p_group uuid, p_iv interval) returns void language sql as $$
  update public.group_bets
     set created_at = created_at - p_iv, closes_at = closes_at - p_iv,
         starts_at = starts_at - p_iv, ends_at = ends_at - p_iv
   where id = p_group;
$$;

-- Put "now" into day d of the bet: one hour in for 24-hour days, half a day in for test
-- groups (300-second days). d = 7: that long after the end.
create function t.set_day(p_group uuid, d integer) returns void language sql as $$
  update public.group_bets g
     set starts_at = s.v, closes_at = s.v,
         created_at = s.v - make_interval(secs => g.join_seconds),
         ends_at = s.v + make_interval(secs => 7 * g.day_seconds)
    from (select gb.id, now() - make_interval(secs => d * gb.day_seconds + least(3600, gb.day_seconds / 2)) as v
            from public.group_bets gb where gb.id = p_group) s
   where g.id = s.id;
$$;

-- Make day d of the bet end p_secs seconds from now (for races at the day boundary).
create function t.set_boundary(p_group uuid, d integer, p_secs numeric) returns void language sql as $$
  update public.group_bets g
     set starts_at = s.v, closes_at = s.v,
         created_at = s.v - make_interval(secs => g.join_seconds),
         ends_at = s.v + make_interval(secs => 7 * g.day_seconds)
    from (select gb.id, clock_timestamp() - make_interval(secs => (d + 1) * gb.day_seconds) + make_interval(secs => p_secs) as v
            from public.group_bets gb where gb.id = p_group) s
   where g.id = s.id;
$$;

-- Number of recorded increases (set_times) of user n on day d.
create function t.increases(p_group uuid, n integer, d integer) returns integer
language sql security definer as $$
  select coalesce(cardinality(mk.set_times), 0)
    from public.group_bet_members m
    join public.group_bet_marks mk on mk.member_id = m.id and mk.day_index = d
   where m.group_id = p_group and m.user_id = t.u(n);
$$;

create function t.balance(n integer) returns integer language sql security definer as $$
  select balance from public.profiles where id = t.u(n);
$$;
create function t.xp(n integer) returns integer language sql security definer as $$
  select xp from public.profiles where id = t.u(n);
$$;
create function t.level(n integer) returns integer language sql security definer as $$
  select level from public.profiles where id = t.u(n);
$$;

-- Money is never created or lost: balances + stakes still held + what the app kept.
create function t.money() returns bigint language sql security definer as $$
  select (select coalesce(sum(balance), 0) from public.profiles)
       + (select coalesce(sum(entry_fee), 0) from public.group_bet_members where settled_at is null)
       + (select coalesce(sum(house_take), 0) from public.group_bets where settled_at is not null);
$$;

create function t.seed(p_from integer, p_to integer, p_balance integer) returns void language sql as $$
  insert into auth.users (id) select t.u(n) from generate_series(p_from, p_to) n on conflict do nothing;
  insert into public.profiles (id, display_name, balance)
  select t.u(n), 'User ' || n, p_balance from generate_series(p_from, p_to) n
  on conflict (id) do update set balance = excluded.balance, xp = 0, level = 1;
$$;
