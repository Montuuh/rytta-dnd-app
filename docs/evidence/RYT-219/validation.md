# RYT-219 Import of the Eryndor record: validation

One-time import of the owner's record into Crónicas. The record and every tool that reads it stay
in the git-ignored `content-private/eryndor/` folder: the repository holds no campaign text.

## Person description (new field)

The record describes every person, so the owner chose a new field (4 December 2026, "Campo
nuevo"): a Description on the person card, under the current status.

- Migration `supabase/migrations/20270121120000_chronicle_person_description.sql`:
  `chronicle_people.description` (text, at most 600 characters, default empty). The person
  snapshot carries it through history and restore. `save_chronicle_person` reads
  `payload.description`; a missing key keeps the current text, so older clients and snapshots
  still work. Same DDL in `pre`/`pre_private` through `pre_admin.remap`.
- `tests/database/chronicles.test.ts`, new test "keeps a description of up to 600 characters,
  through history and restore": create, keep on a missing key, clear, restore, 601 characters
  and non-string values refused, a DM-only person's description hidden from the Player, a
  Player's save on that person refused, outsider, other-campaign DM and anon refused. 13/13 pass.
- Interface: the description is edited in place (`InlineField` gains a multiline mode: Ctrl or
  Cmd+Enter saves, Escape restores). `tests/e2e/chronicles-cast.spec.ts` writes a two-line
  description and checks the saved value; the cast, map and blocks specs pass (58 passed).
- Hosted (project `ekscdsmniukuxqjixapu`, 4 December 2026): ASCII only, no backslashes. A dry
  run in a rolled-back block added the column in `pre` and `public`. Applied as
  `chronicle_person_description`; the stored statements match the file (md5
  `124fc9cc5abd36faa667e7bc1dc4e596`, 8145 bytes). Column and constraint present in `public`
  and `pre`, both snapshots carry `description`, grants unchanged
  (`authenticated` executes `save_chronicle_person`; snapshots closed). Security advisors show
  the same four categories as before.
- `npm run check`: passed (212 files, 1951 tests, build).
- UI review of the description field: PASS on 4 December 2026, after one round of fixes (a placeholder in the open field; the caret at the end of the text).
- UI review of the index drawer width: PASS on 4 December 2026 (360 px beside the notes; phones unchanged).

## Import tools (content-private)

- `extract.mjs` reads the record into `record.json`; `build.mjs` turns it into `plan.json`.
- `ids.mjs`: every element gets a UUID v5 of `<importId>/<campaign>/<key>`; the database's
  `extensions.uuid_generate_v5` gives the same ids.
- `import.mjs` runs in the app page with the signed-in DM's own session and writes only through
  the interface's RPCs (validation, history, versions and signals apply). It checks every chapter
  body against the book schema before writing, skips ids that exist and creates the thread kinds
  before the map is first read, so the suggested kinds are not seeded.
- `remove.mjs <campaign> <pre|public>` prints one transaction that derives the same ids in the
  database and deletes exactly what the import created, with its history (map zones included;
  positions go with their people). It refuses when rows added later point at imported people.
- `verify.mjs` reads the campaign back through the app's RPCs and compares every field with the
  plan: episodes, people, facts, kinds, threads, plot threads with their spots, zones, positions,
  parts, chapter order, titles, summaries and bodies, and quests.
- The import lays out the map itself: a zone per group of the record (six, in two rows), everyone
  placed inside their zone, and each plot thread in the free cell nearest the middle of its
  people, outside the zones. Cells leave room for the map's enlarged words when zoomed out, so
  nothing overlaps from about half zoom. Quests are written last first, so the record's first
  mission heads the list.

## PRE run (4 December 2026)

Target: PRE campaign "Mesa de pruebas" (`af1c8235-8021-4f9a-8091-f1108aff944f`), as its DM test
account on the local dev server.

- Baseline: no Crónicas rows; one quest (md5 of its rows `e2059e0c93e9ba05b05b887aad4c4bb4`).
- Dry run: 9 episodes, 51 people, 74 facts, 9 thread kinds, 96 threads, 49 plot threads,
  9 chapters, 2 parts, 4 quests; every chapter body passes the book schema; no errors.
- Import: the same counts created in 27 s, no errors. 288 history entries, 9 chapter versions.
- Second run: every element reported as existing, nothing written (kinds stay at revision 1, no
  new history). The first second run counted the kinds as created because they were not read
  first; the importer now reads the map first when the imported people already exist.
- Removal by import id: the first attempt stopped with an ambiguous name (the variable `quests`
  against the table) and changed nothing; the variables were renamed. The second removed
  everything: all Crónicas tables of the campaign back to 0 rows, history and chapter versions
  included, and the earlier quest unchanged (same md5). The map and book state rows created by
  the first map read stay.
- Re-import: the same counts created, no errors.

## Owner's review in PRE, first pass (4 December 2026)

The owner asked for a thorough review of story and interface before approving. Found and fixed:

- Story: three chapter summaries ran past 600 characters and lost their ending; three more
  repeated the chapter's opening paragraphs, so the page showed the same text twice. All six are
  now written for the book. One helper thread duplicated a record thread of the same kind and is
  gone; the two members lost at sea now keep their helpers until they leave. One person first
  appears later than the plan said, and their status and thread now start there. Factions and
  places are read from the record: eight factions plus the party, and the record's group as the
  place of everyone but the party (read from the text; the owner confirmed them on 5 December
  2026: "Yes, they work"). Plot threads longer
  than a card were split mid-thought; each card now stands alone, and the tarot readings became
  the two prophecies plus two cards of their own, without repeats.
- Interface: the first map opened as one undivided cluster; it now has zones and a deliberate
  layout (above). The book's index, folded beside the margin notes on a wide screen, opened as a
  drawer of 85% of the window; it keeps 360 px there now (phones unchanged).
- Not changed, reported to the owner: the importing account appears as the chapters' author.
  One plot thread quotes a name that is not in the cast: it is the table's nickname for the DM
  (owner, 5 December 2026), so it stays as the record wrote it.

Re-import in PRE after the fixes: the earlier import removed (all Crónicas tables of the campaign
at 0 rows again, the earlier quest unchanged, same md5); 9 episodes, 51 people, 74 facts, 9 kinds,
101 threads, 45 plot threads, 6 zones, 51 positions, 9 chapters, 2 parts and 4 quests created with
no errors; `verify.mjs` reports 0 differences; a second run writes nothing.

## Story facts (design analysis, section 2)

Checked by SQL on the PRE campaign after the re-import.

| Fact | Check | Result |
| ---- | ----- | ------ |
| 1 Whole table writes | DM-only people, facts, threads and plot threads | 0: everything is shared and editable by the table |
| 2 Leovigildo's Chronicles are not the book | Parts and chapters | Two parts of the campaign's own chapters; the Chronicles appear only as an object in the story (3 mentions) |
| 3 Veyr everywhere | Text of people, facts, threads, plots, chapters, quests | 0 matches of "Veyl"; "los túneles de los Veyr" present |
| 4 Two Johns | People | "El capitán John" and "John" are two people |
| 5 Prepucio | Facts | Dead from episode 3; milestone in episode 6 about the mirror |
| 6 Same person? | Thread Celia → Isolde | "¿La misma persona?", suspected |
| 7 Serrano McQuinn | Person | Played by Serrano, in the party |
| 8 Group by place or faction | People | 9 factions and 5 places filled; the cast groups by both |
| 9 Dates | Episodes | 6 = 2026-09-26, 7 = 2026-10-24, 9 = 2026-11-28; the rest empty |
| 10 Parts at any chapter | Parts | The second part starts at chapter 4 |
| 11 Companions and helpers | Threads by kind | 24 companions; the three helpers tie to every member while they are in the party, without repeating a record thread |
| 12 People with no thread | Prepucio, Bren, John, the healer, the crows | 0 threads each |
| 13 Lilia's prophecies | Plot threads | Both imported, open, each in its place in chapter 9 |
| 14 No gold or objects | Importer | Writes only Crónicas and quests; no Treasury call |

## Production run (5 December 2026)

The owner asked for the production import "igual que esta en pre" (5 December 2026), which
approves the PRE review; quests are imported as in PRE.

- Target: the owner's production campaign (`5d537803-...`), in `public`. The owner is a Player
  there. The super-admin account is an inactive DM member of that campaign, so admin access is
  allowed (it refuses only active members) and acts as the DM for two hours, audited. The import
  ran in that account's signed-in session on rytta.app, through the same RPCs as the interface.
- Runner: `prod-runner.js` (content-private) bundles the same import and verify core as the dev
  tools; the plan is handed to the page as a file, identical to the one imported in PRE.
- Baseline: no Crónicas rows; one quest (md5 of its row `b4ceb0ec691cf22952a2c7ecb4258f22`); no
  open admin access.
- Dry run: 9 episodes, 51 people, 74 facts, 9 thread kinds, 101 threads, 45 plot threads,
  6 zones, 51 positions, 9 chapters, 2 parts, 4 quests to create; no errors.
- Import: the same counts created in 26 s, no errors. 295 history entries, 9 chapter versions.
- `verify`: 0 differences. Second run: every element existing, nothing written; `verify` again
  0 differences.
- SQL after the run: the counts above, 5 quests, the earlier quest unchanged (same md5). Admin
  access ended by hand; none open.
- Not seen in the interface: the production site still runs `main`, which does not include
  Crónicas yet (the route answers "page not found"). The data waits for the next release. Players
  see Crónicas only when the DM turns the module on for them; it is off in that campaign.

## After the release (5 December 2026)

Release #51 (merge `db98d5bf`) put Crónicas on rytta.app. Read in that campaign through admin
access, then ended: the cast groups by place, the book opens on chapter 9 with its summary, and
the map of threads lists the imported threads; no console errors. The browser window was
minimised, so there is no screenshot; the layout itself was reviewed in PRE with identical data
(`verify`: 0 differences).

## Visual review of Crónicas in PRE, data fixes (7 December 2026)

The owner asked for a visual review of the imported campaign in Crónicas, using PRE ("Mesa de
pruebas", same data as production by `verify`). Read as its DM through admin access on the local
dev server at tablet and 390 px. The owner chose to fix the data first ("Datos en PRE").

Fixed in `build.mjs` (content-private), so PRE and a later production run share one plan:

- R0B3R gains the alias "R0B", the name the prose and the plot threads use.
- The two roles the record left as a dash ("Las sirenas", "El tatuador de lunas") are empty; the
  cast list showed "Con vida · —".
- The party has "El grupo" as its place, so the cast groups it under its name, as the map does,
  instead of "Sin lugar" at the foot of the list.
- Elenor and Thomas keep a short status ("En un huevo de cristal"); the sentence that ran past
  the list goes to their description.
- The three arrival milestones read "Se une al grupo": the block already shows the person's name
  ("Lilia ◦ Llega Lilia" before).
- Chapters name people: the first time a chapter writes someone exactly as the cast does, the
  name becomes a mention that opens their card (114 in nine chapters; none before). Other forms
  ("R0B", "el capitán John") and emphasised text stay plain, because a mention shows the cast
  name; "El capitán, John" is the captain and the first "El Leviatán" is its calf, so neither is
  linked.

Applied with a new `update.mjs` (content-private): it compares the campaign with the revised plan
and writes only what differs, through the interface's RPCs with the current revision (history
and a chapter version per change; it takes and releases the chapter pen). Anything the table
changed since the import (compared with the plan imported on 5 December) is reported and left
alone.

- Dry run: 12 people, 5 facts and 9 chapters to update; every chapter body passes the book
  schema; nothing skipped.
- Run: the same counts updated in 8 s, no errors. History 295 to 312 entries, chapter versions
  9 to 18; threads, plot threads and quests unchanged (same md5); no pen left held.
- Second run: nothing to update. `verify`: 0 differences.
- Read back in the interface: the cast lists "El grupo" first; Elenor and Thomas show the short
  status; the two dashes are gone. Chapter 9 shows 19 mentions, none unresolved, and the
  milestones read "Lilia ◦ Se une al grupo". The browser pane was in the background, so this
  check is by page text, without screenshots.

Not changed, for the owner: the prose calls him "R0B" while the cast says "R0B3R", so his
mentions cannot link (renaming the person would link 8 chapters). In chapter 9 nearly every
mention carries the "changed in this chapter" mark, because the record's open plot threads all
start at episode 9. The chapters still name the importing account as author. Production keeps
the 5 December data until the same update runs there in the DM's session.
