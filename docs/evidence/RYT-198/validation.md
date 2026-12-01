# RYT-198 validation

Status: done (1 December 2026). Every file lives in R2; the app makes no Storage request.

## Cloudflare setup (2026-11-30)

Done in the rytta.dnd Cloudflare account on the owner's request ("Entra tu en cloudflare y
hazlo"), after the owner confirmed the payment step in chat ("Sí, actívalo"):

- **R2 subscription.** Activated at 0 USD a month: 10 GB-month storage, 1 million Class A and
  10 million Class B operations a month included; usage above that is billed monthly to the
  account's saved payment method until cancelled.
- **Buckets**, all Standard storage, automatic location (Western Europe, WEUR), public access
  through the development URL disabled:

  | Bucket              | Use                                               | Public address        |
  | ------------------- | ------------------------------------------------- | --------------------- |
  | `rytta-media`       | production pictures of published public packs     | `media.rytta.app`     |
  | `rytta-media-pre`   | the same for PRE                                  | `media-pre.rytta.app` |
  | `rytta-private`     | production campaign uploads, drafts, private packs | none                  |
  | `rytta-private-pre` | the same for PRE                                  | none                  |

- **Custom domains.** Cloudflare added the CNAME records in the `rytta.app` zone. Check right after:
  `https://media.rytta.app/ping.txt` answered 404 from the empty bucket; `media-pre.rytta.app`
  answered 403 while its certificate was still initialising.

## Cost protection (2026-11-30)

The owner asked that nothing be charged. Findings in the account:

- **Subscriptions:** Workers Free (no usage billing) and R2 (0 USD a month plus usage). Pages and
  the `rytta.app` zone are on free plans. Supabase is on Free, which restricts instead of billing.
- **Spend limits (beta):** hard caps exist only for Workers and Durable Objects, both already on
  the free tier; R2 offers no hard cap.
