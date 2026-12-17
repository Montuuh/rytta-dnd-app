# RYT-233 validation: MCP server foundation

Status: in progress. The database guard and the connection model are applied in production and
PRE; the Edge Functions, the `mcp.rytta.app` route, Supabase Auth's OAuth server, the consent and
connections screens and the probe with a real MCP client are pending (see "Not verified yet").

## Spike findings (before any build)

- Both projects sign JWTs with ES256 (JWKS of `ekscdsmniukuxqjixapu` and `lynyorwnfpzhvlyjqqxr`),
  as the OAuth server and ID tokens require.
- The OAuth server was disabled in both (`/.well-known/oauth-authorization-server/auth/v1`
  answered `feature_disabled`).
- Supabase documents that OAuth access tokens carry the member's full access plus `client_id`,
  with the audience `authenticated`. This led to the database guard (ADR 067, findings section).
- Auth keeps OAuth state in `auth.oauth_clients` (`redirect_uris` is text), `auth.oauth_authorizations`
  (`status` enum `pending, approved, denied, expired`, with `resource`) and `auth.oauth_consents`;
  `postgres` can read them, so consent is verified server-side.
- `alter role authenticator set pgrst.db_pre_request` works as `postgres` (rehearsed on staging in
  a rolled-back block); `standard_conforming_strings` is on.

## Independent security review

Two rounds by the security reviewer before the production apply:

- Round 1 found 3 high, 5 medium and 6 low issues: Storage outside the guard, a consent bypass
  through a client's other redirect URIs plus Auth's auto-approval, the residual risk of Auth's own
  endpoints, origin-only allow-listing, the gate being advisory, a never-expiring server key,
  `verify_jwt`, unbounded logging, and smaller ones. All were fixed (ADR 067, findings section).
- Round 2 found no high issue left, one medium regression (a campaign the member left could show
  `enabled: null` and break the connections list) and small items (a pending call kept the gate
  open, the tool listing left a call open, IPv6 display, daily key registration, residual risk
  wording). All were fixed and tested.

## Local verification

- `tests/database/mcp-foundation.test.ts` (PGlite, public and PRE): 24 tests. The guard (first
  party, server key, open calls per member and per environment, key expiry), Storage and realtime
  policies (contract: every published table is guarded), consent from Auth's tables (bound
  authorization, every redirect URI allowed, URI tricks refused, expiry), the DM switches
  (revision, active DM membership only), the gate (grant, client, connection, campaign, role
  pinned at grant time, switch, toolset, rate limits and throttled logging), revocation in Rytta
  and in Auth, and denials for anon, outsider, Player, DM of another campaign and OAuth tokens.
- `tests/functions/mcp-server.test.ts`: the server served in process to a real MCP client
  (`@modelcontextprotocol/client` 2.5.0): listing by role and toolset, read-only hints and
  instructions, the gate before every call, refusals without database access, masked database
  errors, argument validation before the gate, the result envelope.
- `tests/unit/mcp-proxy.test.ts`: the `mcp.rytta.app` proxy keeps paths, drops cookies and marks
  the public host.
- `tests/functions/ai-core.test.ts`: the `ai` function tells OAuth tokens from sessions.
- The MCP and AI functions type-check under Deno 2.9 (`deno check`).
- Contract tests updated for the five new private tables: PRE ETL table count (116) and the
  account-deletion list of cascading foreign keys.

## Production apply (2026-12-17)

- Migration `mcp_foundation` applied to production (public/private) and PRE (pre/pre_private) in
  one transaction; hosted version 20261217104651. The stored statement matches the file: MD5
  `a1e13271fb79fdd7bd9e05916c7fc26b`, 41,710 bytes.
- After the apply: `authenticator` carries `pgrst.db_pre_request=mcp.check_request`; the
  `mcp_first_party` policy exists on `storage.objects` and on all 14 published tables of both
  environments, with none missing; the redirect patterns are stored with their escapes
  (`claudeXai` refused, the Claude callback allowed); all MCP RPCs exist in public and PRE.
- Production still works for sessions of Rytta: anonymous REST and RPC requests reach their usual
  permission answers past the pre-request, and the signed-in app in a browser loaded the campaign
  list and a campaign's Party view (sheets, vitals, trades) right after the apply.
- Security advisors: no new kind of finding. The new private tables join the existing intentional
  "RLS without policy" notices, and the new RPCs join the existing "security definer executable by
  authenticated" notices (each checks the caller inside). Nothing executable by anon.

## Not verified yet

- Edge Functions `mcp` and `mcp-pre` deployed with `verify_jwt = false`, and the Worker for
  `mcp.rytta.app`.
- Supabase Auth's OAuth server switched on with dynamic registration and `/oauth/consent`.
- The consent page, the connections section and the DM switch panel (options page answers
  pending), with captures and the UI review.
- The PRE probe with a real MCP client (`scripts/mcp-probe.mjs`): OAuth with dynamic registration,
  `request.path` and headers as PostgREST sees them, Auth binding the authorization before consent,
  the redirect URI format in `auth.oauth_clients`, and what Auth's own endpoints answer to an
  OAuth token.
- Measured token sizes of the tool list and typical results.
