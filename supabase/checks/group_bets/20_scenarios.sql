-- Group bet scenarios. Run with: psql -v ON_ERROR_STOP=1 -f 20_scenarios.sql
-- Every check raises "FAIL ..." on a mismatch, which stops the script.
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
set client_min_messages = notice;

select t.seed(1, 19, 1000);
select t.seed(20, 20, 100);            -- too poor for a 500 fee
select t.seed(60, 75, 1000);
select t.seed(60, 60, 2000);
select t.money() as money0 \gset

-- =====================================================================
\echo '--- 1. create: contract errors'
set role authenticated;
select t.login(1);
select t.expect_error($$select * from public.create_group_bet(5, 'A')$$, 'invalid_join_hours');
select t.expect_error($$select * from public.create_group_bet(2, 'A')$$, 'invalid_join_hours');
select t.expect_error($$select * from public.create_group_bet(null, 'A')$$, 'invalid_join_hours');
select t.login(20);
select t.expect_error($$select * from public.create_group_bet(3, 'Poor')$$, 'insufficient_balance');
reset role;
set role anon;
select t.expect_error($$select * from public.create_group_bet(3, 'x')$$, 'permission denied for function create_group_bet');
select t.expect_error($$select * from public.list_open_group_bets()$$, 'permission denied for function list_open_group_bets');
reset role;

-- =====================================================================
\echo '--- 2. create G1 (3 h) by user 1'
set role authenticated;
select t.login(1);
select group_id as g1, invite_code as c1, closes_at as g1_closes, new_balance as b
  from public.create_group_bet(3, E'  Алиса \t ') \gset
select t.eq(:'b', '500', 'creator paid 500');
select t.ok(:'c1' ~ '^[A-HJKMNP-Z2-9]{6}$', 'invite code is 6 unambiguous chars: ' || :'c1');
select t.expect_error($$select * from public.create_group_bet(4, 'again')$$, 'already_in_group_bet');
select t.expect_error(format('select * from public.join_group_bet(%L, %L)', :'c1', 'me'), 'already_joined');
reset role;
select t.eq((select extract(epoch from closes_at - created_at)::integer::text from public.group_bets where id = :'g1'), '10800', 'closes_at = created_at + 3 h');
select t.eq((select (starts_at = closes_at)::text from public.group_bets where id = :'g1'), 'true', 'starts_at = closes_at');
select t.eq((select extract(epoch from ends_at - starts_at)::integer::text from public.group_bets where id = :'g1'), '604800', 'ends_at = starts_at + 7 days');
select t.eq((select creator_name from public.group_bets where id = :'g1'), 'Алиса', 'name trimmed, control chars removed');
select t.eq((select abs(extract(epoch from closes_at - (now() + interval '3 hours'))) < 5 from public.group_bets where id = :'g1')::text, 'true', 'closes in 3 h from now');

-- =====================================================================
\echo '--- 3. list and join'
set role authenticated;
select t.login(2);
select t.eq((select count(*)::text from public.list_open_group_bets() where group_id = :'g1'), '1', 'G1 is in the open list');
select t.eq((select participants || '/' || max_participants || ' ' || is_member || ' ' || creator_name
               from public.list_open_group_bets() where group_id = :'g1'), '1/10 false Алиса', 'list row for a stranger');
select group_id as j, new_balance as b, closes_at as jc
  from public.join_group_bet('  ' || lower(:'c1') || ' ', 'Боб') \gset
select t.eq(:'j', :'g1', 'joined by lower-case code with spaces');
select t.eq(:'b', '500', 'joiner paid 500');
select t.eq(:'jc', :'g1_closes', 'join returns closes_at');
select t.expect_error(format('select * from public.join_group_bet(%L, %L)', :'c1', 'Боб'), 'already_joined');
select t.expect_error($$select * from public.join_group_bet('ZZZZZZ', 'x')$$, 'group_not_found');
select t.expect_error($$select * from public.join_group_bet('abc', 'x')$$, 'group_not_found');
select t.expect_error($$select * from public.join_group_bet('O0I1L0', 'x')$$, 'group_not_found');
select t.expect_error($$select * from public.join_group_bet(null, 'x')$$, 'group_not_found');
select t.expect_error($$select * from public.create_group_bet(3, 'x')$$, 'already_in_group_bet');
select t.eq((select participants || ' ' || is_member from public.list_open_group_bets() where group_id = :'g1'), '2 true', 'list row for a member');

