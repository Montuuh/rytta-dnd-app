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

## Open

- Minimum TLS of both custom domains shows 1.0; raise it to 1.2.
- Everything in the ticket's scope: the Worker, the authorising RPCs, `media_objects`, the
  adapters, the SRD paintings as pack pictures, the migration and its checks.
