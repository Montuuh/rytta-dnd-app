# Chronicles: design analysis

Status: agreed with the owner. All seven rounds are answered (2026-12-03 and 2026-12-04, sections 2, 4,
5, 6, 7, 8 and 9). Section 11 has the entry to the module, answered on 2026-12-21 (RYT-258, ADR 075); it
revises R4 and R8. RYT-213 (the cast), RYT-009 (the album), RYT-214/215 (Hilos) and RYT-216 (the Libro) are built. ADR 065 records the decisions. The deliveries are RYT-213 to RYT-219, plus RYT-009,
which becomes the album. They replace RYT-009 as first written and the relationship half of
RYT-012.

Sources:

- The owner's campaign record, "Las Crónicas de Eryndor". It has 9 episodes, 51 characters, 52
  relations, missions, objects and maps.
- ADR 049 (session close and recap), ADR 050 (quest journal), ADR 052 (campaign shell on device),
  ADR 059 (shadcn kit beside Mantine), ADR 062 (assistants) and ADR 063 (media on Cloudflare).

## 1. The module

The module is named **Crónicas**. It has four places, and every one of them shares a single
**cast**:

- **Libro.** Parts, then chapters, one chapter per session.
- **Hilos.** The map of the cast and the threads between its members.
- **Álbum.** Rolls of pictures per session, plus fixed albums such as Maps and Portraits.
- **Reparto.** A card for each member of the cast.

Writing the book weaves the map. A mention or a marked milestone in a chapter proposes a thread
and adds a line to the life of each person it names. Missions stay in the quest journal and
objects stay in the inventory. Crónicas links to both and never copies them.

## 2. Round one: owner's answers (2026-12-03)

The owner accepted every recommendation:

| Question                | Decision                                                                                                                                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P1 Name                 | `Crónicas`, with Libro, Hilos, Álbum and Reparto                                                                                                                                                     |
| P2 Who writes           | The whole table. Players and DM write and edit, chapters show their authors, and the DM can hide or withdraw anything                                                                                |
| P3 Whose truth          | The book is what the party knows, with suspicions and rumours marked. DM-only notes are stored apart, anchored to paragraphs, threads or cards                                                       |
| P4 Writing              | One page of paper: `/` to insert, a format bubble on selection, `@` to mention. Built on Tiptap through Mantine                                                                                      |
| P5 How a chapter starts | Live notes during the session. Closing the session creates the draft. An optional button turns the notes into prose with the Rytta assistants; this spends the monthly budget and is always reviewed |
| P6 Map form             | A network with focus on tablet. The phone opens centred on one person. A list view is always available                                                                                               |
| P7 On the map           | People, with milestones and open plot threads as a layer that can be switched on                                                                                                                     |
| P8 Thread kinds         | Kinds with a colour, plus a free motive, a direction and a certainty                                                                                                                                 |
| P9 Time                 | Each thread and status is valid from one episode until another. A slider shows the world after any episode                                                                                           |
| P10 Album               | A roll per session, fixed albums and tags for the people in a picture                                                                                                                                |
| P11 Generated pictures  | Through the image queue (docs/art-queue.md)                                                                                                                                                          |
| P12 The existing record | Imported once: reviewed in PRE, then production                                                                                                                                                      |
| P13 Concurrent writing  | One writer per chapter with a notice, autosave and versions                                                                                                                                          |

### Story facts for the import

1. The record belongs to the whole table, and everyone writes it.
2. Leovigildo's Chronicles, which Vera inherits, are not the book. If they are needed, they will
   be an appendix.
3. The surname is **Veyr** everywhere, including "los túneles de los Veyr".
4. Captain John and John the knob-polisher are two different people.
5. Prepucio is dead, but he appeared, mysteriously, inside the special mirror. Import him as dead,
   with that note.
6. The map can say "the same person?" between two people (Celia and Isolde), as a suspicion.
7. Serrano McQuinn rarely appears, and Serrano plays him when he does. What happens if the missing
   characters return is not decided yet.
8. The map lets the viewer choose how to group the cast: by place or by faction.
9. Episodes keep the dates the record has (6, 7 and 9). The table will add the others.
10. Whether episode 10 opens a third part is unknown. The book must let a part start at any
    chapter.
