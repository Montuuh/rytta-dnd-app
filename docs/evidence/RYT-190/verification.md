# RYT-190 verification: AI core ledger, campaign access, caps and kill switch

Date: 2026-11-29. Decision: [ADR 062](../../decisions/062-ai-assistants.md).

## Delivered

- Migration `supabase/migrations/20261231120000_ai_ledger.sql`: `public.ai_requests`,
  `private.ai_budget`, `private.ai_prices`, `private.ai_access`, `private.ai_results`;
  `ai_reserve` and `ai_settle` (service_role only); `ai_my_status` (members);
  `admin_ai_overview`, `admin_ai_set_access`, `admin_ai_set_budget` (super admins, audited).
  Mirrored to `pre` / `pre_private`, where the caps start at 10 USD.
- Server function core `supabase/functions/_shared/ai/` with the entry points
  `supabase/functions/ai` (public) and `supabase/functions/ai-pre` (pre). Only the health
  assistant is served; the others answer `not_available` until their tickets.
- The provider key is the function secret `AI_PROVIDER_KEY`, created by the owner in the
  production and staging projects. Model ids and prices are rows of `private.ai_prices` per
  environment, entered with SQL during the delivery; none is in the repository or the browser.

## Local checks

- `tests/database/ai-ledger.test.ts` (PGlite, 8 tests): every ledger RPC and private table is
  refused to anon, outsider, Player, own DM, other DM and super admin sessions; admin RPCs are
  refused to anon, outsider, Player and both DMs; health is refused to non super admins and with
  a campaign; every assistant is refused before access, a Player is refused forge, a DM of
  another campaign and an outsider are refused everything; settlement is computed from tokens,
  happens once, and a repeated request id replays the first result (never an Oracle answer) and
  is refused to another account; rate, Player Oracle, campaign and monthly caps refuse; the kill
  switch stops every request; a reservation older than ten minutes expires at its maximum; the
  panel total equals the sum of `ai_requests` and carries no model id.
- `tests/functions/ai-core.test.ts` (7 tests): request parsing, the input token bound, ledger
  error mapping, CORS origins per schema, the health result and SSE encoding.
- Whole database suite: 53 files, 598 tests passed. Updated expectations: foreign keys to
  `auth.users` 26 to 27 per schema, PRE copy 72 to 77 tables.
- The Deno entry points type-check with `deno check` (Deno 2.9.6).

- Independent security review before the production apply: no blocker. Fixed from it: a PRE
  refresh no longer hands PRE the production caps and access (`private.ai_environment()`,
  `granted_in`, PRE caps held to 10 USD in code), the advisory lock is taken only after the caller
  is allowed and is keyed per environment, `ai_requests` is readable only by its own account (a
  DM reads the campaign total through `ai_my_status`), a fallback model reserves two attempts,
  the function authenticates before revealing its configuration, checks the body size before
  reading it, settles through `EdgeRuntime.waitUntil` and logs a failed settlement. Accepted as
  notes: a member can derive per-token prices from their own rows; a replay returns the caller's
  own stored result for one hour without the current access checks; expired results are deleted
  on the next reservation; `ai_requests` has no retention yet.
- `npm run check` first failed in `pre.test`, `item-lifecycle` and `trades`: a PRE refresh
  installs column defaults before functions and recreates functions in name order, so the
  `granted_in` default and the SQL body of `ai_cap` named a function that did not exist yet.
  `20261231130000_ai_access_default.sql` makes the default a literal and `ai_cap` plpgsql;
  `pre.test` now checks the refreshed PRE caps and default. Then `npm run check` passed:
  162 files, 1388 tests, build.

## Hosted (2026-11-29)

| Step                                   | Staging (`rytta-staging`)                       | Production                                      |
| -------------------------------------- | ----------------------------------------------- | ----------------------------------------------- |
| `ai_ledger` md5 / bytes                | `93fb0a927d9ecbb6d0b5d85918543173` / 28,285     | same, version `20261129223559`                  |
| `ai_access_default` md5 / bytes        | `2b5918366cb2e73b39fe083a7befa735` / 1,834      | same, version `20261129223610`                  |
| Data the migrations must not change    | none (empty project)                            | `private.admin_audit` 12 rows, md5 `3a304b49…` before and after |

- Staging actor check, inside a block that rolled back: authenticated and anon calling
  `ai_reserve` 42501, authenticated reading `private.ai_budget` 42501, anon `ai_my_status` 42501,
  DM before access 42501, health for the super admin reserved, the overview carries no model id,
  outsider admin RPC and status 42501, DM forge reserved, Player forge 42501, Player Oracle
  reserved, outsider Oracle 42501, a Player reads only their own row.
- Production catalog: `private.ai_environment()` is `public.` and `pre_private.ai_environment()`
  is `pre.`; `ai_cap(90)` is 90 in production and 10 in PRE; the PRE budget row is 10 USD;
  `pre_private.ai_access.granted_in` defaults to `'pre.'`; service_role executes
  `pre.ai_reserve`, authenticated does not, anon cannot execute `ai_settle`; RLS is on.
- Price rows for the three tiers were entered with SQL in `private.ai_prices` and
  `pre_private.ai_prices`; they are not in the repository.
- Functions `ai-pre` and `ai` deployed (version 1, gateway token check on); the deployed source
  matches the repository. Without a token both answer 401; `ai` answers CORS only to
  `https://rytta.app`, `ai-pre` only to loopback.
- Health round trip on `ai-pre` from the local app as a super admin: streamed `ready`, `ok: true`,
  1.6 s, 32 input and 4 output tokens, 0.000005 USD, one row in `pre.ai_requests` and none in
  `public.ai_requests`. The same request id again returned the stored result without a provider
  call. With the PRE kill switch off the function answered 503 `ai_disabled`; it was turned back
  on. An unshipped assistant answers 501 `not_available` before any reservation.
- The production build (`dist`) contains no model id, provider key or service-role reference.

## Not verified

- A health round trip through the production function `ai` (it needs a super admin session on
  rytta.app); its deploy, token check and CORS were verified.
- Concurrency of reservations under load (PGlite runs one connection).
- The Administration panel is RYT-196; each assistant's eval ships with its ticket.
