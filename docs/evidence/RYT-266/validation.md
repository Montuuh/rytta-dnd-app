# RYT-266 validation

The ten decisions of the [design record](./design.md). Decisions kept as
[ADR 081](../../decisions/081-what-the-dm-shows-is-a-copy-for-chosen-people.md). Commits `30d8721c` (database and ground),
`6cba5d18` (screens, notice and table screen), `6f3f708d`, `8c9071d3` and `20f39567` (corrections of the reviews).

## What was built

| Decision | What happens now                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------------------ |
| M1       | "Mostrar". What Crónicas called "Mostrar a la mesa" is "Revelar".                                            |
| M2       | It opens full screen and one touch closes it. Whoever is doing something gets a line at the top.             |
| M3       | From the Album, an item, a creature, a portrait and a story card; from Inicio, also written or with a photo. |
| M4       | Carta, Nota and Cartel, with a legible letter and a handwritten signature.                                   |
| M5       | When it is only for some, nothing tells the others. The DM's list says to whom.                              |
| M6       | "Mostrado" in Crónicas, each Player their own, unless the DM switches it off before sending.                 |
| M7       | A strip with who has opened it, and "Dejar de mostrar".                                                      |
| M8       | A notice on a locked phone that gives nothing away, with its own switch.                                     |
| M9       | What is for everybody comes out on the table screen. What is only for some never does.                       |
| M10      | The story cards of Mesa are shown this way, and the ones written before are kept.                            |

## Differences from the design

- **M5.** When it is for two or three, each reads who else sees it. The owner decided it on 23 December.
- **M8.** The switch comes on together with the first notice a Player turns on. The owner decided it on 23 December.
- **M7.** In a fight the strip always says "Mostrando algo", for everybody or for some, because the table looks at that
  screen. What it is, to whom and who has opened it are behind "Ver".
- **M2.** What a Player closes stays closed until the DM shows it again.
- In the DM's Player view, a Player who was shown nothing may appear with the Álbum tab. Only the DM sees that.

## Database

Five migrations: `20270303120000_table_shows.sql`, `20270303130000_table_shows_files.sql`,
`20270303140000_table_shows_notices.sql`, `20270303150000_table_shows_account_data.sql` and
`20270303160000_table_shows_shelf.sql`.

- `tests/database/table-shows*.test.ts`, 85 tests: anonymous, outsider, a Player who was not chosen, a member who left, a
  DM of another campaign, the file under an address without a name, what the notice says, export and deletion.
- Security review: passed on the second round, together with the media Worker. Three medium findings were fixed before
  applying. It also read the application, and two things were fixed there: the picture of a story card kept the
  place written in the photo, and the description of an Album picture travelled after the DM changed its title.
- Applied to the hosted project on 24 December 2026, both schemas at once, and read back: 44968, 9613, 11517, 6377 and 4001
  bytes, md5 `b9936438…`, `3f10e805…`, `5626b233…`, `7fb4937f…` and `206864d2…`. A note for one Player was run in the test schema with
  simulated users and rolled back: the one chosen reads it without the DM's own name for it, the other gets nothing
  and is refused, the table screen has nothing, and it goes when the DM stops.
- The media Worker was released on 26 December 2026, see the [release of 26 December 2026](../releases/2026-12-26.md).

## Reviews

- Code review: 10 findings, one of them high: a Player taken out by the DM and then marked absent made the show one for
  everybody, so a private note came out on the table screen. All fixed.
- Design critique: 17 points, all applied. The faces of the strip stay on phones up to four people, as in the mockup
  that the owner chose; the critique asked to remove them.

## UI review

Three rounds on 24 December 2026 on the built application, at 360, 390, 820 and 1280 and with the phone lying down, in
Chromium, by touch and keyboard, both themes and languages, at 150% text, on a slow connection, offline and with answers
that never came. No Player who was not chosen, nor the table screen, had anything of a private show, in the page or in the
answers of the server.

- Round 1, changes required: a poster titled "Recompensa" broke inside the word. It also found that in a fight the strip
  gave away that something was only for some. Corrected with seven low points.
- Round 2, passed. It found that undoing something for everybody ended a note shown apart. Corrected.
- Round 3, passed on source digest `bb419df6d734583d3f5479b0dcfbe2fcda8a8e3b41025289a997f7a49ec9bad0`, commit `20f39567`.

## Checks

- `npm run check` green on 24 December 2026 on `8c9071d3`: 4899 tests, build included.
- Full browser suite on the standard configuration, the same day and commit: 3943 passed, 592 skipped, 12 failed, in 35
  minutes. Ten of the twelve were tests of other screens that did not know the new module: the spoken line of the dice,
  the actions of the search and a press too quick on the map. One was the machine, out of network buffers.
- The last one (joining a table) is a real thing, older than this ticket: a live signal that arrives during the first reading of a
  screen is lost, and the screen learns of the change at its next reading, up to a minute later. Reproduced on a
  slowed processor. It needs a correction of its own for every module with live changes.
- After correcting them, the seven files whole at 390, 820 and 1280, on `20f39567`: 500 passed, 33 skipped. The full
  suite was not run again on that commit, whose difference is the undo of RYT-266 and one entry of the search.

## Left open

- "Mostrar" in the search is found by its words and is not in the list before typing: with a seventh action the last one fell
  behind the keyboard of a phone, against what the owner chose in RYT-257.
- "Mostrar a…" does not hear a press in its first 0.4 seconds: it may be the second tap of the one that opened it.
- At 150% text, "Ampliar" does not enlarge a note with a word of 13 letters or more.
- A letter near 4000 characters fades at the foot of a table screen 720 px high. The phones have it whole.
- After an undo, the former copy stays in "Mostrado" when somebody kept it who does not get the new one.

## Not verified

- The copy of a picture by the released media Worker: it was only tried against a stand-in.
- A notice on a locked phone, with real sessions.
- A real camera and its files, iPhone, Android, Safari, Firefox and a screen reader.
- Real sessions on the test schema, and how long a show takes to arrive.
