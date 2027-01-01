# RYT-289: a lost file on an iPhone

1 January 2027. Decision: [ADR 087](../../decisions/087-a-screen-asks-for-all-its-files-at-once.md), last consequences.

## Each file of an opening, lost once

The production build with the browser tests' backend and the host's security headers, at 390 px, without the offline worker.
The party is opened as its DM and the first request of one file is refused; then the next file, until all have had their turn.

| The file lost                                         | WebKit before                       | WebKit after            | Chromium before        | Chromium after  |
| ----------------------------------------------------- | ----------------------------------- | ----------------------- | ---------------------- | --------------- |
| 9 libraries and shared files that index.html asks for | empty page, three reloads no help   | opens by itself         | opens by itself        | opens by itself |
| The application's own script                          | empty page until a reload           | opens by itself         | empty until a reload   | opens by itself |
| The 2 styles of index.html                            | opens without them                  | put again, no reload    | opens without them     | put again       |
| The other 127 files of the opening                    | 72 by themselves, 55 with 2 presses | 72 by themselves, 55 with 1 | not repeated       | not repeated    |

## Longer losses

With a server that cuts the connection the first times a file is asked for. Three runs of each; where they differ, the range. A
lost request is asked for once more before anything is said, so the count is of requests, not of moments.

| Cut                                  | WebKit                        | Chromium                      |
| ------------------------------------ | ----------------------------- | ----------------------------- |
| A library, 1 and 6 times             | opens by itself               | opens by itself               |
| A library, 9 times                   | by itself or with 1 press     | opens by itself               |
| A library, 20 times                  | 1 to 4 presses                | 1 to 3 presses                |
| The application's script, 9 times    | by itself or with 1 press     | opens by itself               |
| The styles, 9 times                  | by themselves                 | by themselves                 |
| A file that a part brings, 9 times   | 1 press                       | by itself or with 1 press     |
| Every file of the build, 60 requests | by itself or with 1 press | opens by itself |

## A poor connection that comes back

Every file is refused until the page says so; then each request is refused at random. Eight openings of each, counting presses until
the party is there.

| Requests refused | WebKit                          | Chromium                 |
| ---------------- | ------------------------------- | ------------------------ |
| 1 in 100         | 1 press in 8                    | 1 press in 8             |
| 3 in 100 | 1 in 3, 2 in 5 | 1 press in 8 |
| 5 in 100 | 1 in 5, 2 in 2, 3 in one | 1 in 7, 2 in one |

In a first version the button waited for all the files of the screen, some 136, and with 3 in 100 it was still shut after 15 presses.
The independent review found it. Now only the twelve of the page decide, and what has come is not asked for again.

A press that finds no connection says "Cargando…" for a moment and leaves the button where it was, with the focus. When nobody
answers, it does so after ten seconds. The files of the screen are read after the page's own and for two seconds at most: on a
line of 0.4 Mbit/s the page starts again at 3.7 seconds, not at ten.

A page whose files can be read but which does not start stops after three attempts and offers Retry: a test proves it.

## Tests

- `tests/e2e/offline-shell.spec.ts`, nine cases in Chromium and WebKit: a library, the script and a style lost once, all the
  files lost in Spanish and English (accessibility, 44 px, keyboard, focus), one press with a file of the screen still missing, a press
  that nobody answers, a page that never starts, and one press at most for a file that a part brings. With the code before, all
  but two of the runs at 390 px fail: those two are what Chromium already did.
- `tests/e2e/security-headers.spec.ts`: the page asks again and says so inside the host's policy. This test refused every file to
  look at the page's shape; now it leaves the scripts on their way.
- `src/shared/lib/failed-parts.test.ts`: an error is waited for once.

## Not tested

A real iPhone. WebKit here is the one of the browser tests, on Windows and on the Linux of the checks.

## Found on the way

- **The keyboard after an answer that fails at once** (RYT-263). One round of the checks failed twice in a row on "a failed answer
  comes back", and an earlier round had too. When the refusal comes before the next frame, the focus went to "Cambiar", which was
  about to go, and what should have given it back to "Voy" took that for a decision of the person. With an immediate refusal it was lost in 5
  of 60; with the repair, in none of 60. `tests/e2e/next-session.spec.ts` has a case that provokes the exact order: it fails 16 of 16 times with the
  code before.
- **The same in WebKit by touch** (RYT-263). A pressed button never takes the focus there: the card around it has it, and the
  refusal took that for a decision of the person too. The case above now runs also with the
  card focused; here it ran in WebKit too.
- **The application's own second reading** of a lost file (`failed-parts.ts`) had no time limit: with nobody answering, Retry in a
  sheet stayed busy for ever. It gives up after ten seconds without an answer, as the page does, and never cuts a file that is
  coming. A case in `tests/e2e/offline-shell.spec.ts` and two in `src/shared/lib/failed-parts.test.ts`.
