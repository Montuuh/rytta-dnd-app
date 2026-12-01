# RYT-202 validation

Status: review. Media housekeeping after the RYT-198 release (ADR 063, decision 8).

## What changed

- **Migration** `20270103120000_media_reservation_sweep.sql`: `media.objects.stored_at` (nullable),
  a partial index on unmarked records, and two Worker-only RPCs granted to anon only:
  `media_unsettled(max_rows)` lists up to 100 records unmarked after an hour (only names the Worker
  can look up), `media_settle(entries)` marks the ones R2 holds and forgets unmarked old ones R2
  lacks. Both refuse any call without the Worker key (`media.from_worker()`).
- **Worker** `rytta-media-api`: the upload marks its record after R2 accepts the bytes and deletes
  them when the record was forgotten meanwhile; a `scheduled` handler (`17 * * * *`) runs the sweep.
  The sweep never deletes from R2, skips what R2 cannot answer for, and forgets nothing when more
  than 10 of a batch, and most of it, look missing (logged as `held`).
- **Quotas** reviewed and kept (numbers in ADR 063 decision 8): 200 files, 30 audio, 500 MB per
  campaign; 2,048 MB per owner and environment; 1/2/20 MB per file; 8 GB over every recorded file.
  Usage on 1 December 2026: 32,353,378 bytes recorded plus about 25 MB of SRD paintings outside
  the records, against 10 GB free. No concrete gap; the residual risk (two free accounts filling
  both environments reach the cap and block uploads, never a charge) is recorded as accepted.
- **Tests**: `tests/unit/media-worker-index.test.ts` (route tests for remove with R2 and the legacy
  Storage forward, signing one and batch: allowed, refused, malformed, over 200 paths; signed read:
  valid, expired, tampered, foreign key, other bucket, wrong environment; upload confirmation;
  sweep and circuit breaker; cron handler), `tests/database/media-denials.test.ts` (denial matrix
  and sweep), `tests/database/media-objects.test.ts` (grant expectation).
- **Integration script** `scripts/media-integration-check.mjs`.

## Denial matrix (PGlite)

For each of nine paths covering every bucket and shape (portrait of a character the Player does not
play, item image, creature image of a template and of an SRD creature, shop image, tabletop map,
card and audio, a draft pack picture), with the campaign DM and a super admin as allowed controls:

| Actor                    | media_authorize read/write/delete | media_record | media_forget  |
| ------------------------ | --------------------------------- | ------------ | ------------- |
| anon                     | refused (no execute)              | refused      | refused       |
| outsider                 | false, false, false               | false        | forgets none  |
| Player                   | false, false, false               | false        | forgets none  |
| DM of another campaign   | false, false, false               | false        | forgets none  |
| any person, no/wrong key | (as above)                        | Forbidden    | Forbidden     |
| campaign DM on `pre/`    | false (environments apart)        | false        | not applicable |

The Player's own portrait stays allowed (read, write, delete), and pack pictures are never
forgotten, not even by their editor (ADR 063). The sweep RPCs: every authenticated actor has no
execute; anon without or with a wrong key gets Forbidden; malformed entries (missing or non-boolean
`stored`, missing bucket, non-string name, over 100 entries) are refused without touching a record;
a confirmed or fresh record is never forgotten; a forgotten reservation frees its quota.

## Local checks

- `npm run check`: 175 test files, 1,506 tests passed, build passed. One unrelated first failure
  (`src/features/ai-import/domain/schema.test.ts`) came from this worktree's CRLF checkout of
  `supabase/functions/_shared/ai/import-schema.json` (`core.autocrlf=true`); normalising the
  working copy to LF (no content change for git) made it pass. The 56 media tests passed again
  after the security review fixes below.

## Security review (before the production apply)

No blocker. Fixed before applying: the upload confirmation now counts every existing record, so
"record gone" is never confused with "already marked by the sweep" (it could have deleted a real
file after an upload longer than an hour); a circuit breaker so a wrong binding cannot forget a
batch; unparseable names left out of the queue; malformed entries from the database skipped; the
byte deletion after a forgotten record no longer throws. Documented: the Worker key alone lists
unmarked paths, marks and forgets unmarked old records (never bytes); the per-owner quota is per
environment.

