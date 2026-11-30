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
   `rytta-private` and `rytta-private-pre` hold everything else (campaign uploads, drafts, private
   packs) and have no public address.
2. **Supabase decides, the Worker signs.** A Worker (`rytta-media-api`) verifies the Supabase
   session token against the project's signing keys, then asks Supabase through an RPC whether
   the person may read, write or delete the object. The RPCs reuse the rules the storage policies
   enforce today (campaign membership, DM-only media, editors and pack readers, per-user quota).
   The Worker answers with short-lived presigned R2 links, so reading a picture never passes
   through it; uploads go straight to R2 with a presigned link of the exact size and type.
3. **A record per file.** A `media_objects` table (environment-aware like every table) replaces
   `storage.objects` as the list of files: bucket, path, owner, campaign, bytes, type. Quotas,
   account deletion and the retention job read it; deleting a record queues the file's removal
   from R2 through the Worker.
4. **The SRD paintings become pack pictures.** The creature, class and item paintings leave
   `public/` and are uploaded to `rytta-media` as the pictures of the SRD and Rytta packs' entries,
   published with a new version. The order becomes the campaign's upload, then the pack picture,
   then the item category painting or icon. Interface art (brand, category plates, shop banners,
   campaign covers, empty states, scenes) stays with the app on Pages.
5. **Migration once, server side.** A one-off Edge Function, run in PRE and then in production,
   copies every object of the six Supabase buckets to R2, fills `media_objects` and rewrites the
   stored paths; the buckets are emptied only after the app reads from R2 and a check compares
   every object's size and MD5.
6. **Secrets.** R2 keys live only in the Worker's and the migration function's secrets, entered by
   the owner. The browser receives presigned links, never a key.

7. **Cost guards (owner, 30 November 2026: no charges).** R2 has no spending cap, so the app keeps
   usage inside the free tier itself: the Worker refuses an upload when the bucket's total in
   `media_objects` would pass 8 GB (of 10 GB free), the per-user quota stays, signing requests are
   rate-limited per person, and the public subdomains are cached at the edge (a cache hit costs no
   R2 read). Workers stay on the Free plan, whose limits stop requests instead of billing them.
   Billing alerts in the Cloudflare account mail the owner at any spending above 0 USD and at half
   of each R2 free allowance (5 GB stored, 500,000 writes, 5 million reads a month).

## Consequences

- Picture traffic leaves Supabase's egress quota; Workers requests grow with uploads and signing
  batches, not with views.
- A presigned private link is per person and expires, so the browser caches it only while valid,
  as today's signed links.
- The owner adds the R2 subscription (free tier, pay as you go beyond it), creates an API token for
  the Worker, logs Wrangler in and enters the secrets. Nothing is created on a paid tier.
- Tests mock the Worker like the Supabase routes; the denial tests move from storage policies to
  the authorising RPCs.
- Until the migration ends, the app reads both stores behind one adapter.
