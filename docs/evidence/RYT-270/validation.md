# RYT-270 validation

RYT-270, RYT-271 and RYT-272 were built, reviewed and tested as one change (commits `26b86a6d` to `cf672590`). What is common is
written here; the other two files hold only their own part.

## What was built

- **Materials** ([ADR 083](../../decisions/083-materials-of-the-interface.md)): metal, leather, wax, hollow, sunk key and page as
  tokens, with values of their own in the fourteen themes. Four roles for every button through the application's theme.
- **One look** for tabs and one for filters and view toggles, which slide and say when there is more. Fields are hollows. Switches
  are quieter and tell on from off by shape.
- **The accent** is left for the main action and for where one is.
- **149 silhouettes** from game-icons.net, one map for each concept: conditions, damage, schools, abilities, creature types, items,
  resources, modules. Their authors are credited in the terms, under "Créditos", and in `docs/glyph-credits.md`.
- **Titles in Literata**, served by the application, in place of Georgia, which Android does not have.
- **Measures** from tokens, with `npm run check:style` (part of `check:fast`) refusing literals.
- Fixed on the way: a shop's name broken in half on a phone, the shop's grey filters in the light theme, usage figures aligned to the
  left, and the same thing drawn with different icons.

The phone's bottom bar keeps its look: the UI review compared it with the build from before.

## Checks

- `npm run check:fast` and the unit tests (3,501 in `src`, `tests/unit` and `tests/functions`) pass. The whole `npm run check`, with the
  database tests and the build, runs again before the push.
- The whole browser suite ran three times on frozen sources, with eight workers:
  - `67e67935`: 4,282 passed, 600 skipped, 4 failed; the four pass repeated.
  - `4243850b`: 4,318 passed, 610 skipped, 5 failed. Three pass repeated; the other two were one real defect (the fold key of a faction
    could measure a hair under 44px), fixed.
  - `cf672590`: 4,348 passed, 613 skipped, 8 failed. Three pass repeated. In the other five "Volver" now lies on a phone where the key
    that opened the loot was, and the guard of the second tap ignored the immediate press of the spec: the specs wait as a hand does.
- After it, the last three rules of style (`95d725db`) and the specs (`e773ab71`) were tested with the specs they touch, not with the whole
  suite: gold, reward, loot, roster, characters, combat, materials. What failed there with the machine at its limit passes repeated
  with two workers. One, the DM's history of a
  character, pressed a switch by force in the tenth of a second in which its line is still opening: it waits for it now.
- New: `materials.spec.ts` (forced colours, floating bars, the keyboard's walk over docked keys), `material-pieces.test.ts`,
  `materials.test.ts`, `key-strips.test.ts`, `glyphs.test.ts`, `style-rules.test.ts` and the contrast of the materials in the fourteen
  themes.

## Reviews

- **Code**, in two halves, on `67e67935`: nothing of high severity; three medium (the chosen key looked like the rest with forced
  colours, a notice at 2.04:1 on wood in light themes, a unit test that read rules that had moved) and eight low. All fixed.
- **Design critique** of the fifty screens: 25 points, among them health keys under the bottom bar on a phone's sheet and failures of
  the death saves drawn as successes. All fixed.
- **UI review**: first round CHANGES_REQUIRED (a floating bar transparent with forced colours, the keyboard's focus under a docked
  key, strips of filters that did not say there was more). Second round PASS, and a last check PASS on the final source (three small
  rules of style: the health tubes of the DM's party end at the same place, and two edges with forced colours).

## Cost

The first load goes from 245.5 to 247.4 KB of JavaScript and from 60.6 to 58.6 KB of styles (gzip), plus 52 KB of the title face. The
rest of the application's chunks grow by about 52 KB, nearly all silhouettes. The stylesheets lose about 4,800 lines.

## Changed on purpose

- The thumb of a switch reads at 3:1 on its track, no longer 6:1, and on and off now differ by shape as well.
- On phones the DM's button for the players' screen reads "Pantalla"; its accessible name is whole. In the shop "Tienes 4" stands for
  "Tienes 4 en el inventario" in the same way.
- Three notices of a failed reading lost their second sentence ("Tus datos no han cambiado").

## Not verified

- Safari, Firefox, a real phone or tablet, a real screen reader, and hosted data. Titles depend on `ascent-override` for their exact
  height; older versions of Safari ignore it and clamped titles have spare room for that.
- Seven of the fourteen themes were looked at on whole screens; the contrast of all of them is covered by tests.
