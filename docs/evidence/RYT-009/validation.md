# RYT-009 validation: the Crónicas album

Owner decisions: round four of the Crónicas options page, Á1–Á9 all A (3 December 2026), recorded in
`docs/chronicles-design.md` section 6 and the ticket's sources.

## Database

- Migration `supabase/migrations/20270111120000_chronicles_album.sql`. It adds the `chronicle_pictures`
  and `chronicle_albums` tables, `chronicle_people.portrait_id`, seven RPCs, six private helpers, the
  `chronicle-pictures` bucket rule, `media.bucket_allows` (4 MB WebP/PNG/JPEG),
  `private.storage_quota_ok` (album files count in the owner total, not in the other buckets'
  per-campaign limits), the quota rows `album_pictures_per_campaign` (1000) and
  `album_mb_per_campaign` (1024), `public.media_expired` for the Worker, and the `delete_my_account`
  patch in `public` and `pre`.
- `tests/database/chronicles-album.test.ts` (PGlite), 12/12:
  - Tables closed to clients. Anon has no execute.
  - A Player uploads, records and reads; outsider, cross-campaign DM and anon cannot.
  - A picture is recorded only from the caller's own files, confirmed in R2, under 20 hours old,
    under the right campaign and id.
  - DM-only pictures, their files and DM-only people never reach a Player.
  - The module switch closes the album and its files.
  - Removal, Undo and Removed, with stale and removed edits refused.
  - Named albums, including a taken name.
  - Portraits and the gap left by a removed one.
  - Quota refusal before any byte is stored.
  - Canonical ids only in file paths.
  - The purge runs through the Worker key only. It never forgets a production file for a PRE row
    that still names it.
- `account-deletion`, `pre`, `media-denials` and `media-objects` suites updated. Full database
  suite: 716/716.

### Security review

Run before production:
- **High H1, fixed:** a PRE copy keeps production paths, so purging a PRE row could have deleted a
  production file. The purge now keeps only names under its own environment's prefix.
- **Medium M1, fixed:** non-canonical uuid spellings escaped the quota counts. Paths now accept
  canonical lowercase ids only.
- **Lows 1–3, fixed:** the restore race, recording only confirmed recent files, and listing
  files twice. Also fixed: the purge no longer stalls on a bad name, and it matches files by
  exact path.
- **Accepted, recorded for follow-up:**
  - DM-only edits to visible items still move `revision` and `updated_by`.
  - A Player can fill the 1000-picture count with removed pictures for 30 days.
  - Signed links live up to an hour after access changes (ADR 063).
  - Files whose R2 delete fails are not retried.
  - The data export does not include album pictures.
  - `storage_quota_ok` is still granted to authenticated.
  - The older buckets parse campaign ids the same loose way M1 did. This needs a separate check.
  - An upload refused by the Worker (403) always reads as a full album: the Worker gives the same
    refusal for a full album, a taken path and a closed module.
  - Closing a viewer opened from a card's "Ver la foto" stays in the album, not back on the card.

### Hosted

Production project `ekscdsmniukuxqjixapu` holds PRE and PROD.
- **Before the apply:**
  - The prerequisites were present: `media.objects`, `media.files`, `media.from_worker`,
    `pre_admin.remap`, `pre_private.chronicle_gate`, and both `delete_my_account` functions.
  - `storage_quota_ok` matched the migration's base.
  - The bucket constraint was named `objects_bucket_id_check`.
  - Staging (`lynyorwnfpzhvlyjqqxr`) has no `media` schema (as for RYT-202), so the migration could not
    be applied there.
- **Applied** on 3 December 2026 as `20261203221818 chronicles_album`:
  - The stored statement matches the committed file: md5 `8e28e810109ec1be1c4f9d0560117630`,
    45,772 bytes.
  - 14 RPCs in `public` and `pre`, 12 helpers in `private` and `pre_private`, none without a pinned
    `search_path`.
  - Anon executes only `media_expired`, which needs the Worker key. Authenticated executes no
    helper.
  - RLS is on in all four tables, with no client SELECT.
  - `delete_my_account` is patched in both schemas.
  - The bucket check lists `chronicle-pictures`.
  - `pre_private.chronicle_env()` returns `pre`.
- **Rolled-back denial check**, 9/9 refused with 42501:
  - as anon: `get_chronicle_album`, a direct table read, and `media_expired` without the key;
  - as an outsider: `get_chronicle_album` in `public` and in `pre`, `add_chronicle_picture`, a
    direct table read, `media_expired`, and a private helper.
- **Security advisors:** only the usual RPC-only notices. These are tables with RLS and no policies,
  security definer RPCs executable by authenticated, and `media_expired` executable by anon (Worker
  key inside, like `media_settle`).

## Media Worker

- `workers/media-api`: the `chronicle-pictures` bucket (4 MB images), and a `purge()` step in the
  hourly cron that asks `media_expired` and deletes the returned files from R2.
- `tests/unit/media-worker-index.test.ts`: 35/35.
- Deployed with Wrangler on 3 December 2026: version `e1f3c9e1-4c3d-4849-a4c6-fe39897ef52c`, custom
  domain `files.rytta.app`, schedule `17 * * * *`.

## Interface

- `npm run check` passes: typecheck, lint, contracts, unit and SQL tests, build.
- `tests/e2e/chronicles-album.spec.ts` at 390 px and 820 px: 15 passed, 3 skipped by the language
  matrix rule. Each run audits axe, horizontal overflow and 44 px targets. The spec covers:
  - the Player matrix in es/en × Hearth/Parchment: rolls, viewer, arrow keys, details saved in
    place, a tag found by alias, and focus back to the tile;
  - uploads with one failure retried in place, then the batch sheet;
  - removing a portrait: the warning, arrow keys held by the warning, Undo, the gap on the card,
    and Removed;
  - named albums with a taken name, an upload into an empty album, and the delete confirm;
  - the DM upload switch and DM-only tiles;
  - portraits on the cast, "Ver la foto" in the portrait menu, and the "appears in" strip.
- Captures at 390 and 820 px: album, viewer, details, batch sheet, failed upload, Removed, removal
  warning, album delete, portrait card, portrait menu, portrait picker and the DM album. They were
  inspected. A design critique fixed five things:
  - the viewer's scrollbar-gutter strip;
  - search text kept after a choice;
  - arrow colours on Parchment;
  - the removal button's contrast;
  - a cut placeholder.

- The first UI review returned CHANGES_REQUIRED with 17 findings (3 blocking, 5 major, 9 minor).
  All were fixed, together with a failed-upload tile that cut its Discard button at 390 px.
  - Uploads now show in empty albums and new episodes.
  - The add button sits above the bottom navigation.
  - The viewer keeps keys with the topmost layer and zooms.
  - Dark viewer chrome keeps its contrast on Parchment.
  - Checkbox rows are 44 px.
  - Removing a tag and discarding an upload use worded buttons.
  - Deleting an album asks first.
- The second round found one required fix: the viewer's focus ring on Parchment (about 2:1 on the
  black stage). It now uses the light focus colour, about 12:1.
- The third round returned PASS on 3 December 2026.

## Not tested

- A real upload through the Worker to R2 with a signed-in browser (no hosted upload was made).
- The PRE album path end to end (`pre/` files through `pre_private.chronicle_file_access`).
- The cron purge against real R2 objects.
- Real devices (iOS Safari, Android Chrome) and real HEIC/large camera files through `encodePicture`.
- Concurrency races (PGlite runs one connection).
