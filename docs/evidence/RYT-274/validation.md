# RYT-274 validation: Threads easier to read

Status: review. Built and tested with fixtures: H1 to H8 and F1 to F5 of
[chronicles-design.md](../../chronicles-design.md) section 13. No database change.

## What was built

- `domain/around.ts`: who is tied to a person at an episode, by kind, their own threads and what
  reaches them through a faction; two columns of about the same height; what an episode brought; the
  party (the faction most played characters are in, with whoever travels in it); loose ends by whom
  they touch; the cast entry of a Player's character; people under their main faction, once each.
- `ui/around-person.tsx`: "Sus hilos". The person in the middle, everyone tied to them on both sides
  with name, reason and faction, and a line in the kind's colour, stroke and direction. In a narrow room
  the same reads down the page, each row with its own short line. A tap puts someone else in the
  middle and the keyboard goes with them; the pencil opens the thread beside. It replaces the map drawn
  with only one person's threads, whose names measured 5.6 to 8 px with the owner's record.
- `ui/thread-plots.tsx`: loose ends under Del grupo, Del mundo and Sin nadie, the settled ones last;
  a search over words and names; "Resuelto" closes one at the episode being read. Its Undo takes back
  that one, whatever was done since.
- `ui/thread-news.tsx`: what the episode brought; a part leaves only that in sight on the map, far
  away on the zones' cards, and in the list. Nothing at the first episode or at one without news.
- `ui/thread-list.tsx`: by faction. The party opens; the faction reads its threads first and each
  member says how many reach them through it, instead of repeating them.
- Toolbar: episode, view, character, search and Add; the rest in "Más herramientas" on every screen. On
  the phone the character's mark sits with the map's keys.
- "Cabos sueltos" and "loose ends" in Threads and in the Book.

## The map by faction (second part)

- `domain/faction-map.ts`: everyone's one home at an episode, the frame around its people with the same room
  Rearrange leaves, the card of whoever is in none, and whether frames cross.
- Map: frames, far cards, the phone's ring, the lines between them, the counts and Rearrange go by
  faction. The banner names the frame and keeps a readable size as the map is fitted; a long name grows
  up, never over its people. A faction carried by its banner takes its people, the notes on them and what
  lies in its frame, as one arrangement with one Undo.
- Far away the cards alone are drawn, lower and stepping to the sides when they are more than seven, so
  eleven fit a 1366x768 laptop. When Fit still leaves one under a tool, they are set in rows in the largest
  part of the map no tool covers, and the lines between them follow the cards. Cards take over at a zoom of 0.38 (0.3 before), where names stopped being
  readable.
- `ui/crossed-notice.tsx`: the line that offers to rearrange; "Ahora no" is kept per campaign and browser.
- Zones: their editor, creation, sizes, drag and writes are gone from the web. Their rows are not touched.
- A faction nobody has joined yet waits for its episode; one that is new lands clear of every frame.
- Undo of several moves in a row goes back through all of them: the server undoes an arrangement only while
  nothing has written over it, and undoing a later one is a write too, so the way back is then another
  arrangement, only while everything stands where the step left it.
- Picked with Space, a banner moves with the arrows and takes its people, as when it is dragged.
- The list groups by the same homes as the map and says who left or has not joined yet.

## Checks

- UI review of the map by faction: PASS in the fourth round. It found, and this delivery fixes, cards hidden
  under the toolbar at some episodes, the fold key over a name of another frame, frames that crossed again
  after rearranging at an early episode, a new faction landing inside the party's, moves with the arrows
  that were not saved, and Undo stopping after the first of several moves.
- UI review of the first part: PASS in the third round. The first two found, and this delivery fixes, the
  keyboard lost on entering and leaving a person and after settling a loose end, the far view that kept
  every line while a part of the news was pressed, a search that disagreed with the news, names broken
  inside a word at 150% text, and the map coming back at its corner instead of as it was left.
- Unit: 423 files, 5,560 tests. `around.test.ts` has 10.
- Browser, `chronicles-map` and `chronicles-factions` at 390, 820 and a laptop, and the other Crónicas
  specs (blocks, book, cover, edit, cast): every test passes. In two runs with the machine busy, tests
  failed because the page had not loaded in ten seconds; they passed when run again with fewer workers.
  One layout test of the cover failed once and then passed nine times in a row.
- New: around one person in both languages and themes (faction threads, size of the words, lines that end at
  their own mark, touch targets, axe, keyboard), a thread edited beside, the episode's news, loose ends
  searched and settled with Undo, the way to the party.
- With the owner's own record, as a Player, at 1366x768, 820x1180 and 390x844, on Hearth and Parchment,
  and at 150% text: no console error and no sideways scroll. Those captures hold the campaign's story and
  are not kept here.

## Known and left

- On a phone the ring of cards scrolls when it is taller than its room, and opens on the party's.
- People only the DM sees do not move when a Player drags or rearranges a faction (ADR 068, consequences).
- At 150% text: the Rearrange notice covers two cards at 820 px until it closes, a banner can cover a name
  in the frame above, and on a low map the cards keep their names and lose their counts.
- Leaving the application within half a second of the last arrow loses that move.
- A tablet turned while the map is away keeps the view it had: the lowest cards may need Fit.

## Not tested

A hosted session in PRE with this build, Safari on iOS, a screen reader.
