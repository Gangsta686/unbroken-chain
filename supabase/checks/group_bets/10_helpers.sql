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

-- Log sets for several users: plan = {"<user n>": sets, ...}. Runs with the caller's role.
create function t.log_many(p_group uuid, p_plan jsonb) returns void language plpgsql as $$
declare
  k text;
  v jsonb;
begin
  for k, v in select * from jsonb_each(p_plan) loop
    perform t.login(k::integer);
    perform public.log_group_set(p_group, v::text::integer);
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

-- Put "now" one hour into day d of the bet (d = 7: one hour after the end).
create function t.set_day(p_group uuid, d integer) returns void language sql as $$
  update public.group_bets
     set starts_at = now() - make_interval(hours => d * 24 + 1),
         closes_at = now() - make_interval(hours => d * 24 + 1),
         created_at = now() - make_interval(hours => d * 24 + 1 + join_hours),
         ends_at = now() - make_interval(hours => d * 24 + 1) + interval '168 hours'
   where id = p_group;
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
