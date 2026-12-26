# RYT-262 validation

The eleven decisions of the [design record](./design.md), with RYT-251 (B11) and RYT-252 (B5) closed
against their own criteria. Commits `b8b52680`, `55e0fcb8`, `adbad0e0`, `b44e2306`,
`0de2f737` and `6bd31b3b`; `8dd897cb` corrects three browser specs. Decisions kept as
[ADR 076](../../decisions/076-distances-are-stored-in-feet-and-read-in-the-readers-unit.md) and
[ADR 077](../../decisions/077-the-page-has-its-shape-before-the-application-runs.md).

## What was built

| Decision | Finding | What happens now |
| --- | --- | --- |
| B1 | F-036, F-025 | The DM reads one line per character and unfolds its counters in place. A level that waits, concentration, conditions and exhaustion are marks of the line. The party level is one quiet line. |
| B2 | F-028 | "Nota" stops floating: beside the turn in combat, in the header everywhere else, once per screen. |
| B3 | F-016 | Distances in metres, feet or squares, by device. Stored in feet. A typed distance that is not a whole number of feet is refused, with the nearest squares, and the field gets back the value it had. |
| B4 | F-040 | One line at the bottom while a sheet is edited, also over the phone's keyboard. On a phone, editing starts at the fields. |
| B5 | RYT-252 | The starting pack keeps its weight. The inventory says what weighs the most, and when it weighs more than all the rest together. |
| B6 | F-001 | The page has its shape before the application runs. The compass alone is for the first visit. A signed-out visitor never sees the campaign list's shape. |
| B7 | F-021 | The sign-in page on phones: painting on top, Google first, email, and the example table as a link. |
| B8 | F-019 | "+" beside the bestiary's search, with "Nueva criatura" and "Importar". |
| B9 | F-017 | "Ver como jugador" in the profile menu and in the search. A thin line says who and goes back. |
| B10 | F-024 | "Terminar la partida de hoy" everywhere. The empty journal shows an example, marked as one. |
| B11 | RYT-251 | The campaign's cover from its settings, applied at once, with Deshacer. |

## Differences from the design

- **B1.** At tablet width a level that waits is written "Nivel 6" under its arrow, and whole for screen
  readers.
- **B2.** In the Player's fight, "Nota" is in the header and not beside "Terminar mi turno": that action
  exists only on the own turn, and a button beside it would change place every turn. Character creation
  has no "Nota". Notes that wait to be sent show as a number on the button.
- **B3.** The map fields of a scene go to the nearest whole square instead of refusing the value.
- **B4.** The menu does not include "Cambiar el retrato"; the portrait keeps its camera button.
- **B9.** From 768 px the way back follows the text of the line instead of sitting at its far end.
- **B10.** In the command centre "Añadir nota" stays the filled action.
- **B11.** Out of the sheet, what changed is said in the usual notice, at the top on wide screens.

## Database

One migration, `20270225120000_campaign_cover.sql`: `set_campaign_cover`, and the kind `cover` in the
campaign's events.

- `tests/database/campaign-cover.test.ts`, 14 tests over both schemas: anonymous, outsider, player, a
  former DM, the DM of another campaign, a super admin, undo back to the derived painting, a repeated
  request and a mismatched one.
- Security review: passed. Two low findings, fixed before applying.
- Applied to the hosted project on 22 December 2026, both schemas at once. The recorded statement was
  read back: 6596 bytes, md5 `2faa455adb9a0d4b9c71aee9d32be776`, the same as the file.

## Checks

- `npm run check` green on 22 December 2026 on `6bd31b3b`: 319 test files, 3343 tests, build
  included.
- Full browser suite on the standard configuration, three times on 22 December 2026:
  - on `55e0fcb8`, with other work on the same machine: 3176 passed, 477 skipped, 59 failed. Most were
    specs that still described the screens from before; the design critique's corrections came from the
    same round.
  - on `adbad0e0`, also with other work: 3215 passed, 481 skipped, 29 failed. Repeated with three
    workers, 27 passed. The other two were one assertion on the text of the level mark, corrected.
  - on `6bd31b3b`, the final source: 3249 passed, 483 skipped, 3 failed. All three were specs older than
    this ticket and are corrected in `8dd897cb`: one pressed a map that was still moving, one gave focus
    to a button that was being replaced, one counted an empty region as another. After that, 480 of 480
    repeats under load pass.
- Failures seen at two or more sizes were repeated under load instead of being put down to the machine:
  - the search spec pressed Enter before any result was drawn, when Enter has nothing to choose;
  - the keyboard order of the command centre was walked before every block had arrived;
  - the offline spec reloaded without signal before the worker had stored the English texts.
  The three now wait for what they use. The remaining suspects passed all their repeats.

## Design critique and code review

- Critique of the captures: no blockers, 12 points, all fixed. Among them: "¡Te toca!" was cut beside
  "Nota", the map had a second control called "Nota" (its own notes are now "Apunte"), and exhaustion
  had two names ("Cansancio" everywhere).
- Code review: 5 findings, all fixed. Among them: undoing a cover could take back the one another DM had
  chosen since, and the text held on a page stopped being held when the Player view was given up.

## UI review

Four rounds on 22 December 2026, rendered at 360, 390, 820 and 1280, in Chromium, both themes, both
languages and at 150% text.

- Round 1, changes required: a refused distance could leave its first digit as the value, and the DM's
  closed line did not say the exhaustion. Six more points, all answered.
- Round 2, changes required: in the forge the reason of a refused distance was hidden under the bar and
  "Siguiente" left the step without a word. Five minor points, all fixed.
- Round 3, passed, with three details: the reason touched the bar, a press on "+" could be lost with a
  mouse, and the title of the full wizard was cut at 150% text, older than this ticket. All fixed.
- Round 4, passed on source digest `6a5f438909d08ae4a9e01c9faa591b6712ca041f6c7980d846bbbf0a80f6a067`, also in
  WebKit with emulated touch: the press on "+" and the wizard's title hold; the reason in the forge still
  loses 1 or 2 px of its last line by touch, see below.

## Left open

- In the forge, by touch, the last line of a refused number's reason loses 1 or 2 px of its lowest letters: it
  can be read. The line grows 4 px after the form has scrolled. It is corrected with the next interface
  delivery (RYT-263).
- For the last rows of the glossary index, a link to the entry may still move the page a little at
  laptop size, because the end of the list is below the fold.
- Pressing Enter in the search before its first result is drawn does nothing.
- On a phone a creature row still leaves out the size and the legendary actions (from RYT-260).
- A request to join that arrives between reading the list and starting to listen (30 to 60 ms) shows with
  the next poll, up to a minute later (`src/features/campaigns/join-api.ts`). Older than this ticket.

## Not verified

- Real sessions on the test schema, and two DMs changing the cover at the same time on the hosted
  database.
- iOS Safari, iPad and Android devices. The phone's keyboard under the edit line was simulated.
- A screen reader.