\echo '--- 4. fill the group up to 10'
select t.login(3);  select * from public.join_group_bet(:'c1', 'U3') \g /dev/null
select t.login(4);  select * from public.join_group_bet(:'c1', '') \g /dev/null
select t.login(5);  select * from public.join_group_bet(:'c1', null) \g /dev/null
select t.login(6);  select * from public.join_group_bet(:'c1', 'U6') \g /dev/null
select t.login(7);  select * from public.join_group_bet(:'c1', 'U7') \g /dev/null
select t.login(8);  select * from public.join_group_bet(:'c1', 'U8') \g /dev/null
select t.login(9);  select * from public.join_group_bet(:'c1', 'U9') \g /dev/null
select t.login(10); select * from public.join_group_bet(:'c1', 'U10') \g /dev/null
select t.login(11);
select t.expect_error(format('select * from public.join_group_bet(%L, %L)', :'c1', 'U11'), 'group_full');
select t.eq((select count(*)::text from public.list_open_group_bets() where group_id = :'g1'), '0', 'a full group is not listed');
select t.login(20);
select t.expect_error(format('select * from public.join_group_bet(%L, %L)', :'c1', 'Poor'), 'group_full');

\echo '--- 5. reads and logging before the start'
select t.login(1);
select t.eq((select status || ' ' || participants || '/' || max_participants || ' ' || my_status || ' ' || my_payout || ' ' || my_days::text
               from public.get_my_group_bets() where group_id = :'g1'),
            'recruiting 10/10 active 0 [0, 0, 0, 0, 0, 0, 0]', 'my group while recruiting');
select t.eq((select count(*) || ' ' || count(*) filter (where is_me) || ' ' || string_agg(distinct status, ',')
               from public.get_group_bet_members(:'g1')), '10 1 active', 'members list');
select t.eq((select string_agg(display_name, ',' order by display_name) from public.get_group_bet_members(:'g1')
              where display_name in ('User 4', 'User 5')), 'User 4,User 5', 'empty name falls back to the profile name');
select t.expect_error(format('select * from public.log_group_set(%L, 1)', :'g1'), 'group_not_running');
select t.expect_error(format('select * from public.log_group_set(%L, 4)', :'g1'), 'invalid_sets');
select t.expect_error(format('select * from public.log_group_set(%L, -1)', :'g1'), 'invalid_sets');
select t.expect_error(format('select * from public.log_group_set(%L, null)', :'g1'), 'invalid_sets');
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'g1')), 'recruiting 0 500', 'sync while recruiting does nothing');
select t.login(11);
select t.expect_error(format('select * from public.get_group_bet_members(%L)', :'g1'), 'not_a_member');
select t.expect_error(format('select * from public.log_group_set(%L, 1)', :'g1'), 'not_a_member');
select t.expect_error(format('select * from public.sync_group_bet(%L)', :'g1'), 'not_a_member');
select t.expect_error($$select * from public.get_group_bet_members(gen_random_uuid())$$, 'group_not_found');
select t.expect_error($$select * from public.log_group_set(gen_random_uuid(), 1)$$, 'group_not_found');
select t.expect_error($$select * from public.sync_group_bet(gen_random_uuid())$$, 'group_not_found');
select t.eq((select count(*)::text from public.get_my_group_bets()), '0', 'no groups for a non-member');
reset role;

-- =====================================================================
\echo '--- 6. recruitment closes by the clock (no sync, no cron)'
select t.age_group(:'g1', interval '3 hours 1 minute');
set role authenticated;
select t.login(11);
select t.expect_error(format('select * from public.join_group_bet(%L, %L)', :'c1', 'late'), 'recruitment_closed');
select t.eq((select count(*)::text from public.list_open_group_bets() where group_id = :'g1'), '0', 'closed group is not listed');
select t.login(1);
select t.expect_error(format('select * from public.join_group_bet(%L, %L)', :'c1', 'me'), 'already_joined');
select t.eq((select status from public.get_my_group_bets() where group_id = :'g1'), 'running', 'effective status running before any sync');
reset role;
select t.eq((select status from public.group_bets where id = :'g1'), 'recruiting', 'stored status still recruiting');

