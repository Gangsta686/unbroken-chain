-- Runs on the schema as it is live BEFORE 20261218130000_group_bets_test_mode.sql:
-- makes a group like the real one (recruiting, 3 h, one member) and a running group with a mark,
-- so 17_after_test_mode.sql can check that the migration keeps both working.
-- Self-contained: the t.* helpers are created later (they need the new columns).
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null

do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'group_bets' and column_name = 'is_test') then
    raise exception 'FAIL 15_before_test_mode.sql must run before the test-mode migration';
  end if;
end $$;

drop schema if exists pre cascade;
create schema pre;
create table pre.ids (k text primary key, id uuid not null, code text not null);

insert into auth.users (id)
select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid from generate_series(80, 83) n;
insert into public.profiles (id, display_name, balance)
select ('00000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'User ' || n, 1000 from generate_series(80, 83) n;

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000080"}', false);
select group_id as p1, invite_code as p1c from public.create_group_bet(3, 'Prod-like') \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000081"}', false);
select group_id as p2, invite_code as p2c from public.create_group_bet(4, 'Running') \gset
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000082"}', false);
select * from public.join_group_bet(:'p2c', 'U82');
reset role;

-- P2 is running: 4 h of recruitment and 1 h of day 0 are over.
update public.group_bets
   set created_at = created_at - interval '5 hours', closes_at = closes_at - interval '5 hours',
       starts_at = starts_at - interval '5 hours', ends_at = ends_at - interval '5 hours'
 where id = :'p2';

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000081"}', false);
select * from public.log_group_set(:'p2', 1);
reset role;

insert into pre.ids values ('p1', :'p1', :'p1c'), ('p2', :'p2', :'p2c');
\echo 'groups on the old schema: P1 recruiting (3 h, 1 member), P2 running (2 members, 1 set on day 0)'