11. The import adds the threads between companions and with their helpers: Gobta swore to follow
    the party, Evran pays it and Conga is its partner.
12. People with no thread stay without one: Prepucio, Bren, John, the healer and the crows.
13. Lilia's prophecies ("do not go back to Orvannis", "follow the Moon") are imported as open
    plot threads.
14. Gold and objects stay out of the Treasury for now.

## 3. Constraints that shape the design

- **Private notes.** Row-level security cannot hide part of a document. DM notes are rows in a
  private table, anchored to node ids. The chapter document that players receive never contains
  them.
- **No raw HTML.** Chapters are stored as JSON documents. The server validates them against the
  allowed node types, and components render them. Pasted content is reduced to that schema.
- **Losing text.** A local draft is saved every few seconds. Live notes go into an offline queue.
- **Mentions.** A mention stores the person's id. Renaming a person updates every chapter.
  Deleting a person who is mentioned archives them instead.
- **The map.** Positions are saved, so the map does not move between visits. Only new people are
  placed automatically. Phones open in focus.
- **Pictures.** Pictures are resized in the browser to 2560 px WebP with a thumbnail, and their
  GPS data is removed. They are stored in the private R2 bucket under its quota and its 8 GB cap.
- **Weight.** The editor and the map load only when Crónicas opens.

## 4. Round two: editing (2026-12-03)

The owner asked, above everything else, for the book and the map to be very easy to change, with
many ways to create on both. The options page included a working map editor. It was checked in a
browser: zoom, fit, drag, connect, edit in place, thread kinds, pictures, notes and undo. The owner
accepted every recommendation:

| Question                             | Decision                                                                                                                                              |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1 Creating a thread                 | Drag from the `+` handle of a selected person on tablet; long press, then Thread, on the phone; "Connect with…" with search, also by keyboard         |
| M2 Where to edit                     | Double tap writes on the name or the motive in place; everything else in the side panel (tablet) or a bottom sheet (phone)                            |
| M3 Zoom                              | Semantic zoom: a dot far away, portrait and name at normal size, role and status close up                                                             |
| M4 Shapes                            | Free choice per person: circle, square, diamond or hexagon, in three sizes                                                                            |
| M5 Thread kinds                      | The whole table creates and edits them: name, colour, stroke (solid, dashed, dotted, double), width, arrow, icon. Editing a kind restyles its threads |
| M6 Sticky notes                      | On a person, a thread or a paragraph, or loose; colours, text, a picture; folding; one switch shows or hides them; DM-only notes possible             |
| M7 Pictures on the map               | A portrait clipped to the person's shape and a picture at the middle of a thread, opened in a viewer; picked from the album or uploaded into it       |
| M8 Grouping                          | Drawn zones (named colour frames that carry their people) and automatic grouping by place or faction                                                  |
| M9 Moving around                     | Wheel, pinch and buttons, fit to screen, minimap, search and centre, focus on one person                                                              |
| M10 Who edits the map                | The whole table, like the book: every change keeps who and when, with undo and restore                                                                |
| M11 Phone                            | Everything also on the phone: long press menu, bottom sheet, gestures                                                                                 |
| M12 Pictures in the book             | Four layouts: full width, beside the text, gallery of two or three, and full bleed; caption and tagged people                                         |
| M13 Notes in the book                | The map's sticky note anchored to a paragraph, and DM notes in another style that only the DM receives                                                |
| M14 Ordering the book                | Draggable index of parts and chapters, a new part at any chapter, blocks moved by their handle, versions compared and restored                        |
| M15 Changing the world from the text | From a mention, create new people and change status, milestones and threads from that episode; the map follows                                        |

Special blocks, all chosen: dialogue with portrait, letter or document, prophecy or tarot card,
dice roll, milestone, threads of the chapter, quote, full-bleed picture, the ⁂ separator and the DM
note.

### What the editing decisions imply

- **Element history.** Every person, thread, kind, note and zone keeps a revision log with author
  and time. Undo sends the inverse change through the same RPCs; restore picks any earlier
  revision from the log.
- **Concurrent map edits.** Changes are small writes per element with a revision check, not one
  saved document. Two people moving different people never collide. A stale write to the same
  element is refused, and the editor reloads that element.