-- Plan: users 1-3 do every day; 4 skips day 2; 5 does only 2 sets on day 0; 6 skips day 6;
-- 7 skips day 1; 8 skips day 3; 9 skips day 4; 10 skips day 5.
\echo '--- 7. day 0'
select t.set_day(:'g1', 0);
set role authenticated;
select t.login(1);
select t.eq((select day_index || ' ' || sets_done || ' ' || completed from public.log_group_set(:'g1', 1)), '0 1 false', 'day 0: 1 set');
select t.expect_error(format('select * from public.log_group_set(%L, 2)', :'g1'), 'set_too_soon');
select t.expect_error(format('select * from public.log_group_set(%L, 3)', :'g1'), 'invalid_sets');   -- +2 at once
select t.backdate_sets(:'g1', 1);   -- 11 seconds "pass"
select t.expect_error(format('select * from public.log_group_set(%L, 3)', :'g1'), 'invalid_sets');   -- still +2
select t.eq((select day_index || ' ' || sets_done || ' ' || completed from public.log_group_set(:'g1', 2)), '0 2 false', 'day 0: +1 after 10 s');
select t.backdate_sets(:'g1', 1);
select t.eq((select day_index || ' ' || sets_done || ' ' || completed from public.log_group_set(:'g1', 3)), '0 3 true', 'day 0: 3 sets');
select t.eq((select day_index || ' ' || sets_done || ' ' || completed from public.log_group_set(:'g1', 2)), '0 2 false', 'day 0: can go down at once');
select t.eq((select day_index || ' ' || sets_done || ' ' || completed from public.log_group_set(:'g1', 2)), '0 2 false', 'day 0: same value again is fine');
select t.expect_error(format('select * from public.log_group_set(%L, 3)', :'g1'), 'set_too_soon');   -- up again within 10 s
select t.eq((select day_index || ' ' || sets_done || ' ' || completed from public.log_group_set(:'g1', 0)), '0 0 false', 'day 0: down to 0');
select t.backdate_sets(:'g1', 1);
select t.eq((select day_index || ' ' || sets_done || ' ' || completed from public.log_group_set(:'g1', 1)), '0 1 false', 'day 0: 0 -> 1');
select t.backdate_sets(:'g1', 1);
select t.eq((select day_index || ' ' || sets_done || ' ' || completed from public.log_group_set(:'g1', 2)), '0 2 false', 'day 0: 1 -> 2');
select t.backdate_sets(:'g1', 1);
select t.eq((select day_index || ' ' || sets_done || ' ' || completed from public.log_group_set(:'g1', 3)), '0 3 true', 'day 0: back to 3');
select t.eq(t.increases(:'g1', 1, 0)::text, '6', 'every increase is timestamped (1,2,3,1,2,3)');
select t.log_many(:'g1', '{"2":3,"3":3,"4":3,"5":2,"6":3,"7":3,"8":3,"9":3,"10":3}');
select t.login(5);
select t.eq((select my_status || ' ' || my_days::text from public.get_my_group_bets() where group_id = :'g1'), 'active [2, 0, 0, 0, 0, 0, 0]', 'user 5 still active during day 0');
reset role;

\echo '--- 8. day 1'
select t.set_day(:'g1', 1);
set role authenticated;
select t.login(5);
select t.expect_error(format('select * from public.log_group_set(%L, 3)', :'g1'), 'participant_out');
select t.eq((select my_status from public.get_my_group_bets() where group_id = :'g1'), 'out', 'user 5 is out after a short day 0');
-- an out member is free again: opens a new group while G1 is still running
select group_id as gx, invite_code as cx, new_balance as b from public.create_group_bet(3, 'Пятый') \gset
select t.eq(:'b', '0', 'out member 5 opened GX with the last 500');
select t.expect_error($$select * from public.create_group_bet(3, 'x')$$, 'already_in_group_bet');
-- active members of G1 are still busy
select t.login(1);
select t.expect_error($$select * from public.create_group_bet(3, 'x')$$, 'already_in_group_bet');
select t.expect_error(format('select * from public.join_group_bet(%L, %L)', :'cx', 'x'), 'already_in_group_bet');
select t.login(7);   -- skips day 1, but day 1 is not over yet: still active
select t.expect_error(format('select * from public.join_group_bet(%L, %L)', :'cx', 'x'), 'already_in_group_bet');
select t.login(8);   -- has not logged today yet: still active
select t.expect_error($$select * from public.create_group_bet(4, 'x')$$, 'already_in_group_bet');
select t.login(1);
select t.expect_error(format('select * from public.log_group_set(%L, 1)', :'g1'), 'set_too_soon');   -- 10 s also across days
select t.backdate_sets(:'g1', 1);
select t.eq((select day_index::text from public.log_group_set(:'g1', 1)), '1', 'day index 1');
select t.log_many(:'g1', '{"1":3,"2":3,"3":3,"4":3,"6":3,"8":3,"9":3,"10":3}');
reset role;

\echo '--- 9. days 2-6'
select t.set_day(:'g1', 2);
set role authenticated;
select t.log_many(:'g1', '{"1":3,"2":3,"3":3,"6":3,"8":3,"9":3,"10":3}');
select t.login(7);
select t.expect_error(format('select * from public.log_group_set(%L, 3)', :'g1'), 'participant_out');
select t.eq((select group_id::text || ' ' || new_balance from public.join_group_bet(:'cx', 'Седьмой')), :'gx' || ' 0', 'out member 7 joins another group');
select t.login(5);   -- now an active member of GX (recruiting): busy again
select t.expect_error($$select * from public.create_group_bet(3, 'x')$$, 'already_in_group_bet');
reset role;
select t.set_day(:'g1', 3);
set role authenticated;
select t.login(4);
select t.expect_error(format('select * from public.log_group_set(%L, 3)', :'g1'), 'participant_out');
select t.log_many(:'g1', '{"1":3,"2":3,"3":3,"6":3,"9":3,"10":3}');
select t.login(1);
select t.eq((select string_agg(display_name || ':' || days_completed || ':' || status, ' ' order by display_name)
               from public.get_group_bet_members(:'g1')),
            'U10:4:active U3:4:active U6:4:active U7:1:out U8:3:active U9:4:active User 4:2:out User 5:0:out Алиса:4:active Боб:4:active',
            'members on day 3');
