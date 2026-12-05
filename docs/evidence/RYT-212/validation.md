# RYT-212 validation

Opened on 2 December 2026; the owner answered its options page on 3 December 2026 (every
recommended option: apply and undo, categories and shops, ends when the DM ends it, one optional
line for Players, a "Market" section in the Treasury, four templates, -75 % to +300 %, events
multiply). Implemented on 3 December 2026; independent UI review PASS on its second round.

## Database

- Migration `supabase/migrations/20270109120000_market_events.sql`: `market_events` and
  `market_listing_state` (RLS on, no client grants), `start_market_event`, `end_market_event` and
  `get_shop_market_notes`; the snapshot gains the events and the listing state. Applied to PRE and
  to production (md5 `7817e13164bdfe406cb8249722c609bb`).
- `tests/database/market-events.test.ts` (PGlite): denial tests (anon, outsider, Player,
  cross-campaign DM); two events multiply (+50 % then +20 % = x1.8); ending restores only listings
  still at the event price and keeps a hand edit; ending one of two events; stock writes are not hand
  edits; replay; the 20 active and 200 total quotas; Players read only the line of a shop they see.

## Interface

- Unit tests: `src/features/economy/domain/market.test.ts` (templates, preview, stacking, end
  preview with the kept rows) and `src/shared/lib/market-pricing.test.ts`.
- `tests/e2e/market.spec.ts` at 390px and 820px, both languages and themes: starting from a template
  with the preview, the active row, ending with the prices that return and those that stay, Escape
  and focus, a failed start and its retry, whole-row template targets, 150 % text, a template never
  overwriting the DM's notice or switch, press-and-hold to +300 %, axe and 44px targets, and a Player
  reading the line without any percent.
- Captures: the `*.png` files in this folder.

## Not tested

- The interface against hosted Supabase, the 20-event limit and end-dialog errors in the browser, a
  real screen reader and iOS Safari.

## Combined Treasury review (RYT-208–212, 3 December 2026)

- One final independent UI review of the five deliveries together passed on its fourth round. It
  fixed the gold desk at the top of the panel, the action names that say which promise they pay or
  open, the Stepper that stops announcing while it repeats, and focus after a slip leaves.
- A slip that leaves after a fix or a paid promise gives focus back to the next slip and keeps it
  in view, only when the slip or the sheet it opened held focus. Closing the fold with a tap,
  where Safari does not focus, moves neither focus nor the page.
- `npm run check`: 196 files, 1783 tests and the build pass. Treasury, fixes, gold, reward and
  market e2e at 390 and 820: 137 passed, 11 skipped by the matrix limit.
- Slips that leave after a charter save keep focus on "Cambiar la carta económica", even when the
  DM was on a slip before (treasury.spec, 390 and 820).
- Hosted production, 3 December 2026, in rolled-back transactions: anon has no execute on any of
  the 19 economy, gold and market functions, and every one is security definer with a pinned
  search path. An authenticated outsider gets `42501 Forbidden` from the snapshot, the gold
  journal, the market notes, starting an event, giving gold and saving the charter. The
  campaign's DM reads the snapshot with its market and gold fields, the journal and the notes.
  The five new tables have RLS on and no grants to anon or authenticated.
- With a wider system font (CI's Linux fonts, Verdana locally) the reward sheet's "Añadir
  objetos" wraps inside its button, centred; the closing buttons keep one row and at least half
  of the first recipient shows above the footer, the list scrolling for the rest.
- WebKit (Playwright, iPhone 13 and iPad Mini profiles, 390 and 820): 133 of 141 economy specs
  pass in one full run; seven assume the test engine (WebKit has no clipboard-write permission,
  and one check reads the project name), and one was a load flake that passed on repeat.
  Chromium passes all 141. WebKit found three focus races, now fixed, each with a unit test:
  - Escape right after opening the charter, a new market event or "It is intended" left focus
    on the page. The return now waits for the sheet even when it mounts after the close
    (`focusWhenReady` reads a selector each frame); an e2e test covers it in both engines. The
    "It is intended" check (`treasury.spec.ts:173`) failed 11 of 20 runs in WebKit before and
    passed 99 of 100 after.
  - A tap does not focus the button it hits, and a click on the DM panel focuses the panel, so
    the gold, reward and promise sheets now remember the control that was pressed (`openerOf`),
    and focus that an overlay hands back to a region around the target is taken back.
  - A return still in its short hold window pulled focus back when the DM tapped the next control
    at once; any press now ends it.
- Seen in WebKit and already present before this delivery, left for a separate check on a real
  device: closing "New event" with the keyboard sometimes scrolls the panel to the top, leaving
  the focused button off screen (phone, 4 of 15 runs); `fixes.spec.ts:470` sometimes measures
  1.19:1 contrast on "Merge and keep" mid-animation at 390 (1 of 4 runs).
- Not tested: a real iPad or iPhone, and screen-reader speech.

## Acceptance (3 December 2026)

The owner accepted RYT-208 to RYT-212 as Done after the combined UI review passed (Re-review 8)
and CI on `next` was green, without a check on a real iPhone or iPad or with VoiceOver. Those
layers stay untested. A WebKit accessibility-tree read at 390 px named every finding, purse
meter (value and status), section and dialog control.