- **Kinds are campaign data.** A kind is a row. Deleting a kind that is in use asks which kind its
  threads move to.
- **Pictures have one home.** Portraits, thread pictures, note pictures and book images are album
  pictures referenced by id, so one file serves every place.
- **Private parts stay apart.** DM notes and DM-only sticky notes live in private tables, as in
  section 3, and never reach a player's payload or cache.

## 5. Round three: the cast and the module shell (2026-12-03)

The third options page had a working cast list and person card at tablet and phone width, checked
in a browser. The owner accepted every recommendation:

| Question                    | Decision                                                                                                                                                          |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1 The cast list            | Rows grouped by place or by faction: shape and faction colour, name, status after the chosen episode and role; search also matches aliases                        |
| R2 Where the card opens     | Beside the list on tablet and as a bottom sheet on the phone, as in the quest journal; Back or Escape closes the sheet                                            |
| R3 Adding a status or event | A composer under the life line: status or milestone, the episode already set to the one shown, certainty and DM only, without leaving the card                    |
| R4 The moment in the story  | A stepper "After ep. N" above the cast that changes every status in the list and the card; it starts at the latest episode. Revised in section 11                 |
| R5 History and restore      | A history panel per person covering the person, the life line and the note, with author and time; restoring writes a new change                                   |
| R6 Removing someone         | Archive from the card menu, with Undo; "Archived (n)" at the end of the list brings people back; mentions keep working                                            |
| R7 DM secrets               | A person, a status or a milestone can be DM only; the DM note sits in a dashed box at the end of the card; "View as player" checks what the table sees            |
| R8 Moving between places    | Tabs under the title for Book, Threads, Album and Cast, each with its own address; the module opens on Cast while the others are not built. Revised in section 11 |
| R9 Episodes                 | Episode numbers are free: writing "ep. 10" is enough; the title and date of an episode are optional and can be added at any time                                  |

## 6. Round four: the album (2026-12-03)

The fourth options page had a working album at phone and tablet width: uploads with progress and
a failure, the viewer, details, tags, the Player view and removing a picture in use. The owner
accepted every recommendation:

| Question          | Decision                                                                                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Á1 The album page | A roll per episode (number, title, date) with its pictures in a contact sheet that keeps each picture's shape; Maps, Portraits and the table's albums are tabs above it         |
| Á2 Uploading      | Pictures appear at once in the latest episode's roll with their progress, a failed one retries in place; a sheet then moves the batch, files it in an album or makes it DM only |
| Á3 The viewer     | Full screen, swipe, arrows and keys; caption and people below; Details opens a side panel on tablet and a sheet on the phone where everything is edited in place                |
| Á4 Who is in it   | A list of cast members added by searching name or alias; the person card shows the pictures they appear in                                                                      |
| Á5 Removing       | Anyone removes, with Undo; "Removed" keeps a picture 30 days, then the file is deleted; a picture in use warns first and leaves a visible gap with its caption                  |
| Á6 Size and space | 2560 px WebP up to 4 MB with a 480 px thumbnail, no location data; the album has its own quota of 1000 pictures and 1 GB per campaign, inside the owner's 2 GB and the 8 GB cap |
| Á7 Albums         | Automatic rolls, fixed Maps and Portraits, and named albums anyone at the table creates; a picture can sit in several                                                           |
| Á8 Portraits      | In this delivery: the person card picks its portrait from the album or uploads one, clipped to the person's shape, and the cast list shows it instead of the monogram           |
| Á9 DM pictures    | A DM-only switch per picture and per upload; the DM sees a lock and can reveal it at any time; a Player never receives its link                                                 |

## 7. Round five: the Hilos page (2026-12-04)

The fifth options page had a working map at tablet and laptop width. The owner chose:

