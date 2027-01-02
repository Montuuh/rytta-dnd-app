# RYT-208 validation

Opened on 2 December 2026 from the economy helper design
([design analysis](../../economy-design.md), [ADR 064](../../decisions/064-economy-treasury.md)).
Implemented on 3 December 2026; independent UI review PASS on its third round.

## Database

- Migration `supabase/migrations/20270106120000_economy_treasury.sql`: `economy_charters` and
  `economy_acknowledgements` (RLS on, no client grants) and the DM-only RPCs
  `get_economy_snapshot`, `save_economy_charter`, `acknowledge_finding` and `revoke_acknowledgement`.
  Applied to PRE (`pre`/`pre_private`) and then to production on 3 December 2026. The hosted text
  matches the file (md5 of the LF bytes `8cf403f0595c589bccd4cd48c12bcb99`).
- `tests/database/economy-treasury.test.ts` (PGlite): denial tests for anon, outsider, Player and a
  DM of another campaign on every RPC; admin access reads as a DM; the snapshot bounds and partial
  flags; charter revision, replay and request mismatch; the acknowledgement quota; pack prices
  against the TypeScript reference.

## Engine and interface

- Unit tests in `src/features/economy/domain` cover the wealth curve, rarity bands, price reference,
  every rule (M1-M3, C1-C5, D1-D6, H1), fingerprints and the charter rebase after a stale save.
- `tests/e2e/treasury.spec.ts` at 390px and 820px, Spanish and English, Hearth and Parchment:
  the home row, slips with evidence, "It is intended" with its note and revoke, the charter sheet
  with a stale revision, a custom curve, empty, partial and failing snapshots, axe and 44px targets.
- `tests/e2e/quick-switcher.spec.ts` lists the Treasury entry.
- Captures: `treasury-*.png` in this folder.
- `npm run check` passes on 3 December 2026 (196 test files, 1783 tests).

## Not tested

- The interface against hosted Supabase: browser tests use the fixture backend, and the PGlite
  tests are not hosted integration. A real screen reader and iOS Safari.

## Acceptance (3 December 2026)

The owner accepted RYT-208 to RYT-212 as Done after the combined UI review passed (Re-review 8)
and CI on `next` was green, without a check on a real iPhone or iPad or with VoiceOver. Those
layers stay untested. A WebKit accessibility-tree read at 390 px named every finding, purse
meter (value and status), section and dialog control.

## 1 January 2027: the keyboard after "Revocar"

On a slow device the answer comes before the lists are drawn again, and the focus went to the first finding on screen instead of the
one that came back: in 34 of 36 runs in Chromium with the processor slowed six times, and in 2 of 24 in WebKit at full speed. Now it
waits for the row to leave and goes to the finding that returns, also when it is told on a purse. `tests/e2e/treasury.spec.ts` provokes the
order in both engines: 20 of 20 runs fail with the code before and 30 of 30 pass with the repair.

The independent review of that repair found four more faults of the same button, all there before, and each has its case now (they fail
in both engines with the code before):

- With a slow answer the focus left the dialog one had opened meanwhile, in the middle of a word. Whoever has gone on keeps it.
- A revoke that fails left the keyboard on the page. It goes back to "Revocar".
- An acceptance that no rule raises any more sent the page up to another finding and said that the finding was back. The focus stays at
  the line of the fold, and it says only "Aceptación revocada.".
- With the fold closed before the answer came, nothing was said, and the focus was lost when the line of the fold went with it.
