-- After 20261218130000_group_bets_test_mode.sql: the groups made by 15_before_test_mode.sql
-- on the old schema are intact and play to the end as normal groups.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
set client_min_messages = notice;

select id as p1, code as p1c from pre.ids where k = 'p1' \gset
select id as p2 from pre.ids where k = 'p2' \gset

\echo '--- 0. groups made before the test-mode migration survive it'
select t.eq((select is_test || ' ' || join_hours || ' ' || join_seconds || ' ' || day_seconds || ' ' || entry_fee || ' ' || status
               from public.group_bets where id = :'p1'), 'false 3 10800 86400 500 recruiting', 'P1 backfilled as a normal group');
select t.eq((select extract(epoch from closes_at - created_at)::integer || ' ' || extract(epoch from ends_at - starts_at)::integer
               from public.group_bets where id = :'p1'), '10800 604800', 'P1 times unchanged');
select t.eq((select count(*)::text from public.group_bet_members where group_id = :'p1'), '1', 'P1 member kept');
select t.eq((select is_test || ' ' || join_seconds || ' ' || day_seconds from public.group_bets where id = :'p2'), 'false 14400 86400', 'P2 backfilled');

set role authenticated;
select t.login(83);
select t.eq((select participants || ' ' || is_member || ' ' || creator_name from public.list_open_group_bets() where group_id = :'p1'),
            '1 false Prod-like', 'P1 still in the open list');
select t.eq((select new_balance::text from public.join_group_bet(:'p1c', 'U83')), '500', 'P1 can be joined, fee 500');
select t.login(80);
select t.eq((select status || ' ' || participants || ' ' || is_test || ' ' || day_seconds || ' ' || entry_fee || ' ' || my_status
               from public.get_my_group_bets() where group_id = :'p1'),
            'recruiting 2 false 86400 500 active', 'get_my_group_bets: P1 with the new columns');
select t.login(81);
select t.eq((select status || ' ' || my_days::text from public.get_my_group_bets() where group_id = :'p2'),
            'running [1, 0, 0, 0, 0, 0, 0]', 'P2 still running, its mark kept');
select t.backdate_sets(:'p2', 81);
select t.eq((select day_index || ' ' || sets_done from public.log_group_set(:'p2', 2)), '0 2', 'P2: logging continues on day 0');
reset role;

-- P1 plays to the end: user 80 does every day, user 83 nothing.
select t.set_day(:'p1', 0);
set role authenticated; select t.log_many(:'p1', '{"80":3}'); reset role;
select t.set_day(:'p1', 1);
set role authenticated; select t.log_many(:'p1', '{"80":3}'); reset role;
select t.set_day(:'p1', 2);
set role authenticated; select t.log_many(:'p1', '{"80":3}'); reset role;
select t.set_day(:'p1', 3);
set role authenticated; select t.log_many(:'p1', '{"80":3}'); reset role;
select t.set_day(:'p1', 4);
set role authenticated; select t.log_many(:'p1', '{"80":3}'); reset role;
select t.set_day(:'p1', 5);
set role authenticated; select t.log_many(:'p1', '{"80":3}'); reset role;
select t.set_day(:'p1', 6);
set role authenticated; select t.log_many(:'p1', '{"80":3}'); reset role;
select t.set_day(:'p1', 7);
select t.set_day(:'p2', 7);
set role authenticated;
select t.login(80);
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'p1')), 'finished 1000 1500', 'P1 pays the pot');
select t.login(81);
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'p2')), 'finished 0 500', 'P2 settles');
reset role;
select t.eq(t.xp(80)::text, '150', 'normal groups still give 150 XP');
select t.eq((select winners_count || ' ' || prize_pool || ' ' || house_take from public.group_bets where id = :'p1'), '1 500 0', 'P1 bookkeeping');
select t.eq((select winners_count || ' ' || house_take from public.group_bets where id = :'p2'), '0 1000', 'P2 bookkeeping');
\echo 'OLD GROUPS SURVIVE THE MIGRATION'
