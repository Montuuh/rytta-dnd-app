# RYT-266 validation

The ten decisions of the [design record](./design.md). Decisions kept as
[ADR 081](../../decisions/081-what-the-dm-shows-is-a-copy-for-chosen-people.md). Commits `30d8721c` (database and ground) and
`6cba5d18` (screens, notice and table screen).

## What was built

| Decision | What happens now |
| --- | --- |
| M1 | "Mostrar". What Crónicas called "Mostrar a la mesa" is "Revelar". |
| M2 | It opens full screen and one touch closes it. Whoever is doing something gets a line at the top. |
| M3 | From the Album, an item, a creature, a portrait and a story card; from Inicio, also written or with a photo. |
| M4 | Carta, Nota and Cartel, with a legible letter and a handwritten signature. |
| M5 | When it is only for some, nothing tells the others. The DM's list says to whom. |
| M6 | "Mostrado" in Crónicas, each Player their own, unless the DM switches it off before sending. |
| M7 | A strip with who has opened it, and "Dejar de mostrar". |
| M8 | A notice on a locked phone that gives nothing away, with its own switch. |
| M9 | What is for everybody comes out on the table screen. What is only for some never does. |
| M10 | The story cards of Mesa are shown this way, and the ones written before are kept. |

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
- The media Worker is not released. Until it is, a picture cannot be shown in production; the texts can.

## Reviews

- Code review: 10 findings, one of them high: a Player taken out by the DM and then marked absent made the show one for
  everybody, so a private note came out on the table screen.
- Design critique: 17 points.
