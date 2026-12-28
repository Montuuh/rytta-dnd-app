# RYT-274 validation: Threads easier to read

Status: in progress. The first part (H1, H2, H3, H5, H6, H7, H8 of
[chronicles-design.md](../../chronicles-design.md) section 13) is built and tested with fixtures. The
second part, the map by faction, waits for the owner's answers. No database change.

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

## Checks

- UI review: PASS in the third round, for this part. The first two found, and this delivery fixes, the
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

- On a phone the ring of zones is taller than its room and opens with the top card's name out of sight. It
  did before too; the news line takes about 50 px more. It goes with the second part, which changes the ring.
- At an episode with small factions a banner can cover part of a zone's card far away; same.
- A tablet turned while the map is away keeps the view it had: the lowest zones may need Fit.

## Not tested

A hosted session in PRE with this build, Safari on iOS, a screen reader.