| Question                       | Decision                                                                                                                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| H1 The page                    | The map fills the page under the tabs: a floating toolbar on top, the legend and zoom bottom left, the minimap bottom right, and the details panel slides in from the right                |
| H2 The moment in the story     | The same "After ep. N" stepper as Cast, shared between both places; threads that start later are hidden and threads that ended show as a grey dotted line without text                     |
| H3 First placement             | Grouped by place, then moved freely and saved. The owner added a "Rearrange" button that places everyone by place or by forces, with Undo                                                  |
| H4 People without threads      | In a row at the foot of the map, outside the drawing; tapping one places it, dragging drops it where it lands                                                                              |
| H5 Suspicion and rumour        | The thread keeps its kind's stroke, is drawn fainter and its text reads "¿…?" or "dicen que…" in italics. The owner added a "?" icon: a small "?" mark at the middle                       |
| H6 Tapping someone             | The panel is the same person card as in Cast, with their threads first and their shape and size on the map                                                                                 |
| H7 Editing kinds               | In the legend itself: each kind opens its editor and "+ Thread kind" creates one                                                                                                           |
| H8 Milestones and plot threads | A layer: a pennant on people with a milestone, and each open plot thread as a long note joined to its people by a dotted line; "Layers" switches notes, milestones, plot threads and zones |
| H9 The list view               | Grouped by person, each thread under it with kind, other person, motive and episodes; it is also the keyboard and screen-reader way to edit the map                                        |
| H10 The phone                  | Tablet and phone in the same delivery: RYT-214 and RYT-215 land together                                                                                                                   |
| H11 Starting kinds             | Seven suggested kinds per campaign (Family, Love, Alliance, Enmity, Pact or debt, Plot, Opinion), which the table changes or deletes                                                       |
| H12 Others' changes            | Live, with a short glow and the author's name; what you are holding never moves; a stale write to the same element gets the new version and a notice                                       |

## 8. Round six: the Libro page (2026-12-04)

The sixth options page showed the book at phone and tablet width. The owner chose A for every
question:

| Question               | Decision                                                                                                                                                                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| L1 The book's home     | The latest chapter opens, with the index beside it                                                                                                                                                       |
| L2 Reading and writing | The page opens to read; "Escribir" takes the pen and "Listo" gives it back                                                                                                                               |
| L3 Editing tools       | Tablet: a bubble on selection, `/` on an empty line and a handle per block. Phone: a toolbar above the keyboard (Insert, bold, italic, mention, quote, undo, move)                                       |
| L4 Chapter header      | Like a chapter's first page: wide cover, "Capítulo séptimo · episodio 7", a large title, date and authors, and the summary in italics                                                                    |
| L5 The index           | A rail on tablet and a drawer on phone; parts as italic headers over numbered chapters; a drag handle that also opens "Mover a…"; "+ Capítulo N" at the end and "Empezar parte aquí" in a chapter's menu |
| L6 One writer          | A red ribbon hangs from the cover and a notice says who writes; others read live; "Pedir el turno" notifies the writer, and after two minutes without an answer or activity the pen passes               |
| L7 Versions            | A side panel of versions; choosing one shows insertions and deletions on the page; restoring creates a new version, with Undo                                                                            |
| L8 Inserting on phone  | "+" opens a sheet of blocks; a picture opens a layout picker drawn as small pages                                                                                                                        |
| L9 Book type           | Literata, self-hosted, for the book text only: 17–18 px, about 65 characters a line                                                                                                                      |
| L10 Drop cap           | The first letter of a chapter in the ribbon red                                                                                                                                                          |
| L11 Mentions           | Tapping a mention while reading opens the person card (panel on tablet, sheet on phone)                                                                                                                  |
| L12 A new chapter      | "+ Capítulo N" creates the next episode with today's date and opens the page with the cursor in the title; an empty book opens chapter 1 the same way                                                    |

Found in the UI review: a picture "beside the text" floats only where the text column is wider
than about 20 em of book text (the tablet at normal text size). On the phone, and with large text,
it spans the column. Its left/right choice is offered only while the picture floats. On the phone, choosing a
version closes the sheet and the page shows the comparison with a bar to restore it or go back.

## 9. Round seven: special blocks, notes and mentions (2026-12-04)

The seventh options page showed a working chapter with every special block, margin notes, a DM
note, a note whose paragraph was deleted and the actions of a mention. The owner chose A for every
question:

