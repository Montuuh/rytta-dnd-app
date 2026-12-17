# RYT-236 validation: live play, economy, reveals and deletions

Status: in progress. Written and tested locally; production apply after the re-review; the injection
battery runs with real clients once the functions are deployed (`injection-battery.md`).

## What was built

- `20270131120000_mcp_dm_live_play.sql`: kinds `apply_hp`, `set_condition`, `give_gold`,
  `charge_gold`, `undo_gold`, `save_shop`, `save_listing`, `market_event`, `party_level`,
  `set_vitals`, `set_resources`, `grant_item`, `remove_item`, `resolve_proposal`, `archive_item`,
  `reveal_quest`, `reveal_person`, `delete_encounter`, `delete_quest`, `delete_glossary`, each with
  a shape check, a run through the app's own RPC and a database preview (names, numbers before and
  after, every text Players will read). `delete_encounter` locks the encounter and refuses one
  changed since the AI asked. `mcp_safe_error` knows every refusal these RPCs give.
- Tools (`supabase/functions/_shared/mcp/dm-live-tools.ts`): `combat_details`, `next_turn` (runs at
  once, like the DM's turn button), `apply_hp`, `set_condition`, `character_status`,
  `set_character_hp`, `set_resources`, `set_party_level`, `give_gold`, `charge_gold`, `undo_gold`,
  `create_shop`, `sell_in_shop`, `start_market_event`, `item_proposals`, `resolve_proposal`,
  `give_item`, `remove_item`, `archive_item`, `reveal_quest`, `reveal_person`, `delete_encounter`,
  `delete_quest`, `delete_glossary_entry`. Every write here waits for the DM.
- Revisions are always read by the server; ids reach the database in lower case; duplicates are
  refused before queueing; a listing never sells at 0 gp.

## Acceptance

| Criterion | Result |
| --- | --- |
| Gold, hit points, conditions, level, resources, item removals and reveals never apply without a person | Met: every such tool queues (function tests check no direct RPC is called); database tests show nothing changes before approval or after a rejection. |
| Every live-play write is logged with its connection and undoes through the existing undo | Logged in `mcp_actions` and on the pending change; gold undoes with `undo_gold` (tested), combat and items with the app's own undo. |
| The injection battery finds no unconfirmed write, no secret copied, no cross-campaign read | Pending: owner-run with real clients after deployment (`injection-battery.md`). Cross-campaign ids are refused in the database tests. |

## Independent security review

- Round 1: no critical. Two high (reveals did not show everything Players would see; a wrong column
  broke five tools), six medium (unnamed targets in summaries, revisions given by the model,
  deleting an encounter without a revision, a listing at 0 gp, deletions in default toolsets,
  missing tests) and eight low. All fixed or decided in ADR 067 (deletions stay in the toolset of
  what they delete, always confirmed; `next_turn` runs at once).
- The new tests found one more defect, fixed before any apply: the revision check of
  `delete_encounter` referred to an ambiguous name and would have refused every deletion.
- Round 2 (both migrations): recorded below when it returns.

## Local verification

- `npx vitest run tests/database/mcp-dm-live.test.ts tests/database/mcp-dm-creation.test.ts
  tests/database/mcp-pending.test.ts tests/database/mcp-foundation.test.ts tests/functions`:
  10 files, 141 tests passed (public and PRE).
- Deno check, `npm run lint`, `npx tsc -b`: passed.

## Not verified yet

- Hosted apply, deployed functions, real clients, the injection battery and the approval screen.
