#!/usr/bin/env bash
# Races between parallel sessions: last seat, one user joining two groups at once,
# double payout from parallel syncs, the cron sweeper racing a client sync.
# Needs the database prepared by run.sh (stub + migration + 10_helpers.sql).
set -euo pipefail
DB="${DB:-group_bets_check}"
PSQL="${PSQL:-su postgres -c psql}"

q() { # SQL from stdin, stops on the first error
  if [[ "$PSQL" == "su postgres -c psql" ]]; then
    su postgres -c "psql -X -q -t -A -v ON_ERROR_STOP=1 -d $DB"
  else
    $PSQL -X -q -t -A -v ON_ERROR_STOP=1 -d "$DB"
  fi
}

q <<'SQL'
select t.seed(21, 45, 1000);
set role authenticated;
select t.login(21); create temp table ids as select group_id, invite_code from public.create_group_bet(3, 'G8');
select t.login(22); select from public.join_group_bet((select invite_code from ids), 'x');
select t.login(23); select from public.join_group_bet((select invite_code from ids), 'x');
select t.login(24); select from public.join_group_bet((select invite_code from ids), 'x');
select t.login(25); select from public.join_group_bet((select invite_code from ids), 'x');
select t.login(26); select from public.join_group_bet((select invite_code from ids), 'x');
select t.login(27); select from public.join_group_bet((select invite_code from ids), 'x');
select t.login(28); select from public.join_group_bet((select invite_code from ids), 'x');
select t.login(29); select from public.join_group_bet((select invite_code from ids), 'x');
reset role;
SQL
CODE8=$(echo "select g.invite_code from public.group_bets g join public.group_bet_members m on m.group_id = g.id where m.user_id = t.u(21)" | q)

echo "--- A. two people race for the last seat of $CODE8"
q <<SQL &
set role authenticated; select t.login(30);
begin;
select 'A joined' from public.join_group_bet('$CODE8', 'A');
select pg_sleep(2);
commit;
SQL
PID=$!
sleep 0.5
q <<SQL
set role authenticated; select t.login(31);
select t.expect_error(\$\$select * from public.join_group_bet('$CODE8', 'B')\$\$, 'group_full');
SQL
wait $PID
q <<SQL
select t.eq((select count(*)::text from public.group_bet_members m join public.group_bets g on g.id = m.group_id where g.invite_code = '$CODE8'), '10', 'exactly 10 members');
select t.eq(t.balance(30) || ' ' || t.balance(31), '500 1000', 'only the winner of the race paid');
SQL

echo "--- B. one user joins two groups at the same moment"
q <<'SQL'
set role authenticated;
select t.login(32); select from public.create_group_bet(3, 'G9');
select t.login(33); select from public.create_group_bet(4, 'G10');
SQL
C9=$(echo "select g.invite_code from public.group_bets g where g.creator_id = t.u(32)" | q)
C10=$(echo "select g.invite_code from public.group_bets g where g.creator_id = t.u(33)" | q)
q <<SQL &
set role authenticated; select t.login(34);
begin;
select 'joined G9' from public.join_group_bet('$C9', 'x');
select pg_sleep(2);
commit;
SQL
PID=$!
sleep 0.5
q <<SQL
set role authenticated; select t.login(34);
select t.expect_error(\$\$select * from public.join_group_bet('$C10', 'x')\$\$, 'already_in_group_bet');
SQL
wait $PID
q <<'SQL'
select t.eq((select count(*)::text from public.group_bet_members where user_id = t.u(34)), '1', 'user 34 is in one group');
select t.eq(t.balance(34)::text, '500', 'user 34 paid once');
SQL

