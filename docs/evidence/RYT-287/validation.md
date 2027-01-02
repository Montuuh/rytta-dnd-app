# RYT-287: a module has one icon on every device

## Before

Each module had two drawings: a line icon in the phone's bottom bar and a silhouette in the top bar of tablets
and laptops, "More", Settings and the search. On one phone the bar and "More" already differed. It was on
purpose: in RYT-270 the owner had left the bottom bar as it was (U9). On 31 December 2026 the owner asked for
one set, the better one.

## Choice

The silhouettes. They are the drawings of the things of the game in the rest of the application, they say more
of what each module is (a map with its route, a satchel, a parchment), and they are read at 22 px on dark and light
themes. "More" keeps its three lines: it is a verb of the interface, not a module.

## What changed

- The catalogue of modules keeps one drawing per module, `glyph`; the field `icon` is gone.
- The bottom bar draws it, with the same size, labels, order and mark as before.
- Home was always in the accent colour in the DM's bottom bar. As a filled drawing it looked like a second current
  destination, so it now takes the accent only when it is the current one, as in the top bar.

## Checks

- Typecheck, lint, architecture, style, documentation and the 198 unit tests of the navigation, the campaigns and
  the drawings pass. `npm run check` whole runs before the push.
- Browser tests of characters, the command centre, fixes, the offline shell, the search and the materials: 357
  passed, 126 skipped and 38 failed, in groups, with "element not found", while another browser ran on the same
  computer. The same 38 passed repeated alone.
- Captures before and after at 390, 820 and 1440 px, for the DM and Players, in Hearth, Parchment and Wizard,
  in both languages, and at 150% text on the phone: the same drawing for each module in all of them.
- UI review: PASS, nothing blocking. Contrast of the drawings of 5.63 at least in the fourteen themes; the news dot
  is clear of them; no label is cut at 320 px with 150% text.

## Left as it was

- "Abrir el mapa", in a fight, keeps a line map: it is a button of the fight, not the module's place.
- The bar's drawings stay at 22 px, its measure.
- With forced colours the news dot and the mark of the current destination are not seen; it was so before.

## Not verified

- A real phone, Safari and Firefox by hand, and hosted data.
