#!/usr/bin/env bash
# RYT-116: puts a decrypted copy in a database. The same steps rehearse every copy and would bring
# production back; docs/backups.md says how. Runs in the official Postgres image.
#
#   restore.sh <folder of the copy> <database URL> empty      an empty Postgres (the rehearsal)
#   restore.sh <folder of the copy> <database URL> supabase   a new Supabase project
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
. "$here/quiet.sh"
copy=$1 db=$2 kind=$3
sql() { psql "$db" -Xq -v ON_ERROR_STOP=1 "$@" >/dev/null; }

(cd "$copy" && grep -E '^[0-9a-f]{64}  ' MANIFEST.txt | sha256sum --check --quiet)
echo "ok: the files are the ones that were written"

if [ "$kind" = empty ]; then
  quiet "the roles" sql -f "$copy/roles.sql"
  quiet "the extensions" sql -c 'create schema extensions' \
    -c 'create extension pgcrypto schema extensions' -c 'create extension "uuid-ossp" schema extensions' \
    -c 'create publication supabase_realtime'
  # The policies of files name functions of the application, which come later (platform.sql).
  pg_restore --list "$copy/supabase.dump" | grep -v ' POLICY storage ' >/tmp/supabase.list
  quiet "the platform's own schemas" pg_restore --dbname="$db" --no-owner --exit-on-error \
    --use-list=/tmp/supabase.list "$copy/supabase.dump"
  # As a new project comes: whatever postgres makes in public is open to the roles of the API.
  quiet "the default grants of a new project" sql \
    -c 'alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role' \
    -c 'alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role' \
    -c 'alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role'
elif [ "$kind" = supabase ]; then
  used=$(psql "$db" -XAtq -c "select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and n.nspname in ('public', 'private', 'media', 'mcp')")
  [ "$used" = 0 ] || { echo "FAILED: that database already has $used tables; use a new project"; exit 1; }
else
  echo "FAILED: say empty or supabase" && exit 1
fi

PGOPTIONS='-c session_replication_role=replica' quiet "the accounts" \
  pg_restore --dbname="$db" --no-owner --data-only --exit-on-error "$copy/accounts.dump"
# A dump says only what differs from a plain Postgres, so the open defaults of a new project would stay on
# every restored table and function. They go first; the dump brings those of production.
quiet "no default grants" sql \
  -c 'alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role' \
  -c 'alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role' \
  -c 'alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role'
# The schema public exists everywhere, and the platform's administrator keeps its own default grants.
pg_restore --list "$copy/app.dump" |
  grep -vE ' (SCHEMA - public|COMMENT - SCHEMA public) |DEFAULT ACL .* supabase_admin$' >/tmp/app.list
quiet "the application" pg_restore --dbname="$db" --no-owner --exit-on-error --use-list=/tmp/app.list "$copy/app.dump"
quiet "policies of files, live tables and the API's check" sql -f "$copy/platform.sql"
[ "$kind" = empty ] || quiet "the scheduled jobs" sql -f "$copy/cron.sql"

mkdir -p /tmp/now
quiet "what the restored database holds" sql -v dir=/tmp/now -f "$here/catalogue.sql"
bad=0
for list in counts shape; do
  if ! diff -q "$copy/$list.tsv" "/tmp/now/$list.tsv" >/dev/null; then
    bad=1
    echo "FAILED: $list differ in:"
    # Which ones, never how many: the log is public.
    diff "$copy/$list.tsv" "/tmp/now/$list.tsv" | sed -nE 's/^[<>] (.*)\t[0-9]+$/  \1/p' | sort -u | head -30
  fi
done
[ "$bad" = 0 ] || exit 1
echo "RESTORED: $(wc -l <"$copy/counts.tsv") tables with the same rows, and the same functions, policies and grants"
