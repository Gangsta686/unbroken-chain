-- Looking at a group by code (20261218140000_group_bets_peek.sql).
\set ON_ERROR_STOP on
\set QUIET on
\o /dev/null
set client_min_messages = notice;

select t.seed(110, 114, 1000);
insert into public.admin_users (user_id) values (t.u(110)) on conflict do nothing;
select t.money() as money_pk \gset

\echo '--- P1. peek a test group and a normal group by code'
set role authenticated;
select t.login(110);
select group_id as pt, invite_code as pc from public.create_group_bet(0, 'Админ') \gset
select t.login(111);
select group_id as pn, invite_code as pnc from public.create_group_bet(3, 'U111') \gset
select t.login(112);
select t.eq((select status || ' ' || participants || '/' || max_participants || ' ' || entry_fee || ' ' || is_test || ' ' || day_seconds || ' ' || is_member || ' ' || creator_name
               from public.peek_group_bet(lower(' ' || :'pc' || ' '))),
            'recruiting 1/10 10 true 300 false Админ', 'test group seen by an outsider, code trimmed and upper-cased');
select t.eq((select entry_fee || ' ' || is_test || ' ' || day_seconds from public.peek_group_bet(:'pnc')),
            '500 false 86400', 'normal group');
select t.ok((select abs(extract(epoch from closes_at - (now() + interval '120 seconds'))) < 5 and server_now is not null
               from public.peek_group_bet(:'pc')), 'closing time and server clock');
select t.login(110);
select t.eq((select is_member::text from public.peek_group_bet(:'pc')), 'true', 'creator is a member');

\echo '--- P2. errors'
select t.login(112);
select t.expect_error($$select * from public.peek_group_bet('ZZZZZZ')$$, 'group_not_found');
select t.expect_error($$select * from public.peek_group_bet('abc')$$, 'group_not_found');
select t.expect_error($$select * from public.peek_group_bet(null)$$, 'group_not_found');
select t.expect_error($$select * from public.peek_group_bet('IIIIII')$$, 'group_not_found');
select set_config('request.jwt.claims', '', false);
select t.expect_error($$select * from public.peek_group_bet('ABCDEF')$$, 'auth_required');
reset role;

select t.eq(t.balance(112)::text, '1000', 'peeking charges nothing');

\echo '--- P3. status follows the clock'
select t.age_group(:'pt', interval '121 seconds');
set role authenticated;
select t.login(112);
select t.eq((select status from public.peek_group_bet(:'pc')), 'cancelled', 'lone test group past its recruitment reads cancelled');
reset role;
select public.sync_due_group_bets() \g /dev/null

\echo '--- P4. privileges'
select t.ok(not has_function_privilege('anon', 'public.peek_group_bet(text)', 'execute')
            and has_function_privilege('authenticated', 'public.peek_group_bet(text)', 'execute'), 'authenticated only');

-- close the normal recruitment so nothing is left open for later checks
select t.age_group(:'pn', interval '3 hours 1 second');
select public.sync_due_group_bets() \g /dev/null
select t.eq(t.money()::text, :'money_pk', 'money conserved in peek scenarios');
\echo 'PEEK SCENARIOS PASSED'
