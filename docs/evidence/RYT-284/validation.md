# RYT-284 validation

29 December 2026. Decisions: [ADR 085](../../decisions/085-the-fight-is-run-on-the-map.md). How the pictures are made:
[image queue](../../art-queue.md#pictures-from-gemini).

## What changes

- Every door of a painted map is the painted leaf of its theme, closed and open, on the DM's map, the table, the phones and the
  generator's preview: oak with iron (stone, ice), planks (sandstone, taverns), bronze (temple, marble), stone (crypt, dwarf hold),
  iron (lava), rotten wood (ruins, moss), walnut, and a barricade in caves.
- Braziers, wall torches, levers, idols, thrones, archery targets, tents and magic circles are new, seen from straight above.
  Blue embers and flames light their square in blue; cold coals and the unlit torch in nothing.
- Jambs take the colour of the map's own wall, and a door of a square and a half or more has two leaves.
- Ink maps, and a door picture that does not load, keep the drawn leaf. Uploaded maps keep the DM's marks.

## Pictures

IMG-744 to IMG-753, painted in Gemini (Nano Banana 3) in the author's account and looked at one by one against their criteria. Six of
the ten needed a correction in the conversation: doors too thin, faces on the idols, the front of the thrones (twice), one target in
perspective, the entrance of the tents. Accepted with a leftover: a thin strip of the back under the bar of the thrones, and a narrow
strip of front canvas on three tents.

`scripts/art-queue/from_download.py` takes the magenta out, and the queue's import cuts only the approved sheets: 32 pictures changed,
8 doors were added and the other props stayed byte for byte. The ten took 3 minutes; the whole import had not finished after 15.

## Checks

- PGlite, both schemas: a Player, the table and the DM read the same `setting`; no recipe, seed or invented word goes out; other
  maps give null; a second run of the migration changes nothing. The denial tests of `get_tabletop` still pass with it.
- Unit: every theme with doors has a leaf of its own, every leaf is shipped, and the server lists every theme of the generator.
- The whole unit and database suite passed on the first round (5771 tests), and the tabletop's after the fixes.
- Browser at 390, 820 and 1440, final version: `tabletop`, `map-fight`, `table-screen`, `phone-map` and `encounter-builder`, 258
  passed. Two are new: a door picture that does not load, and a wide door on the table.

## Security review

Safe to apply. Three low findings, all fixed before applying: the kinds and themes are a closed list, an invented kind cannot break
the board, and `docs/security.md` says what goes out.

## Hosted, 29 December 2026

- Rehearsed on the real scenes inside a block that undid itself: only kind and theme went out, with owner, grants and volatility
  unchanged. Production had no scene; the test schema had two.
- Applied as `map_setting`, recorded version `20261229080009`. The stored statement has the md5 of the file,
  `004be6c8766254e12ea5212781c9dac4` (2968 bytes). The helper is executable by its owner only, in both schemas.
- Until the web is published nothing changes: the published client ignores `setting`.

## Left

- The torches the generator paints into the walls are drawn in code, not these pictures.
- Not tried on a real tablet, phone or television, nor on the hosted web.

## Interface review
Two rounds, passed on 29 December 2026 (source `1d5a0acc8e5b8aa01426261dfcc1dcb4e6dc2feae16d57dd1a76ebe3c144a5e8`).

- Round 1 asked for changes: the iron doors were lost on the lava floors, and the generator's preview had no doors when their
  picture failed. Both fixed, with the jambs, the wide doors and the depth of the doors in the browser fixture.
- Left as minor: a closed and a locked door look the same on a phone with the whole map in view; pale circles are faint on snow;
  the lighter iron has a slight rose tint.
- Not reviewed: English, 150 % text, the opening animation, real devices.
