#!/usr/bin/env bash
# RYT-116: the files people uploaded, which exist only in R2. Needs a key that can only read them
# (docs/backups.md). The paintings are left out: they are in the repository.
set -euo pipefail
umask 077
copy=$1
endpoint="https://${R2_ACCOUNT_ID:?}.r2.cloudflarestorage.com"
export AWS_DEFAULT_REGION=auto AWS_REQUEST_CHECKSUM_CALCULATION=when_required
get() { aws s3 sync "s3://$1" "$copy/files/$1" --endpoint-url "$endpoint" --only-show-errors "${@:2}" >/dev/null 2>&1; }
get rytta-private || { echo "FAILED: reading the private files"; exit 1; }
get rytta-media --exclude 'paintings/*' || { echo "FAILED: reading the pictures of the packs"; exit 1; }

# Each file the database knows is here with its size (media-api/src/lib.ts, objectKey).
missing=0 known=0
while IFS=$'\t' read -r bucket name size; do
  known=$((known + 1))
  if [ "$bucket" = pack-images ]; then file="$copy/files/rytta-media/$name"; else file="$copy/files/rytta-private/$bucket/$name"; fi
  if [ ! -f "$file" ] || { [ -n "$size" ] && [ "$(stat -c %s "$file")" != "$size" ]; }; then missing=$((missing + 1)); fi
done <"$copy/objects.tsv"
# An empty list would prove nothing.
[ "$known" -gt 0 ] || { echo "FAILED: the database names no file"; exit 1; }
[ "$missing" = 0 ] || { echo "FAILED: $missing files are missing or have another size"; exit 1; }
echo "ok: every file the database knows is in the copy"