reset role;
select t.set_day(:'g1', 4);
set role authenticated;
select t.log_many(:'g1', '{"1":3,"2":3,"3":3,"6":3,"10":3}');
reset role;
select t.set_day(:'g1', 5);
set role authenticated;
select t.log_many(:'g1', '{"1":3,"2":3,"3":3,"6":3}');
reset role;
select t.set_day(:'g1', 6);
set role authenticated;
select t.log_many(:'g1', '{"1":3,"2":3,"3":3}');
select t.log_many(:'g1', '{"6":2}');   -- user 6 does only 2 on the last day
reset role;
select t.eq(t.money()::text, :'money0', 'money conserved before payout');

\echo '--- 10. week over, before any sync'
select t.set_day(:'g1', 7);
set role authenticated;
select t.login(1);
select t.expect_error(format('select * from public.log_group_set(%L, 3)', :'g1'), 'group_not_running');
-- pot: 7 losers x 500 = 3500, 3 winners -> 1166 each, 2 stay with the app
select t.eq((select status || ' ' || my_status || ' ' || my_payout || ' ' || my_days::text || ' ' || my_settled from public.get_my_group_bets() where group_id = :'g1'),
            'finished won 1666 [3, 3, 3, 3, 3, 3, 3] false', 'projected win before sync, not settled yet');
select t.ok((select bool_and(abs(extract(epoch from server_now - clock_timestamp())) < 5) from public.get_my_group_bets()), 'server_now is the server clock');
select t.login(6);
select t.eq((select status || ' ' || my_status || ' ' || my_payout from public.get_my_group_bets() where group_id = :'g1'),
            'finished lost 0', 'projected loss before sync');
-- user 4 lost: may open a new group even though G1 is not settled yet
select t.login(4);
select group_id as g2, invite_code as c2, new_balance as b from public.create_group_bet(4, 'Четвёртый') \gset
select t.eq(:'b', '0', 'user 4 opened G2 with the last 500');

\echo '--- 11. sync pays once'
select t.login(1);
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'g1')), 'finished 1666 2166', 'winner sync');
select t.eq((select my_status || ' ' || my_payout || ' ' || my_settled from public.get_my_group_bets() where group_id = :'g1'), 'won 1666 true', 'settled after sync');
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'g1')), 'finished 1666 2166', 'second sync pays nothing more');
select t.login(6);
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'g1')), 'finished 0 500', 'loser sync');
select t.login(2);
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'g1')), 'finished 1666 2166', 'other winner already paid by the first sync');
select t.eq((select string_agg(display_name || ':' || days_completed || ':' || status, ' ' order by display_name)
               from public.get_group_bet_members(:'g1')),
            'U10:5:lost U3:7:won U6:6:lost U7:1:lost U8:3:lost U9:4:lost User 4:2:lost User 5:0:lost Алиса:7:won Боб:7:won',
            'members after payout');
reset role;
select t.eq(string_agg(t.balance(n)::text, ',' order by n), '2166,2166,2166,0,0,500,0,500,500,500', 'balances of users 1-10 (5 and 7 staked in GX)')
  from generate_series(1, 10) n;
set role authenticated;
select t.login(5);
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'g1')), 'finished 0 0', 'user 5: G1 settled as a loser');
select t.eq((select string_agg(status || ' ' || my_status || ' ' || my_payout, ',' order by created_at desc) from public.get_my_group_bets()),
            'recruiting active 0,finished lost 0', 'user 5: GX active, G1 lost');
select t.login(7);
select t.eq((select string_agg(status || ' ' || my_status || ' ' || my_payout, ',' order by created_at desc) from public.get_my_group_bets()),
            'recruiting active 0,finished lost 0', 'user 7: GX active, G1 lost');
reset role;
select t.eq((select count(*) || ' ' || sum(entry_fee) from public.group_bet_members where group_id = :'gx' and settled_at is null), '2 1000', 'GX holds the stakes of 5 and 7');
select t.eq(t.xp(1) || '/' || t.level(1) || ' ' || t.xp(2) || '/' || t.level(2) || ' ' || t.xp(6) || '/' || t.level(6),
            '150/2 150/2 0/1', 'winners +150 XP, level recomputed');
select t.eq((select status || ' ' || winners_count || ' ' || prize_pool || ' ' || house_take from public.group_bets where id = :'g1'),
            'finished 3 3500 2', 'G1 bookkeeping');
