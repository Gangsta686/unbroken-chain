-- Admin test groups (20261218130000_group_bets_test_mode.sql).
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
set client_min_messages = notice;

select t.seed(90, 99, 1000);
select t.seed(95, 95, 3000);
insert into public.admin_users (user_id) values (t.u(90)), (t.u(95)) on conflict do nothing;
select t.money() as money_tm \gset

-- =====================================================================
\echo '--- T1. only admins open test groups'
set role authenticated;
select t.login(93);
select t.expect_error($$select * from public.create_group_bet(0, 'x')$$, 'invalid_join_hours');
select t.expect_error($$select * from public.create_group_bet(1, 'x')$$, 'invalid_join_hours');
reset role;
select t.eq(t.balance(93)::text, '1000', 'nothing charged');

-- =====================================================================
\echo '--- T2. an admin busy in a normal group still opens a test group'
set role authenticated;
select t.login(90);
select group_id as gn90 from public.create_group_bet(3, 'Admin normal') \gset
select t.expect_error($$select * from public.create_group_bet(4, 'x')$$, 'already_in_group_bet');
select group_id as tg1, invite_code as tc1, new_balance as b from public.create_group_bet(0, 'Админ') \gset
select t.eq(:'b', '490', 'test fee is 10 (1000 - 500 - 10)');
reset role;
select t.eq((select is_test || ' ' || join_hours || ' ' || join_seconds || ' ' || day_seconds || ' ' || entry_fee || ' ' || max_participants
               from public.group_bets where id = :'tg1'), 'true 0 120 300 10 10', 'test group row');
select t.eq((select extract(epoch from closes_at - created_at)::integer || ' ' || extract(epoch from ends_at - starts_at)::integer
               from public.group_bets where id = :'tg1'), '120 2100', 'recruits 120 s, runs 7 x 300 s');
select t.ok((select abs(extract(epoch from closes_at - (now() + interval '120 seconds'))) < 5 from public.group_bets where id = :'tg1'),
            'closes 120 s from now');
select t.expect_error($$insert into public.group_bets (invite_code, creator_name, join_hours, join_seconds, day_seconds, entry_fee, is_test, created_at, closes_at, starts_at, ends_at)
                        values ('ZZZZZZ', 'x', 0, 120, 300, 500, true, now(), now() + interval '120 seconds', now() + interval '120 seconds', now() + interval '2220 seconds')$$,
                      '%group_bets_mode_check%');

-- =====================================================================
\echo '--- T3. not in the open list; joined by code, also by people busy in a normal group'
set role authenticated;
select t.login(91);
select group_id as gn91 from public.create_group_bet(4, 'U91 normal') \gset
select t.eq((select count(*)::text from public.list_open_group_bets() where group_id = :'tg1'), '0', 'test group is not listed');
select t.eq((select count(*)::text from public.list_open_group_bets() where group_id = :'gn90'), '1', 'normal groups are listed');
select t.eq((select new_balance::text from public.join_group_bet(lower(:'tc1'), 'U91')), '490', 'busy user joins the test group by code, fee 10');
select t.login(92);
select t.eq((select new_balance::text from public.join_group_bet(:'tc1', 'U92')), '990', 'third member');
-- a test group does not make anybody busy for normal groups
select t.eq((select new_balance::text from public.create_group_bet(3, 'U92 normal')), '490', 'test member opens a normal group');
select t.login(91);
select t.eq((select string_agg(is_test || ':' || day_seconds || ':' || entry_fee || ':' || status, ',' order by created_at desc)
               from public.get_my_group_bets()),
            'false:86400:500:recruiting,true:300:10:recruiting', 'get_my_group_bets shows the mode');

-- =====================================================================
\echo '--- T4. no daily limit on test groups, and they do not count for normal ones'
select t.login(95);
select * from public.create_group_bet(0, 'T1') \g /dev/null
select * from public.create_group_bet(0, 'T2') \g /dev/null
select * from public.create_group_bet(0, 'T3') \g /dev/null
select group_id as tg95 from public.create_group_bet(0, 'T4') \gset
select group_id as n1 from public.create_group_bet(3, 'U95 normal 1') \gset
reset role; select t.age_group(:'n1', interval '3 hours 1 minute'); set role authenticated;
select t.login(95);
select group_id as n2 from public.create_group_bet(3, 'U95 normal 2') \gset
reset role; select t.age_group(:'n2', interval '3 hours 1 minute'); set role authenticated;
select t.login(95);
select group_id as n3 from public.create_group_bet(3, 'U95 normal 3') \gset
reset role; select t.age_group(:'n3', interval '3 hours 1 minute'); set role authenticated;
select t.login(95);
select t.expect_error($$select * from public.create_group_bet(3, 'U95 normal 4')$$, 'too_many_groups');
select t.eq((select new_balance::text from public.create_group_bet(0, 'T5')), '1450', 'a 5th test group is fine (3000 - 5 x 10 - 3 x 500)');
reset role;

-- =====================================================================
\echo '--- T5. recruitment closes after 120 s; a lone test group is refunded'
select t.age_group(:'tg1', interval '121 seconds');
select t.age_group(:'tg95', interval '121 seconds');
set role authenticated;
select t.login(93);
select t.expect_error(format('select * from public.join_group_bet(%L, %L)', :'tc1', 'late'), 'recruitment_closed');
select t.login(90);
select t.eq((select status from public.get_my_group_bets() where group_id = :'tg1'), 'running', 'test group runs after 120 s');
select t.login(95);
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'tg95')), 'cancelled 10 1460', 'lone test group: 10 back');
reset role;

