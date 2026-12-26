# ADR 065: Crónicas, the campaign's shared book, map of threads and album

Date: 2026-12-03. Status: accepted for `RYT-009` and `RYT-213`–`RYT-219`. Design analysis:
[chronicles-design.md](../chronicles-design.md).

## Context

The table keeps the story of its campaign outside Rytta, in a long record of episodes, characters,
relations, missions and maps. Rytta has a session recap (ADR 049) and a quest journal (ADR 050),
but no place for the story itself, no persistent people beyond combatants, and no album. RYT-009
(album) and the relationship half of RYT-012 were planned separately.

The owner asked for a module that holds the whole story: a book that grows one chapter per
session, a Kumu-like map of characters and their threads, and an album. Above everything else,
changing the book and the map must be very easy, with many ways to create. Two options pages were
answered on 3 December 2026, both with every recommended option. The second one included a working
map editor that was checked in a browser.

## Decision

1. **One module, four places, one cast.** `Crónicas` has Libro (book), Hilos (map of threads),
   Álbum and Reparto (cast). Every place reads the same cast. Missions stay in the quest journal and
   objects stay in the inventory; Crónicas links to them and never copies them. The code lives in
   `src/features/chronicles`, and the editor and the map load only when Crónicas opens.
2. **The whole table writes.** Players and the DM create and edit the book, the map, the album and
   the cast. Every element records who changed it and when. The DM can hide or withdraw anything.
   The book is what the party knows: suspicions and rumours are marked as such.
3. **Private parts are rows, never fragments.** DM notes and DM-only sticky notes are rows in
   private tables, anchored to a paragraph id, a person, a thread or a card. Row-level security
   decides who receives them. The chapter document players receive never contains them.
4. **Time is part of the data.** A thread, a status and a milestone are valid from one episode
   until another. A slider shows the world after any episode. A mention in the book can create a
   person or change a status, a milestone or a thread from that chapter's episode, and the map
   follows.
5. **The map is a set of small elements.** People, threads, thread kinds, sticky notes and zones
   are rows, written one at a time through RPCs with a revision check and a revision log. Positions
   are saved, and only new people are placed automatically. Thread kinds are campaign data: name,
   colour, stroke (solid, dashed, dotted, double), width, arrow and icon. Editing a kind restyles
   its threads; deleting a kind in use asks where its threads go. Undo sends the inverse change;
   restore picks any earlier revision.
6. **Editing is direct.** On tablet, the `+` handle on a selected person drags a new thread; double
   tap writes on a name or a motive in place; everything else is in a side panel. On the phone, a
   long press opens a radial menu and a bottom sheet holds the same fields. "Connect with…" with
   search works everywhere and by keyboard. Zoom is semantic (dot, portrait and name, then role and
   status), with fit to screen, a minimap, search and centre, focus on one person and a list view.
   The map is built on React Flow (`@xyflow/react`). First placement and Rearrange use an orbit
   layout (see "Map arrangements" below).
7. **The book is one page of paper.** Chapters are ProseMirror JSON documents edited with Tiptap
   through `@mantine/tiptap`, validated on the server against the allowed node types and rendered
   by components; there is no raw HTML. `/` inserts blocks, a bubble formats the selection, `@`
   mentions by id. The blocks are: text, heading, quote, list, ⁂ separator, mention, milestone,
   dialogue with portrait, letter or document, prophecy or tarot card (open until fulfilled), dice
   roll, picture in four layouts (full width, beside the text, gallery, full bleed), threads of the
   chapter, and DM note. One writer per chapter at a time, with a notice; autosave, a local draft,
   versions with author, compare and restore. Parts and chapters reorder in a draggable index, and a
   part can start at any chapter.
8. **Pictures have one home.** Every picture is an album picture on the private R2 bucket (ADR 063),
   resized in the browser to 2560 px WebP with a thumbnail and stripped of location data, under the
   per-user quota and the 8 GB cap. Portraits, thread pictures, note pictures and book images
   reference it by id. Rolls per session, fixed albums (Maps, Portraits) and tags for the people in
   a picture. Generated pictures come only through the image queue.
9. **A chapter starts during the session.** Live notes are taken during play. Closing the session
   (ADR 049) creates the chapter draft. An optional button turns the notes into prose with the
   assistants (ADR 062); it spends the campaign's budget and the result is always reviewed.
10. **The existing record is imported once,** reviewed in PRE and then applied to production, with
    the story facts listed in the design analysis.

## Live notes and the session draft (RYT-218)

Answered on the options page for round eight on 4 December 2026: S1–S11 A, S12 B, S13 A.

- **Where.** While a session is open, a Note button sits on every campaign screen; the play
  screens offer it before the first note too. The whole session sheet lives in the Libro as
  "Sesión de hoy" (S1 A).
