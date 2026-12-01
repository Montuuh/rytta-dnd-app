# RYT-200 validation

Painted tiles fall back to initials or icons when the media host does not answer.

## Finding

Since RYT-198 the SRD and Rytta basics paintings come from `media.rytta.app` and private files
from `files.rytta.app`, origins that can fail (network filter, DNS, an R2 incident) while the app
itself loads. The UI review of RYT-198 (finding 1) saw the party plates show the browser's
broken-image glyph where the bard emblem was. Several `<img>` that draw a painting or a private
file had no `onError`: the class emblem on portrait plates, portraits, tokens and the class
picker, the campaign content and library entry thumbs, the library entry picture, the item icon's
painting, the shop thumb, the pack cover and the tabletop scene, story and card pictures.

## Change

- `usePicture(...candidates)` (`src/shared/ui/use-picture.ts`) is the one mechanism: it returns
  the first candidate address that has not failed to load here and the `onError` of the `<img>`
  that shows it. A failed address is dropped for good (no retry loop); the next candidate takes
  its place, and with none left the tile draws what it shows without a picture, in the same box.
- Chains, in the order the tiles already used:
  - class emblem (portrait plate, portrait, token badge, class picker): emblem, then the class
    initials, the monogram or the book glyph;
  - creature token and specimen plate: the campaign's image, the SRD painting, then the creature
    type glyph or monogram; the DM's creature detail in a fight keeps the creature's token once no
    image is left to show (UI review F1), instead of an empty plate that opened an empty viewer;
  - item icon: the campaign's upload, the pack picture, the item painting, the category painting,
    then the category icon;
  - campaign content and library entry thumbs: the pack picture, the SRD painting, the item
    category painting, then the kind glyph or the empty-frame icon; the library entry form shows
    the same chain at full size;
  - shop banner and thumb: the shop's picture, then its type's painting; pack cover: the cover,
    then the pack's initial; tabletop scene plate, story card and card form: the picture, or none
    (the story card drops its picture column).
- The private picture is still awaited before a painting is tried, so a painting never flashes
  first (the shop thumb now waits too, UI review F2). Nothing changes when the hosts answer: the same addresses at the same sizes.
- The `artUrl` comment's example now names a file that is still under `public/art`.

## Design flow

A fix of an existing state with no new UI: phases 1-2 (brief and refinement) were skipped, as
the flow allows for a single bug. Every fallback reuses what the tile already showed without a
picture. Design analysis on the rendered result: the design detector found nothing in the changed
files; the fallback captures keep each tile's box, ring and hierarchy (initials in the plate's
ring, the type glyph in the hex token, the category painting on the shelf, the empty-frame icon in
library rows).

## Checks

- `tests/e2e/media-fallback.spec.ts` (identity-tablet 820 px, identity-mobile 390 px): for the
  party, bestiary, shop, library and DM combat screens it first serves the media hosts with a stand-in
  picture (no internet needed) and records each tile's box, then refuses `media.rytta.app`,
  `files.rytta.app` and the fixture's private file reads and reloads. It checks the fallback
  (initial `A`, the creature glyph, the consumable category painting and the shop type painting,
  the weapon category painting in the library row and form, the empty-frame icon for classes, the
  creature token in the combat detail), that the refused hosts were asked, that no image in the
  document is broken and none shown on screen still points at a refused host, that each tile keeps its size, and the usual audit (overflow,
  touch targets, axe). 10 passed.
- The same spec against the previous `portrait-plate.tsx`, `item-icon.tsx`, `entry-image.tsx`
  and `entry-picture.ts`: the party, shop and library tests fail (the bestiary token already fell
  back), so the spec catches the regression.

## Evidence

Fallback captures with the hosts refused, at `identity-mobile` (390 px) and `identity-tablet`
(820 px):

- dark theme, Spanish, full page (from the spec with `RYT_CAPTURE=1`): `party-unreachable-*`,
  `bestiary-unreachable-*`, `shop-unreachable-*`, `library-items-unreachable-*`,
  `library-classes-unreachable-*`, `combat-unreachable-*`;
- light theme, English, viewport: `party-unreachable-light-en-*`, `shop-unreachable-light-en-*`,
  `library-classes-unreachable-light-en-*`.

Related specs (identity-tablet and identity-mobile, own build on port 4196): media-fallback,
characters, roster, character-sheet, combat, bestiary, shops, inventory, campaign-items, library,
pack-images, campaign-content, tabletop, rest, magic-items, pack-classes, pack-items, trades and
table-screen: 741 passed, 65 skipped by the language and theme matrix, none failed.
`npm run check`: 1475 unit tests and the build pass. After the UI review fixes (F1, F2):
media-fallback, combat, shops and bestiary at 390 and 820 px, 187 passed and 15 skipped by the
matrix; `npm run check` again 1475 unit tests and the build.

## UI review

Independent UI review: first pass CHANGES_REQUIRED (F1, the empty creature plate in the DM's
combat detail; F2, the shop thumb's painting before its own picture), both fixed; re-review PASS
on 1 December 2026. Left as advisories: F3 (SRD class rows in the library show the empty-frame
icon), F4 (an entry's form shows the empty frame when its own pack picture fails, its row the
painting), F5 (the class picker shows twelve identical book glyphs), F6 (when a slow host finally
fails, the combat detail header changes once from the 112 px plate, 88 px on phones, to the 72 px
token; with an immediate refusal it happens before the first paint).

## Untested

- The tabletop scene, story and card pictures were not opened with the hosts refused (code
  inspection only); the class picker, the combat emblem badge, pack covers and campaign content
  thumbs were checked in the browser by the UI review, not by the spec.
- Real devices and a real DNS or R2 failure (the spec aborts requests in the browser).
