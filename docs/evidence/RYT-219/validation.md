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

## Import tools (content-private)

- `extract.mjs` reads the record into `record.json`; `build.mjs` turns it into `plan.json`.
- `ids.mjs`: every element gets a UUID v5 of `<importId>/<campaign>/<key>`; the database's
  `extensions.uuid_generate_v5` gives the same ids.
- `import.mjs` runs in the app page with the signed-in DM's own session and writes only through
  the interface's RPCs (validation, history, versions and signals apply). It checks every chapter
  body against the book schema before writing, skips ids that exist and creates the thread kinds
  before the map is first read, so the suggested kinds are not seeded.
- `remove.mjs <campaign> <pre|public>` prints one transaction that derives the same ids in the
  database and deletes exactly what the import created, with its history. It refuses when rows
  added later point at imported people.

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
| 8 Group by place or faction | People | 3 factions and 5 places filled; the cast groups by both |
| 9 Dates | Episodes | 6 = 2026-09-26, 7 = 2026-10-24, 9 = 2026-11-28; the rest empty |
| 10 Parts at any chapter | Parts | The second part starts at chapter 4 |
| 11 Companions and helpers | Threads by kind | 24 companions; Gobta's oath (pact), Evran pays (service), Conga is a partner (alliance) |
| 12 People with no thread | Prepucio, Bren, John, the healer, the crows | 0 threads each |
| 13 Lilia's prophecies | Plot threads | Both imported, open |
| 14 No gold or objects | Importer | Writes only Crónicas and quests; no Treasury call |

## Pending

- The owner reviews the import in PRE ("Mesa de pruebas") and approves it.
- Production: target campaign, who runs it as its DM (the import and the quests need the DM's
  session) and whether quests are imported there are decided with the owner first.
