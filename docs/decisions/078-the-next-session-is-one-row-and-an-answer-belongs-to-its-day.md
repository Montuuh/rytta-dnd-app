# ADR 078: The next session is one row, and an answer belongs to its day

Date: 2026-12-22. Status: accepted for `RYT-263`; the migrations are not applied to the hosted project yet.

## Context

Rytta did not know when the table plays next, or who comes. The owner chose on 2026-12-22 (F1–F10, in
`docs/evidence/RYT-263/design.md`) that the DM writes each date, that moving it to another day erases the
answers, that the whole table sees who comes, and that the night starts and ends with it.

Two things can go wrong without anybody noticing: an answer given for Thursday counted for Saturday, and
an hour that reads differently for two people. A third one is private: the place is often a home address.

## Decision

1. **One row per campaign, no history.** `private.next_sessions` holds the date. The row stays after its
   day, so the next form starts from the same hour and place, and goes after 90 days. There is no state
   column: a date is set while it has not started and `private.next_session_over` says it is not over.
2. **The key keeps an answer to its day.** `day_revision` rises only when the calendar day changes. An
   answer's foreign key includes it, so the day cannot move while an answer points at it and a late
   answer has nothing to point at. The rule holds against a fault in a function, and against owner SQL.
3. **An hour of the place, stored as an instant and a zone.** The DM types a day and an hour in one zone;
   everyone reads that day and hour. The server converts, compares days and says when a date is over;
   the client never turns a local hour into an instant. The zone must be in `pg_timezone_names`, because
   PostgreSQL alone takes any `FOO+3`.
4. **What is a move.** Another day before the hour is a move: the answers go. Another day once the hour
   has passed, or during the game, is another session with its own id. The same day is a correction,
   also during the game: the answers stay.
5. **The game carries the date.** A trigger on `chronicle_sessions` starts the date when a DM opens a
   session on its day, or when anybody's first live note opens one once the hour has come. A note that a
   Player writes in the morning closes nothing for the table. Closing the session ends the date once its
   hour has passed. Before the hour nobody has played: the date goes back to not started, and the answers
   count again. A date nobody opens is over at midnight, or four hours after its hour
   if that is later; one that started and was never closed, after 24 hours.
   The end of a game is one function, `private.game_finished`: it ends the date and brings back every
   absent character that has a Player (owner, 2026-12-23), marked in the "Ahora" card or by hand. The
   close of the session calls it, and so does `finish_game` when the DM finishes without closing one
   ("Terminar sin capítulo"). A session closed before the hour of today's date finishes nothing.
6. **The start is not announced.** No signal, no `started` and no moment for a Player: the end they read
   is the one before the start, and `revision` and `updated_at` do not move. `answers_open` does tell
   them that the game began, as soon as they look; this is accepted.
7. **The address has one home, and the DM can erase it.** No audit event, no news, no realtime table, no
   author. Request rows keep a digest of the place, the notes and the answer. Removing a date works also
   when it is over. The PRE refresh creates both tables empty, and `campaign_requests` with them.
8. **No realtime.** A date changes about once a week. The two screens that show it read it again every 30
   seconds while they are in sight.
9. **Read by a member's AI and by the Oracle, written only in Rytta.** The campaign overview gives day,
   hour, zone and which characters come. The place, the notes and usernames never leave for an AI
   provider. An OAuth token cannot call the three writes.
10. **One definition of who and of the name.** `private.next_session_expected` and
    `private.next_session_name` serve the card and the notices of the phone (RYT-264). A username is
    sent only for whoever has no character.
11. **Twenty answers a minute** per Player and campaign (`private.quota_limits`).

## Alternatives rejected

- **Clearing the answers in the function alone.** One forgotten path, or an answer that was waiting for
  the move, and a "Voy" for Thursday counts for Saturday.
- **A history of dates.** It would keep addresses for years and nothing reads it: the chronicle already
  tells what was played.
- **A new session row for each move.** The calendar entry of the phone would have another identity and
  the table would not see "Cambia de día".
- **Rewriting the functions that open and close a session.** Three functions to keep in step instead of
  one trigger.
- **A kind of news.** The card is the first thing on the Player's first screen and stays until answered.

## Consequences

- The place reaches the calendar that each person chooses. The day, the hour and the characters' names
  reach the AI provider when a member asks the Oracle, where Rytta has given the campaign access to it,
  or an app they connected, where the DM has switched AI apps on.
- A session opened before, by a Player's note that morning or days ago and never closed, leaves that
  night's date without a start, also when the DM presses "Empezar": the answers stay open until it closes
  or midnight.
- The same answer sent twice under two ids keeps both request rows. Dropping the second would let its
  late retry undo a change of mind.
- If a later server stops knowing a stored zone, games open and close as always, but the date cannot be
  read or replaced until the row is corrected or deleted by hand.
- `pg_timezone_names` reads the zone files and can be slow. Only a DM's save in a zone other than the
  stored one pays for it, before the campaign row is locked; it is to be measured in PRE.
- PRE forgets its own request ids at each refresh, so a request made before one is not a repeat after it.
- Someone who will miss several games comes back after each one and is left absent again, in one touch when
  they answer "No voy".
- A session left open by "Terminar sin capítulo" and closed days later counts as another game: whoever was
  marked absent in between comes back. Telling the two apart would need a record of each finish, and the
  card offers the absence again when the game starts.
- A game that runs past midnight, with the next date already set for that same day, ends as if its hour had not
  come: whoever was absent stays absent until the DM or the next game brings them back.
- RYT-264 observes the two tables with its own triggers. Its accounts migration has to come after
  `20270226130000`, which patches the same functions.
