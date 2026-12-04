# RYT-221 validation

Started on 3 December 2026 after the item proposals options page (P3 B, P4 B: the Forge for a
Player's proposal is always on when the campaign has AI, on the campaign budget only).
Implemented on 3 and 4 December 2026.

## Database

- Migration `supabase/migrations/20270115120000_player_item_forge.sql`: `ai_reserve` lets an active
  Player reserve a streamed Forge request of kind `proposal` (everything else about the Forge stays
  DM only) on the campaign's monthly cap; `ai_my_status` shows a Player the Forge when the campaign
  grants it. Spend and caps stay hidden from Players.
- `tests/database/ai-ledger.test.ts`: a Player reserves only `proposal` Forge requests; outsiders,
  inactive members and other DMs are refused.

## Server

- `supabase/functions/_shared/ai/forge.ts`, `serve.ts`, `core.ts`: the `proposal` purpose drafts
  one item with a balance note for the DM, and revises a carried item for a change (RYT-224) from
  the item and what should change.
- `tests/functions/ai-forge.test.ts`: a Player's proposal with a balance note, and nothing else.

## Interface

- The proposal form and the change form open with the Forge lead when the campaign has AI; the
  draft fills the form and its balance note goes to the note field.
- `npm run check` passed. Not rendered in the browser: the e2e fixture campaign has no AI.
- Hosted rollout and UI review: `docs/evidence/RYT-220/validation.md`.