## Hosted (project ekscdsmniukuxqjixapu, PRE and production share it)

- **Rehearsal** in a self-rolling-back block before the apply: anon without the key got Forbidden
  on both RPCs, authenticated got no execute, the column appeared; everything rolled back.
- **Apply** (1 December 2026, 01:44 UTC) as `20261201014403 media_reservation_sweep`. The stored
  statement has the same MD5 and length as the committed file (`43d7e14ed8b5b7430b3a3deefcd800a5`,
  6,894 bytes). Both functions: security definer, `search_path=""`, execute for anon only (not
  authenticated, not service_role). The staging project has no `media` schema (RYT-198 was never
  applied there), so the rehearsal ran on the hosted project instead.
- **Concurrent change seen**: 253 rows (the copied Storage objects) were inserted into
  `media.objects` at 01:42:43 UTC by another session, all with `stored_at` null. The sweep checks
  them from 03:17 UTC, 100 per run.
- **Worker** deployed with Wrangler from `workers/media-api` after the tests: version
  `bb9a1949-7338-4fb8-adcb-74b11b44ce89`, custom domain `files.rytta.app`, schedule `17 * * * *`.

## PRE integration check (real session)

Run in the built-in browser on https://rytta.app, signed in as rytta.dnd (the owner's Google
session already in the pane), against the PRE campaign "RYT-188 Tarot (prueba)"
(`431dac5d-6ef1-4060-a75e-e5b77940ed5a`, rytta.dnd is its DM). The token never left the page.

```
PASS upload without a session is refused (401)
PASS upload as DM (200 pre/431dac5d-6ef1-4060-a75e-e5b77940ed5a/map/72dbfc95-4d95-4ccd-bfe6-371c027ed6a0.png)
PASS the same path is never overwritten (403)
PASS sign one path (200)
PASS signed read returns the uploaded bytes (200 image/png 70 B)
PASS a tampered link is refused (400)
PASS batch signing signs the own path and refuses an unknown campaign (200)
PASS remove forgets the record and deletes the file (200)
PASS nothing is left in R2 (404)
PASS nothing is left in the records ([])
```

The first run failed its ninth step only because the browser answered the repeated signed read
from its cache (`Cache-Control: private, max-age`); a read without cache answered 404 and the
database held no record. The script now reads with `cache: 'no-store'`.

A separate upload confirmed the new path through the hosted API: its record was marked 1.09 s
after the reservation (`stored_at` set by `media_settle` called with the publishable key and the
Worker key, no person's session). It was then removed through the Worker.

How the owner runs it: in a signed-in Rytta tab's console, paste `runMediaCheck` from the script
and call it with the session's access token and a PRE campaign they run as DM; or from a shell,
`RYTTA_ACCESS_TOKEN=<token> RYTTA_PRE_CAMPAIGN=<uuid> node scripts/media-integration-check.mjs`.
It only writes `pre/` paths and removes what it uploads.

## Hosted sweep

A fake reservation without an R2 object was inserted by SQL at 01:47 UTC, dated two hours back
(`pre/431dac5d-6ef1-4060-a75e-e5b77940ed5a/map/ca528153-956a-4821-8520-45a3d187cac4.png`, 70 bytes).
The cron trigger fired at 02:17:30 UTC on version `bb9a1949` (`wrangler tail`): outcome ok, 3 ms
CPU, 1.4 s wall, log `{"sweep":{"checked":1,"stored":0,"forgotten":1,"held":0}}`. Afterwards the
fake record was gone and the 253 legacy records (then 35 minutes old) were untouched, all still
unmarked. From 03:17 UTC the sweep heads them in R2, 100 per run, and should mark all of them
(every one was copied to R2 under RYT-198); to verify:
`select count(*) filter (where stored_at is null), count(*) from media.objects;` should reach 0 and
253 by 05:17 UTC.

## Untested layers

- The first sweeps over real files (the 253 legacy records, from 03:17 UTC): not observed here.
- The circuit breaker against a real wrong binding (unit test only).
- Workers Free CPU time of a full 100-object run (the one-record run used 3 ms).
