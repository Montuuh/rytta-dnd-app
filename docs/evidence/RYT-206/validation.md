# RYT-206 validation

Item storeroom across the full width with list, table and cards views, an item pane, and a
stepped item form; the scroll lock no longer shifts the page; the item Forge keeps the English
name.

## Decisions (owner, 2 December 2026)

- P1 A: the storeroom has no width cap. From a panel of 832px the open item sits in a pane
  beside the items (sticky under the toolbar, its own scroll); ↑/↓ (and ←/→ between cards) move
  the open item; Escape closes it. Narrower panels open a side sheet (tablets) or a bottom sheet
  (phones).
- P2 A: list, table and cards, toggled by three icons beside the search and remembered on the
  device (`rytta-store-view`; the old `grid` value reads as cards). Phones offer list and cards.
- P3 B: New item is the toolbar's filled action with a chevron for the other ways to create
  (blank, from an existing item, describe with AI when the campaign has the Forge, import from
  text or photo). Share loot sits beside it in outline; on phones it rides above the bottom bar.
  The ··· menu keeps Import items and Manage catalogue.
- P4 A: Sort is a menu beside Filters (name, category, rarity, price, weight; ascending or
  descending), named by the order in force and remembered (`rytta-store-order`). In the table,
  each heading sorts and a second press reverses it. "Recently added" was dropped: definitions
  carry no creation time.
- P5 A: category tabs with counts under the toolbar; Filters keeps rarity, price (all, priced,
  without price) and templates only.
- P6 A: the item shows a large picture (upload, pack picture or category painting), the second
  language name, category, rarity and slot, the description, properties, weight and price, then
  Give, Edit and ···.
- P7 A, P8 A, P9 A, P11 A, P12 A: the item form is a wide window (920px) with the live card in a
  column beside it, a full screen on phones; three steps: name and picture (both languages side
  by side, tabs on phones, image and Copy art prompt), type and rules, value and delivery
  (Player proposals: quantity and price). A new item moves on with Next and Back; Enter moves on
  too; visited steps stay reachable. Editing, proposal review and a Forge draft open any step and
  save from any step.
- P10 A: a new storeroom item first chooses how to start (blank, from an existing item, describe
  with AI). Editors opened from places that already offered the choice (shops, the character's
  Add item) start blank.
- Owner comment: Copy art prompt stays next to the picture on the first step.

## Fixes in the same delivery

- `html { scrollbar-gutter: stable }` already reserves the scrollbar; the scroll lock of every
  Mantine modal and drawer added the scrollbar width again as a body margin and pushed the page
  left. `html body[data-scroll-locked] { margin-right: 0 !important }` cancels it; the lock itself
  (overflow hidden) stays.
- The item Forge for a campaign wrote one language and left `name_en` empty; the request now
  asks for both names (`supabase/functions/_shared/ai/forge.ts`), and `toDefinition` keeps both
  names even when only one description exists (the missing description falls back to the
  written one). Deployed with the redesign (owner, 2 December 2026): `ai-pre` version 13 and `ai`
  version 7 on `ekscdsmniukuxqjixapu`, verify_jwt on; the deployed source of both equals commit
  `ff0ca1ff` byte for byte, file by file (8 files each). Both answer a CORS preflight with 204 and
  refuse a request without a session (401).

## Checks (2 December 2026)

- `npm run check:fast`: typecheck, lint and architecture pass; `check:docs` stops on
  `docs/evidence/RYT-205/validation.md`, missing for RYT-205 of a parallel session in the same
  working tree (not this delivery).
- Unit tests: 1536 of 1536 pass, including `store-order.test.ts` (order both ways, unpriced last,
  filters, remembered values), `convert.test.ts` (English name kept with a Spanish-only
  description) and `tests/functions/ai-forge.test.ts` (both names requested).
- E2E (identity-desktop, identity-tablet, identity-mobile; a private config on its own port while
  another session ran its suite): campaign-items, inventory, quick-switcher, ai-forge, shops,
  pack-items, overlay-back and characters pass. identity.spec failed in a burst at cold start
  under load and passes 65 of 65 on identity-desktop with two workers.
- New or reworked e2e: category tabs, Sort menu, Filters by rarity and price, cards remembered
  after reload; the forge across steps; a Player proposal reaching its price on the last step;
  starting from an existing item; the item described by the Forge opening with its English name.
- Captures: `docs/evidence/ui-review/ryt-206/` at 390, 820 and 1440px, dark and light, ES and EN.

