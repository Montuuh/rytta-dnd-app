# RYT-218 Live notes and the session draft: validation

Delivery of live notes during play, the chapter draft at session close and the Forge's prose
proposal in the Libro, built from options page round eight (S1–S13 all A except S12 B,
4 December 2026). Decisions in ADR 065, section "Live notes and the session draft".

## Database

- Migration `supabase/migrations/20270119120000_chronicle_live_notes.sql`:
  - `public.chronicle_sessions` and `public.chronicle_session_notes`, RLS on, no client grants.
    Reads go through `get_chronicle_live` and `get_chronicle_session_notes`. Writes go through
    `add_chronicle_live_note`, `delete_chronicle_live_note` and `close_chronicle_session`
    (security definer, `search_path ''`).
  - The first note opens the session for the next episode. Adding is idempotent on the
    client note id. A milestone note saves its fact at once. The close builds one draft through
    `create_chronicle_chapter` and `save_chronicle_chapter`, and a retried close returns the same
    chapter.
  - `chronicle_signals.live_revision` is bumped by shared notes and by a close, never by a DM-only
    note.
  - `delete_my_account` in PRE clears the author columns.
  - Same DDL in `pre`/`pre_private` through `pre_admin.remap`.
- Migration `supabase/migrations/20270120120000_chronicle_prose_ledger.sql`: `ai_reserve` lets an
  active Player with Forge access reserve a streamed `chapter-prose` request, as for `proposal`
  (RYT-221). The function reads the current definition back and widens its one Player condition.
  A definition that no longer holds that condition stops the migration.
- `tests/database/chronicles-live.test.ts` (PGlite), 15 tests:
  - anon, outsiders, inactive members and the DM of another campaign are refused; tables are
    closed to clients; Players are refused while the DM keeps Crónicas from them.
  - Session opening, idempotent sending, sorting by the moment taken (late offline notes
    included), DM-only notes and references kept from Players without a signal.
  - Milestones saved at once and taken back with their note; the close drafts blocks in order
    with DM notes apart and the episode corrected; a new session after the close; validation.
  - Security fixes below: a DM-only session hidden from Players, hidden-later content withheld and
    drafted as DM notes, DM-only deletion after the close, mentions in capitals.
  - `tests/database/ai-ledger.test.ts`, `account-deletion.test.ts` and `pre.test.ts` extended.
  - Full `npm run test:db`: 793/793.
- Security review before production. Fixed:
  - M1: content the DM hides after a note was taken is withheld from Players by the live reads,
    and the close drafts it as DM notes. The DM may take a note away after the close.
  - M2: the prose prompt is always built from the Player view (no DM-only person, fact or
    picture), even when the DM holds the pen.
  - L1: mentions in capitals are read as the same person, so a hidden one is refused.
  - L2: a session holding only DM notes stays out of a Player's sight; the empty paragraph gets a
    random id.
  - L6: deleting your own milestone no longer fails, or tells you, when its person was hidden.
- Accepted security notes:
  - L3: `fact_id` has no composite foreign key; `save_chronicle_fact` refuses a fact of another
    campaign, and `chronicle_facts` has no `unique (campaign_id, id)` to reference.
  - L4: a session filled with long multibyte notes can exceed the chapter body cap at close; the
    DM recovers by skipping notes.
  - L5: the offline queue (DM-only notes included) stays in `localStorage` until sent, the same
    pattern as the Libro's drafts.
- Hosted apply, 4 December 2026, production project `ekscdsmniukuxqjixapu` (PROD and PRE in one
  apply each).
  - Committed LF content: no backslash or non-ASCII characters.
  - `chronicle_live_notes`, version `20261204183541`: md5 `2758f28027e52f696516706945374509`,
    36345 bytes.
  - `chronicle_prose_ledger`, version `20261204183550`: md5 `ec7969e10e82e745513832698da9e9e6`,
    2139 bytes.
  - The statements stored in `supabase_migrations.schema_migrations` have the same md5 and length.
  - RLS, grants (anon none; authenticated only the five RPCs) and the widened `ai_reserve` were
    checked in `public` and `pre`.
  - Advisors: no new findings. The anon notices are the existing RYT-202 media functions.
- Not covered: a hosted run as a real Player or DM session (the PGlite matrix covers those roles).

## Server functions

- `supabase/functions/_shared/ai/chronicle.ts`: the `chapter-prose` request, its prompt and the
  parsing of the answer. `core.ts` and `serve.ts` route it, read the chapter with the caller's
  session and check the pen.
- `tests/functions/ai-chronicle.test.ts`, 4 tests: input schema, request shape (no tools,
  structured answer), numbered blocks with names and no markup, proposal parsing. Function suite:
  41/41.
- Deployed 4 December 2026 with JWT verification: `ai-pre` version 15 and `ai` version 9. All
  nine files match the repository (line endings aside).
- CORS: production answers only rytta.app and PRE only loopback. A POST without auth returns 401.

## Interface

- Unit tests: `src/features/chronicles/domain/live.test.ts`, 11 tests (note building, mentions,
  error codes, composing the prose proposal with the chapter's blocks).
- `tests/e2e/chronicles-live-notes.spec.ts` at 390px and 820px on the production build: 17
  passed, 3 skipped (the ES/EN × Hearth/Parchment matrix runs in full at 390 only).
  - The Libro opens on today's session with the table's notes and the composer; mention
    suggestions; ES/EN × Hearth/Parchment.
  - A Player writes from the Note button; no DM-only note reaches them. Escape and sending give
    focus back to the Note button.
  - A refused note shows its reason in the Note sheet with Descartar only; discarding it clears
    the button's count.
  - Notes taken offline wait on the device, are listed in the sheet, and arrive once, in order.
  - A milestone joins the life line at once, with Undo.
  - The session close drafts one chapter from the chosen notes; the draft holds the milestone.
  - The pen holder asks for prose; nothing is saved until "Usar esta versión"; "Listo" waits
    while a proposal shows.
  - axe (wcag2a/2aa/21aa), horizontal overflow and 44px targets pass in every test.
- Design critique: `docs/evidence/ui-review/ryt-218/critique.md`. 15 findings were fixed before
  the UI review.
- UI review: `docs/evidence/ui-review/ryt-218/review.md`. The first round was CHANGES_REQUIRED:
  - Two blockers: focus was lost when the Note sheet closed, and refused notes could not be dealt
    with from the Note button.
  - Eleven minors: retry offered on final AI refusals, the draft retry label, serif buttons, a
    paid proposal dropped by "Listo", the ribbon over the prose panel at 390, a wrapped action row
    at 820, the placeholder at 150%, a double rule, and copy.
  - All were fixed except finding 12. "Solo DM" deliberately stays on after sending: a DM writing
    secrets keeps writing secrets, which is the safe direction.
  - Focused re-review: PASS on the current source. Both blockers and the minors are resolved,
    checked in the browser at 390 and 820. It raised two new non-blocking minors: the time column
    overlaps the note at 150% text in English (14), and Descartar leaves focus on the page body while
    the sheet stays open (15).
- Captures: `docs/evidence/ui-review/ryt-218/` (`mobile-*` 390px, `tablet-*` 820px).

## Open, not blocking

- UI review minors 14 and 15 (above).
- Notes are signed by account name, not character (the cast is not linked to characters yet).
- "Pedir otra" spends again; the proposal shows what the last one cost.
