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

Minors left: at 150 % text some notices cover a key and "Detalle" is cut on the card; at 667 × 375 the fog and measure strips leave
about 95 px of map; the mist ends in a straight edge where the map does; the menus carry the roles that Mantine gives them.