-- =====================================================================
\echo '--- T6. a day lasts 300 s: dropping out and the pot'
select t.set_day(:'tg1', 0);                       -- 150 s into day 0
set role authenticated;
select t.log_many(:'tg1', '{"90":3,"91":3,"92":3}');
reset role;
select t.age_group(:'tg1', interval '300 seconds');  -- one test day later
set role authenticated;
select t.backdate_sets(:'tg1', 90);
select t.login(90);
select t.eq((select day_index::text from public.log_group_set(:'tg1', 1)), '1', '300 s later it is day 1');
select t.log_many(:'tg1', '{"90":3,"91":3}');      -- user 92 skips day 1
select t.login(92);
select t.eq((select my_status || ' ' || my_days::text from public.get_my_group_bets() where group_id = :'tg1'),
            'active [3, 0, 0, 0, 0, 0, 0]', 'user 92 still active while day 1 lasts');
reset role;
select t.age_group(:'tg1', interval '300 seconds');  -- day 2
set role authenticated;
select t.login(92);
select t.expect_error(format('select * from public.log_group_set(%L, 1)', :'tg1'), 'participant_out');
select t.eq((select my_status from public.get_my_group_bets() where group_id = :'tg1'), 'out', 'user 92 is out after a 300 s day');
select t.log_many(:'tg1', '{"90":3,"91":3}');
reset role;
select t.set_day(:'tg1', 3);
set role authenticated; select t.log_many(:'tg1', '{"90":3,"91":3}'); reset role;
select t.set_day(:'tg1', 4);
set role authenticated; select t.log_many(:'tg1', '{"90":3,"91":3}'); reset role;
select t.set_day(:'tg1', 5);
set role authenticated; select t.log_many(:'tg1', '{"90":3,"91":3}'); reset role;
select t.set_day(:'tg1', 6);
set role authenticated;
select t.log_many(:'tg1', '{"90":3,"91":3}');
select t.login(90);
select t.eq((select string_agg(display_name || ':' || days_completed || ':' || status, ' ' order by display_name collate "C")
               from public.get_group_bet_members(:'tg1')), 'U91:7:active U92:1:out Админ:7:active', 'members on the last test day');
reset role;
select t.set_day(:'tg1', 7);
set role authenticated;
select t.login(90);
select t.eq((select status || ' ' || my_status || ' ' || my_payout || ' ' || my_settled || ' ' || entry_fee
               from public.get_my_group_bets() where group_id = :'tg1'),
            'finished won 15 false 10', 'projected: 10 back + 10 / 2');
reset role;
select t.eq((select string_agg(status || ':' || xp, ',' order by user_id) from public.group_bet_member_results(:'tg1', now())),
            'won:0,won:0,lost:0', 'no XP in member results');
set role authenticated;
select t.login(91);
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'tg1')), 'finished 15 505', 'paid by the pot');
select t.login(90);
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'tg1')), 'finished 15 505', 'paid once each');
reset role;
select t.eq(t.xp(90) || ' ' || t.xp(91) || ' ' || t.level(90), '0 0 1', 'no XP, level unchanged');
select t.eq((select string_agg(status || ':' || payout || ':' || xp_awarded, ',' order by user_id) from public.group_bet_members where group_id = :'tg1'),
            'won:15:0,won:15:0,lost:0:0', 'member rows');
select t.eq((select winners_count || ' ' || prize_pool || ' ' || house_take from public.group_bets where id = :'tg1'), '2 10 0', 'test group bookkeeping');

-- =====================================================================
\echo '--- T7. the sweeper finalizes test groups too'
set role authenticated;
select t.login(96);
select t.expect_error($$select * from public.create_group_bet(0, 'x')$$, 'invalid_join_hours');
select t.login(95);
select group_id as tg2, invite_code as tc2 from public.create_group_bet(0, 'Sweep') \gset
select t.login(97); select * from public.join_group_bet(:'tc2', 'U97') \g /dev/null
reset role;
select t.set_day(:'tg2', 7);
select public.sync_due_group_bets() \g /dev/null
select t.eq((select status || ' ' || winners_count || ' ' || house_take from public.group_bets where id = :'tg2'), 'finished 0 20', 'sweeper settled the test group');
-- leave nothing overdue for the race checks: close the remaining test recruitments now
select t.age_group(id, interval '121 seconds') from public.group_bets where is_test and status = 'recruiting';
select public.sync_due_group_bets() \g /dev/null
select t.eq((select count(*)::text from public.group_bets where is_test and status in ('recruiting', 'running')), '0', 'no test group left open');

-- =====================================================================
\echo '--- T8. privileges'
set role authenticated;
select t.login(90);
select t.expect_error($$select public.group_bet_day_index(now(), now(), 300)$$, 'permission denied for function group_bet_day_index');
reset role;
select t.ok(to_regprocedure('public.group_bet_day_index(timestamptz, timestamptz)') is null, 'the 24-hour day_index is gone');
select t.ok(not has_function_privilege('anon', 'public.get_my_group_bets()', 'execute')
            and has_function_privilege('authenticated', 'public.get_my_group_bets()', 'execute'), 'get_my_group_bets grants as before');

select t.eq(t.money()::text, :'money_tm', 'money conserved in test-mode scenarios');
\echo 'TEST MODE SCENARIOS PASSED'
