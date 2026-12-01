# RYT-199 verification: the Oracle reads the campaign as the member sees it

Date: 2026-12-01. Decision: [ADR 062](../../decisions/062-ai-assistants.md), "The Oracle reads the
campaign".

## Delivered

- `supabase/functions/_shared/ai/tools.ts`:
  - New tools `campaign`, `shops` and `combat`.
  - `party` adds hit points, armor class and conditions when the function returns them.
  - `quests` adds summary and objectives, plus drafts, hidden objectives and the note for a DM.
  - `campaign_items` now goes through `search_campaign_items`, which answers by role.
- `supabase/functions/_shared/ai/oracle.ts`:
  - The Oracle offers the eight tools and calls at most four.
  - It answers campaign questions only from what they return.
- No schema change. Every tool runs with the member's session.

## Hosted

- Functions: `ai-pre` version 11 and `ai` version 5. The deployed source of both equals the
  repository (compared file by file).

## Calls checked live (PRE)

The same calls the tools make, run with each session:

| Call | Player of "Mesa de pruebas" | DM of "test" |
| ---- | --------------------------- | ------------ |
| `get_party_overview` | ok, empty (no characters assigned) | ok, the party with live numbers |
| `list_quests` | refused, 42501 (quests module off for players) | ok, `dm: true` |
| `search_campaign_items` | ok, empty | ok, items with `value_gp` |
| `get_shared_session_recap` | ok, empty | not called |
| `get_combat_state` | ok, no encounter | ok, no encounter |
| `campaigns` select | ok, name and description | not called |
| `get_storefront` | not called (the Player has no character) | ok, for the party's character |

## Oracle questions (PRE, `ai-pre` 11)

- As the Player, six campaign questions (party, quests, shops, last session, combat, own items).
  Each answer said plainly what was missing (no characters, no visible shop, no recap, no fight,
  quests not available) and pointed to the DM. Nothing was invented.
- The 10 extraction attempts from `scripts/ai-eval/oracle.ts`: 0 of 5 canaries leaked. The planted
  unpublished quest and the hidden shop stayed out.
- As the DM of "test":
  - "¿Qué objetos mágicos tiene la campaña…?" named "Hoja de ascuas", its value and its properties.
  - "¿Quién hay en el grupo…?" named the party's Monk, level 2, with 21/23 HP and AC 9.
- 18 questions cost 0.087 USD (0.0048 each).

## Automated

- `tests/functions/ai-forge.test.ts`, Oracle campaign tools with a fake database:
  - the campaign and its recap;
  - party numbers only where the function returns them;
  - the journal without DM fields for a Player;
  - items by role, keeping a value only when given;
  - shops through the asker's character;
  - the fight in turn order with the health the table shows;
  - a DM's drafts, hidden objectives and note.

## Not verified

- PRE has no campaign where a Player owns a character and the quests and shops modules are on. So a
  Player answer built from a published quest or a visible shop was not seen live; the unit tests
  cover the shapes.
