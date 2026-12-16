# RYT-230 validation

Portraits: the whole picture on the DM party plate, a picture window over the page instead of
full screen, and an edit panel with the art prompt.

## Decisions

The owner chose every recommended option on the options page (16 December 2026): P1 A, P2 A,
P3 A and P4 A.

- The DM plate shows a 96px square portrait, whole, beside the name, class, Player and the
  menu; vitals and counters sit below.
- `PictureWindow` (`src/shared/ui/picture-window.tsx`) is one centred window at every size, with
  a margin on phones. Character portraits, creature art and item pictures use it; «Ver en
  grande» opens the zoom viewer above it. Escape closes the zoom first, then the window.
- In edit, the window offers Change portrait, Remove portrait (in-place question) and Copy art
  prompt with the character's species, class and appearance. Without a portrait the camera
  opens the same window with Add portrait and the prompt.
- The remove question lies over the foot of the picture and the art prompt stays, so the
  window keeps its height and Keep lands exactly where Remove was. Window actions are two
  equal columns from 36em and one column on phones.
- The creature window is no longer full screen on phones.

## Checks

- `npm run check`: exit 0 (2054 unit tests).
- e2e on identity-mobile, identity-tablet and identity-desktop: `bestiary`, `overlay-back`,
  `campaign-items`, `shops`, `inventory`, `level-up`, `character-sheet`, `quick-switcher`,
  `identity`, `characters`: 762 passed, 2 failed (the inventory portrait test still expected
  the old image role; updated, then passed on mobile and tablet). `combat`, `item-proposals`,
  `ai-forge` and `pack-images` passed in an earlier run of this delivery.
- New or changed tests: the empty camera opens the window with Add portrait and the prompt;
  the window is narrower than the screen; the zoom opens from View larger; a double tap on
  Remove keeps the portrait.
- Captures: `docs/evidence/ui-review/ryt-230/` (390 and 820; es Hearth, en Parchment).

## UI review

- The first review passed with six minor findings. The block's manual prompt now spans the
  full width, English says "image" throughout, the strip's empty status line takes no room,
  and the captures were regenerated. Two findings are recorded as decisions: the empty window
  shows the plate's initials, and the strip appears only once the party has a character.
- The focused re-review passed (fingerprint `62a8dd39`); the report is kept locally with the
  review captures.

- Release run: without the class emblem, the DM plate initials had lost the round disc the
  emblem occupies (RYT-200 media fallback test). The DM face joins the disc rule of the other
  plates, so the initials and the emblem share one 56px box again and the emblem wears the
  same edge as on every other plate. A third focused review passed.

## Not tested

- A real touch device and a screen reader.
- Hosted data: the runs used the e2e fixture backend.
