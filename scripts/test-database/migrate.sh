#!/usr/bin/env bash
# RYT-116: applies the migrations a database lacks, in the order of the files, each one whole or not at all.
# The empty database of the rehearsal and the test project go through the same steps.
#
#   migrate.sh <database URL> <project whose server functions it may wake>
#
# History is compared by name: hosted projects number a migration by the moment it was applied.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
. "$here/../backup/quiet.sh"
db=$1 project=$2
sql() { psql "$db" -Xq -v ON_ERROR_STOP=1 "$@" >/dev/null; }

quiet "the database answers" sql -c 'select 1'
# Production is never the target, whatever address is given. PRE lives only there.
[ "$(psql "$db" -XAtq -c "select to_regnamespace('pre') is null and to_regnamespace('pre_private') is null")" = t ] ||
  { echo "FAILED: that database holds PRE, so it is production"; exit 1; }

quiet "the default grants of production" sql -f "$here/defaults.sql"
quiet "the history of migrations" sql -c 'create schema if not exists supabase_migrations' \
  -c 'create table if not exists supabase_migrations.schema_migrations
        (version text primary key, statements text[], name text)'
known=$(psql "$db" -XAtq -c 'select name from supabase_migrations.schema_migrations')
applied=0
for file in "$here"/../../supabase/migrations/*.sql; do
  base=$(basename "$file" .sql)
  name=${base#*_}
  if grep -Fxq -- "$name" <<<"$known"; then continue; fi
  FILE=$file quiet "$name" sql --single-transaction -v project="$project" -v version="${base%%_*}" \
    -v name="$name" -f "$file" -f "$here/own-functions.sql" -f "$here/record.sql"
  applied=$((applied + 1))
done
echo "MIGRATED: $applied applied, $(ls "$here"/../../supabase/migrations/*.sql | wc -l) in the repository"