select t.eq((select string_agg(status || ':' || payout || ':' || xp_awarded, ',' order by user_id) from public.group_bet_members where group_id = :'g1'),
            'won:1666:150,won:1666:150,won:1666:150,lost:0:0,lost:0:0,lost:0:0,lost:0:0,lost:0:0,lost:0:0,lost:0:0', 'member rows');
select t.eq(t.money()::text, :'money0', 'money conserved after payout');
select t.eq((select public.group_bet_finalize(:'g1')), 'finished', 'finalize again: no-op');
select t.eq(t.balance(1)::text, '2166', 'still paid once');

-- =====================================================================
\echo '--- 12. G2: alone at closing -> cancelled with refund'
set role authenticated;
select t.login(11);
select t.eq((select participants || ' ' || is_member from public.list_open_group_bets() where group_id = :'g2'), '1 false', 'G2 listed');
reset role;
select t.age_group(:'g2', interval '4 hours');
set role authenticated;
select t.eq((select count(*)::text from public.list_open_group_bets() where group_id = :'g2'), '0', 'G2 not listed after closing');
select t.expect_error(format('select * from public.join_group_bet(%L, %L)', :'c2', 'late'), 'recruitment_closed');
select t.login(4);
select t.eq((select status || ' ' || my_status || ' ' || my_payout || ' ' || my_settled from public.get_my_group_bets() where group_id = :'g2'),
            'cancelled refunded 500 false', 'G2 shows cancelled before sync, refund not done yet');
select t.expect_error(format('select * from public.log_group_set(%L, 3)', :'g2'), 'group_not_running');
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'g2')), 'cancelled 500 500', 'refund on sync');
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'g2')), 'cancelled 500 500', 'no second refund');
select t.eq((select my_settled::text from public.get_my_group_bets() where group_id = :'g2'), 'true', 'refund is settled');
select t.eq((select string_agg(status || ' ' || my_status, ',' order by created_at desc) from public.get_my_group_bets()),
            'cancelled refunded,finished lost', 'my groups, newest first');
reset role;
select t.eq((select status || ' ' || winners_count || ' ' || prize_pool || ' ' || house_take from public.group_bets where id = :'g2'),
            'cancelled 0 0 0', 'G2 bookkeeping');
select t.eq(t.money()::text, :'money0', 'money conserved after refund');

-- =====================================================================
\echo '--- 13. G3: everybody wins -> everybody gets the own 500 back'
set role authenticated;
select t.login(11);
select group_id as g3, invite_code as c3 from public.create_group_bet(3, 'U11') \gset
select t.login(12); select * from public.join_group_bet(:'c3', 'U12') \g /dev/null
select t.login(13); select * from public.join_group_bet(:'c3', 'U13') \g /dev/null
reset role;
select t.set_day(:'g3', 0);
set role authenticated; select t.log_many(:'g3', '{"11":3,"12":3,"13":3}'); reset role;
select t.set_day(:'g3', 1);
set role authenticated; select t.log_many(:'g3', '{"11":3,"12":3,"13":3}'); reset role;
select t.set_day(:'g3', 2);
set role authenticated; select t.log_many(:'g3', '{"11":3,"12":3,"13":3}'); reset role;
select t.set_day(:'g3', 3);
set role authenticated; select t.log_many(:'g3', '{"11":3,"12":3,"13":3}'); reset role;
select t.set_day(:'g3', 4);
set role authenticated; select t.log_many(:'g3', '{"11":3,"12":3,"13":3}'); reset role;
select t.set_day(:'g3', 5);
set role authenticated; select t.log_many(:'g3', '{"11":3,"12":3,"13":3}'); reset role;
select t.set_day(:'g3', 6);
set role authenticated; select t.log_many(:'g3', '{"11":3,"12":3,"13":3}'); reset role;
select t.set_day(:'g3', 7);
set role authenticated;
select t.login(12);
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'g3')), 'finished 500 1000', 'all won: fee back');
reset role;
select t.eq(t.balance(11) || ' ' || t.balance(12) || ' ' || t.balance(13), '1000 1000 1000', 'G3 balances');
select t.eq(t.xp(11) || ' ' || t.xp(13), '150 150', 'G3 XP');
select t.eq((select winners_count || ' ' || prize_pool || ' ' || house_take from public.group_bets where id = :'g3'), '3 0 0', 'G3 bookkeeping');

