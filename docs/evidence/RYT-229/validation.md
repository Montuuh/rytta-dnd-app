# RYT-229 validation

Pack item sheet in the storeroom's "In the packs" view.

## Decisions

The owner chose every recommended option on the options page (16 December 2026):

- P1 A: the box column ticks; the picture and the name open the sheet.
- P2 A: a bottom sheet on phones.
- P3 A: the sheet carries the row's own box and a quiet Hide; Apply in the bar still applies.
- P4 A: arrows, the left and right keys and a swipe step through the filtered list.
- P5 A: a third column beside the table on wide panels; a side sheet when narrower.
- P6 A: a changed item lists what its pack changed, storeroom value before pack value.

## Reuse

- The storeroom item sheet's read-only body (RYT-206) is now `ItemReadout`, used by both sheets;
  the storeroom sheet renders as before.
- The proposal diff (RYT-224) is split into `useItemDiff` and `DiffList`; `ChangeDiff` renders as
  before. The pack sheet keeps only the fields the pack change covers.
- The creature window's steps (RYT-227) are the shared `ListSteps`; `CreatureSteps` wraps it with
  its own classes, keys and swipe exclusions.
- No database change: the pack's descriptions and properties already reach the browser.

## Design critique

A design critique of the first captures found five issues, all fixed before the UI review:

- The box and Hide sat below the description: they now hold the bottom of the side and bottom
  sheets, and sit under the steps in the pane, in view when it opens.
- The sheet's box did not say what Apply would do: the row's pending fate ("Se traerá",
  "Se quitará") shows beside it.
- A changed item's changes came after the description: they now follow the names, and the
  hint became a link that switches the list to "Con cambios" with the sheet still open.
- Hiding from the sheet left it on an item no longer in the list: it now steps to the
  neighbour, or closes; a held item's link reads "Ocultar y sacar al aplicar".
- The box column and the name area shared one hover: each has its own, and the name area
  announces a dialog only where the sheet is one.

## Checks

- `npm run check`: exit 0 (2054 unit tests).
- e2e (identity-mobile, identity-tablet, identity-desktop): `campaign-items`, `bestiary`,
  `item-proposals`, 258 passed and 1 failed in the last full run: "RYT-227 the window steps
  through the list as filtered" on desktop, under machine load; rerun alone it passed 9 of 9
  (three runs on each project). The two earlier full runs passed all 259. New tests: "RYT-229 the pack item sheet reads an item, ticks it,
  steps through the list and returns focus", "RYT-229 the sheet of a changed item says what the
  pack changed", "RYT-229 on a wide screen the sheet is a pane beside the table" (no horizontal
  scroll at 1440).
- The wide test ticks an item, scrolls the pane with the wheel and checks its end is above
  the Apply bar at 1440×1000.
- Captures: `docs/evidence/ui-review/ryt-229/` (390, 820, 1440; es dark, en Parchment). The
  state column measured without overflow at 390, 820, 1280 and 1440 in both languages.
- UI review: changes required (keyboard focus after "Ir a «Con cambios»", the pane's end out of
  reach at 1440×1000, and four minor findings), fixed; the re-review passed.

## Not tested

- A real touch swipe on a device (the swipe code is the creature window's, covered there).
- A screen reader; names and focus were checked in the accessibility tree only.
- The image viewer from the sheet (the fixture has no viewable pictures), Show again from the
  sheet and Shift ranges inside the sheet's list.
- Hosted data: the runs used the e2e fixture backend.
