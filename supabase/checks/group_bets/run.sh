#!/usr/bin/env bash
# Runs the group bet checks on a throwaway LOCAL Postgres database.
# Usage: PSQL="psql -U postgres -h localhost" ./run.sh   (default: sudo -u postgres psql)
# Never point it at the real Supabase project: it drops and recreates the database.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../../.." && pwd)"
DB="${DB:-group_bets_check}"
PSQL="${PSQL:-su postgres -c psql}"

run() { # run <db> <file>
  if [[ "$PSQL" == "su postgres -c psql" ]]; then
    su postgres -c "psql -X -q -v ON_ERROR_STOP=1 -d $1 -f '$2'"
  else
    $PSQL -X -q -v ON_ERROR_STOP=1 -d "$1" -f "$2"
  fi
}
cmd() { # cmd <db> <sql>
  if [[ "$PSQL" == "su postgres -c psql" ]]; then
    su postgres -c "psql -X -q -v ON_ERROR_STOP=1 -d $1 -c \"$2\""
  else
    $PSQL -X -q -v ON_ERROR_STOP=1 -d "$1" -c "$2"
  fi
}

cmd postgres "drop database if exists $DB with (force)"
cmd postgres "create database $DB"

run "$DB" "$HERE/00_stub.sql"
run "$DB" "$ROOT/supabase/migrations/20261218100000_group_bets.sql"
# The migration must be re-runnable without errors.
run "$DB" "$ROOT/supabase/migrations/20261218100000_group_bets.sql"
run "$DB" "$HERE/10_helpers.sql"
run "$DB" "$HERE/20_scenarios.sql"
DB="$DB" PSQL="$PSQL" bash "$HERE/30_concurrency.sh"
echo "group bet checks: done"