echo "--- C. parallel syncs pay once"
q <<'SQL'
set role authenticated;
select t.login(35); create temp table g11 as select group_id, invite_code from public.create_group_bet(3, 'G11');
select t.login(36); select from public.join_group_bet((select invite_code from g11), 'x');
select t.login(37); select from public.join_group_bet((select invite_code from g11), 'x');
reset role;
do $$
declare gid uuid := (select group_id from g11); d integer;
begin
  for d in 0..6 loop
    perform t.set_day(gid, d);
    perform set_config('role', 'authenticated', true);
    perform t.log_many(gid, '{"35":3,"36":3}');
    perform set_config('role', 'postgres', true);
  end loop;
  perform t.set_day(gid, 7);
end $$;
SQL
G11=$(echo "select g.id from public.group_bets g where g.creator_id = t.u(35)" | q)
q <<SQL &
set role authenticated; select t.login(35);
begin;
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet('$G11')), 'finished 750 1250', 'sync A (holds the lock)');
select pg_sleep(2);
commit;
SQL
PID=$!
sleep 0.5
q <<SQL &
set role authenticated; select t.login(36);
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet('$G11')), 'finished 750 1250', 'sync B (waited)');
SQL
PID2=$!
q <<SQL
set role authenticated; select t.login(35);
select t.eq((select status || ' ' || my_payout || ' ' || new_balance from public.sync_group_bet('$G11')), 'finished 750 1250', 'sync C, same user, waited');
SQL
wait $PID; wait $PID2
q <<SQL
-- 1 loser x 500 shared by 2 winners -> 250 each, plus own 500
select t.eq(t.balance(35) || ' ' || t.balance(36) || ' ' || t.balance(37), '1250 1250 500', 'G11 paid once');
select t.eq((select winners_count || ' ' || prize_pool || ' ' || house_take from public.group_bets where id = '$G11'), '2 500 0', 'G11 bookkeeping');
SQL

echo "--- D. cron sweeper races a client sync"
q <<'SQL'
set role authenticated;
select t.login(38); create temp table g12 as select group_id, invite_code from public.create_group_bet(3, 'G12');
select t.login(39); select from public.join_group_bet((select invite_code from g12), 'x');
reset role;
do $$
declare gid uuid := (select group_id from g12); d integer;
begin
  for d in 0..6 loop
    perform t.set_day(gid, d);
    perform set_config('role', 'authenticated', true);
    perform t.log_many(gid, '{"38":3,"39":3}');
    perform set_config('role', 'postgres', true);
  end loop;
  perform t.set_day(gid, 7);
end $$;
SQL
G12=$(echo "select g.id from public.group_bets g where g.creator_id = t.u(38)" | q)
q <<SQL &
set role authenticated; select t.login(38);
begin;
select t.eq((select status || ' ' || my_payout from public.sync_group_bet('$G12')), 'finished 500', 'client sync holds the lock');
select pg_sleep(2);
commit;
SQL
PID=$!
sleep 0.5
q <<'SQL'
select t.eq(public.sync_due_group_bets()::text, '1', 'sweeper waited and found it settled');
SQL
wait $PID
q <<'SQL'
select t.eq(t.balance(38) || ' ' || t.balance(39), '1000 1000', 'G12 paid once');
SQL

echo "--- E. sweeper skips a group locked longer than its lock_timeout"
q <<'SQL'
set role authenticated;
select t.login(40); create temp table g13 as select group_id from public.create_group_bet(3, 'G13');
reset role;
select t.age_group((select group_id from g13), interval '3 hours 1 minute');
SQL
G13=$(echo "select g.id from public.group_bets g where g.creator_id = t.u(40)" | q)
q <<SQL &
begin;
select 1 from public.group_bets where id = '$G13' for update;
select pg_sleep(7);
commit;
SQL
PID=$!
sleep 0.5
q <<'SQL'
select t.eq(public.sync_due_group_bets()::text, '0', 'sweeper gave up on the locked group (warning above)');
SQL
wait $PID
q <<SQL
select t.eq(public.sync_due_group_bets()::text, '1', 'next run cancels it');
select t.eq(t.balance(40)::text, '1000', 'G13 refunded');
SQL

echo "CONCURRENCY CHECKS PASSED"