-- =====================================================================
\echo '--- 14. G4: nobody wins -> the stakes stay with the app'
set role authenticated;
select t.login(14);
select group_id as g4, invite_code as c4 from public.create_group_bet(4, 'U14') \gset
select t.login(15); select * from public.join_group_bet(:'c4', 'U15') \g /dev/null
reset role;
select t.set_day(:'g4', 0);
set role authenticated; select t.log_many(:'g4', '{"14":3,"15":1}'); reset role;
select t.set_day(:'g4', 7);
set role authenticated;
select t.login(14);
select t.eq((select status || ' ' || my_status || ' ' || my_payout from public.get_my_group_bets() where group_id = :'g4'), 'finished lost 0', 'G4 projected');
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'g4')), 'finished 0 500', 'G4 sync');
reset role;
select t.eq((select winners_count || ' ' || prize_pool || ' ' || house_take from public.group_bets where id = :'g4'), '0 0 1000', 'G4 bookkeeping');
select t.eq(t.xp(14)::text, '0', 'no XP without a win');
select t.eq(t.money()::text, :'money0', 'money conserved');

-- =====================================================================
\echo '--- 15. sync_due_group_bets (the cron sweeper)'
set role authenticated;
select t.login(16);
select group_id as g5 from public.create_group_bet(3, 'U16') \gset
select t.login(17);
select group_id as g6, invite_code as c6 from public.create_group_bet(3, 'U17') \gset
select t.login(18); select * from public.join_group_bet(:'c6', 'U18') \g /dev/null
select t.expect_error($$select public.sync_due_group_bets()$$, 'permission denied for function sync_due_group_bets');
select t.expect_error(format('select public.group_bet_finalize(%L)', :'g6'), 'permission denied for function group_bet_finalize');
reset role;
select t.age_group(:'g5', interval '3 hours 1 minute');
select t.set_day(:'g6', 0);
select t.eq(public.sync_due_group_bets()::text, '2', 'sweeper handled 2 groups');
select t.eq((select status from public.group_bets where id = :'g5') || ',' || (select status from public.group_bets where id = :'g6'), 'cancelled,running', 'G5 cancelled, G6 started');
select t.eq(t.balance(16)::text, '1000', 'G5 refunded by the sweeper');
select t.eq(public.sync_due_group_bets()::text, '0', 'nothing left to sweep');
set role authenticated; select t.log_many(:'g6', '{"17":3,"18":3}'); reset role;
select t.set_day(:'g6', 1);
set role authenticated; select t.log_many(:'g6', '{"17":3}'); reset role;
select t.set_day(:'g6', 2);
set role authenticated; select t.log_many(:'g6', '{"17":3}'); reset role;
select t.set_day(:'g6', 3);
set role authenticated; select t.log_many(:'g6', '{"17":3}'); reset role;
select t.set_day(:'g6', 4);
set role authenticated; select t.log_many(:'g6', '{"17":3}'); reset role;
select t.set_day(:'g6', 5);
set role authenticated; select t.log_many(:'g6', '{"17":3}'); reset role;
select t.set_day(:'g6', 6);
set role authenticated; select t.log_many(:'g6', '{"17":3}'); reset role;
select t.set_day(:'g6', 7);
select t.eq(public.sync_due_group_bets()::text, '1', 'sweeper settles G6');
select t.eq(t.balance(17) || ' ' || t.balance(18), '1500 500', 'G6: winner gets 500 + 500');
select t.eq(t.money()::text, :'money0', 'money conserved');

-- =====================================================================
\echo '--- 16. a deleted account keeps the money trail, its stake goes to the pot'
set role authenticated;
select t.login(19);
select group_id as g7, invite_code as c7 from public.create_group_bet(3, 'U19') \gset
select t.login(16); select * from public.join_group_bet(:'c7', 'U16') \g /dev/null
reset role;
select t.set_day(:'g7', 0);
set role authenticated; select t.log_many(:'g7', '{"19":3,"16":3}'); reset role;
delete from auth.users where id = t.u(19);
select t.eq((select (creator_id is null) || ' ' || creator_name from public.group_bets where id = :'g7'), 'true Удалённый игрок', 'group survives creator deletion, name wiped');
select t.eq((select coalesce(user_id::text, 'null') || ' ' || display_name from public.group_bet_members where group_id = :'g7' and user_id is null), 'null Удалённый игрок', 'deleted member name wiped');
select t.eq((select display_name from public.group_bet_members where group_id = :'g7' and user_id = t.u(16)), 'U16', 'other names untouched');
select t.set_day(:'g7', 1);
set role authenticated; select t.log_many(:'g7', '{"16":3}'); reset role;
select t.set_day(:'g7', 2);
set role authenticated; select t.log_many(:'g7', '{"16":3}'); reset role;
select t.set_day(:'g7', 3);
set role authenticated; select t.log_many(:'g7', '{"16":3}'); reset role;
select t.set_day(:'g7', 4);
set role authenticated; select t.log_many(:'g7', '{"16":3}'); reset role;
select t.set_day(:'g7', 5);
set role authenticated; select t.log_many(:'g7', '{"16":3}'); reset role;
select t.set_day(:'g7', 6);
set role authenticated; select t.log_many(:'g7', '{"16":3}'); reset role;
select t.set_day(:'g7', 7);
set role authenticated;
select t.login(16);
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet(:'g7')), 'finished 1000 1500', 'G7: survivor takes the pot');
reset role;
select t.eq((select string_agg(coalesce(user_id::text, 'null') || ':' || status, ',' order by user_id nulls last) from public.group_bet_members where group_id = :'g7'),
            t.u(16) || ':won,null:lost', 'deleted member row kept as lost');
