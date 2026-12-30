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

- Not tried on a real tablet, phone or television, nor on the hosted web.

## Interface review
Two rounds, passed on 29 December 2026 (source `1d5a0acc8e5b8aa01426261dfcc1dcb4e6dc2feae16d57dd1a76ebe3c144a5e8`).

- Round 1 asked for changes: the iron doors were lost on the lava floors, and the generator's preview had no doors when their
  picture failed. Both fixed, with the jambs, the wide doors and the depth of the doors in the browser fixture.
- Left as minor, and fixed the next day (below): a closed and a locked door look the same on a phone with the whole map in view;
  pale circles are faint on snow; the lighter iron has a slight rose tint.
- Not reviewed: English, 150 % text, the opening animation, real devices.

## Small faults, 30 December 2026

- A locked door carries its padlock at about 12 px or more on every map (DM, Players, table and projection), however far it is
  zoomed out, and upright on any wall. Uploaded maps show the same padlock instead of a dot, and the S of a
  secret door keeps the same least size, beside the padlock when it is also locked.
- The torches on the walls of generated dungeons and crypts are the painted ones, with their coals in the colour of the light (warm,
  blue, green, violet). If the picture does not load they are drawn as before. They
  leave the places an object covers. Maps already created keep the picture they have.
- The iron doors are grey: the red of the sheet goes before it is lightened.
- Magic circles have a thin dark edge that keeps chalk and brass on snow and pale marble.
- No new picture was asked for: the same sheets (`props/torch-1`, `props/door-1`, `effects/magic-circles`) were cut again. Only the iron
  door and the four circles changed; the two wall lights are new files.

Checks on the final version: the browser tests of the tabletop, the fight on the map, the table screen, the phone map, the encounter
builder and the materials, 295 passed; two new tests (the padlock's size on the map and the table, and torches that no object covers).

Interface review, two more rounds, passed on 30 December 2026 (source
`b79975d8e5516cf0a0983bf412fcba96c0ae23a3faa406584d8b22005a95cc71`). The first found the padlock tiny outside the phones, the S over
the padlock and covered torches; all fixed. Left: two secret and locked doors in neighbouring squares overlap their signs on a phone
until the map is zoomed in. Not reviewed: English, 150 % text, the light theme, real devices.
