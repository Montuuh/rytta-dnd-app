# ADR 063: every picture file lives on Cloudflare

Date: 2026-11-30. Status: proposed for `RYT-198`. Replaces the storage parts of
[ADR 053](053-pack-entry-pictures.md) (pack pictures in a Supabase bucket) and of the campaign
upload decisions (portraits, item, creature and shop images, tabletop media). Supabase keeps
every permission rule and every record; it keeps no files.

## Context

On 30 November 2026 the content pictures lived in two places: the paintings of the SRD
(330 creatures, 12 classes, 467 items) shipped with the app on Cloudflare Pages, and the pack
pictures (Tasha, Xanathar, the five covers) in the private Supabase bucket `pack-images`. Campaign
uploads sat in five more private buckets. The owner asked to unify everything in one place.

Both accounts are on free plans. Supabase Free allows 1 GB of files and 5 GB of origin plus 5 GB of
cached egress a month; the project used 31 MB of files. Cloudflare Pages Free serves static files
with unlimited bandwidth (20,000 files a site, 2,302 used); R2 Free stores 10 GB a month with free
egress, 1 million writes and 10 million reads a month; Workers Free allows 100,000 requests a day.
Pictures are the first thing that would exhaust Supabase's egress, so the owner chose Cloudflare
for everything, all at once, with pictures of public packs at `media.rytta.app` and PRE in its own
buckets (owner answers, 30 November 2026).

## Decision

1. **Four R2 buckets.** `rytta-media` (production) and `rytta-media-pre` (PRE) hold pictures anyone
   signed in may see: published pictures of public packs, including the SRD paintings. They are
   served from `media.rytta.app` and `media-pre.rytta.app` with Cloudflare's cache and no Worker.
   `rytta-private` and `rytta-private-pre` hold every campaign upload and have no public address.
   Accepted risk (security review, 30 November 2026): every pack picture, drafts and private packs
   included, is stored in the public bucket, so anyone with its unguessable link can read it;
   writing still needs a content editor and nothing deletes it.
2. **Supabase decides, the Worker signs.** A Worker (`rytta-media-api`) verifies the Supabase
   session token against the project's signing keys, then asks Supabase through an RPC whether
   the person may read, write or delete the object. The RPCs reuse the rules the storage policies
   enforce today (campaign membership, DM-only media, editors and pack readers, per-user quota).
   The Worker reaches the buckets through bindings, so no R2 access key exists. An upload reserves
   its record first (`media_record`, which only the Worker may call: it sends its own key in the
   `x-media-worker` header), then streams the bytes to R2; a refused or failed upload writes or
   keeps nothing. A private file is served by the Worker from a signed link of at most an hour.
   Both keys (`SIGNING_KEY`, `WORKER_KEY`) are random Worker secrets piped in without being shown;
   the database keeps only the SHA-256 of the Worker key.
3. **A record per file.** A `media_objects` table (environment-aware like every table) replaces
   `storage.objects` as the list of files: bucket, path, owner, campaign, bytes, type. Quotas,
   account deletion and the retention job read it; deleting a record queues the file's removal
   from R2 through the Worker.
4. **The SRD paintings move to R2 as files (owner, 1 December 2026).** The creature, class and item
   paintings (1,618 files with their thumbnails) leave `public/` for `art/paintings/` and are served
   from `https://media.rytta.app/paintings/<path>` for every environment, at fixed paths, with
   `Cache-Control: public, max-age=86400`. `npm run paintings:sync` uploads new and changed files
   with Wrangler and records their MD5 in `art/paintings/uploaded.json`; `npm run check` fails while
   one is not uploaded. They do not become pack pictures: 4 of the 7 production campaigns pin older
   SRD versions and would lose them, the demo has no packs, and a pack picture has no thumbnail. The
   order stays the campaign's upload, then the pack picture, then the painting, then the item
   category painting or icon, so an editor can still replace any painting in a pack. Interface art
   (brand, category plates, shop banners, campaign covers, empty states, scenes) stays with the app
   on Pages.
