# RYT-247 validation

## Data layer (20 December 2026)

- Rules data: the starting equipment and gold of the twelve classes and four backgrounds, the
  cantrip counts and the suggested cantrips and spells, read from the SRD 5.2.1 with each line
  compared against the document, in the class and background entries of the SRD fixtures
  (`index.start`, `index.cantripCounts`, `index.suggested`); `starting-kit.ts` with its schemas
  and pure functions. The largest index is 1192 bytes of the 4096 allowed.
- `20270214120000_starting_kits.sql`: `preview_starting_kit`, `claim_starting_kit` and
  `undo_starting_kit`. The server reads class and background from the saved sheet and the kit from
  the base pack; the client sends only the options and the picks of open choices. Once per
  character, Players only for characters without history and at most four per Player and
  campaign; kit items cannot be sold; the main weapon and the armour arrive equipped; gold moves
  through the journal as kind `starting`.
- PGlite: `starting-kits.test.ts` (denial for anon, outsider, inactive member, another Player,
  cross-campaign DM and a Player calling undo; replay; a second claim; a tampered pick; a custom
  pack declaring gold; re-creating characters up to the cap; archived storeroom items; gold only;
  equip conflicts; undo after spending and undo twice).

## Security review

First verdict: changes required, nothing high. Fixed and confirmed:

- A Player could claim as one class and then save the sheet as another. While a kit is granted
  only the DM changes class or background (`Starting kit granted`).
- The gold journal of a client older than this delivery would not parse the new kind. The read
  answers `manual` unless the caller asks for `starting`, and this client asks.
- The data export gained a section for starting kits; an account deletion in PRE no longer resets
  the cap of four; undo takes back only from the kit's own stacks.

Accepted, to be written in the security document: a Player can pass kit gold to another Player's
character by trade before the DM undoes the kit; the undo then reports what is short.

To verify hosted: parallel claims, and the patched functions in the PRE mirror.

## Interface text

Two new strings, "Equipo inicial" and "Starting equipment", name the new kind in the gold journal.
Their UI review goes with the screens of this ticket.

## Checks

- `npm run check` on the integrated layer of the three tickets: 248 test files, 2400 tests, build
  included. Run after each round of fixes.
- Independent security review of the migration before any hosted change, verdict PASS after its
  findings were fixed and reviewed again (see below).
- Not done yet: the screens, their e2e, captures, design
  critique and UI review; real concurrency and live delivery, which PGlite cannot show.

## Hosted (20 December 2026)

- Applied to the production project, PROD and PRE in one apply, from the committed LF content sent in
  checked parts: `20270214120000_starting_kits.sql` (62635 bytes, md5 `295e883ce5922e1581d48d641fffc511`). The statement stored in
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
- As anon and as a signed-in outsider `claim_starting_kit` was refused. The database is PostgreSQL 17,
  which the `set null (character_id)` foreign key needs.
- Not checked hosted: any journey as a real DM or Player (no session was used), parallel calls and
  live delivery. They wait for the screens.

## Screens (21 December 2026)

- `20270215120000_starting_kit_names.sql`: the preview returns the name of each item of the kit in
  both languages; `starting_kit_status` tells the owner or the DM whether a character has its kit, whether
  it can claim one and why not; `claim_starting_kit` runs its guards through the same helper. Security
  review: PASS. Not applied to the hosted database yet.
- Quick creation in four steps, the name asked once; step 4 "Equipo y conjuros" with three rows, the
  equipment sheet (class options, the background's equipment or gold, open choices) and the spell sheet
  with counters; one save and one claim.
- The same equipment step in the full wizard, suggested spells prefilled once, "Recibido" when editing.
- On the sheet: one quiet line under the name after creation (ready, what is missing, or the kit that did
  not arrive with its retry), the "Te falta" card whose lines link and leave, the kit for an existing
  character without history, the class change refused for a Player while a kit is granted.
- The DM: "Equipo inicial" in the Bitácora and the gold journal, Undo from both with what came back and
  what is short, and a notice on the party view.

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
- `tests/e2e/starting-kit.spec.ts`, `character-sheet.spec.ts`, `characters.spec.ts`, `level-up.spec.ts`,
  `gold.spec.ts`, `inventory.spec.ts`, `pack-classes.spec.ts`, `pack-origins.spec.ts` at 390 and 820, with
  axe and the 44 px audit; the focus tests repeated five times.
- PGlite: `starting-kits.test.ts` 30 of 30; every file under `tests/database` passes.

### Design critique

Two independent assessments, a design review from the captures and a technical audit of the code, before
the UI review. The automated detector ran in its text-only mode and reported nothing, with its own note
that page-level rules did not run; it is not counted as evidence. Usability heuristics scored 28 of 40.
Fixed from it: the count of what is missing was said twice; the ready line sat below the first screen;
step 4 cut the spellbook's remainder; options are titled by what they hold; the spell picker no longer
underlines every name.

### UI review

Independent review, first verdict changes required: at 390 nothing on the first screen said what was
missing or that the kit had not arrived, and focus was lost after choosing a spell from the list. A second
review found focus still lost after closing the library, decided by a timer while the dialog was closing;
it now waits for the dialog to finish. Third review: PASS on source digest
`c7f6785997094a30b43abc9c8fb04ddca217fe043a4828f66c9f948065cd090d`, checked in a browser at 390 and 820 with
normal and reduced motion. Left open, not blocking: with the close button focus passes through the page for
under a tenth of a second before landing; a Ranger who swaps the class equipment for gold receives the
background's spear unequipped and the list asks to equip a weapon; the footer says "Anterior", the
character wizard's shared word, where the options page said "Atrás".

### Not verified

- The hosted pack does not carry the kits yet: the SRD needs a new version with the class and
  background entries of this delivery, and the campaigns' pins moved. Until then the claim answers that
  there is no starting kit outside the tests.
- An open question for the owner: starting equipment leaves low-Strength characters encumbered (a quick
  Ranger drops from 30 to 20 feet) because carried weight always applies; the line reads "está listo · va
  cargado" meanwhile.
- A claim against the hosted database with real sessions, and parallel claims.
