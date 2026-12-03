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
- Not tested: a real iPad with Safari (tap behaviour emulated) and screen-reader speech.
