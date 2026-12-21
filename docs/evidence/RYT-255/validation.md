# RYT-255 validation

Decisions: [design.md](design.md) and [ADR 073](../../decisions/073-the-dm-landing-shows-what-is-going-on-now.md).

## What was built

- `20270219120000_dm_command_centre.sql`: `get_dm_home` (one DM-only read for the landing),
  `open_chronicle_session` (the DM opens a session explicitly, idempotent, no signal on open),
  `campaign_starts.origin` with `update_campaign_start('hide_prep')` for older campaigns, and the index
  `shop_orders_pending`.
- `src/features/campaigns/domain/dm-now.ts` decides "Ahora", its lines and the filled action;
  `dm-home.ts` parses `get_dm_home` and holds decisions five seconds; `table-prep.ts` works out the
  preparation list for every campaign; `src/features/campaigns/ui/dm-home/` and
  `src/pages/campaign-landing.tsx` render the landing.

## Checks

- `npm run check` green on 21 December 2026: 274 test files, 2663 tests, build included, with a unit
  test per state of `dmNow`.
- Database tests: 1149 in 89 files in total; command centre 15
  (`tests/database/dm-command-centre.test.ts`): anon executes nothing; outsider, inactive member,
  Player and a DM of another campaign refused with nothing written; admin access only in the campaign
  entered; orders, counts and preparation facts; "Ocultar" on older and new campaigns; opening a
  session with Crónicas off for Players and its replay; the quota of 1000 sessions; the PRE mirror.
- e2e on private configurations at 390 and 820: `dm-command-centre.spec.ts` 79 passed. Identity,
  campaign-ready, table-join, quick-switcher and rest: 299 passed at 390 and 820 and 84 at 1280, with
  one sign-in test failing only because it expects the standard port. Network budget: 8 passed.
- Requests per minute on the landing, counted over 60 seconds: 26.3 before, 18.3 after.
- Full e2e suite on the standard configuration, 21 December 2026. First run on commit `c7064dee`: 2705 passed, 429
  skipped, 33 failed; repeated alone, 30 passed, two were the RYT-161 offline check of quests (its locator had matched
  two buttons since RYT-243; the test now finds the quest by its entry) and one was a real, intermittent defect of
  RYT-254: losing the connection right after the campaign list opened took the whole application to its error page,
  because the lazily loaded news part failed to load. Fixed in `4ba84f49`: news is optional, and the list and the
  campaign open without it; the check that found it passed 40 of 40. Second run on `4ba84f49`: 2718 passed, 429
  skipped, 20 failed; repeated alone, 19 passed and one fails as it did before this work
  (`chronicles-factions.spec.ts` "RYT-239 folding the party" at 820).

## Security review

First verdict changes required: opening a session signalled Players. Fixed: `open_chronicle_session`
bumps no signal and the session stays out of Players' sight until its first shared note. Then PASS.

## Hosted (21 December 2026)

Project of production and the test schema. `20270219120000_dm_command_centre.sql` applied after the
three migrations of RYT-254, after a dry run that rolled itself back; the stored statement has md5
`32fb970fb45fb24b0f9a1c8e75aa1d89` and length 16445, equal to the file. Anonymous cannot execute
`get_dm_home` or `open_chronicle_session`; anonymous and outsider probes refused. Advisors: only the
by-design notes. Details in [RYT-254's validation](../RYT-254/validation.md#hosted-21-december-2026).

## Design critique

Fixed from it: join requests, orders and proposals always wait in one place ("Te esperan"); the lines
under the main card are thin; the party keeps its numbers during a fight; the first session card states
what is ready; wide screens no longer repeat the side list's destinations.

Left on purpose: "Ensayar en solitario" stays on the wide landing.

## UI review

Three rounds on 21 December 2026, each rendered by the reviewer in a browser at 390, 820 and 1280, both themes, both languages, at 150% text, with keyboard, slow answers and warm caches.

- Round 1, changes required: with five or more characters in a fight the page overflowed sideways on a phone and "Continuar" ended off screen; a request to join also raised the older notice, whose "Aceptar" sent at once without the five seconds; the thin lines cut the session time and the rest votes, and a test asserted the defect.
- Round 2, PASS, with three minor points closed afterwards: focus landing on "Empezar sesión" when the last waiting row left, a repeated word on the open-session line, and the party row moving when a session opened.
- Round 3, PASS on source digest `428fd069e40e49069f7dc99bb4db39fb98e489f177d3e9e61fb2c80c814a4091`. Left open, not blocking: with a very long scene and last note the card grows and the party row moves down when a session opens (RYT-256).

The reviewer confirmed that "Ahora" is the one strong object and the page no longer reads as a menu of equal tiles.

## Not verified

- Real sessions on the test schema with two accounts (a DM and a Player).
- A fight watched from a second device.
- A real screen reader.
- iOS Safari.
- Hosted realtime delivery of the news signal.
- Real concurrency of the observers.
