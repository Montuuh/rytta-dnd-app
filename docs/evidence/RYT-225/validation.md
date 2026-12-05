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