- **Alerts created** (Notifications, mail to the owner's two addresses):

  | Alert                                                        | Type                | Threshold         |
  | ------------------------------------------------------------ | ------------------- | ----------------- |
  | Rytta: any spending above 0 USD                              | Billing budget      | 0.01 USD          |
  | Rytta: R2 storage above 5 GB (half the free tier)            | Usage based billing | 5,000,000,000 B   |
  | Rytta: R2 writes above 500k a month (half the free tier)     | Usage based billing | 500,000 Class A   |
  | Rytta: R2 reads above 5 million a month (half the free tier) | Usage based billing | 5,000,000 Class B |

- The app-side guards (8 GB bucket cap in the Worker, per-person rate limit, edge cache) are part
  of the build, recorded in ADR 063 decision 7.

## Wrangler (2026-11-30)

The owner asked the R2 token and the Wrangler login to be done for them ("hazlo tu"). Instead of
an R2 API token, the Worker uses bucket bindings, so no access key was created (ADR 063,
decisions 2 and 6). Wrangler 4.169.1 is a dev dependency of `workers/media-api` and was logged in
through OAuth in the built-in browser as rytta.dnd, with only these scopes: account and user
read, workers, workers KV, routes and scripts write, tail read, zone read, Secrets Store write.
The default scopes (billing write, payment methods, email, DNS certificates and others) were not
granted. `wrangler whoami` shows the account; `wrangler r2 bucket list` lists the four buckets.

## Database, Worker and app client (2026-11-30 to 2026-12-01)

- **Migration** `20270102120000_media_on_cloudflare.sql`, applied to the hosted project (PRE and
  production share it) as `media_on_cloudflare` after two security reviews (round 1: one blocker,
  direct calls to `media_record`/`media_forget`, plus reservation order, copy scope, double counting
  and lock order; all fixed; round 2: no blockers). Checks after the apply: none of the 7 rewritten
  functions (14 with the PRE copies) still reads `storage.objects`; `media.files` lists the 253
  Storage objects; anon cannot execute `media_record`; authenticated cannot execute
  `media_copy_ticket_ok`. The hosted text carries a shorter header comment; the SQL is the same.
- **Worker** `rytta-media-api` deployed at `files.rytta.app` with R2 bindings and three secrets
  (`SIGNING_KEY`, `SUPABASE_KEY`, `WORKER_KEY`) piped in unseen; only the SHA-256 of `WORKER_KEY`
  sits in `media.worker_keys`.
- **Live check** as rytta.dnd in PRE: upload of a pack picture through the Worker 200 and recorded
  (668 bytes); the same path again 403 (no overwrite); batch signing 200 and the signed read 200
  `image/webp`; `media-pre.rytta.app` served it, `media.rytta.app` answered 404 (environments
  apart); a direct `media_record` call 403 Forbidden. The test object and record were deleted.
- **App**: `storageOf` picks the Worker when `VITE_MEDIA_URL` is set, else Supabase Storage; pack
  pictures come from `VITE_MEDIA_PUBLIC_URL`; the CSP allows both origins only when configured.
  Nothing is switched on yet: no deployment sets the variables.
- **Tests**: `npm run check` passed (1468 unit tests, 612 database tests, build); new
  `media-objects` (10), `media-worker` (5), `media-worker-index` (6), `media` client (3) and a CSP
  case.

- **Copy to R2** (2026-12-01) through the `media-copy` Edge Function with a one-hour ticket:
  PRE 116 objects (115 pack pictures, 1 map), all 200, 13,211,732 bytes; production 137 objects
  (16 portraits, 1 creature, 1 item, 115 pack pictures, 4 maps), all 200, 19,141,646 bytes. For
  each environment the MD5 over `bucket/name:eTag` sorted is the same in Storage and in the R2
  answers (PRE `3309131a06f5b6d6611e3468fbe1d77c`, production `88fe4e9b58fe1b2e56bf9aa68cc2a4f1`).
  The copy ticket was deleted afterwards. Storage still holds every object (nothing removed).
- **PRE switched locally**: `.env.local` sets `VITE_MEDIA_URL=https://files.rytta.app` and
  `VITE_MEDIA_PUBLIC_URL=https://media-pre.rytta.app`. In the signed-in app on localhost:5173 the
  map of the test campaign signs through `files.rytta.app` and reads 200 `image/webp` (28,224
  bytes); a pack picture loads from `media-pre.rytta.app` (768x1024). Production is unchanged
  until the release sets the Pages variables.
- **Paintings on R2** (owner, 1 December 2026: files at fixed paths, not pack pictures; ADR 063
  decision 4 amended). The 1,618 creature, class and item paintings and thumbnails moved from
  `public/` to `art/paintings/` and were uploaded to `rytta-media` under `paintings/` with Wrangler
  (`npm run paintings:sync`, `Cache-Control: public, max-age=86400`); `--verify` found every one
  served at `https://media.rytta.app/paintings/` with the recorded MD5. `paintingUrl`
  (`src/shared/lib/paintings.ts`) serves every environment and the demo, and the CSP always
  allows the origin. The built `_headers` lists it in `img-src`; the Pages bundle has no painting
  left. `npm run check` fails while one is not uploaded (`paintings:check`).
- **Paintings in the app**: captures at 390 and 820 px, dark/Spanish and light/English, of the
  Aboleth stat block, the party plates' class emblems and a shop shelf's potion of healing
  (`docs/evidence/ui-review/ryt-198/`): every painting in view loaded from R2 and none pointed at
  the old folders. Related e2e specs (bestiary, pack pictures, identity, library, security
  headers, shops, campaign content, combat) pass; their builds and the fixture server now pin
  `VITE_MEDIA_URL`/`VITE_MEDIA_PUBLIC_URL` empty so a local `.env.local` does not leak in.

- **Release** (1 December 2026, PR #45 merged as `d16d4250`, built `d16d42503de9`). Before the
  merge: `npm run check` (1475 tests), full e2e 1961 passed, 2 failed under load in
  `identity.spec.ts` and passed alone (6/6), CI green on `7a6c1807`; both release migrations
  already in the hosted history; no secret in `dist/`; a PRE remove through the Worker deleted the
  object and its record. Pages variables `VITE_MEDIA_URL=https://files.rytta.app` and
  `VITE_MEDIA_PUBLIC_URL=https://media.rytta.app` were added before the merge build; no
  production file was added after the copy (still 137). On https://rytta.app afterwards: the CSP
  allows both media origins; the bestiary loads its paintings from `media.rytta.app/paintings/`
  (none broken); a public pack picture loads from `media.rytta.app`; as rytta.dnd the Worker signs a
  map path of the user's own campaign and refuses one of another campaign. The old
  `/bestiary/...` paths now answer the app shell (only stale edge copies still serve the image).
  Rollback: delete the two variables and redeploy (docs/deployment.md).

- **Storage emptied** (owner, 1 December 2026: "Yes, empty them"). Before: the 253 Storage objects
  (PRE 116, production 137) still had the digests of the copy (`3309131a...`, `88fe4e9b...`) and none
  was newer. They were recorded in `media.objects` (owner, size, type and eTag from Storage; 253
  rows), then `media-copy` version 2 (mode `remove`, a one-hour ticket kept only as its SHA-256,
  removing only names `media.objects` records) deleted them: 16 portraits, 1 item, 1 creature,
  5 maps and 230 pack pictures, no error. After: `storage.objects` 0, `media.objects` 253,
  `media.files` 253, no copy ticket left. A public pack picture still answers 200 from
  `media.rytta.app` and the PRE map signs and reads 200 (28,224 bytes) through the Worker.

- **Move-only code removed** (1 December 2026, after RYT-200 and RYT-202 were merged into `next`):
  - Worker version `0cf0579b`: no `/admin/copy` route (a `PUT` there answers 404) and no Storage
    forward on remove; signing and removing without a session still answer 401. The RYT-202
    hourly sweep stays.
  - `media-copy` version 3 is a stub: any request answers 410.
  - `storageOf` always returns the Worker client (`VITE_MEDIA_URL` defaults to
    `https://files.rytta.app`; the e2e builds and the fixture server point it at the fixture's
    Storage routes); pack pictures fall back to Worker-signed links when no public origin is set.
    No source file outside the Worker client names `storage/v1`.
  - Checks: Worker unit tests (32), the `media`, batch signer, account and inventory unit tests,
    `npm run check`, and the related e2e specs (account, character sheet, combat, library,
    media fallback, network budget, pack pictures, security headers, shops, inventory, tabletop):
    356 passed, 17 skipped, none failed.
  - Dropped later the same day (owner: "Haz la migración que borra media_copy_ticket_ok y
    copy_tickets"): migration `20270104120000_drop_media_copy_ticket.sql`, applied hosted as
    `drop_media_copy_ticket` after a security review (PASS). Before: only the `public` copy of the
    function existed, the table had 0 rows and nothing but its own constraints depended on it.
    After: neither exists; anon executes only `media_settle` and `media_unsettled`;
    `media.objects` still 253; the Worker still answers 401 without a session and a public pack
    picture 200; the security advisors list the same four lint groups as before. PGlite: the
    media database tests (23) and `npm run check` pass.

- **Second release** (1 December 2026, PR #46 merged as `d3eb8abd`, built `d3eb8abd9a37`) with
  RYT-200, RYT-202 and the removal above. Before the merge: `npm ci`, `npm run check` (1509 tests),
  full e2e 1970 passed, 3 failed at 150% text in `encounter-builder` and `character-sheet` and passed
  alone (7/7); `format:check` flags only CRLF line endings of the Windows checkout and passes with
  `--end-of-line auto` (CI on Linux green on `05439501`); no secret value in `dist/` (the only
  match is the Supabase library's `sb_secret_` prefix check); both media migrations already in the
  hosted history. On https://rytta.app afterwards: the CSP allows `files.rytta.app` and
  `media.rytta.app`; the bundle names both; as rytta.dnd the Worker signs one of the account's pack
  pictures and the signed read answers 200 `image/webp` (202,944 bytes), and a request without a
  session answers 401; the DM bestiary panel shows 37 thumbnails from `media.rytta.app/paintings/`
  (each 200 `image/webp`); no page asked Supabase Storage.

- **Third release** (1 December 2026, PR #47 merged as `78275ca7`, built `78275ca7d043`) with
  RYT-199 and the removal of the copy ticket. Before the merge: `npm ci`, `npm run check` (1509
  tests); full e2e 1966 passed and 7 failed in `identity.spec.ts` under machine load, a different
  7 on a second run, and the whole spec passed alone with one worker (65/65); CI green on
  `2bb73624`; prettier clean on every tracked file; no secret value in `dist/`; every migration
  already in the hosted history. On https://rytta.app afterwards the app stayed blank: the edge
  had cached the page fallback (`text/html`) for the new entry `index-Do7cwIep.js` under the
  one-year `immutable` header, and the offline shell installed during that window stored it.
  Purging the prefix `rytta.app/assets/` fixed the edge (all 32 files the entry names answer with
  a script or style type). The offline shell now never stores HTML in place of a script or style
  and fetches its files past the browser cache on install, so such an install fails and is
  retried instead of keeping a shell that cannot start (`tests/unit/service-worker.test.ts`,
  `offline-shell.spec.ts` 38 passed). Recovery steps are in `docs/deployment.md`, Rollback.
- **Fourth release** (1 December 2026, PR #48 merged as `d906a4f6`, built `d906a4f64f5b`) with that
  worker fix and RYT-203 (a missing build file answers 404 with `no-store`). Before the merge:
  `npm ci`, `npm run check` (1512 tests); full e2e had 19 failures across specs under machine load,
  and all 19 passed on a rerun with one worker; CI green on the pull request; no secret value in
  `dist/`; no new migration. On https://rytta.app afterwards: all 32 files the entry names answer
  with a script or style type, a made-up build file answers 404 `no-store` (RYT-203 evidence), the
  live `sw.js` carries the HTML guard, and the in-app browser whose shell had stored the HTML in
  the third release opened the app again with no console error and the new worker waiting.

## Follow-ups

The open points of this delivery went to their own tickets: TLS 1.2, the cache rule and the rate
limit on `files.rytta.app` (RYT-201, done); the painting fallback when `media.rytta.app` does not
answer (RYT-200); the reservation sweep, Worker route tests and the denial matrix (RYT-202).
