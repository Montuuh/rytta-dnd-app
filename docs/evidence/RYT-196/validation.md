# RYT-196 validation

The IA tab of Administration: the month against the cap, the declared provider credit, the
campaigns with AI, the request log with refusals, limits, the kill switch and the connection
check. Decisions: options page 41J4FUHHH8fqTjRPZAiQPe (1 December 2026), every recommended
option.

## What shipped

- Migration `20270105120000_ai_admin_panel.sql`: `provider_credit_usd`, `enabled_changed_at` and
  `enabled_changed_by` on `private.ai_budget`; `private.ai_refusals` (per account, campaign,
  assistant, reason and minute, cascading with its account or campaign); `ai_refused`
  (service_role); `admin_ai_set_credit`, `admin_ai_month(p_month)`, `admin_ai_log(p_month)`;
  `admin_ai_set_budget` stamps when the switch changes. The audit check gains `ai_credit`.
- The server functions record a refusal after answering (`EdgeRuntime.waitUntil`, five-second
  timeout); a failed record never changes the answer.
- `src/features/admin/ui/ai-*.tsx`, `ai.css`, `src/features/admin/domain/ai.ts`, the IA tab and
  the warning above the other tabs in `admin-page.tsx`, audit lines for `ai_access`, `ai_budget`
  and `ai_credit` (the audit list's schema did not accept them before), catalogs
  `admin-ai-es.ts` and `admin-ai-en.ts`.
- `docs/security.md`: the log shows every account's email to super admins (P8 A) and reading it
  is not audited.

## Checks

- PGlite `tests/database/ai-admin-panel.test.ts` (7): the panel RPCs refuse anon, outsider, Player,
  own DM and other DM; only service_role records refusals and nobody reads the table; buckets per
  minute, unknown accounts kept as null, unknown reasons ignored; the month equals the ledger sum,
  by assistant and by campaign, with no model id or price; past months, future months refused,
  the credit audited; the switch stamp; deleting accounts and a campaign with refusals in the same
  minute.
- `tests/database/pre.test.ts` now counts 78 tables. A first run caught that a PRE refresh
  recreates private functions in name order, so `ai_month_of` is PL/pgSQL (its body is not
  checked at creation).
- Unit `src/features/admin/domain/ai.test.ts` (8): projection, warning levels, strip segments,
  months, filters, spend by person, CSV (formula cells quoted), codes.
- `tests/database/account-deletion.test.ts` lists `ai_refusals` among the tables that cascade
  with an account.
- Whole unit and database suite: 178 files, 1530 tests passed. `tsc -b` passed. Lint, architecture,
  private-content and paintings checks passed on this delivery's files. `check:docs` stops on
  RYT-204's missing evidence, a ticket another session is writing in the same checkout.
- E2E `tests/e2e/admin-ai.spec.ts` with `admin.spec.ts`, 390px and 820px: 28 passed (own config on
  port 4196 while another session held the shared ports). Axe, overflow and 44px targets in every
  state; the number steppers were under 44px and are hidden.
- Security review before production: one blocker (null buckets blocked deleting an account or a
  campaign) fixed with cascade and a test; the recorder no longer waits inline; the email
  exposure is documented. Advisors after the apply list the same intentional patterns as the
  earlier admin RPCs.

## Hosted

- Staging `lynyorwnfpzhvlyjqqxr`: applied first. Stored statement md5
  `ee104b1a244d7a74ffa9d43247a6e872`, 16344 bytes, equal to the file. A rolled-back check refused a
  non super admin, then read the month and the log and saved a credit.
- Production `ekscdsmniukuxqjixapu` (public and PRE in one apply): version `20261201214452`, same md5
  and length. Grants: anon none; authenticated the three admin RPCs; `ai_refused` service_role
  only, in `public` and `pre`. `private.ai_refusals` and `pre_private.ai_refusals` exist; the PRE
  budget has the new columns; the audit check includes `ai_credit`.
- Functions `ai-pre` version 12 and `ai` version 6 deployed (verify_jwt on); the deployed source
  of both equals the repository, compared file by file. No live request has gone through the new
  refusal recorder yet.

## UI review

Round 1 (independent UI review): CHANGES_REQUIRED, three blockers (the assistant checks were 20px
targets; Escape on the removal confirmation also closed the campaign sheet; at 150% text the month
key overlapped and log titles broke letter by letter) and six more (changing month or saving a
check dropped focus to the body; the switch was not at the top; the audit could not say the switch
was turned on or off; the destructive buttons were filled and focus started on the close button;
past the cap the scale end still showed the cap). All fixed, plus the minors (local days, month
labels, decimals, CSV of the whole month, copy, accessible row name, empty filters, the header
warning links to the tab). The spec now covers Escape over the sheet, Cancel focus, the switch
above the month, focus after changing month and after a check, the header link and the over-cap
scale.

Round 2: CHANGES_REQUIRED, the nine earlier findings resolved; the new header link was a 25px
target with 3.02:1 contrast on the near-cap warning in the dark theme. It became a default
button. Also fixed: a failed past month no longer shows the previous month's figures, campaign
names wrap instead of splitting at 150%, quick taps on checks save in order from each other's
state (none ignored), the add field stays enabled, seconds use the locale's decimal.

Round 3: PASS on the reviewed source. Untested there: English on the header button and the
failed month, parchment on the failed month and at 150%, the hosted backend, iOS Safari, screen
readers and 1440px. Not done: focus after "Ver la IA" or a successful retry falls to the page
(a minor note).

## On rytta.app

Released in PR #49 (merge `34c3e6e5`, build `34c3e6e5185e`, 2 December 2026) with RYT-204, after
CI passed on `1470d528` (a first run failed two RYT-184 bestiary tests on the Linux fonts; the
test now accepts the short search placeholder a tablet field picks). Before merging, on a clean
copy of `next` with `npm ci`: `npm run check` with 1530 tests, formatting, the full e2e suite
(1977 passed, 11 load flakes that passed in series), no secret values in the builds.

Live checks: `/version.json` names the merge; the entry and the 34 files it names answer as
JavaScript or CSS with the one-year cache; a missing build file answers 404. Signed in as the
owner's super admin, `/admin?tab=ai` reads production: AI on, no campaign with AI, 90 USD left
until 1 January, no requests, the limits and "Not checked yet". Nothing was changed there: no
campaign enabled, no connection check run, so no live request has passed through the new
refusal recorder yet.

Known and older than this ticket: the browser tab title on `/admin` reads "Página no encontrada"
because the title table has no admin route.

## Captures

`admin-ai-*-{mobile,tablet}.png` in this folder: Spanish and English, dark and parchment, the
campaign sheet, the switch confirmation, over the cap and the empty state.
