# RYT-203 validation

Date: 1 December 2026.

## The fault on rytta.app (before the change)

A made-up build file on production gets the app page with 200 and the one-year `immutable` rule,
and the edge keeps it:

```text
$ curl -sI https://rytta.app/assets/nope-123.js
HTTP/1.1 200 OK
Content-Type: text/html; charset=utf-8
Cache-Control: public, max-age=31536000, immutable
cf-cache-status: MISS
$ curl -sI https://rytta.app/assets/nope-123.js   (157 s later)
HTTP/1.1 200 OK
Age: 157
cf-cache-status: HIT
```

That cached entry is harmless (nothing names that file), but it means `nope-123` cannot be used for
the check after the release: use a name never requested before.

## The change

The Pages asset server (`packages/pages-shared/asset-server/handler.ts` in cloudflare/workers-sdk,
the code Pages and `wrangler pages dev` run) handles a missing path by walking up its folders for a
`404.html` and only then falling back to `/index.html`; every 404 has its `Cache-Control` replaced
with `no-store`, so neither the zone nor the browser keeps it. The build now writes
`dist/assets/404.html` (`assetsNotFoundPage` in `scripts/lib/security-headers.mts`, written by the
`rytta-security-headers` plugin). There is still no top-level `404.html`, so app routes keep the
single-page fallback.

Options not taken:

- A Pages Function on `/assets/*`: every build file request would run it (the free plan allows
  100,000 a day), and the project has no Functions today.
- `_redirects`: Pages redirects support 200 and 3xx, not 404.
- A free-plan Cache Rule: Cache Rules match request fields only, and the fallback came with 200, so
  a rule could only stop caching `/assets/` altogether.

Undo: remove the line that writes `assets/404.html` in `vite.config.ts`.

## Checks

- `npx vitest run tests/unit/security-headers.test.ts`: 7 passed.
- `npx playwright test --project=security-headers`: the spec now asks for 404 with `no-store` on
  `assets/nope-123.js` and `.css`, and 200 HTML on `campaign/x/party` (the local header server
  follows the same rule as Pages): 5 passed.
- `wrangler pages dev` (4.170.0) on a demo build:

```text
== /assets/nope-123.js          404, text/html, Cache-Control: no-store
== /assets/nope-123.css         404, text/html, Cache-Control: no-store
== /assets/index-DTGh7M0Z.js    200, application/javascript, public, max-age=31536000, immutable
== /                            200, text/html, no-cache
== /campaign/x/party            200, text/html (single-page fallback)
== /nope-123.js                 200, text/html (outside /assets/, unchanged)
```

## Open

A preview deployment on `rytta-app` could not be made: the Pages API answers the wrangler sign-in
with error 10000 (the Workers API works with the same sign-in). After the next release, on
https://rytta.app with a new name (for example `/assets/check-<date>.js`): expect 404 and
`cache-control: no-store`, and no HIT on a second request; a real file from `index.html` keeps the
`immutable` rule; `/` and `/campaign/x/party` answer 200 HTML.

## On rytta.app after the release

PR #48 merged as `d906a4f6`, built `d906a4f64f5b` (1 December 2026, 18:11 UTC):

```text
== /assets/check-20261201191148.js   404, text/html, Cache-Control: no-store, cf-cache-status: BYPASS
   (second request)                  404, no-store, BYPASS
== /assets/index-DCG9OWcS.js         200, application/javascript, public, max-age=31536000, immutable
== /                                 200, text/html, no-cache
== /campaign/x/party                 200, text/html (single-page fallback)
```

All 32 files the entry and `index.html` name answer with a script or style type.
