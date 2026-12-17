# RYT-225 validation

Started on 3 December 2026 after the item proposals options page (P11 A: the Oracle reads every
active sheet of the party). Implemented on 3 December 2026.

## Database

- Migration `supabase/migrations/20270112130000_oracle_party_sheets.sql`:
  `public.get_party_sheets(target_campaign)` (and its PRE copy through `pre_admin.remap`), security
  definer with `search_path` pinned, executable by `authenticated` only. It returns the assigned
  characters of the campaign (no free or reserve characters the DM prepared) with their sheet,
  vitals and carried items, and leaves out private notes and DM-only fields.
- `tests/database/oracle-party-sheets.test.ts` (PGlite, `public` and `pre`): a Player reads every
  assigned sheet without the private fields; the DM reads the same party and never the free
  characters; anon, an outsider, a DM of another campaign and a former member are refused. 6/6.

## Server

- `supabase/functions/_shared/ai/tools.ts`: the `party_sheets` tool. Without a name it reads the
  whole party with short feature texts; with a name it reads that character in full. The Oracle
  offers it to Players and the DM (`oracle.ts`).
- `tests/functions/ai-forge.test.ts`: the tool's whole party (teammates included, with totals,
  spells, inventory and short features), one name in full and an unknown name. The private fields
  are kept out by the RPC itself, which the PGlite test above checks; the tool only shapes what the
  RPC returns.

## Checks

- `npm run check` passed (typecheck, lint, contracts, unit and SQL tests, build).
- Hosted rollout: see `docs/evidence/RYT-220/validation.md` (the four migrations of this delivery
  went out together).

## Equipment and tools of the party (15 December 2026)

Owner request: the Oracle also reads the equipment and tools of the same active characters.

- Migration `supabase/migrations/20270126120000_oracle_party_equipment.sql` recreates
  `get_party_sheets` (same signature, access and party). Every stack now carries category,
  rarity, weight, game properties, description (first 2000 characters) and the en/es
  translations of name and description. The stack's notes and the item price (`value_gp`) stay
  out.
- `supabase/functions/_shared/ai/tools.ts`: `itemForOracle` shapes each stack in the asker's
  language. The whole party reads category, rarity of magic items, the set game properties and a
  140-character description of magic items only, so a party fits one tool result; one character
  asked by name reads weights and descriptions (up to 1200 characters). `my_character` reads the
  same item details through RLS. Tool descriptions name equipment and tools.
- `tests/database/oracle-party-sheets.test.ts` (PGlite, `public` and `pre`): a weapon with
  properties, translations and a long description, thieves' tools and a rope; category,
  properties, weight, the 2000-character cut and translations are returned; `value_gp` and the
  stack notes are not. Denial tests unchanged and passing. 6/6.
- `tests/functions/ai-forge.test.ts`: the whole party reads item categories, properties and the
  short magic item text in Spanish; one character reads the translated descriptions in full.
- `npm run check`: passed.

Hosted rollout (LF content, md5 of the stored statement `2021236cc717057f2b391a0ebc9337e0`,
5244 bytes, the file without its final newline):

| Project | Version | md5 | Checks |
| --- | --- | --- | --- |
| staging | `20261215145256` | match | anon and outsider refused (42501); a member reads 4 sheets with the new keys; rolled back |
| production (PROD and PRE) | `20261215145331` | match | `public` and `pre` functions updated, `pre` remapped, anon cannot execute either; outsider refused; a member reads 3 stacks, all with category and none with notes; rolled back |

## 17 December 2026: a teammate's sheet is basic

- Found: a Player's AI app connected through the MCP server (RYT-234) read a teammate's inventory
  with `party_sheets`, which the MCP server shares with the Oracle. In the app a Player reads only
  their own sheets, vitals and items (RLS); P11 A had let the Oracle read every full sheet.
- Owner's decision (quoted in the ticket): the asker's own characters in full; of each teammate
  only the basics (stats, level, hit points, armor class).
- Migration `supabase/migrations/20270206120000_party_sheets_teammates_basic.sql`: the DM (and
  admin access) and a character's owner read the full sheet as before; anyone else reads a sheet
  marked `basic: true` with name, status, level, class, subclass, species, ability scores,
  maximum hit points and armor class, and current hit points, conditions and concentration only
  when that player shares them live (as `get_party_overview` shows them in the app). No
  inventory, spells, features, saves, skills, resources, appearance or prose.
- Oracle and MCP: `sheetForOracle` renders a basic sheet as such; the Oracle prompt and both tool
  descriptions say a teammate's sheet is basic.
- Tests: `tests/database/oracle-party-sheets.test.ts` 8/8 (`public` and `pre`: own full, teammate
  basic with and without live sharing, DM full, denials); `tests/functions/ai-forge.test.ts` and
  the other function tests 67/67.
