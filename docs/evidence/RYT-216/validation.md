# RYT-216 Libro: validation

Delivery of the book of Crónicas, built from options page round six (L1–L12 all A, 4 December 2026).
The editor uses Tiptap 3 directly (StarterKit trimmed to the book's nodes, UniqueID, Placeholder,
Mention by id, Suggestion, BubbleMenu, DragHandle); `@mantine/tiptap` was not needed.

## Database

- Migration `supabase/migrations/20270116120000_chronicles_book.sql`: chapters and parts in one
  running order, versions, the single-writer pen (writer, last seen, a request and a two-minute
  handover), album picture references, caps (30 MB a campaign, 120 MB an owner), the
  `chronicle_signals.book_revision` signal and the `delete_my_account` patch, in `public` and in
  PRE through `pre_admin.remap`. The server validates the document against the book's nodes,
  attributes and marks and refuses anything else.
- `tests/database/chronicles-book.test.ts` (PGlite), 17 tests: tables closed to clients and anon
  out of every function; outsiders and the DM of another campaign refused everywhere; idempotent
  create holding the pen; one writer saves while others read, ask and take an idle pen; unknown
  node, attribute or mark refused; DM-only people and pictures kept out of mentions and of a
  Player's pictures; versions grouped per writer and day, restore of yesterday's logged as a new
  version; the DM takes any pen; a Player cannot bring back a hidden mention, picture or cover by
  save or restore; size cap; order of parts and chapters, stale or partial orders refused; only
  the DM deletes a chapter; only the book signal moves; module switched off closes the book;
  account and campaign deletion; a save without a cover keeps a cover the writer cannot see. With
  `account-deletion` and `pre`: 36/36.

- Security review before production: nothing blocking. Fixed before the apply: a Player saving a
  chapter whose cover the DM hid since no longer erases it (new test), and the per-owner cap takes
  an owner lock so saves in two campaigns of one owner cannot both pass it.
- Hosted, 4 December 2026, applied from the committed LF content (md5
  `70df92e967b9fec343e5157cb2a0e76b`, 58196 bytes) sent in ten checked parts and stored as the
  migration's statement in `supabase_migrations.schema_migrations` (md5 matches):
  - Staging (`lynyorwnfpzhvlyjqqxr`) was not used: it lacks the `chronicles_album` and
    `chronicles_threads` migrations the book depends on. Instead, a self-rolling-back run of the
    whole migration in the production project succeeded first (PROD and PRE tables, PRE functions
    and both `delete_my_account` patches present).
  - Production project (`ekscdsmniukuxqjixapu`), PROD and PRE in one apply: 12 RPCs in `public`
    and in `pre`, 15 helpers in `private` and in `pre_private`, all with `search_path` pinned; no
    anon execute; no authenticated execute on helpers; RLS on all ten tables and no client table
    grants; `chronicle_signals.book_revision` in both schemas. A rolled-back check as anon and as an
    outsider was denied 10 of 10 times (`get_chronicle_book`, `create_chronicle_chapter`,
    `pre.get_chronicle_book`, direct reads of chapters and parts). Advisors: only the usual
    RPC-only notices (RLS without policies, security definer RPCs executable by authenticated).

## Interface

- Unit tests: `src/features/chronicles/domain/book.test.ts` and `ui/book-extensions.test.ts`
  (index order and numbers, moves, next episode, chapter words, the pen with clock skew, word and
  block diffs by id, mentions read by their current name, local drafts, error codes, a pasted
  document reduced to the schema).
- `tests/e2e/chronicles-book.spec.ts` at 390px and 820px on the production build: 15 passed.
  Reading (ES/EN × Hearth/Parchment at 390px), mentions opening the person card, versions with
  insertions and deletions, Escribir taking the pen, autosave, an @ mention stored by id, the
  picture's "…" menu, `/` on tablet and the + sheet on phone, a paste reduced to the schema,
  Listo releasing the pen, the local draft restored and discarded, another writer's ribbon and
  notice with Pedir el turno, the empty book creating chapter 1 dated today with the cursor in the
  title, the index moving chapters, starting a part and the DM deleting a chapter; axe and 44px
  targets on every screen (inline mentions use the WCAG 2.5.8 inline exception).
- Design critique on the rendered result: generic boxed tools in write mode moved behind one "…"
  menu per picture and cover, the `/` and `@` lists announced through a live region, the phone
  caption field no longer pushes its tools out of the column, the phone index drawer full height.
- Captures: the `*.png` files in this folder.
- Independent UI review, four rounds on 4 December 2026: the first and two re-reviews asked for
  changes (among them the picture beside the text never floating at 820px and focus lost after
  removing the cover or a picture), all fixed; the third re-review passed on 390px, 768px, 820px
  and 1024px, both themes, ES/EN and 150% text. Two minor notes stay open: a narrow tablet or large
  text still offers the left/right choice of a picture that cannot float there, and at 820px the
  caption field beside a floating picture cuts long placeholder captions.

## Not covered

- Hosted realtime of the book signal, PostgREST end to end and a real second device holding the
  pen were not exercised; the e2e uses the fixture server.
