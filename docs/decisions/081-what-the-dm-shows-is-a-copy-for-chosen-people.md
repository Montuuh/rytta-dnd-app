# ADR 081: What the DM shows is a copy, for the people chosen, one at a time for each

Date: 2026-12-23. Status: accepted for `RYT-266`; the five migrations are applied to the hosted project; the media Worker is not released yet.

## Context

The owner chose on 2026-12-23 (M1–M10, in `docs/evidence/RYT-266/design.md`) that the DM can put a picture or
a text on the Players' phones: for everybody or for whoever they touch, kept or not, with a strip that says who
has opened it.

A Player can read almost none of the files a DM has in front, and the address of a painting is the creature's
name. And a note for one only works if the others cannot tell that there was one.

## Decision

1. **A show is a copy.** `private.table_shows` keeps the kind, the words, the copied file and for whom.
   Changing or deleting the original changes nothing that was shown.
2. **The media Worker copies the file** into the private bucket `shown-pictures`, at an address made of random
   ids. No byte goes through the DM's phone and no name leaves. The database decides who reads it
   (`private.shown_file_access`) with one rule, and no other bucket's rule is widened.
3. **One thing at a time for each person, not for the campaign.** Two notes for two people at once is ordinary
   play. A partial unique index keeps one open row for each person; one for everybody ends all the others.
4. **It ends by itself.** After four hours, computed on reading; when the live session closes; when the DM
   finishes the game without a chapter; when nobody has it any more. A phone that locks does not end it.
5. **Whoever was not chosen cannot tell.** No row, signal, revision or answer of theirs changes, and a refusal
   is the one for something that does not exist. "Only you and Bruna" counts whoever it was shown to, not who
   still has it: if the number moved, Ilse would learn that Bruna was shown something else.
6. **One signal for each person and campaign** (`public.show_signals`), raised by update. A row for each event
   would need a daily delete, whose events Realtime sends without looking at the row policy. The key is random
   for the same reason.
7. **The DM's own name for it stays with the DM.** `label` is in what the DM reads and nowhere else. A Player
   gets the title that the DM saw and could change before sending.
8. **Whoever comes later gets what everybody is seeing.** They have no row until they open it. When they get
   something of their own first, a row that is already over says that the other one is not theirs.
9. **The table screen draws only what is for everybody.** `get_table_show` never returns one for some, not even to
   its DM, so the screen cannot fail at it. Signed in as a Player, it goes on with what is for everybody while that
   Player has a note of their own: a screen gone blank would tell the table.
10. **The notice says who and nothing else.** Not what it is, nor that it is for one. It is written once for each
    show and device, and it is judged again just before it leaves.
11. **An assistant has no part in it.** Every function refuses an OAuth token, so a connected app can neither show
    something nor read a private note.
12. **The story cards of the map stay where they are written.** The new web shows them this way.
    `fire_tabletop_event` keeps its four arguments and gains `with_card`, and a show for everybody clears a card
    that an older web left on the table.

## Alternatives rejected

- **The DM's device copies the file.** Seconds of phone data for each picture, and impossible for the paintings,
  whose server does not let a page read them.
- **Letting Players read the original.** Five rules to widen, each a way to leak; and what they keep would break when
  the original goes.
- **One live thing for the campaign**, as the story cards had. A second note would close the first while
  somebody is reading it.
- **A kind of news.** The owner refused it as the way in, and it would be a second place for the same thing.
- **A job that ends the shows.** Reading the hour is exact and cannot be late.

## Consequences

- After "Dejar de mostrar" the screen closes at once, but a link already signed works until it expires: 300
  seconds. What was on a screen could have been captured anyway.
- A notice that is already on a locked phone stays there until Rytta is opened. No server can take it back
  without sending another, which rings.
- Somebody marked absent, or who comes back, gets the change on their next read and not at once: a signal is raised
  by a show, not by an absence.
- The same bytes give the same ETag as the public painting. Whoever compares them could compare the picture.
- Each show from an original makes a copy; only showing again reuses the file. A campaign has 512 MB and 1000
  shows, and what no show names goes a day after it was copied.
- What was not kept is deleted 30 days after it was over. What is kept stays until the DM removes it, which takes
  it away from everybody.
- PRE receives no show, signal or file from production.
