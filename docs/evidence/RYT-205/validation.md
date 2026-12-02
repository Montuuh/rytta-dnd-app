# RYT-205 validation

Bestiary list across the full width with large portraits, and a Sort button beside Filters.

## Decisions (owner, 2 December 2026: every recommended option)

- P1 B: rows with a 76px painting, the name in the cards' face, type, size, pack, reason and
  legendary actions in whole words, and AC, HP, Initiative and CR in fixed right-hand columns.
- P2 A: the painting cropped square, with an inset ring in the side's colour (red enemy, green
  ally); the type glyph stands in when there is no picture.
- P3 A: Sort offers name, challenge, AC, HP, initiative and type, each ascending or descending;
  the button names the order in force ("Nombre", "PG" and the A-Z / 0-9 glyph).
- P4 A: the list's column headings sort by their column; pressed again they reverse it.
- P5 A: the order is not a filter: it no longer counts on Filters, shows in the filter line or
  changes with Clear filters.
- P6 B: type order keeps type headings and their jump bar; AC, HP and initiative are one list.
- P7 A: on phones the source, Sort and Filters share the second row, with their names.
- P8 A: beside the open stat block (and on phones and portrait tablets) rows are compact: the
  painting at 52px (64px), kind and size, AC, HP and initiative under the name, CR at the end.
- P9 A, P10 A: the order is remembered on the device and applies to the list and the cards.

## What changed

- The 46rem cap on the list and its toolbar is gone: search, source, jump bar and list use the
  panel's width in both views.
- The meta line wraps instead of cutting the pack or the kind with an ellipsis.
- A narrow tools row (portrait tablet at 150% text) shows Sort as its glyph, with its name kept
  for assistive technology, so the tools stay on one line.
- `filterCreatures` sorts by any of the six orders in either direction; a creature without the
  value (no CR, no type) goes last both ways, and equal values keep name order.

## Checks (2 December 2026)

- `npm run check`: typecheck, lint, architecture, docs, private content, paintings, unit tests
  (179 files, 1536 tests) and build pass.
- Unit: `bestiary.test.ts` covers every order both ways and name order on ties; i18n key parity.
- E2E on identity-desktop, identity-tablet, identity-mobile and webkit tablet/mobile:
  bestiary, bestiary-official, list-scroll, encounter-builder, overlay-back: 184 passed,
  28 skipped by design, 1 failed under machine load (the RYT-204 width walk timed out loading
  the page) and passed twice when run alone. Reworked: Sort replaces the CR tile in Filters,
  the order survives Clear filters and a reload, the phone's two toolbar rows, the full-width
  list, the compact rows beside the stat block, the meta line that wraps.
- Captures at 390, 820, 1280 and 1920px in both themes, Spanish, and English at 390 and 1280,
  with the Sort dropdown and sheet, the HP order and the stat block open: no horizontal
  overflow, no page errors.
- Design critique of the rendered result: the detector found nothing; no blocking issues.
- Independent UI review: CHANGES_REQUIRED on the first pass (column headings named differently
  from what they show, WCAG 2.5.3; headings 22px off their columns in an encounter at 150% text;
  phones did not show the order in force). All three fixed: headings and Sort are named starting
  with their visible text, the comparison box is reserved in rem, phones show the short order
  and its direction glyph. Re-review: PASS (browser at 390, 820, 1180, 1280 and 1920, ES and EN,
  both themes, 100-200% text, encounter context, axe clean). Notes left open: after a mouse
  click, Escape on the Sort dropdown can leave focus on the page (keyboard and the phone sheet
  return it to Sort). Phones show the order without the word "Ordenar" ("PG" and its
  direction glyph): the owner confirmed it on 2 December 2026 ("Sí, así está bien").

## Release (2 December 2026)

- Released with RYT-206 in pull request 50, merge commit 33f646fb; rytta.app serves build
  `33f646fb99e4` (version.json, built 16:36 UTC). CI on the release head: checks and the four
  e2e shards pass. Two specs that still looked for the old row token (combat, media fallback)
  and a row-height bound that Linux fonts exceeded on phones were updated before the merge.
- On rytta.app, signed in as a DM: the bestiary list fills the panel with the painted rows,
  the column headings and the Sort button; no console errors, no failed requests, no horizontal
  overflow; the backend is the production project.
- No migrations in this release.

## Not covered

- Hosted Supabase: no data or permission change in this delivery.
