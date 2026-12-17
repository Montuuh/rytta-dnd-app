# RYT-235 validation: the DM's creation toolsets

Status: in progress. The migration and tools are written and tested locally; the production apply
follows the focused security re-review; the approval screen waits for the options page answers.

## What was built

- `20270130120000_mcp_dm_creation.sql`: `private.mcp_kinds` (each pending kind, its tool and its
  toolset, one source for the queue and the re-check), the creation kinds (`add_combatants`,
  `save_quest`, `save_person`, `save_thread`, `live_note`, `glossary_entry`) in
  `mcp_call_valid`/`mcp_execute`, and `private.mcp_pending_preview`: what a pending change will do,
  derived by the database from the exact call that will run (full Player-visible texts, the names
  involved, before and after, whether Players will see it). `mcp_pending_json` returns it as
  `preview`; the AI's own summary is kept only as its description.
- Tools (`supabase/functions/_shared/mcp/dm-tools.ts`): `list_my_creatures`, `save_creature`,
  `list_encounters`, `encounter_difficulty` (SRD 5.2.1 budgets computed by Rytta, `difficulty.ts`,
  with a parity test against the app's tables), `create_encounter`, `add_to_encounter`,
  `plan_encounter`, `duplicate_encounter`, `create_character`, `create_item`, `save_quest`,
  `chronicle_cast`, `thread_kinds`, `save_person`, `save_thread`, `add_live_note`,
  `save_glossary_entry`.
- What runs at once and what waits: content only the DM sees saves at once (drafts, DM-only people,
  threads and notes, creatures, encounters being prepared, new storeroom items). Publishing or
  unpublishing, showing or hiding, any change to content Players already see, adding to a fight that
  is not a draft, glossary entries and batches over 10 wait for the DM's approval in Rytta.
- Updates read the stored record first and change only the fields the AI names, with the revision
  it read. Storeroom items and glossary entries are only created through the server.

## Acceptance

| Criterion | Result |
| --- | --- |
| A DM's AI creates a creature, an encounter and an item that open in the usual editors with computed values | Through the same RPCs as the editors (`save_combatant_template`, `create_encounter`, `add_combatants`, `save_item_definition`); difficulty comes from Rytta's tables. Tested in PGlite; not yet against hosted Supabase. |
| Publishing, batches over 10 and deletions need a person to confirm | Met: function tests for every branch (`tests/functions/mcp-dm-tools.test.ts`), database tests for approval (`tests/database/mcp-dm-creation.test.ts`). |
| Content shows the connection as its author and undoes like app content | Per ADR 067 D1 the AI writes as the member, so the content's author is the member; the connection is recorded for every call in `mcp_actions` and on every pending change. Undo is the app's own. |
| Players and DMs of other campaigns are refused | Met in the gate (role pinned at grant, toolsets by role) and in each RPC; tested, including another campaign's ids. |

## Independent security review

- Round 1: two high (approving without seeing the Player-visible content; `save_item` editing
  existing items and wiping fields), four medium (visibility changes in either direction, adding to
  a running fight, updates overwriting unnamed fields, missing tests) and seven low. All fixed: the
  database preview, create-only items, read-merge updates, queued visibility changes, sensitive
  flags, id-only targets, `thread_kinds` with a language, a contract test that every kind has a
  shape check, a run and a preview, and notes in `docs/security.md`.
- Round 2: see the RYT-236 evidence (both migrations were re-reviewed together).

## Local verification

- `npx vitest run tests/database/mcp-dm-creation.test.ts` (public and PRE), `tests/functions`,
  `src/features/combat/domain/mcp-difficulty.test.ts`: passed.
- Deno check of `supabase/functions/mcp/index.ts`: passed.

## Not verified yet

- Hosted production and PRE apply, the deployed functions and a real MCP client (owner-run).
- The approval screen in Rytta (RYT-237 options page, P6–P8).
