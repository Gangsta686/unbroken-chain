-- A test group starts with a single member (20261218150000_group_bets_test_solo.sql).
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
set client_min_messages = notice;

select t.seed(120, 124, 1000);
insert into public.admin_users (user_id) values (t.u(120)), (t.u(121)) on conflict do nothing;
select t.money() as money_solo \gset

\echo '--- S1. a lone test group starts instead of being cancelled'
set role authenticated;
select t.login(120);
select group_id as s1, invite_code as c1 from public.create_group_bet(0, 'Solo') \gset
reset role;
select t.age_group(:'s1', interval '121 seconds');
set role authenticated;
select t.login(120);
select t.eq((select status || ' ' || my_status || ' ' || participants from public.get_my_group_bets() where group_id = :'s1'),
            'running active 1', 'reads running by the clock');
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'s1')),
            'running 0 990', 'sync starts it, nothing refunded');
select t.eq((select status from public.peek_group_bet(:'c1')), 'running', 'peek agrees');
select t.expect_error(format('select * from public.join_group_bet(%L, %L)', :'c1', 'late'), 'already_joined');
select t.login(122);
select t.expect_error(format('select * from public.join_group_bet(%L, %L)', :'c1', 'late'), 'recruitment_closed');
reset role;
select t.eq((select status from public.group_bets where id = :'s1'), 'running', 'stored as running');

\echo '--- S2. the lone member plays the week and gets the fee back'
select t.set_day(:'s1', 0);
set role authenticated; select t.log_many(:'s1', '{"120":3}'); reset role;
select t.set_day(:'s1', 1);
set role authenticated; select t.log_many(:'s1', '{"120":3}'); reset role;
select t.set_day(:'s1', 2);
set role authenticated; select t.log_many(:'s1', '{"120":3}'); reset role;
select t.set_day(:'s1', 3);
set role authenticated; select t.log_many(:'s1', '{"120":3}'); reset role;
select t.set_day(:'s1', 4);
set role authenticated; select t.log_many(:'s1', '{"120":3}'); reset role;
select t.set_day(:'s1', 5);
set role authenticated; select t.log_many(:'s1', '{"120":3}'); reset role;
select t.set_day(:'s1', 6);
set role authenticated; select t.log_many(:'s1', '{"120":3}'); reset role;
select t.set_day(:'s1', 7);
set role authenticated;
select t.login(120);
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'s1')),
            'finished 10 1000', 'winner alone: fee back, no share');
reset role;
select t.eq((select winners_count || ' ' || prize_pool || ' ' || house_take from public.group_bets where id = :'s1'),
            '1 0 0', 'nothing kept by the house');
select t.eq(t.xp(120)::text, '0', 'no XP in a test group');

\echo '--- S3. a lone member who skips a day loses the fee'
set role authenticated;
select t.login(121);
select group_id as s3 from public.create_group_bet(0, 'Solo2') \gset
reset role;
select t.set_day(:'s3', 0);
set role authenticated; select t.log_many(:'s3', '{"121":3}'); reset role;
select t.set_day(:'s3', 2);                          -- day 1 skipped
set role authenticated;
select t.login(121);
select t.eq((select my_status from public.get_my_group_bets() where group_id = :'s3'), 'out', 'out after a skipped day');
reset role;
select t.set_day(:'s3', 7);
select public.sync_due_group_bets() \g /dev/null
select t.eq((select status || ' ' || winners_count || ' ' || house_take from public.group_bets where id = :'s3'),
            'finished 0 10', 'lost alone: the house keeps 10');
select t.eq(t.balance(121)::text, '990', 'balance after the loss');

\echo '--- S4. a lone normal group is still cancelled with a refund'
set role authenticated;
select t.login(123);
select group_id as s4 from public.create_group_bet(3, 'Normal') \gset
reset role;
select t.age_group(:'s4', interval '3 hours 1 second');
set role authenticated;
select t.login(123);
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'s4')),
            'cancelled 500 1000', 'normal group needs 2');
reset role;

\echo '--- S5. the status function'
select t.eq(public.group_bet_status('recruiting', now() - interval '1 s', now() + interval '1 h', 1, now()), 'cancelled', 'default needs 2');
select t.eq(public.group_bet_status('recruiting', now() - interval '1 s', now() + interval '1 h', 1, now(), 1), 'running', 'min 1 runs alone');
select t.eq(public.group_bet_status('recruiting', now() - interval '1 s', now() + interval '1 h', 0, now(), 1), 'cancelled', 'empty group never runs');
select t.ok(to_regprocedure('public.group_bet_status(text, timestamptz, timestamptz, integer, timestamptz)') is null, 'old signature gone');
select t.ok(not has_function_privilege('authenticated', 'public.group_bet_status(text, timestamptz, timestamptz, integer, timestamptz, integer)', 'execute'),
            'status function is internal');

select t.eq(t.money()::text, :'money_solo', 'money conserved in solo scenarios');
\echo 'SOLO TEST SCENARIOS PASSED'
