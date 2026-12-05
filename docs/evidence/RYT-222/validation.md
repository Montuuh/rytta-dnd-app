# RYT-222 validation

Started on 3 December 2026 after the item proposals options page (P5 C, P6 A, the switch off by
default). Implemented on 3 and 4 December 2026.

## Database

- Migration `supabase/migrations/20270114120000_players_take_pack_items.sql`:
  `campaigns.players_take_pack_items` (default off), `set_players_take_pack_items` (DM),
  `list_takeable_pack_items` and `take_pack_item` (common, visible pack items not yet in the
  storeroom; brought in as the storeroom import does, then granted; idempotent by request id).
- `tests/database/take-pack-items.test.ts` (PGlite): off by default; lists only common, visible items
  not yet in the storeroom; brings an item in once and grants it; refuses rare, hidden and unknown
  items, other characters and outsiders; turned off again, Players are refused and the DM still
  takes.

## Interface

- Storeroom notice for the DM when there are no basic items: bring the common gear of the packs or
  turn the switch on; once on it says so and can be hidden (remembered per campaign).
- Player Add item lists the pack items under their own "From the packs" heading.
- `tests/e2e/item-proposals.spec.ts`: the notice, the switch, hiding the notice; a Player taking a
  pack item. `npm run check` passed.
- Hosted rollout and UI review: `docs/evidence/RYT-220/validation.md`.
