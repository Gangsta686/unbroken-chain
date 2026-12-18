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
select t.seed(21, 55, 1000);
-- settle whatever the scenario script left overdue, so the sweeper counts below are exact
select public.sync_due_group_bets();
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

echo "--- F. R2: a set logged at the very end of a day vs joining another group"
q <<'SQL'
set role authenticated;
select t.login(46); select from public.create_group_bet(3, 'R1');
select t.login(47); select from public.join_group_bet((select invite_code from public.list_open_group_bets() where creator_name = 'R1'), 'x');
select t.login(48); select from public.create_group_bet(3, 'R1b');
reset role;
do $$
declare gid uuid := (select id from public.group_bets where creator_id = t.u(46));
begin
  perform t.set_day(gid, 0);
  perform set_config('role', 'authenticated', true);
  perform t.log_many(gid, '{"46":3,"47":3}');
  perform set_config('role', 'postgres', true);
  perform t.set_day(gid, 1);
  perform set_config('role', 'authenticated', true);
  perform t.log_many(gid, '{"47":2}');         -- one set short on day 1
  perform set_config('role', 'postgres', true);
  perform t.backdate_sets(gid, 47);
  perform t.set_boundary(gid, 1, 3);           -- day 1 ends in 3 seconds
end $$;
SQL
R1=$(echo "select id from public.group_bets where creator_id = t.u(46)" | q)
C1B=$(echo "select invite_code from public.group_bets where creator_id = t.u(48)" | q)
q <<SQL &
set role authenticated; select t.login(47);
begin;
select t.eq((select day_index || ' ' || sets_done from public.log_group_set('$R1', 3)), '1 3', 'last set of day 1, just in time (holds the row)');
select pg_sleep(5);                              -- commits after day 1 is over
commit;
SQL
PID=$!
sleep 4                                          # day 1 is over, the set above is not committed yet
q <<SQL
set role authenticated; select t.login(47);
select t.expect_error(\$\$select * from public.join_group_bet('$C1B', 'x')\$\$, 'already_in_group_bet');
SQL
wait $PID
q <<SQL
select t.eq((select count(*)::text from public.group_bet_members where user_id = t.u(47) and settled_at is null), '1', 'user 47 is in one group only');
select t.eq(t.balance(47)::text, '500', 'user 47 paid once');
select t.eq((select status from public.group_bet_member_results('$R1', now()) where user_id = t.u(47)), 'active', 'user 47 stays active in R1');
SQL

echo "--- G. R2: joining another group vs a set from a transaction that began before the day ended"
q <<'SQL'
set role authenticated;
select t.login(49); select from public.create_group_bet(3, 'R2');
select t.login(50); select from public.join_group_bet((select invite_code from public.list_open_group_bets() where creator_name = 'R2'), 'x');
select t.login(51); select from public.create_group_bet(3, 'R2b');
reset role;
do $$
declare gid uuid := (select id from public.group_bets where creator_id = t.u(49));
begin
  perform t.set_day(gid, 0);
  perform set_config('role', 'authenticated', true);
  perform t.log_many(gid, '{"49":3,"50":3}');
  perform set_config('role', 'postgres', true);
  perform t.set_day(gid, 1);
  perform set_config('role', 'authenticated', true);
  perform t.log_many(gid, '{"50":2}');
  perform set_config('role', 'postgres', true);
  perform t.backdate_sets(gid, 50);
  perform t.set_boundary(gid, 1, 2);           -- day 1 ends in 2 seconds
end $$;
SQL
R2=$(echo "select id from public.group_bets where creator_id = t.u(49)" | q)
C2B=$(echo "select invite_code from public.group_bets where creator_id = t.u(51)" | q)
q <<SQL &
set role authenticated; select t.login(50);
begin;
select now();                                    -- the transaction starts while day 1 is still on
select pg_sleep(4);                              -- meanwhile day 1 ends and the user joins R2b
select t.expect_error(\$\$select * from public.log_group_set('$R2', 3)\$\$, 'participant_out');
commit;
SQL
PID=$!
sleep 2.5
q <<SQL
set role authenticated; select t.login(50);
select t.eq((select (group_id is not null)::text from public.join_group_bet('$C2B', 'x')), 'true', 'out by the clock: joins R2b');
SQL
wait $PID
q <<SQL
select t.eq((select sets_done::text from public.group_bet_marks mk join public.group_bet_members m on m.id = mk.member_id
              where m.group_id = '$R2' and m.user_id = t.u(50) and mk.day_index = 1), '2', 'the late set was not logged');
select t.eq((select status from public.group_bet_member_results('$R2', now()) where user_id = t.u(50)), 'out', 'user 50 is out of R2');
select t.eq((select count(*)::text from public.group_bet_members m join public.group_bets g on g.id = m.group_id
              where m.user_id = t.u(50) and g.creator_id = t.u(51)), '1', 'user 50 is active in R2b only');
SQL

echo "CONCURRENCY CHECKS PASSED"