| Question                    | Decision                                                                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B1 Special blocks           | Each block has its own book form (portrait, letter paper, a card, a die, an ornament). None uses red: red stays the ribbon's and the drop cap's                                |
| B2 Dialogue                 | The cast portrait (initials without one), the name in italics and the line in quotes                                                                                           |
| B3 Prophecy or tarot card   | A card beside the text (full width on the phone), "Open since episode 7"; "Mark fulfilled" asks the episode (the chapter's by default) and closes its plot thread from then on |
| B4 Dice roll                | The die drawn with the result, what was rolled and what was at stake; a natural 20 or 1 said in words                                                                          |
| B5 Milestone                | A centred ornament line, "In their life line from episode 10"; it creates the milestone on the person's card                                                                   |
| B6 Threads of the chapter   | A small map of the threads that changed in the episode and the same changes as a list; "Open in Hilos" opens the map at that episode                                           |
| B7 Notes on tablet          | In the margin at the height of their paragraph, like the map's sticky note; with notes shown the index folds into a button                                                     |
| B8 Notes on the phone       | A mark at the paragraph's edge opens a sheet with its notes and "Add a note here"                                                                                              |
| B9 What only the DM sees    | Dashed edge, a lock and "only you see it"; Players receive nothing, not even a gap                                                                                             |
| B10 Showing notes           | "Notes" in the page bar shows or hides them; each device remembers it                                                                                                          |
| B11 A note without its text | Moving a paragraph carries its notes; deleting it leaves the note in its place with "Its paragraph was deleted", "Anchor to the paragraph above" and "Delete"                  |
| B12 Changing the world      | While writing, a mention opens "See the card, Change their status from here, Add a milestone, New thread with…"; while reading, the card offers the same; @ offers "Create…"   |
| B13 The trace in the text   | A small mark beside a mention that changed something and "What changed in this chapter" at the end                                                                             |
| B14 Who changes the world   | The whole table, with who and when in the history and Undo, as on the map                                                                                                      |
| B15 Who marks a prophecy    | The whole table, without holding the pen, with history and Undo                                                                                                                |

## 10. The threads map in orbit (2026-12-08)

With the imported record (51 people, 6 zones, 101 threads) the old Rearrange left everyone far
apart and outside their zones, because it never moved the zone rectangles. The options page
showed four layouts drawn from that record. The owner chose:

| Question           | Decision                                                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| O1 The shape       | The party zone in the centre, the other zones on one ring around it, close but never overlapping; zones that share threads side by side |
| O2 Inside a zone   | The most connected people on the edge facing the centre                                                                                 |
| O3 The action      | One "Rearrange" with no menu: people, zones and plot cards together, one Undo                                                           |
| O4 Who rearranges  | Everyone who can edit the map; hidden things are placed with their zone without being revealed                                          |
| O5 Dragging a zone | It carries its people, plot cards and notes, one Undo                                                                                   |
| O6 The broken maps | Repaired with Rearrange, PRE first and then production, keeping the old positions in the arrangement record                             |

After Rearrange or its Undo the view fits the whole map. On the phone the far view is the
ring of zones (owner's choice E1 C and E2 A, 8 December 2026): at 390 px the zone cards cannot
sit to scale without covering each other, so far away (after Fit, Rearrange, Undo, or a pinch out)
the phone shows the zones as cards on a ring fitted to the screen, not to scale. The party's zone
sits in the middle; each other zone goes above or below it on the side it lies towards on the
map, the most upright one in the outer middle and the others in left and right pairs, so no card
covers the centre. One line joins two zones that share threads. The cards slide in from where
their zones stand; a tap on one goes to that zone on the map, and a pinch on the empty room zooms
the map beneath. When many zones do not fit, the ring stacks and scrolls, opens with the party's
card in the middle and shows whole names; a pinch on it still zooms the map. The map's notices sit
at the foot of the screen, above its floating controls and clear of an open plots column or side
panel; what the keyboard reaches on the map is never under one, which moves above it instead, so
Tab still reaches the notice's Undo. Undo and Redo in the phone's More tools say
what they did under their buttons. Far away, a line between two zones around the
party bows away from the party zone and is lighter: the lines that cross the middle are the ones
that end there.

## 11. The cover and one summary per session (2026-12-21)

The audit found that Crónicas received everyone on an empty cast without saying where to start. The
owner answered a new options page with the recommended option of every question:

| Question               | Decision                                                                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1 The entry           | A cover: the campaign's painting, "La última vez" with the last summary and the earlier episodes on a thread; the other places one touch away             |
| H2 An empty cover      | Three first steps for the whole table that tick themselves: tell the first session, note who you met, upload a picture                                    |
| H3 Growing             | At first only the cover; Cast, Album and Threads appear with their first element or from "+", and the Book when an episode grows into a chapter           |
| H4 Existing chronicles | Complete as they were, with the cover in front                                                                                                            |
| H5 One home            | The summary of a session is the summary of its episode's chapter; the close writes it there and the next close does not overwrite it                      |
| H6 Who writes it       | Anyone at the table; at the close the DM checks a draft                                                                                                   |
| H7 How                 | One box with three optional prompts, a title and an optional picture                                                                                      |
| H8 Episodes            | "Episodio 3" written out; the selector shows from the second episode on and reads "Cómo estaba todo tras el episodio 3" ("Tras el episodio 3" in Threads) |
| H9 Party               | "La última vez" as one line at the top of Party that opens the cover, only when there is a summary                                                        |

The decisions on the technical plan (T1 to T7) are in [the ticket's design](evidence/RYT-258/design.md) and
the result in [ADR 075](decisions/075-chronicles-opens-on-a-cover-and-grows-with-the-table.md).

## 12. What the DM showed (2026-12-23)

"Mostrado" is a wall inside the Album with what the DM put on the phones (RYT-266): pictures, letters, notes,
posters and story cards, by episode. Each Player has their own, and nothing there says what others were
shown. The DM sees all of it with who opened each one, shows it again or takes it away. Without a title it is
named by its hour. What the DM sent without "Se lo quedan" never comes here.

What this module called "Mostrar a la mesa", which stops hiding an entry, is "Revelar": the entry was always in
the module, and now the table reads it. "Mostrar" is for the phones.

The decisions are in [the ticket's design](evidence/RYT-266/design.md) and the result in
[ADR 081](decisions/081-what-the-dm-shows-is-a-copy-for-chosen-people.md).

## 13. Threads, audited with the owner's record (2026-12-28)

The map was read with a copy of the Astyr record in PRE (60 people and factions, 57 threads, 45 open
plots). The owner answered the options page with A in every question (`RYT-274`), and a comment on H4:
"Las facciones mandan en vez de los lugares. Valorar quitar agrupación y cuadro por lugar, y
sustituirlo por facciones".

| Decision              | What it is                                                                                                                                                                             |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1 Their threads      | One person in the middle and everyone tied to them around, by kind, with the reason written; down the page on a phone. A tap puts someone else in the middle. The map keeps its places |
| H2 Loose ends         | By whom they touch (the party, the world, nobody), with a search, and "Resuelto" with Undo on each row. The episode shows only when it tells them apart                                |
| H3 The episode's news | A line under the tools: "Nuevo en el 9: 19 hilos, 8 personas, 45 cabos sueltos". A part leaves only that in sight. No line at an episode without news                                  |
| H4 Frames             | Factions rule instead of places: one frame per faction and none per place (F1 to F5 below)                                                                                             |
| H5 The word "Trama"   | Open plots are "Cabos sueltos" (loose ends) in Threads and the Book; the kind of thread keeps "Trama"                                                                                  |
| H6 The list           | By faction, the party open with every relation read at once, the rest a row each                                                                                                       |
| H7 Opening            | The map, with one's own character a tap away; the DM, and a Player without one in the cast, have the party there                                                                       |
| H8 Tools              | Episode, view, character, search and Add in sight; layers, undo, redo and Rearrange in "Más herramientas" on every screen                                                              |

The second options page drew the record both ways: 38 of its 50 people have a faction, none has two, and by
faction the threads are 15 % shorter. The owner answered "Las recomendadas" (28 December 2026):

| Decision                | What it is                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| F1 One frame            | A frame per faction and none per place. Someone's place stays on their card and in the search of Cast                    |
| F2 People in none       | Loose, near whoever they know. From afar, one card, "Sin facción", which opens them in the list                          |
| F3 Small factions       | From afar a card for every faction, also those of one or two                                                             |
| F4 Places already drawn | No longer drawn, and nothing is deleted from the database. Add offers a faction where it offered a zone                  |
| F5 The first change     | A line says that the factions cross each other on the map and offers to rearrange it, with Undo. Nothing moves by itself |

The rules are in [ADR 068](decisions/068-chronicle-factions.md), decision 9.