5. **Migration once, server side.** A one-off Edge Function, run in PRE and then in production,
   copies every object of the six Supabase buckets to R2 through the Worker (authorised by a
   one-time ticket stored in the database), fills `media_objects` and rewrites the
   stored paths; the buckets are emptied only after the app reads from R2 and a check compares
   every object's size and MD5.
6. **No keys to handle.** The Worker is deployed with Wrangler logged in to the owner's account
   through OAuth with Workers-only permissions (no billing, payment, DNS or R2 key access). The
   browser receives signed links, never a key.

7. **Cost guards (owner, 30 November 2026: no charges).** R2 has no spending cap, so the app keeps
   usage inside the free tier itself: the Worker refuses an upload when the bucket's total in
   `media_objects` would pass 8 GB (of 10 GB free), the per-user quota stays, signing requests are
   rate-limited per person, and the public subdomains are cached at the edge (a cache hit costs no
   R2 read). Workers stay on the Free plan, whose limits stop requests instead of billing them.
   Billing alerts in the Cloudflare account mail the owner at any spending above 0 USD and at half
   of each R2 free allowance (5 GB stored, 500,000 writes, 5 million reads a month). Since the
   move to the personal account on 10 December 2026 (ADR 055) the three R2 alerts exist there; the
   alert at any spending is replaced by that account's budget alert at 10 USD.

8. **Housekeeping (RYT-202, 1 December 2026).** A reservation whose bytes never reach R2 (the
   Worker stopped between `media_record` and the write) would hold its path and quota forever. The
   upload marks its record stored (`media.objects.stored_at`) once R2 accepts the bytes; a cron
   trigger of the Worker (`17 * * * *`, Workers Free) asks `media_unsettled` for up to 100 records
   unmarked after an hour, heads each in R2 and reports to `media_settle`: found ones are marked,
   missing ones forgotten. The sweep never deletes from R2 and never forgets a marked or fresh
   record; an upload whose record was forgotten while its bytes were on their way deletes them.
   When more than 10 of a batch, and most of it, look missing, the sweep forgets nothing and logs
   them as held (a wrong binding is likelier than that many failed uploads).
   Quotas were reviewed against the cap and kept: per campaign 200 files, 30 audio tracks and
   500 MB; per campaign owner 2,048 MB in each environment (20 campaigns at most); per file 1 MB
   (2 MB pack pictures, 20 MB tabletop media); 8 GB across every recorded file of both
   environments. The cap guards the cost (10 GB free, of which the 1,618 SRD paintings outside the
   records take 25 MB and the Storage copies 32 MB, counted once) and the per-owner quota guards
   fairness. The per-owner quota counts each environment apart, so two free accounts filling both
   environments would reach the cap, which then refuses uploads for everyone without charging
   anything (accepted risk). A lower per-owner quota would only raise the number of accounts
   needed, so it stays until real use approaches the cap (1 December 2026: 32 MB).

## Consequences

- Picture traffic leaves Supabase's egress quota. Public pictures cost no Worker request; each
  private picture viewed costs one (100,000 a day free), which suits today's table sizes.
- A private link is per person and expires, so the browser caches it only while valid, as today's
  signed links.
- R2 was activated on 30 November 2026 (free tier, pay as you go beyond it) and Wrangler logged in
  the same day; nothing is on a paid tier.
- Tests mock the Worker like the Supabase routes; the denial tests move from storage policies to
  the authorising RPCs.
- Since the cut-over (1 December 2026) the app reads and writes only through the Worker: the
  Storage fallback, the Worker's copy route and its Storage forward on remove are gone, and the
  `media-copy` function answers 410. `VITE_MEDIA_URL` defaults to `files.rytta.app`; tests point
  it at their fake.
