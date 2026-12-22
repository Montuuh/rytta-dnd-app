# ADR 075: Crónicas opens on a cover and grows with the table

Date: 2026-12-22. Status: accepted for `RYT-258`. Amends [ADR 065](065-chronicles.md),
[ADR 049](049-session-continuity.md), [ADR 072](072-player-news-written-by-observers.md) and
[ADR 073](073-the-dm-landing-shows-what-is-going-on-now.md) (see their addenda). Applied to the hosted
project (PROD and PRE) on 2026-12-22.

## Context

Crónicas received everyone on an empty cast with "Tras el ep. 1", showed its four places from the first
day and did not say where to start (audit finding F-030). The story of a session lived in two places:
the journal kept one recap per campaign, overwritten at each close, and the Libro kept chapters.

The owner answered an options page on 2026-12-21 (H1–H9, in `docs/evidence/RYT-258/design.md`) and
accepted the recommended option for every point of the technical plan (T1–T7).

## Decision

1. **The module opens on a cover.** The campaign's painting, "La última vez" with the last summary, and
   the episodes on one thread, newest first and by the parts of the book. The four places keep their
   addresses. `coverView` decides every state of the cover.
2. **One home for the summary.** A session's summary is `chronicle_chapters.summary` (600 characters)
   of its episode's chapter. The session close, the summary editor and the Libro write that one field;
   the cover, Grupo, the DM landing and the Player's `/session` page read it. A later close writes
   another episode and leaves this one alone. The last told is the highest episode with a summary; the
   server (`private.chronicle_last_told`) and the client (`lastTold`) pass the same cases.
3. **The summary is written without its chapter.** `write_chronicle_summary` sends title, summary and
   picture, never the body, on the existing pen, revision and versions. Creating a chapter for an
   episode that has one is a `Stale revision`: the writer sees both texts and chooses.
4. **The close fills the chapter someone began.** When the episode has exactly one chapter, without a
   body, not made by another session and with nobody else writing it, the close puts the night's notes
   there. Otherwise it makes a new one. A title or summary never replaces one the DM did not see, and a
   client that does not send a summary never replaces a title.
5. **Places are recorded per campaign.** `private.chronicle_places` notes each place as `existing` (the
   campaign had a chronicle before), `opened` (someone opened it from "+") or `used` (it held something
   Players could see, with the module on for them). It is a record, not a count, so a place stays when
   its last element goes. The shelf adds what the reader can see now: a DM-only first person shows
   Reparto to the DM alone, and changes nothing a Player receives. `chronicleShelf` decides the tabs.
6. **The three first steps count only what Players can see**, for both roles, so the table sees one
   list. They leave when done or once a second episode is told (T5).
7. **`shared_at` belongs to the text, not to the chapter.** With Crónicas off a Player reads "La última
   vez" only from a summary saved for the table: with the module on, or with the DM's explicit share.
   A trigger ends the mark when the title or the summary changes with the module off, whatever writes
   it (the Libro, a restored version, a renamed episode), so a later private text is never read under
   an earlier permission. That answer carries no chapter id and no picture.
8. **No draft state.** The summary is the table's when the DM presses "Guardar y cerrar" (T2). The
   check is the box itself, which starts with the night's shared notes, never DM-only notes nor notes
   that name someone hidden (T7).
9. **The old recap is kept whole.** The journal's recap, up to 2000 characters, is not cut, copied or
   moved. It is "La última vez" until the first summary, then the last knot of the thread. The
   application no longer writes it; only the DM can take it back. A recap an older client saves after a
   summary is the newest text and shows as such.

## Alternatives rejected

- **Copying the old recap into an episode.** The journal keeps no episode for it, so it could land in
  the wrong one, and 2000 characters do not fit in 600.
- **A summary hidden until published.** Chapters have no hidden state; it would need a filter in every
  read of the book, its versions, its notes and the news, and a cover that waits when the DM forgets.
- **Places worked out from the content each time.** A tab would vanish when its last picture is
  purged, and an opened, still empty place could not stay.
- **Places per person.** People sitting together would see different tabs.
- **Marking the whole chapter as shared.** The first version did; the security review showed that a
  later private text was then read by Players.

## Consequences

- Anyone who writes in Crónicas may write the text the whole table, the Oracle and a member's own AI
  read as the last session. It is data, never instructions.
- A summary first written in the Libro has no `shared_at`: if the module is turned off later, Players
  do not read it in Grupo.
- A campaign that held only DM-only elements does not count as existing, since its Players would learn
  that something was there. Its DM still sees those places.
- A place opened by mistake stays for the whole table; there is no way to hide one.
- Two chapters may still tell one episode, when the first has a body. The cover shows both.
- `close_chronicle_session`, `save_session_continuity` and `get_shared_session_recap` keep their
  signatures, so a client already open goes on working.

## What remains to verify

PGlite covers denial, sharing, the shelf, the close and the unchanged existing data; it does not show
real concurrency. Real sessions on the test schema and closing a session with notes on the hosted
project are pending. See `docs/evidence/RYT-258/validation.md`.
