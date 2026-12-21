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
- Not done yet: the screens, their e2e, captures, design
  critique and UI review; real concurrency and live delivery, which PGlite cannot show.

## Hosted (20 December 2026)

- Applied to the production project, PROD and PRE in one apply, from the committed LF content sent in
  checked parts: `20270212120000_table_join.sql` (43048 bytes, md5 `04ba7f08015180219f4d642b1ece8428`) and
  `20270213120000_table_join_account_data.sql` (4611 bytes, md5 `3479fbcf58d77b3f9a0d2b3df533e34d`). The statement stored in
  `supabase_migrations.schema_migrations` has the same md5 and length, read back afterwards.
- A run of the four migrations of this block that rolled itself back succeeded first, in the same
  project. Two earlier migrations of other tickets (`chronicle_factions_convert`,
  `admin_access_no_expiry`) wait for the web release by their own evidence and were left alone; the
  new files do not depend on them.
- After the apply: every new function is present in `public` and `pre`, security definer where the
  file says so, with `search_path` pinned; no anon execute on any; no authenticated execute on the
  private helpers; RLS on every new table and no client grant except `select` on
  `join_request_signals`. The security advisor shows only the two kinds of notice the rest of the
  application already has.
- As anon, `preview_campaign_join` and `request_campaign_join` were refused (permission denied); as a
  signed-in outsider both answered `Forbidden`; in a read-only transaction `preview_campaign_join`
  answered `Invalid request`. `join_request_signals` is in the realtime publication of both schemas and
  the PRE refresh lists the four join tables as schema only.
- Not checked hosted: any journey as a real DM or Player (no session was used), parallel calls and
  live delivery. They wait for the screens.

## Screens (21 December 2026)

- DM: "Invitar a la mesa" with the QR of the table link and the code, sharing and copying, renewing,
  and email invitations for several addresses with a result per address; join requests as cards above
  the member list and as a notice wherever the DM is in the campaign, with Aceptar and Rechazar; a row
  "Quieren unirse" in the command centre's Pendiente; the table display for a tablet or TV with
  "Aceptar a todos".
- Player: `/unirse` and `/unirse/<code>` with confirmation, waiting, accepted, refused, unknown or
  expired code, full table, too many attempts and offline; "Unirse con un código" on "Mis campañas"
  with its sheet of six boxes, and a card for each request still waiting.
- A join link survives signing in with Google, signing in by email and signing up by email in another
  tab. A live subscription per screen: two subscriptions to one table no longer share a channel.

### Checks

- `npm run check` on the integrated tree of the three tickets: 258 test files, 2482 tests, build included.
- `npm run test:e2e`, the whole suite on the standard configuration with the machine otherwise idle:
  2576 passed, 345 skipped, 8 failed. Three of the eight fail the same way without this work
  (`chronicles-factions.spec.ts` "RYT-239 folding the party" at 820 and `offline-shell.spec.ts`
  "RYT-161 quests keeps its data after a failed refresh" at 820 and 390). Four passed when run alone
  (`bestiary.spec.ts` RYT-227 centred window, `chronicles-map.spec.ts` RYT-214 Fit, `encounter-builder.spec.ts`
  RYT-145 at 150% text, `identity.spec.ts` "DM invites, cancels and hands over"). One was a race in a
  new test of RYT-246 (a press on a module switch while its save is on the way is dropped by design):
  the test now waits for the switch, 16 of 16 on repeat.
- `tests/e2e/table-join.spec.ts`: 45 passed and 1 skipped (the table display does not run at 390),
  at 390, 820 and 1280, with axe and the 44 px audit.

### Design critique

Two independent assessments, a design review from the captures and a technical audit of the code, before
the UI review. The automated detector ran in its text-only mode and reported nothing, with its own note
that page-level rules did not run; it is not counted as evidence. Usability heuristics scored 28 of 40.
Fixed from it: a new unscoped style rule broke "Rechazar" on the hub's invitation card; the table
display now fills the screen (the QR measures 472 px at 820 and 512 px at 1280) and separates "Quieren
entrar" from "Ya están aquí"; the notice keeps both buttons on one row under the header; a missed notice
leaves a row in Pendiente; "Unirse con un código" sits under "Crear campaña"; the code boxes are a named
group and the QR is named for the campaign.

### UI review

Independent review, first verdict changes required: at 150% text the code boxes sat under "Unirme" and a
long name was cut in the notice; focus was lost after answering from the notice; the notice's position
applied to every notification of the application. Fixed and reviewed again on the same day: PASS on source
digest `ac514a591196e56da71239057774f4817a019db568a4092c8f35d6f012738345`, checked in a browser at 390 and
820, at normal size and at 150%, in both themes. The only interface change after that digest is inside the
character sheet (RYT-247). Left open, not blocking: the boxes are 43 px wide on `/unirse` at 390 with 150%
text; the border of empty inputs has low contrast on Parchment across the application.

### Not verified

- Live delivery and the whole journey with two real sessions on the hosted database.
- Scanning the QR with a phone; a real screen reader; Safari on iOS.
- The waiting card on "Mis campañas" does not name the DM (`my_join_requests` does not return it).

## Real sessions (21 December 2026)

- Checked with two real test accounts on the hosted test schema on 21 December 2026: the invite screen, the
  preview by usernames, a request reaching the DM in under five seconds, and the Player moving by itself from
  waiting to the campaign on Aceptar. The table display on a second device and scanning the QR remain unverified.
