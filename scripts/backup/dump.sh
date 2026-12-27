#!/usr/bin/env bash
# RYT-116: one consistent copy of production in /out. It only reads. Runs in the official Postgres image.
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
. "$here/quiet.sh"
out=/out
: "${BACKUP_DB_URL:?}"
# If the session below ends early, writing to it must fail here with a message, not kill the script.
trap '' PIPE

# One reading of the database for everything: a session keeps it open and the dumps look through it.
coproc HOLD { psql "$BACKUP_DB_URL" -XAtq -v ON_ERROR_STOP=1 -v dir="$out" 2>/tmp/hold.log; }
hold_in=${HOLD[1]} hold_out=${HOLD[0]}
say() { printf '%s\n' "$1" >&"$hold_in"; }
answer() {
  local line
  if ! read -r -t 120 line <&"$hold_out"; then
    echo "FAILED: reading production"
    quiet "the session" sh -c 'cat /tmp/hold.log >&2; exit 1' || true
    exit 1
  fi
  printf '%s' "$line"
}
say 'set statement_timeout = 0; set idle_in_transaction_session_timeout = 0;'
say 'begin isolation level repeatable read read only;'
say 'select pg_export_snapshot();'
snapshot=$(answer)
[[ "$snapshot" =~ ^[0-9A-F-]+$ ]] || { echo "FAILED: no snapshot"; exit 1; }

say "\\i $here/catalogue.sql"
say "\\i $here/platform.sql"
say '\echo ready'
[ "$(answer)" = ready ]
echo "ok: what the copy must hold ($(wc -l <"$out/counts.tsv") tables)"

dump() { pg_dump "$BACKUP_DB_URL" --snapshot="$snapshot" --format=custom --no-owner "$@"; }
quiet "the application, schema and rows" dump --file="$out/app.dump" \
  --schema=public --schema=private --schema=media --schema=mcp --schema=supabase_migrations
# People and their ways in. Open sessions and one-time tokens stay out: after a restore everybody signs in.
quiet "the accounts" dump --file="$out/accounts.dump" --data-only \
  --table=auth.users --table=auth.identities --table=auth.mfa_factors \
  --table=auth.oauth_clients --table=auth.oauth_consents --table=storage.buckets
# Only to rehearse on an empty Postgres: a Supabase project brings these two of its own.
quiet "the platform's own schemas" dump --file="$out/supabase.dump" --schema-only --no-acl \
  --schema=auth --schema=storage

say 'commit;'
say '\q'
wait "$HOLD_PID" 2>/dev/null || true

for file in app.dump accounts.dump supabase.dump counts.tsv shape.tsv roles.sql platform.sql; do
  test -s "$out/$file" || { echo "FAILED: $file is empty"; exit 1; }
done
{
  echo "taken_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "commit=${COMMIT:-unknown}"
  (cd "$out" && sha256sum ./*.dump ./*.sql ./*.tsv)
} >"$out/MANIFEST.txt"