set role authenticated;
select t.login(16);
select t.eq((select string_agg(display_name || ':' || status, ',' order by display_name) from public.get_group_bet_members(:'g7')),
            'U16:won,Удалённый игрок:lost', 'members list shows the wiped name');
reset role;

-- =====================================================================
\echo '--- 17. clients cannot write or peek'
set role authenticated;
select t.login(1);
select t.expect_error($$insert into public.group_bets (invite_code, creator_name, join_hours, closes_at, starts_at, ends_at) values ('AAAAAA','x',3,now(),now(),now())$$, 'permission denied for table group_bets');
select t.expect_error($$update public.group_bet_members set payout = 9999$$, 'permission denied for table group_bet_members');
select t.expect_error($$delete from public.group_bet_members$$, 'permission denied for table group_bet_members');
select t.expect_error($$insert into public.group_bet_marks (member_id, day_index, sets_done) values (gen_random_uuid(), 0, 3)$$, 'permission denied for table group_bet_marks');
select t.expect_error($$update public.group_bet_marks set sets_done = 3$$, 'permission denied for table group_bet_marks');
select t.expect_error($$update public.group_bets set status = 'finished'$$, 'permission denied for table group_bets');
select t.expect_error(format('select * from public.group_bet_member_results(%L, now())', :'g1'), 'permission denied for function group_bet_member_results');
select t.expect_error($$select public.group_bet_user_busy(auth.uid(), now())$$, 'permission denied for function group_bet_user_busy');
select t.expect_error($$select public.group_bet_random_code()$$, 'permission denied for function group_bet_random_code');
-- direct SELECT is revoked as well: the app reads through the RPCs only
select t.expect_error($$select * from public.group_bets$$, 'permission denied for table group_bets');
select t.expect_error($$select * from public.group_bet_members$$, 'permission denied for table group_bet_members');
select t.expect_error($$select * from public.group_bet_marks$$, 'permission denied for table group_bet_marks');
select t.expect_error($$select public.group_bet_clean_name('x')$$, 'permission denied for function group_bet_clean_name');
reset role;
set role anon;
select t.expect_error($$select * from public.group_bets$$, 'permission denied for table group_bets');
select t.expect_error($$select * from public.group_bet_members$$, 'permission denied for table group_bet_members');
select t.expect_error($$select * from public.group_bet_marks$$, 'permission denied for table group_bet_marks');
reset role;

-- =====================================================================
\echo '--- 18. 30-day window of get_my_group_bets'
select t.age_group(:'g1', interval '31 days');
set role authenticated;
select t.login(1);
select t.eq((select count(*)::text from public.get_my_group_bets() where group_id = :'g1'), '0', 'settled group older than 30 days is hidden');
reset role;

-- =====================================================================
\echo '--- 19. at most 3 new groups per user in 24 hours'
set role authenticated;
select t.login(60);
select group_id as gt1 from public.create_group_bet(3, 'U60') \gset
reset role; select t.age_group(:'gt1', interval '3 hours 1 minute'); set role authenticated;  -- alone: cancelled by the clock
select t.login(60);
select group_id as gt2 from public.create_group_bet(3, 'U60') \gset
reset role; select t.age_group(:'gt2', interval '3 hours 1 minute'); set role authenticated;
select t.login(60);
select group_id as gt3 from public.create_group_bet(3, 'U60') \gset
reset role; select t.age_group(:'gt3', interval '3 hours 1 minute'); set role authenticated;
select t.login(60);
select t.expect_error($$select * from public.create_group_bet(3, 'U60')$$, 'too_many_groups');
reset role;
select t.eq(t.balance(60)::text, '500', 'too_many_groups is checked before the fee');
select t.age_group(:'gt1', interval '21 hours');   -- the first one is now older than 24 h
set role authenticated;
select t.login(60);
select t.eq((select new_balance::text from public.create_group_bet(4, 'U60')), '0', 'a slot frees up after 24 h');
reset role;