## UI review round 1 (CHANGES_REQUIRED) and fixes

Report: `docs/evidence/ui-review/ryt-206/review.md`.

- B1 Enter did not move a new item on: Next is the form's submit button while a new item has
  steps left; e2e presses Enter in the name.
- B2 focus fell to the page between ways to start: each phase focuses what it shows first (the
  first way, the search, the description, the name); e2e checks the name has focus.
- B3 Escape in the pane's ··· menu closed the pane: the list's Escape handler only takes keys
  from the items.
- M1 table names broke inside words: the name wraps at words with a 12em minimum and the
  template mark inline; below 40em of results the category column hides (the tabs say it).
- M2 the form kept two columns at tablet width with large text: container queries in em decide
  the card column (52em of window), the language columns (34em) and the rarity row (36em); step
  names wrap at words and narrow forms name only the current step.
- M3 three toolbar rows: two-row toolbars (below a 1120px panel and on phones) show Sort as its
  glyph and New item as "Nuevo", so the second row holds Sort, Filters, Share loot and New.
- m1 Escape returns to the item the arrows reached; m2 one row only from a 1120px panel, with the
  search at 16rem or more; m3 Give, Edit and ··· stay at the pane's foot, picture 140px; m4 steps
  keep one height and the footer says what is missing in place of "Paso n de 3"; m5 phones focus
  the step, not the weight field; m6 Sort is a dialog with two radio groups; m7 an untouched copy
  closes without asking; m8 `docs/design-system.md` records the new primary action and layout.
- n2 the search after "From an existing item" drops its hint; n3 the second description's hint
  sits under its field; n5 unused keys removed. n4 kept: the owner chose "Cartas" (P2 A). n6
  (Mantine modal banner) predates this delivery.
- E2E after the fixes: campaign-items, inventory, quick-switcher, ai-forge, shops, pack-items,
  overlay-back and characters on identity-desktop, -tablet and -mobile: 313 passed, 25 skipped
  by design.

## UI review rounds 2 and 3

- Round 2 (CHANGES_REQUIRED): the blockers held; new findings R1 (compact steps out of order),
  R2 (the footer still moved between steps), R3 (Sort lost its label on every desktop). Fixed:
  compact steps in natural order with 44px number buttons; the form has one height with the
  steps scrolling inside and the footer pinned (the last footer button stays at y=768 on all
  three steps at 1440x900); only panels under 700px go compact, so desktops read "⇅ Nombre" and
  keep "Nuevo objeto" unstretched; the Sort radios answer on their whole 44px row; in the pane
  Give, Edit and ··· come under the title; category tiles keep their labels at 150%; touch
  screens (pointer: coarse) focus the step instead of its first field.
- Round 3: **PASS** on fingerprint `c6cfca7bf3f5aa5006f46f0c95b7e0cada2598782e9f6f3560c5561a39a126d3`
  (it also covered the uncommitted bestiary work of RYT-205 in the same tree).
- Reviewer follow-ups, not blocking: at 820px with 150% text the table scrolls sideways for
  Weight and Price and the toolbar takes four rows (hide Weight below ~30em of table; dock Share
  loot below ~40em of panel); a double click on Next on step 1 now reaches step 3 (ignore a
  second press within 300ms of a step change); the weight and value steppers start at different
  heights on step 3.
- E2E after round 2 fixes: 313 passed, 25 skipped by design (same specs and projects).

## Release (2 December 2026)

- Released with RYT-205 in pull request 50, merge commit 33f646fb; rytta.app serves build
  `33f646fb99e4` (version.json, built 16:36 UTC). CI on the merge: checks and the four e2e shards
  pass. Between the review and the merge only formatting changed in three RYT-206 files.
- The served bundles carry the storeroom views, the stepped form and the scroll-lock rule.
- On rytta.app, signed in as the admin DM of a campaign with an empty storeroom, at 1440px: the
  toolbar, the empty state and the "how do you want to start" window render, Escape closes it,
  no console errors. Nothing was created. The campaign has no Forge, so "Describe with AI" was not
  offered there.
- Functions `ai-pre` 13 and `ai` 7 were deployed before the merge (see above).

## Not tested

- A live Forge request through the deployed functions (it needs a signed-in DM and spends credit);
  the unit test covers the request text and the e2e test the form with a Spanish-only draft.
- A desktop with a classic scrollbar in a real browser: headless Chromium uses overlay
  scrollbars, so the removed body margin was checked by computed style (0px while locked).
