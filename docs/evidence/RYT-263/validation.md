# RYT-263 validation

The ten decisions of the [design record](./design.md). Decisions kept as
[ADR 078](../../decisions/078-the-next-session-is-one-row-and-an-answer-belongs-to-its-day.md), with an addendum to
[ADR 073](../../decisions/073-the-dm-landing-shows-what-is-going-on-now.md). Commits `78acc429` (database), `56bc30aa`
(screens), `a08bf7c2` and `69cdb023` (corrections of the reviews).

## What was built

| Decision | What happens now |
| --- | --- |
| F1 | The DM chooses a day in a month, the hour, the place and a note. One next session per campaign. |
| F2 | Moving it to another day clears the answers in the same operation, and the form says so before. The Player sees both days. |
| F3 | "Voy" or "No voy", one line afterwards, and an optional note. It can change until the DM starts. |
| F4 | Everybody sees who comes, with face and name. |
| F5 | A card at the top of Grupo, with "La última vez" at its foot. |
| F6 | The date is "Ahora" between games. On the day it offers "Empezar". |
| F7 | The last step of closing a session offers the same weekday a week later, another day, or no date. |
| F8 | No minimum: nothing is counted. |
| F9 | When the game starts, one touch leaves absent the character of who said no, and another undoes it. |
| F10 | The device's calendar or Google Calendar, for who comes. |

## Differences from the design

- **F1.** The hour is required and comes filled, with the last one or 19:00. The options page called it optional.
- **F6.** "Empezar sesión" stays on the days before, outlined, and a pencil changes the date. The mockup had neither.
- **F7.** Without a usual day nothing is chosen beforehand. Nothing is sent that the DM did not touch, and it is sent
  after the close, so a failure there never undoes the close.
- **F2.** Another hour or place on the same day keeps the answers.
- **F9.** Whoever is left absent comes back by hand, as today: Deshacer, or the "⋯" menu in Grupo. The owner has
  been asked whether they should come back when that game ends.
- **F10.** The entry lasts four hours. The place is written in it, so it reaches the calendar each person chooses.
- Only Players answer. The DM does not appear among who comes.
- "Añadir una nota" shares the line of the answer, so that the answered card is no taller than the question.

## Database

Two migrations, `20270226120000_next_session.sql` and `20270226130000_next_session_account_data.sql`.

- `tests/database/next-session*.test.ts`, 113 tests over both schemas: anonymous, outsider, Player, a member who left, a
  DM of another campaign, a super admin, two DMs at once, an answer for a former day, time zones and the change
  of hour, deletion, export and retention.
- An answer points at the day it was given for. The database refuses one for another day, also when written by hand.
- Security review: two rounds, passed. Three medium findings fixed before applying: a Player's note could close the
  answers of the table, the requests were copied to the test schema, and the place reached AI providers.
- Applied to the hosted project on 22 December 2026, both schemas at once, and read back: 30381 bytes, md5
  `cd4d0d1034f6e4dbc4335425ebd2ae1a`, and 5940 bytes, md5 `e8c17f1c37c1d367fb1f2869c1606680`. The flow of date, answer and move
  was run in the test schema with simulated users and rolled back.
- The overview that the Oracle and connected applications read gains the day, the hour and which characters come. It
  waits for the functions `ai`, `ai-pre`, `mcp` and `mcp-pre` to be deployed with the web.

## Checks

- `npm run check` green on 23 December 2026 on `67db035b`: 342 test files, 4062 tests, build included.
- Full browser suite on the standard configuration, 23 December 2026 on the same commit: 3447 passed, 536 skipped, 5
  failed. The five are specs of other deliveries and ran out of their 30 seconds. Repeated together, six times each
  and with ten at once, all 60 runs pass.
- Two of the five are one real thing, older than this ticket: the question about the username opens two and a half
  seconds after the page and can land over a dialog in use. To be corrected apart.

## Reviews

- Code review: three findings in this part, all fixed. When the DM moved the date, the keyboard went to "Voy" without a
  sign, and the next press of the space bar answered; undoing an absence could be ignored; a repeated answer could
  keep the one given on another device.
- Design critique, shared with RYT-264: 15 points, 13 applied. Two were left: "Terminar la partida de hoy" still shows, outlined,
  after a finished game (decided in RYT-258), and at
  150% text the date plate keeps a row of its own on phones.

## UI review

Shared with RYT-264. Two rounds on 23 December 2026 on the built application, at 360, 390, 820 and 1280, in Chromium, by
touch and keyboard, both themes and languages, at 150% text, on a slow connection and offline.

- Round 1, changes required: a second tap on "Cambiar" answered "No voy" and erased the note. It also found the
  next date far below the fixed row in the last step of the close, and changes that were not announced.
- Round 2, passed on source digest `77e21d10fb7349183dc9dca18c64b70e914b9f05984e35c3d3d930f54fbbb964`: 128 double taps
  sent nothing and lost no note.

## Left open

- In the last step of the close the next date starts just under the screen at 360, 390 and 1280. A DM who saves
  without scrolling does not see it; "Ahora" offers it afterwards.
- A second quick tap on "Voy", "No voy" or "Guardar" can open the calendar sheet or Crónicas, because the card folds.
  The answer sent is always the right one, once. A second tap on "Empezar" can open a dialog; nothing is saved.
- The first time a device draws the card, the page moves down once.
- If a Player's shared note opens the live session before the hour, "Empezar" finds it open and the date does not start:
  the answers stay open that night. Accepted in ADR 078.
- An answer shows as given while it is being sent. On a connection that hangs, closing the application then loses it.

## Not verified

- Real sessions on the test schema, and two people saving at the same time on the hosted database.
- On an iPhone: whether the share sheet offers the calendar, and whether a second file replaces the first. The hour's
  own wheel.
- The filled form of Google Calendar behind its sign-in.
- A screen reader.
