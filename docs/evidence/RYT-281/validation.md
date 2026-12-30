# RYT-280 to RYT-283 validation

One delivery, 28 December 2026. Decisions: [ADR 085](../../decisions/085-the-fight-is-run-on-the-map.md).

## What the DM has

- The map is the whole page. With a fight on it: turn order at the top, turn at the bottom, and damage, healing, conditions
  and hiding on the token. One undo for moves, doors, fog, hits, conditions, turns and placing.
- Starting an encounter that has a map puts it on the table with the party placed. A side is placed by tapping a room.
- Several things at once (box, Shift, or "Elegir varias"), a menu on a held finger or the right button, and two modes: play and
  prepare.
- On the table: dark mist, rings with the state Players already read, a base for real miniatures (nobody, the party or all) and
  the number of a creature on its token when its name has no room.
- Generated dungeons, crypts and caves are fuller, and doors stand inside the wall.

## Measured

- Generator, 24 seeds at 37 × 21. Floor: dungeon 27 % to 41 %, crypt 31 % to 42 %, cave 27 % to 38 %. Props: 31 to 74, 28 to 70
  and 14 to 29. Furniture at most 24 % of the floor.
- Placing by room on 60 generated maps: no token in rock.
- Fog filter on the server with 40 tokens and 100 strokes of 100 points: 69 ms in PGlite. A first version took 3.5 s and was
  replaced; both gave the same answer on 120 random maps.

## Checks

- PGlite: `map-and-fight.test.ts` (both schemas), the tabletop, combat, encounter, assistant and seed tests, and the whole suite.
- Browser at 390, 820 and 1440: `map-fight.spec.ts` (new), `tabletop`, `table-screen`, `phone-map`, `combat`, `encounter-builder`,
  `cheat-sheet-beside`, `top-notices`, `showing-*`, `materials`. "RYT-131 long names stay in their rows at 820px and 150% text"
  failed twice inside a full run on a loaded computer, and passed every time alone.
- Real touches through the browser's own protocol: a held finger, a pan and a pinch that start on furniture.
- Changed on purpose in older checks: the first read of a table now needs the fog lifted; a DM who goes to Mesa with a map on the
  table lands on that map; a phone zooms with two fingers and keeps one key, the one that fits the map.

## Security review

- First verdict: do not apply. A visible token linked to a creature that the fight hid showed it to Players; a move could change a
  fight whose two sides already disagreed; tidying the map changed the summary of an ended fight; the fog filter was slow.
- All fixed, with tests. Second verdict: safe to apply.
- Known: a scene with hundreds of tokens of 40 × 40 squares is slow to read. Only that campaign's DM can build one.

## Hosted, 28 December 2026

- Before: no scene, token or hidden mismatch in production, so the backfill touched nothing.
- Rehearsed in the test schema inside a transaction that undid itself. A Player read only the token whose room was uncovered;
  a Player's `restore` and another campaign's DM got `Forbidden`; the DM's `restore` left the fog as it was; a shown token given a
  hidden creature hid, and showing it on the map showed it in the fight.
- Applied as `map_and_fight_together`, recorded version `20261228174705`. The stored statement has the md5 of the file,
  `ffc6899e8d09317e3cd924b7164802b4` (18147 bytes).
- After: `get_tabletop` patched in both schemas, six triggers, the ten helpers executable by their owner only, and none of
  them in the security advisor.
- The published web keeps working with it: it ignores what it does not know in a door, and does not send `restore` or `minis`.

## Left

- The painted doors and the replacements for the objects that do not match (RYT-284, ten sheets in the image queue).
- From the audit, not in this delivery: new kinds of map, thumbnails in the list of scenes, the combat page without a map and
  the preparation of uploaded maps.
- Not tried on a real tablet, phone or television, in Safari, or with a screen reader.

## Interface review

Four rounds of an independent review. Round 1: 2 blockers and 10 majors. Round 2: two majors left. Round 3: one found late, the turn
order scrolled whoever acted out of sight. Round 4: pass, with no blocker or major open. After it one minor was fixed (the rail of tools
was cut in Preparar in windows under 700 px high) and the branch took in RYT-273 and RYT-276; that final version passed, too.

Minors left after it: at 150 % text a notice covers a key for the seconds it lasts (it has its own Undo); at 667 × 375 the fog and
measure strips leave about 95 px of map; the mist ends in a straight edge where the map does; the menus carry the roles that Mantine
gives them.

## Minor fixes, 29 December 2026

- In the light themes the plates over the map kept a light theme's grounds and signals under cream letters. Measured in Parchment: the
  letters of the turn order 1.0 to 1.1 to 1, the name of a face under the pointer 1.4, "Borrar la escena" 2.0, two descriptions of
  switches 2.2. The plates now set a dark theme's own. A sweep of every text, icon and field of the plates finds nothing under 4.5
  (3 for icons) in Parchment and Hearth at 1180, 390 and 844 px: the fight, a creature chosen, Preparar and its five panels.
- In three light themes the focus ring of the buttons over the map was 1.8 to 2.4 to 1, and the board's own ring was brown. They are the
  gold of the other keys now, in every theme.
- What is chosen on the map (a token, an object, a door, a note, an area) has the same gold ring in every theme, now between two dark
  lines. The gold alone gave 1.1 to 1.2 to 1 on the Parchment and Sand grounds, in the dark themes since before.
- "Borrar la escena" opened its question partly out of sight at 1180 × 820. The focus goes to "Cancelar", which shows both keys, and
  comes back to the key on cancelling.
- At 360 px "Campamento base" and "Los subterráneos" sent the modes to a second row. They stay beside the name, which is still read whole;
  "Circunvalación" does from 375 px.
- At 150 % text "Detalle" is whole on the card, down to 320 px, and the keys of the table no longer fade as if more waited behind them.
- Threads: three details its review left open at 150 % text (a card's foot under the keys beside the open column, the notice of
  Reordenar over two cards, a banner over a name) were looked for with ten factions at five sizes and did not show, so nothing was
  changed. One stays: leaving Rytta within half a second of the last arrow loses that move, since a page that closes cannot wait for it.
