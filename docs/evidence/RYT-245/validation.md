# RYT-245 validation

## Data layer (20 December 2026)

- `20270212120000_table_join.sql`: one table code per campaign (six characters, 7 days, renewing
  cancels the previous one), join requests the DM accepts or refuses, attempt limits, a signal
  table without names for live updates, and the PRE refresh leaving the join tables empty.
  RPCs: `ensure_campaign_join_code`, `renew_campaign_join_code`, `preview_campaign_join`,
  `request_campaign_join`, `withdraw_campaign_join`, `my_join_requests`,
  `list_campaign_join_requests`, `decide_campaign_join`, `decide_all_campaign_joins`.
- `20270213120000_table_join_account_data.sql`: account deletion and data export cover the join
  rows.
- Client logic without screens: code format and link, repository and queries with a live signal
  and a poll fallback, the QR drawing (`uqr`, MIT), and a join link that survives sign-up by email.
- PGlite: `table-join.test.ts` and `table-join-account.test.ts` (denial for anon, outsider,
  Player, cross-campaign DM, admin access and removed member; guessing limits; full table; lapse;
  renew; refusal; the email-invited holder; deletion and export; the PRE mirror).

## Security review

First verdict: changes required. Fixed and confirmed in two more rounds:

- A code could be tested without the attempt counting when the call ran in a read-only
  transaction. Both functions now refuse a read-only transaction with one fixed error and record
  the attempt before looking the code up.
- The PRE refresh copied production codes and kept its own counters, and an account deletion in
  PRE cleared the caller's attempts. The refresh no longer copies the join tables and the deletion
  keeps the attempts.
- The global breaker refused everyone once tripped. It now refuses only accounts with a failed
  attempt in the last hour.
- The preview showed names from the sign-in profile. It shows the Rytta username only.
- Several calls in one transaction could tell a right code by its error. No answer or commit now
  depends on the code: the caller's own cap is checked first and a full table is an answer, not
  an error. The hosted database has no GraphQL extension, which was the only batching route found.

To verify on the hosted PRE: a GET call answers the fixed error; the commit preference header is
ignored; the patched refresh lists the four join tables as schema only; a real account deletion
with attempts; live delivery to a waiting Player and to the DM.

## Checks

- `npm run check` on the integrated layer of the three tickets: 248 test files, 2400 tests, build
  included. Run after each round of fixes.
- Independent security review of the migration before any hosted change, verdict PASS after its
  findings were fixed and reviewed again (see below).
- Not done yet: nothing is applied to a hosted database; the screens, their e2e, captures, design
  critique and UI review; real concurrency and live delivery, which PGlite cannot show.
