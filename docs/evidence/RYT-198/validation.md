# RYT-198 validation

Status: in progress. Cloudflare set up on 2026-11-30; no app code yet.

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

## Open

- Minimum TLS of both custom domains shows 1.0; raise it to 1.2.
- Owner: create the R2 API token (or decide the Worker serves private files through its binding),
  log Wrangler in on this machine and enter the Worker secrets. No key passes through tooling.
- Everything in the ticket's scope: the Worker, the authorising RPCs, `media_objects`, the
  adapters, the SRD paintings as pack pictures, the migration and its checks.
