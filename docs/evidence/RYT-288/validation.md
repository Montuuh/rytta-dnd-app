# RYT-288: Rytta opens sooner on a phone

31 December 2026. Decision: [ADR 087](../../decisions/087-a-screen-asks-for-all-its-files-at-once.md).

## How it was measured

The production build with the browser tests' backend, served over HTTP/2 with brotli as the host does, in Chromium as a
phone of 390 px: 1.6 Mbit/s, 150 ms, processor four times slower, every answer of the backend 250 ms later. The clock stops when
the content of the screen is there and nothing else changes. One opening of each, with an empty cache.

| Screen                  | Before | After |
| ----------------------- | ------ | ----- |
| My campaigns            | 10.1 s | 7.1 s |
| Party (Player)          | 12.0 s | 9.0 s |
| Inventory (Player)      | 12.8 s | 9.7 s |
| Command centre (DM)     | 12.3 s | 9.5 s |

The first paint stays at 1.7 seconds and "Cargando…" at 3.1: the texts are asked for first, and the rest once they are here
and the application runs. Asked for all at once, the content came no sooner and that word came at 6.2. On a very poor
connection (0.4 Mbit/s, 400 ms) the first words come at 11 seconds, as before, with the offer to reload, which used to come at
21; the content comes at 27 instead of 34. The offer counts its eight seconds from the opening and is made once.

| Download                          | Before   | After    |
| --------------------------------- | -------- | -------- |
| The party, first time             | 1,369 kB | 1,143 kB |
| The party, after a release        | 995 kB   | 500 kB   |
| Command centre, first time        | 1,420 kB | 1,233 kB |
| Command centre, after a release   | 1,036 kB | 583 kB   |

"After a release" compares two builds of the same code where one changes a text and three screens, and counts the files
whose name changes. The time of that case was not measured: the browser tests' way of answering for the backend turns the
browser's cache off.

## What looks different

Nothing was meant to. Two comparisons, both of the computed styles of every element in the build before and after:

- 36 routes at 390 and 1280 px, opened one by one and one after another without reloading. It found three differences in a first
  attempt that divided the styles by screen, which is why they stay together. Many of these routes were empty, closed or without
  data in the tests' backend, with no fight and no open dialog, so it proves less than its number says.
- The independent review, on up to 34 screens with real content, opening their sheets, menus and dialogs. It found what the
  first one could not:
  - "Pantalla para jugadores" opened from a fight had no map styles, because its part did not bring them. Repaired.
  - In the cheat sheet, whoever did not reach the difficulty had the blue rim of the party instead of the quiet one. Repaired.
  - In Settings the chosen language or unit lost its upper line. Repaired.

One change stays, for the better: the focus ring of a row in the items store lies inside the row, as in every other list.

Each repair has a browser test that fails with the code before it.

## The database

Of the production database, read only, on 31 December 2026:

| Read of an opening                              | Before                        | After                 |
| ----------------------------------------------- | ----------------------------- | --------------------- |
| The content library (super admin)               | 878 ms of work, every opening | none                  |
| The rule indexes, campaign with the most packs | 15 requests                   | 1 request             |

The fifteen indexes are 112 ms of work with nothing else running. In the use of the day before, each request took 52 ms in
the middle case and 646 in one of ten, while the others of the same opening waited.

- `tests/database/pack-rules.test.ts`: the one answer holds what each request gave, for a Player and the DM; refused to
  anon, outsiders, inactive members and the DM of another campaign; a pack turned off is read and one no longer offered is
  not; the copy for tests reads its own tables.
- `src/features/glossary/data/index-batch.test.ts`: one alone, two campaigns, one missing or at another version, too much
  for one answer, a failure and the next attempt.

## What the first round found

The first round of the browser tests in GitHub (52989828344) failed in five tests. One compared file names whose random part
may hold a dash. Three were faults of this work, all repaired: the demo asked for files of the backend; joining with a code
did not open without signal, because its page had become a file of its own; and after removing the date of a session the
focus did not reach "Ahora" when the DM's home arrived later than 300 ms. The fifth looked for the cheat sheet's styles under
their former file. From the second came the question that no test asked, and now one does: a table that loses the signal
opens a screen it had not opened before.

## A lost request

The browser tests lose one request, or many, of the texts, the list of campaigns, the frame, the session, a screen and its
styles, in Chromium and in WebKit, which is the engine of every iPhone (`tests/e2e/offline-shell.spec.ts`). Each opens by
itself after one and with Retry after many. In WebKit the list of campaigns used to stay shut after a single one, before this
work too. The reviewer also made each of the 123 files of an opening fail, one by one.

## Rounds

- `npm run check` on the owner's computer: 5,820 tests, the build and its weight.
- GitHub, run 53019342369 on `d7730bcc`: twelve groups of browser tests and Safari's, all green. Two tests needed a second
  attempt. Both pass 20 of 20 on the code before and after; one, the focus after revoking in the treasury, fails as often in both
  with the processor slowed down, so it is a fault of its own.
- Independent UI review: four rounds, passed on `d7730bcc`. What it leaves is RYT-289.
- Database: `20270311120000_rule_indexes` in production and in the copy for tests since 31 December 2026, after a security
  review. As a Player and as the DM of the campaign with the most packs the one answer holds the fifteen, equal one by one; an
  outsider and anon are refused. The published application does not ask for it yet.

Not tested: a real iPhone or Android phone, and the opening with the host's own connection.