- **When.** The first note opens the session for the episode after the last one; the DM corrects
  the number at close (S2 A). One open session per campaign.
- **Who.** The whole table writes; each note keeps its author. The DM may mark a note DM only:
  Players never receive it and it becomes a DM note in the draft (S3 A).
- **What.** One line with `@` mentions, a Milestone switch and a picture (S4 A). A milestone joins
  the person's life line as soon as the note arrives, with Undo (S5 A). A picture goes to the
  album roll of the session's episode and the note links it (S6 A).
- **Offline.** Notes and pictures wait on the device in the order they were taken. Each shows "por
  enviar"; when the connection returns they are sent alone, once and in order, because every note
  carries the id it was given on the device (S7 A).
- **Close.** The session close (ADR 049) gains a fourth step, Chapter: episode, title and the notes
  that go in. Closing creates exactly one draft per session; a retried close returns the same
  chapter (S8 A). The server writes one paragraph per note, milestones as milestone blocks,
  pictures as picture blocks and DM-only notes as DM notes, with no authors or times (S9 A). The
  notes stay with the chapter, folded under the page and read only (S10 A).
- **Prose.** "Pasar a prosa" on the chapter's bar asks the Forge for a proposal (ADR 062, kind
  `chapter-prose`). It shows on the page, marked as written by AI and unsaved, with "Usar esta
  versión", "Pedir otra" and "Descartar"; using it saves a new version (S11 A). Whoever holds the
  chapter's pen may ask, in a campaign whose AI access includes the Forge, against the campaign
  budget (S12 B). One style: a chronicle in the past tense and third person, in the campaign's
  language, inventing nothing and keeping mentions, milestones, pictures and the blocks DM notes
  hang from (S13 A). The function reads the chapter with the caller's session, so a Player's
  request never carries DM notes.

## Map arrangements (RYT-214)

Answered on the options page on 8 December 2026: O1 A, O2 A, O3 A, O4 B, O5 A, O6 A.

- **Layout.** Rearrange puts the zone holding most played characters in the centre and the other
  zones on one ring around it, close but never overlapping. Zones that share many threads sit next
  to each other, and the zone most tied to the centre goes on top. Inside an orbiting zone the most
  connected people sit on the edge facing the centre. Plot cards go between their people. The
  layout is a pure function (`orbit-layout.ts`) checked against the imported record.
- **One action, one step.** `arrange_chronicle_map` moves people, zones, plot cards and notes in one
  transaction, checking every revision. A zone in the payload carries what stands inside it, hidden
  elements included, so a zone dragged takes its people, plot cards and notes along. Each call is
  recorded in `private.chronicle_arrangements` (newest 30 per campaign); `undo_chronicle_arrangement`
  reverts it as one step and is recorded too, so undoing the undo redoes it.
- **Who.** Everyone who can edit the map. A Player's arrangement carries hidden elements with the
  zones they belong to and never returns them, and an undo skips hidden elements changed since
  rather than refusing, so nothing reveals what the DM keeps hidden.
- d3-force is no longer used.

## Consequences

- Persistent people arrive in Rytta. Combat creatures and Crónicas people stay separate; a later
  link between them is possible but not planned.
- Many small writes replace one saved map. Two people editing different elements never collide,
  and a stale write to the same element is refused and reloaded.
- Free styling (shapes, sizes, colours, kinds) is stored per campaign, so two campaigns can look
  very different. The map draws contrast-safe labels whatever colour a kind has.
- Chapters can grow large. Documents are capped in size, and pictures are referenced, never
  embedded.
- Two new client libraries (Tiptap and React Flow) are lazy-loaded with the module, so the rest of
  Rytta does not grow.
- Non-goals: live co-editing of one chapter, a public reading link, exporting the book to print,
  Leovigildo's Chronicles as part of the book (an appendix later if needed), and gold or objects in
  the Treasury.

## Addendum: the cover and the summary (RYT-258, 2026-12-22)

[ADR 075](075-chronicles-opens-on-a-cover-and-grows-with-the-table.md) changes the following:

- The module opens on a cover, not on Reparto, and its places appear as the table uses them. A campaign
  that already had a chronicle keeps all four.
- The last step of the session close always shows and writes the episode's summary. When someone had
  begun that episode's chapter without a body, the close fills it instead of making a second one; the
  rest of "Close" above is unchanged (T4).
- `write_chronicle_summary` writes a chapter's title, summary and picture without its body, on the same
  pen, revision and versions. The full chapter is still written in the Libro.
- Episodes are written out ("Episodio 3", never "ep. 3"), and the moment of the story can be chosen
  from the second episode on.
