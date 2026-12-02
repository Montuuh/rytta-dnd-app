# RYT-204 validation

Bestiary list and cards views, a pack filter and a stat block that holds long values.

## Decisions (owner, 1 December 2026: every recommended option)

- P1: list/cards toggle as two glyph segments beside Filters, remembered on the device.
- P2: plate cards: picture, name, kind, AC and HP on a ruled foot, CR seal on the picture.
- P3: from 48em a workspace: the search stays put, the list and the stat block share one
  height and scroll on their own; the page itself does not scroll.
- P4: the stat block beside the list has a close button; a second tap on the open row closes it.
- P5: from the cards a creature opens in a side sheet over the grid.
- P6: the stat block opens beside the list only when a 20rem list and a 24rem stat block fit;
  otherwise a side sheet (tablets, narrow laptops, large text). Phones keep the full screen sheet.
- P7: a Packs section in Filters (several packs only), multi-select with counts; Source keeps
  Campaign, All, Own and Favourites.
- P8: AC, HP or initiative longer than a strip cell stacks in two columns, each long value on a
  row of its own (summoned spirits of Tasha's and Xanathar's).
- P9-P13: view per device; pack name on the card when several packs; favourite mark beside the
  name; letter and CR headings with the jump strip in the cards; the comparison toggle on cards.
- Phones: the Filters button shows its glyph only, so search, view and Filters share one row.

- The workspace needs the window to hold the Command Center menu as well: a short window
  (1024x768, 1366x768), large text or a box under 16rem flows with the page instead, as on a
  phone, with the search row, the index row and the open stat block pinned.

## Checks (1 December 2026)

- `npm run check:fast` (typecheck, lint, architecture, docs, private, paintings) and
  `npm run build`: pass.
- Unit tests: 1529 of 1530 pass, including `catalog.test.ts` (pack filter: combined packs,
  campaign versions stay in their pack) and `core-spans.test.ts` (plain numbers keep the strip;
  long AC, HP or initiative take their own row; short values pair up). The one failure is
  `tests/database/account-deletion.test.ts`, caused by an uncommitted migration of another
  delivery in the same working tree (`pre_private.ai_refusals`); it is not part of this change.
- E2E on identity-desktop, identity-tablet and identity-mobile: bestiary, bestiary-official,
  list-scroll, overlay-back, encounter-builder (185 passed, 28 skipped by design) and combat,
  quick-switcher, media-fallback, network-budget, campaign-content (pass). New or reworked:
  the cards spec (plates, headings and jump strip, side sheet at every width, Escape back to
  the card, Right arrow, the view kept after a reload, axe, 44px targets) and the width spec
  (beside the list only from a 45rem panel, close button, second tap, equal box heights, page
  not scrolling; side sheet otherwise).
- Fixture captures with Tasha's Aberrant Spirit injected into a second pack: `spirit-`, `list-`
  and `cards-` in both themes at 390, 820, 1280x800 and 1920x1080, and `filters-` at each size.
  AC, HP, initiative and speed read whole at every size.
- Design critique: one pass over the rendered captures. The design detector found nothing in
  the changed files; its page-level scan needs a signed-in page and did not run.
- UI review: CHANGES_REQUIRED (page scroll under the 24rem floor, jump landing 86px low, rows
  showing above the index row, card arrows across groups), all fixed; re-review PASS on the
  source snapshot b6be3c67.

## Not covered

- Hosted Supabase: no database change in this delivery.
- Real touch devices (Safari on iPad), browser zoom, screen readers.
- Open notes from the review: focus falls to the page when a resize switches between the
  workspace and the flowing page with a creature open; inside an encounter with a comparison
  at 1280x800 the boxes are about 260px tall (a foldable comparison would give room back).
