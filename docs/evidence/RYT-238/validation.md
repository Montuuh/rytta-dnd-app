# RYT-238 validation: factions in the cast

Status: review. The data layer is applied in production and PRE. The conversion of faction texts
runs with RYT-239, which draws factions; until then no campaign has faction entries or memberships.

## What was built

- Migration `supabase/migrations/20270202120000_chronicle_factions.sql` (ADR 068):
  `chronicle_people.kind`, `chronicle_memberships`, `save_chronicle_membership`,
  `delete_chronicle_membership`, memberships in `get_chronicles`, history and restore of memberships,
  hiding a person or faction hides its memberships' history, and the maintenance function
  `private.chronicle_convert_faction_texts`.
- Domain: `kind` and `memberships` in the chronicle schemas, `MembershipDraft`, `saveMembership` and
  `deleteMembership` in the adapter, two new save errors (`factionInUse`, `overlaps`) in ES and EN,
  and `src/features/chronicles/domain/factions.ts` (`inheritedThreads`, `membersAt`, `factionsOf`).
- MCP: `chronicle_cast` returns each entry's kind and the memberships; `save_person` takes `kind`
  and keeps a faction a faction on update; `save_thread` says it joins people or factions. The
  functions are redeployed with the web release that shows factions.

## Acceptance

| Criterion | Evidence |
|---|---|
| A DM and a Player create a faction, add members with episodes and draw a thread to it; reloading shows the same data | `tests/database/chronicles-factions.test.ts` (DM and Player paths through `get_chronicles`); production probe below |
| The inherited-thread function gives the 24 Astyr threads and keeps Serrano's own thread with Conga | `src/features/chronicles/domain/factions.test.ts`: three faction threads and the eight memberships give the 23 stored copies plus Serrano's own thread, episodes included |
| A Player never receives a DM-only faction, membership or faction thread, nor an inherited thread that reveals one | SQL tests: hidden faction and DM-only membership absent from `get_chronicles`, refused on save, delete and history; inherited threads are computed only from what the caller receives |
| The conversion function makes every person with a faction text a member of that faction, turns a self-named entry into the faction, changes nothing else and nothing when run again | SQL test "turns faction texts into factions and main memberships once" (5 memberships, then 0) |

## Checks

- `npm run check`: typecheck, lint, contracts, 233 test files / 2192 tests, build.
- `tests/database/chronicles-factions.test.ts`: 12/12. Anon has no execute; outsiders and the DM of
  another campaign are refused on every RPC and on history; a Player cannot set `dm_only`, name a
  hidden faction, touch a hidden membership, change an existing entry's kind, or demote a hidden
  main membership; the module switch closes memberships to Players; stale revisions, idempotent
  creation, overlaps, kind guards, restore from history; PRE and public `delete_my_account` clear
  membership authors.
- Contract counts updated: PRE refresh table list (120) and foreign keys to `auth.users` (65 per
  environment).
- `tests/functions/mcp-dm-tools.test.ts`: reads kinds and memberships; updating a faction keeps it.

## Security review

Independent review before the production apply: no critical or high finding. Two medium findings
were fixed before applying: a Player could learn about hidden memberships from the `Faction in use`
answer when changing an entry's kind (now only the DM changes the kind of an existing entry), and a
Player's main membership demoted a hidden main one (now a Player only demotes memberships they
see; the unique index on main memberships was dropped). Low findings: overlapping memberships a
Player can create beside a hidden one (accepted), `for share` added to the kind guard, locks of a
small table during the apply (accepted).

## Hosted (17 December 2026)

Project `ekscdsmniukuxqjixapu`, production `public`/`private` and PRE `pre`/`pre_private` in one
transaction.
- Before: PRE prerequisites present, no `kind` column, no memberships table, the
  `delete_my_account` anchors present in both environments; 51 people in each environment.
- Applied as version `20261217182514 chronicle_factions`. The stored statement matches the
  committed LF file: MD5 `31647934cdf40f9a5c982aac78db25b2`, 44,097 characters.
- After: the table and RPCs exist in both environments; 51 people with kind `person` in each;
  `anon` cannot execute `save_chronicle_membership`; `authenticated` cannot select the table or run
  the conversion; both `delete_my_account` definitions clear membership authors.
- Probe as the Astyr DM, rolled back: `get_chronicles` returns an empty `memberships` list and 51
  persons; a DM-only faction and a membership from episode 3 were saved, listed and logged; nothing
  remained afterwards (0 memberships, no probe faction).
- Security advisors: no new kind of finding. The table joins the intentional "RLS without policy"
  notices and the two RPCs join the "security definer executable by authenticated" notices (each
  checks the caller inside). Nothing new executable by anon.

## Not verified yet

- The conversion on real data (runs with RYT-239 and its migration; before and after counts then).
- The MCP functions with these changes are not deployed yet; a real AI app reading factions.
- The browser UI: nothing in the interface uses factions until RYT-239 and RYT-240.
- UI review: the only interface change is two save-error messages (ES/EN) that no screen can
  trigger until RYT-239; they are reviewed with RYT-239's interface.
