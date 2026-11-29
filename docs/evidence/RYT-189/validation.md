# RYT-189: spell lists on phones

Status: review. Two owner reports of 29 November 2026 (see the ticket's sources).

## What was wrong

- **Level up.** The spell steps drew the first 40 spells and then "47 más. Afina la búsqueda para
  verlos": a level 4 wizard had 76 spells of levels 1 and 2 to choose from and could not scroll to
  most of them.
- **Sheet library on Android.** Reproduced with Pixel 7 emulation (Android user agent and touch)
  on the fixture backend: with the library open on "Rasgos de clase", tapping the "Clase" select
  moved the drawer's top edge between 101 and 450 pixels every 100 ms without end. The select's
  list was portalled to the page while the drawer locks the page scroll; without the portal the
  drawer grows once to fit the list (621, 221, 101) and stays still.
- **Class filter.** The library's class filter took the character's class only if the campaign's
  classes had loaded when the sheet opened; otherwise it stayed on "Todas las clases" (111 rows for
  the wizard instead of the wizard's own).
- The library also cut lists at 80 rows with the same "narrow the search" line.

## Fix

- Level up lists every spell the character may learn, in a taller scrolling list
  (`min(24rem, 50dvh)`), with a spell level filter: segments for up to three levels (Todos,
  Nivel 1, Nivel 2), a native list beyond that.
- The sheet library shows 80 rows and a "Ver N más" button that adds 80 more; the paging resets
  when the tab, search, class or level switch change.
- The class filter is derived: the player's pick, or the character's class once the classes load.
- Every select inside a block drawer (library class, spell level when adding a spell, resource
  options, subclass while editing features) keeps its list inside the drawer (`SheetLayer`
  context set by `BlockSheet`); selects on the page keep their portal.

## UI review

Two rounds. Round 1, CHANGES_REQUIRED: the library's class select still looped on Android with a
short drawer, because the picker read the drawer context above its own drawer (the creation
wizard's library shares the component); minor: the level filter lacked the selection style, a list
scrolling inside the step at 150% on phones, focus lost when "Ver N más" loads the last page, two
wordings for the spell level. All fixed: the picker passes `withinPortal: false` itself, the filter
uses `ink-seg`, phones drop the inner scroll, focus moves to the first added row. Round 2, PASS
(2026-11-29). Left as found: with a very short drawer the class list opens downward past the
screen edge and scrolls inside itself (usable by touch and keyboard); Mantine options are 34px
high across the app.

## Checks

- `npm run check`: pass (1371 tests in 160 files, build).
- `tests/e2e/spell-library.spec.ts` (identity-mobile, Pixel 7 emulation), 3 pass. A short drawer
  case (search with one result, choose a class, open the select again, motion on) fails with the
  portal put back and passes with the fix. The others: the library
  opens on Mago; after the class select opens and after choosing "Todas las clases" the drawer's
  top edge holds still once settled; 80 rows then "Ver 80 más" shows 160; touch targets and axe in
  the dialog; focus moves to the first added row. Level up to 4 as a wizard: the spellbook step lists every offered spell (count and
  rows agree, more than 40), no "narrow the search", the Nivel 2 segment narrows the list and
  "Todos" restores it.
- `character-sheet`, `casting`, `level-up`, `pack-classes`, `tarot-hand` on identity-mobile and
  identity-tablet: 278 of 283 passed in the shared run; the five failures (150% sheet cases, one
  casting axe case) timed out under load and passed when run alone (183 of 183).

## Not verified

- A real Android phone; the drawer behaviour is reproduced and checked with Chrome's Pixel 7
  emulation, not on a device.
- Long spell lists with many levels (the native level list) were not captured.

## Follow-up: selects in short drawers (2026-11-29)

The owner chose to fix the last review note here ("Yes, fix it here"): with a very short drawer the
class list opened downward past the screen edge.

- `SheetSelect` (`src/features/characters/ui/sheet/sheet-select.tsx`): inside a block sheet on a
  phone it is Mantine's `NativeSelect`, the system's own picker (full screen on Android and iOS),
  so no list floats in the drawer at all; on wider screens and on the page it stays Mantine's
  `Select`, kept inside the sheet when in one. A null value with a placeholder is a disabled first
  option. Used by the library class filter, the spell level of a typed spell, resource choices
  and the subclass field.
- `tests/e2e/spell-library.spec.ts`, 4 pass: on Pixel 7 the class filter is a `select`, starts
  on Mago and keeps a short drawer still while it changes (motion on); at 820px with touch the
  Mantine list opens inside the side drawer and within the screen.
- `npm run check` passes; `character-sheet`, `level-up`, `pack-classes`, `spell-library` on
  identity-mobile and identity-tablet: 149 of 150 in the shared run, the 150% sheet case timed out
  under load and passed alone.
- UI review follow-up: PASS. Minor note left: the native placeholder "Elige una opción" is not
  dimmed. Not tested: a real Android or iOS picker (emulation cannot show it), the subclass field
  inside the drawer while editing, the creation wizard's library, a phone in landscape (48em and
  wider use the Mantine list).
