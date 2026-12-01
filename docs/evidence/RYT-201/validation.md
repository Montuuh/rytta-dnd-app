# RYT-201 validation

Date: 1 December 2026. All settings are in the Cloudflare dashboard of the rytta.app zone (free
plan, rytta.dnd account); nothing moved to a paid plan.

## Settings

| Setting | Where | Value | Undo |
| --- | --- | --- | --- |
| Minimum TLS version | SSL/TLS, Edge Certificates | TLS 1.2 (was 1.0, the default) | set it back to TLS 1.0 |
| Cache rule "Public pictures on media.rytta.app" | Caching, Cache Rules | `http.request.full_uri wildcard "https://media.rytta.app/*"`, eligible for cache, origin TTLs respected | delete the rule |
| Rate limiting rule "Media Worker per IP" | Security, Security rules | `http.host eq "files.rytta.app"`, per IP, more than 300 requests in 10 s blocks for 10 s | delete or disable the rule (the free plan allows one) |

The threshold allows a whole table on one connection (several devices behind the same IP loading
private pictures together) while stopping a scripted flood before it uses the Worker's daily
allowance.

## Checks

- TLS: `openssl s_client` at security level 0 gets alert 70 (protocol version) for TLS 1.0 and 1.1
  on rytta.app and media.rytta.app, and negotiates TLS 1.2 on rytta.app, media.rytta.app and
  files.rytta.app. The same client negotiates TLS 1.1 with example.com, so the refusal is the zone.
- Cache: repeated GET requests for a painting answer `cf-cache-status: HIT` (`Cache-Control: public,
  max-age=86400`); a pack picture answers MISS, then HIT. The UI review's DYNAMIC came from HEAD
  requests, which the edge does not serve from cache; GET requests were already cached by the R2
  custom domain, and the rule makes the intent explicit.
- Rate limit: 400 parallel requests to `files.rytta.app` from one IP gave 301 Worker answers (404,
  no route) and 99 responses of 429; a request 12 s later got the Worker again (404).