-- =====================================================================
\echo '--- 20. open list: fuller groups first, then the sooner closing; lone groups newest first'
set role authenticated;
select t.login(61); select group_id as ga from public.create_group_bet(3, 'A') \gset
select t.login(62); select group_id as gb, invite_code as cb from public.create_group_bet(4, 'B') \gset
select t.login(63); select * from public.join_group_bet(:'cb', 'x') \g /dev/null
select t.login(64); select * from public.join_group_bet(:'cb', 'x') \g /dev/null
select t.login(65); select group_id as gc, invite_code as cc from public.create_group_bet(4, 'C') \gset
select t.login(66); select * from public.join_group_bet(:'cc', 'x') \g /dev/null
select t.login(67); select group_id as gd from public.create_group_bet(4, 'D') \gset
select t.login(70);
select t.eq((select string_agg(case l.group_id when :'ga' then 'A' when :'gb' then 'B' when :'gc' then 'C' when :'gd' then 'D' end, '' order by l.ord)
               from public.list_open_group_bets() with ordinality
                    as l(group_id, invite_code, creator_name, participants, max_participants, closes_at, is_member, ord)
              where l.group_id in (:'ga', :'gb', :'gc', :'gd')),
            'BCDA', 'order: 3 members, 2 members, then lone groups newest first');
select t.ok((select bool_and(prev_n is null or prev_n > participants or (prev_n = participants and (participants = 1 or prev_c <= closes_at)))
               from (select participants, closes_at,
                            lag(participants) over (order by ord) as prev_n,
                            lag(closes_at) over (order by ord) as prev_c
                       from public.list_open_group_bets() with ordinality
                            as l(group_id, invite_code, creator_name, participants, max_participants, closes_at, is_member, ord)) x),
            'whole list sorted by participants desc, then closes_at asc (lone groups: newest first)');
select t.login(61);
select t.eq((select status || ' ' || my_status || ' ' || my_settled from public.get_my_group_bets() where group_id = :'ga'), 'recruiting active false', 'recruiting: not settled');
reset role;

-- =====================================================================
\echo '--- 21. display names are cleaned'
select t.eq(public.group_bet_clean_name(E'\u202Eabc\u202C'), 'abc', 'RLO/PDF removed');
select t.eq(public.group_bet_clean_name(E'Al\u200Bi\u200Dce\uFEFF'), 'Alice', 'zero-width removed');
select t.eq(public.group_bet_clean_name(E'\u2066Bob\u2069\u200E'), 'Bob', 'isolates and marks removed');
select t.eq(public.group_bet_clean_name(E'  a \n\t  b  '), 'a b', 'controls removed, spaces collapsed');
select t.eq(public.group_bet_clean_name(repeat('Я', 500)), repeat('Я', 24), 'long input cut to 24');
select t.eq(public.group_bet_clean_name(repeat('x', 23) || ' yz'), repeat('x', 23), 'no trailing space after the cut');
select t.eq(public.group_bet_clean_name(repeat(' ', 200) || 'Василий'), null, 'only the first 200 chars are looked at');
select t.eq(public.group_bet_clean_name(E'\u200B\u202E\u200B'), null, 'invisible only -> null');
select t.eq(public.group_bet_clean_name(E'\u3164\u3164\u3164'), null, 'hangul filler only -> null');
select t.eq(public.group_bet_clean_name(E'Bo\u00ADb\uFFA0'), 'Bob', 'soft hyphen and halfwidth filler removed');
select t.eq(public.group_bet_clean_name('!!! ***'), null, 'no letter or digit -> null');
select t.eq(public.group_bet_clean_name('🔥🔥'), null, 'emoji only -> null');
select t.eq(public.group_bet_clean_name(null), null, 'null -> null');
select t.eq(public.group_bet_clean_name('Вася 🔥'), 'Вася 🔥', 'Cyrillic counts as letters');
select t.eq(public.group_bet_clean_name('Ἀχιλλεύς'), 'Ἀχιλλεύς', 'Greek counts as letters');
select t.eq(public.group_bet_clean_name('007'), '007', 'digits count');
update public.profiles set display_name = E'\u202EEvil\u200B Twin' where id = t.u(68);
update public.profiles set display_name = '***' where id = t.u(69);
set role authenticated;
select t.login(68);
select group_id as gn, invite_code as cn from public.create_group_bet(3, E'\u202E\u200B ') \gset
select t.login(69); select * from public.join_group_bet(:'cn', '') \g /dev/null
select t.login(71); select * from public.join_group_bet(:'cn', repeat('Я', 300)) \g /dev/null
select t.login(72); select * from public.join_group_bet(:'cn', E'Mal\u202Elory') \g /dev/null
select t.login(68);
select t.eq((select string_agg(display_name, '|' order by display_name collate "C") from public.get_group_bet_members(:'gn')),
            'Evil Twin|Mallory|Игрок|' || repeat('Я', 24), 'names cleaned on create and join (profile fallback, then «Игрок»)');
select t.eq((select creator_name from public.list_open_group_bets() where group_id = :'gn'), 'Evil Twin', 'creator name from the cleaned profile');
reset role;

-- user 19's own balance (500) left with the deleted account; everything else is accounted for
select t.eq(t.money()::text, (:'money0'::bigint - 500)::text, 'money conserved at the end');
\echo 'ALL SCENARIOS PASSED'
