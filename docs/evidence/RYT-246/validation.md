# RYT-246 validation

## Data layer (20 December 2026)

- `20270211120000_campaign_ready_to_play.sql`: `create_campaign_with_content` takes the Player
  modules, a cover, the basic item set and a request id, all optional, so earlier three-argument
  calls keep working; the column default and `create_campaign` are unchanged; the basic set enters
  in the same transaction as the campaign; `count_basic_items`; `campaign_starts` with
  `get_campaign_start`, `update_campaign_start` and `undo_starter_items`; `campaigns.cover`
  returned by `list_my_campaigns_with_modules`; `take_pack_item` built on a shared draft helper
  with unchanged behaviour.
- PGlite: `campaign-ready.test.ts` (create with modules, cover, basic set and replay; bad input
  creates nothing; the server's basic set equals the storeroom's "basic" preset; denial for anon,
  outsider, Player, cross-campaign DM, removed DM and inactive member in both schemas).

## Security review

Verdict on this migration: sound, with denial tests missing for a removed DM, an inactive member
and the PRE schema, since added.

## Found on the way

`item_definitions_basic_key_check` requires a key that starts with a letter, so a pack item whose
reference starts with a digit cannot enter the storeroom today, by any route. The basic set skips
those items. It needs its own ticket.

## Checks

- `npm run check` on the integrated layer of the three tickets: 248 test files, 2400 tests, build
  included. Run after each round of fixes.
- Independent security review of the migration before any hosted change, verdict PASS after its
  findings were fixed and reviewed again (see below).
- Not done yet: the screens, their e2e, captures, design
  critique and UI review; real concurrency and live delivery, which PGlite cannot show.

## Hosted (20 December 2026)

- Applied to the production project, PROD and PRE in one apply, from the committed LF content sent in
  checked parts: `20270211120000_campaign_ready_to_play.sql` (32224 bytes, md5
  `a1dc09dd2035b524178e9c6dd4db115a`). The statement stored in
  `supabase_migrations.schema_migrations` has the same md5 and length, read back afterwards.
- A run of the four migrations of this block that rolled itself back succeeded first, in the same
  project. Two earlier migrations of other tickets (`chronicle_factions_convert`,
  `admin_access_no_expiry`) wait for the web release by their own evidence and were left alone; the
  new files do not depend on them.
- After the apply: every new function is present in `public` and `pre`, security definer where the
  file says so, with `search_path` pinned; no anon execute on any; no authenticated execute on the
  private helpers; RLS on every new table and no client grant except `select` on
  `join_request_signals`. The security advisor shows only the two kinds of notice the rest of the
  application already has.
- As anon and as a signed-in outsider `get_campaign_start` was refused.
- Not checked hosted: any journey as a real DM or Player (no session was used), parallel calls and
  live delivery. They wait for the screens.

## Screens (21 December 2026)

- Creating a campaign in two steps, full screen on a phone: name, description and one of the eight
  painted covers; then what Players will see as three choices ("Mesa completa", "Esencial", "A medida"
  with the eight switches grouped by moment), the content packs as a quiet row, and the switch "Empezar
  con el equipo básico" with its count. One request id per attempt; a failed create says that nothing was
  created and keeps what was typed.
- After creating, and after accepting an invitation, the member lands inside the campaign. The hub card
  shows the stored cover.
- Settings › Módulos activos: the same three choices, the switches grouped, "Ver como jugador".
- "Prepara tu mesa" on the command centre: five lines that tick themselves and link, one filled line,
  "Ocultar", leaving when done; it replaces the first-session rows of Pendiente while it shows.
- The storeroom's first-visit notice with Undo.

### Checks

- `npm run check` on the integrated tree of the three tickets: 258 test files, 2482 tests, build included.
- `npm run test:e2e`, the whole suite on the standard configuration with the machine otherwise idle:
  2576 passed, 345 skipped, 8 failed. Three of the eight fail the same way without this work
  (`chronicles-factions.spec.ts` "RYT-239 folding the party" at 820 and `offline-shell.spec.ts`
  "RYT-161 quests keeps its data after a failed refresh" at 820 and 390). Four passed when run alone
  (`bestiary.spec.ts` RYT-227 centred window, `chronicles-map.spec.ts` RYT-214 Fit, `encounter-builder.spec.ts`
  RYT-145 at 150% text, `identity.spec.ts` "DM invites, cancels and hands over"). One was a race in a
  new test of RYT-246 (a press on a module switch while its save is on the way is dropped by design):
  the test now waits for the switch, 16 of 16 on repeat.
- `tests/e2e/campaign-ready.spec.ts`, `content-choice.spec.ts` and the create, modules and storeroom
  tests of `identity.spec.ts` and `campaign-items.spec.ts` at 390 and 820, with axe and the 44 px audit.

### Design critique

Two independent assessments, a design review from the captures and a technical audit of the code, before
the UI review. The automated detector ran in its text-only mode and reported nothing, with its own note
that page-level rules did not run; it is not counted as evidence. Usability heuristics scored 26 of 40.
Fixed from it: a failed create showed the invitations' message, which suggested something half existed;
the content row is one muted line; the choices carry the same names and icons in the create screen and in
Settings; the footer stays on one row at 150% text; the covers are reachable with the arrow keys; the
notice and its outcome are announced.

### UI review

Independent review, first verdict changes required: on Parchment an off module switch was a white thumb
on a nearly white track, and a failed create left focus on the page. Fixed and reviewed again on the same
day: PASS on source digest `ac514a591196e56da71239057774f4817a019db568a4092c8f35d6f012738345` (thumb against
track between 6:1 and 9.7:1 in both themes and states), checked in a browser at 390 and 820 in both themes
and at 150% text. The only interface change after that digest is inside the character sheet (RYT-247).
Left open, not blocking: the application's other switches keep a white thumb on the accent, about 2:1;
at 150% the segmented control breaks "A medida" in two lines.

### Not verified

- Creating a campaign against the hosted database with a real session.
- The preparation card with a real Player joining; a real screen reader; Safari on iOS.

## Real sessions (21 December 2026)

- Checked with a real test account on the hosted test schema on 21 December 2026: a campaign created in two
  steps with the count of 205 items, landing inside on the preparation list at 2 of 5, and the eight modules
  visible to a Player who joined.
