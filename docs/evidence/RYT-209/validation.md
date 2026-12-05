# RYT-209 validation

Opened on 2 December 2026 from the economy helper design
([design analysis](../../economy-design.md), [ADR 064](../../decisions/064-economy-treasury.md)).
Implemented on 3 December 2026; independent UI review PASS on its third round.

## Scope as built

- One batch RPC, `apply_economy_fix` (migration `20270107120000_economy_fix.sql`), applies listing
  price, shop resale or mode, item value or rarity and character modifier changes atomically with a
  revision check per row, and returns the batch that undoes it. Merging look-alike items uses the
  existing merge and has no undo; the sheet asks for a second confirmation.
- The migration is applied to PRE and to production (md5 `1aa4bd067db81dc21a3c0dd518b514b8`).

## What was validated

- `tests/database/economy-fix.test.ts` (PGlite): denial tests (anon, outsider, Player,
  cross-campaign DM), a stale revision rolling back the whole batch, replay by request id, and undo.
- Unit tests: `domain/fixes.test.ts`, `domain/proposals.test.ts` and `ui/fix/lead-change.test.ts`
  (only fixes that clear their finding are offered; each sentence follows its own change).
- `tests/e2e/fixes.spec.ts` at 390px and 820px, both languages and themes: the mark beside a listing
  price and nothing on untouched listings, the fix sheet from a slip and from the open editor, apply
  and Undo, the stale case, the open editor taking the fixed values, the resale and modifier hints,
  the storeroom reference, the Forge check, the merge confirmation, focus after each step, axe and
  44px targets, and a Player seeing none of it. Repeated three times without a failure.
- Captures: the `*.png` files in this folder.

## Not tested

- The interface against hosted Supabase, a real screen reader and iOS Safari.

## Acceptance (3 December 2026)

The owner accepted RYT-208 to RYT-212 as Done after the combined UI review passed (Re-review 8)
and CI on `next` was green, without a check on a real iPhone or iPad or with VoiceOver. Those
layers stay untested. A WebKit accessibility-tree read at 390 px named every finding, purse
meter (value and status), section and dialog control.
