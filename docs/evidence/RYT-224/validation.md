# RYT-224 validation

Started on 3 December 2026 after the item proposals options page (P9 A, P10 A). Implemented on 3
and 4 December 2026.

## Database

- Migration `supabase/migrations/20270113120000_item_proposal_pictures_and_changes.sql`: change
  proposals for a carried item (`kind 'change'`, the target stack and definition, the base
  revision), `resolve_item_change` for the DM (the copy alone or the whole campaign), and
  `set_item_copy` for a Player's own name, notes and picture on their stack.
- `tests/database/item-proposal-changes.test.ts` (PGlite): change proposals and own copies, with
  the actor denials.

## Interface

- Player: "Propose a change" from the item card (the whole item as it should be, weight and price
  on the last step) and "Personalize" for their copy, which asks before discarding typed changes.
- DM: what changes, before and after (pack pictures shown as pictures), where it applies as two
  cards with a hint (the whole campaign by default when no one else carries the item), "Review
  first" with the picture in the preview.
- `tests/e2e/item-proposals.spec.ts`: a Player proposes a change and personalizes their copy; the
  DM sees the change and applies it to one copy. `npm run check` passed.
- Hosted rollout and UI review: `docs/evidence/RYT-220/validation.md`.
