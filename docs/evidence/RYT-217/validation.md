# RYT-217 Libro blocks, notes and the world: validation

Delivery of the book's special blocks, margin and DM notes, and mentions that change the world,
built from options page round seven (B1–B15 all A, 4 December 2026).

## Database

- Migration `supabase/migrations/20270117120000_chronicles_blocks.sql`:
  - The chapter validator accepts six more blocks (dialogue, letter, prophecy, roll, milestone,
    chapter threads), with their attributes checked on every save.
  - Plots and facts are referenced by id, like mentions and pictures: a new one may not be DM-only,
    and one the chapter already had is kept. A dialogue's or roll's speaker counts as a mention.
  - Shared margin notes live in `public.chronicle_book_notes`. DM margin and page notes live in
    `private.chronicle_dm_notes`.
  - `get_chronicle_chapter` returns `notes`, plus `dm_notes` for the DM only (an empty list
    otherwise). Notes are written through `save_chronicle_book_note` and
    `delete_chronicle_book_note`.
  - `delete_my_account` is patched in `public` and in PRE through `pre_admin.remap`.
- `tests/database/chronicles-blocks.test.ts` (PGlite), 7 tests:
  - Note tables are closed to clients; anon is refused every function.
  - Every block is accepted, and malformed ones are refused.
  - New DM-only or foreign plots, facts and speakers are refused; ones the chapter had are kept.
  - The whole table can close a prophecy's plot from an episode.
  - Shared notes for everyone; DM notes and page notes refused to Players. A shared note the DM
    hides gets a new id, so its old id answers as a deleted note's.
  - Outsiders, inactive members and the DM of another campaign are refused.
  - Account deletion clears authorship; notes go with their chapter.
  - Full `npm run test:db`: 777/777.
- Security review before production. Fixed:
  - B1: a hidden note gets a new id.
  - N3: caps of 300 notes per chapter and 5000 per campaign for each kind, counted under the
    campaign lock.
  - Cover regression: with no cover, the kept-picture list held a NULL, which skipped the picture
    check. It now uses `array_remove`.
  - Re-review: PASS.
- Accepted security notes:
  - N1: the same uuid could exist in both note tables only under a cross-campaign race. The DM's
    view then shows one of them. No exposure.
  - N2: re-creating a deleted note started again at revision 1. Fixed for Undo by
    `20270118120000_chronicle_note_restore` (below).
  - N4: `delete_chronicle_book_note` is not idempotent. A retry answers Unavailable, and the
    client reloads.
  - N5: between this apply and the next release, the deployed client rejects a chapter holding a
    new block. Only a crafted RPC call can store one, because the deployed editor cannot insert
    them.
  - N6: `docs/security.md` has no Crónicas section yet. The actor matrices live in the migration
    headers (RYT-213 to RYT-217).
- Hosted apply, 4 December 2026, production project `ekscdsmniukuxqjixapu` (PROD and PRE in one
  apply). Staging lacks the earlier chronicle migrations, as for RYT-216.
  - The committed LF content has no backslash or non-ASCII characters (md5
    `476f429f46f1ae45d8b3f51769686448`, 35361 bytes).
  - A self-rolling-back run of the whole text succeeded first. Its md5 matched, and it created
    the PRE tables and patched `public.delete_my_account`.
  - Applied as `chronicles_blocks` (version `20261204152743`). The statement stored in
    `supabase_migrations.schema_migrations` has the same md5 and length.
  - Both tables exist in `public`/`private` and in `pre`/`pre_private`. The PRE functions are
    remapped (no `public.` reference). Both `delete_my_account` functions clear note authorship.
  - Grants: anon has no table access and no execute, in `public` or `pre`. Authenticated executes
    only the three RPCs and has no table grants.
  - Rolled-back denial check as anon and as an outsider: 14 of 14 refused with 42501
    (`get_chronicle_chapter`, `save_chronicle_book_note` and `delete_chronicle_book_note` in
    public, two `pre` RPCs, and direct reads of both note tables).
  - Advisors on the new objects: only the usual RPC-only notices (RLS without policies, security
    definer RPCs executable by authenticated).
- Not covered: a hosted run as a real Player or DM session (the PGlite matrix covers those roles).

## Interface

- Unit tests:
  - `src/features/chronicles/domain/book-world.test.ts`: a note follows its block. An orphaned
    note shows near its old place, and re-anchors above it. Changes at an episode (appears,
    status, milestone, thread started or ended, plot opened or fulfilled), and the people they
    mark.
  - All six blocks parse. Refused: a natural roll above the die, an unknown die, extra
    attributes, an unknown note colour.
- `tests/e2e/chronicles-blocks.spec.ts` at 390px and 820px on the production build: 8 passed, 1
  skipped (the writing case is tablet only); 17 passed with the full capture matrix.
  - Reading in ES/EN × Hearth/Parchment: every block in its own form, the change mark on mentions,
    "Lo que cambió en este capítulo", shared, DM and orphaned notes. On tablet the index folds into
    a button while notes are shown; on the phone a paragraph mark opens the sheet.
  - A Player's chapter response and page hold no DM note text or id, and no dashed box.
  - Marking a prophecy fulfilled defaults to the chapter's episode 9, sends `closed_episode` 9,
    and Undo reopens it. Escape returns focus to "Marcar cumplida"; after saving, focus is on
    "Reabrir".
  - A note added beside a paragraph is stored on its block, and focus lands on it (on the
    phone, on the paragraph's mark). The orphan re-anchors to the block above, with focus on it. The Notes toggle is remembered across a reload, and the rail comes back.
  - From a mention: a new thread from episode 9. "Cambiar su estado" opens the person card's
    composer on a status from episode 9, with focus on it. A milestone saved there shows an
    Undo notice, whole on screen, whose Undo deletes the fact.
  - Writing: `/tira` inserts a roll stored with its check; `@Ismene` creates the person with
    `first_episode` 9 and the mention reads "Ismene".
  - axe, horizontal overflow and 44px targets are checked on every screen.
- The RYT-216 book spec runs with notes hidden (`rytta.book.notes=off`), since it covers the rail
  and layout without notes. All Crónicas specs: 95 passed, 27 skipped.
- Design critique on the rendered result: `docs/evidence/ui-review/ryt-217/critique.md`.
  - Note rows no longer share the index row class.
  - The letter's grey seal is removed.
  - Versions is icon-only on the phone, so Write is no longer cut off.
  - The dialogue line stays inside its quotation marks in the editor.
  - A person created with @ shows their name at once.
- UI review, first round: CHANGES_REQUIRED (`docs/evidence/ui-review/ryt-217/review.md`). Fixed:
  - Focus returns to the control that opened the fulfil, note and thread dialogs, or to what
    replaced it.
  - Status and milestone from the book use the person card's own composer (no second modal),
    with an Undo notice; the notice's text no longer squeezes its Undo button.
  - Note controls name their paragraph ("1 nota junto a «…»"); the margin is no landmark.
  - Soft links and the add-note mark meet contrast. Blocks clear floats, and with margin notes
    the prophecy card and side pictures stop floating.
  - Remove-block buttons name their block; the milestone reads "Hito de Andy: …".
  - Accepted: the Undo notice's position is the app-wide notifications placement.
- UI review, re-review: PASS on source digest `f1999e15…5551`, with minors the owner then asked
  to fix (4 December 2026):
  - m1: the prophecy card is 200px and balances its state line; "Abierta desde el episodio 6"
    fits on one line (e2e).
  - m4: removing a special block is a trash icon in the block's own corner, named after the
    block, instead of a link under it.
  - m5: the insert menu lists Text and then all six chronicle blocks, so none needs scrolling.
  - n1: note controls name a picture by its caption (or "Foto"), the separator and a milestone
    ("Hito de Andy: …") (e2e, ES and EN).
  - n2: "Nuevo hilo con…" closes with one Escape; the person list does not open on focus, and the
    phone does not raise its keyboard on arrival (e2e).
  - n3: after saving a fact in the person card, focus is on its new life line entry (e2e).
  - n4: undoing a note delete restored it under whoever pressed Undo; fixed in the database
    (below).
  - m6 stays: the Undo notice's position is the app-wide notifications placement.
- Second re-review: CHANGES_REQUIRED. Fixed:
  - NB1: on the phone the trash icon covered the full-width prophecy card in the editor. Every
    block with the icon now keeps room for it; e2e checks the icon never overlaps the card at 390
    and 820.
  - NB2: that room is in rem, so it grows with the text size.
  - NB3: removing a block by keyboard leaves focus in the chapter text (e2e).
  - NB4: a picture block without its own caption is named by the album picture's caption.
- Third re-review: CHANGES_REQUIRED (NB5). Returning focus after removing a block restored the
  editor's previous selection, often a whole other block, so the next key replaced it. Removing
  now deletes the block and leaves a text caret where it stood; e2e types after a keyboard and a
  click removal and checks no other block is lost.
- All Crónicas specs after these fixes: 97 passed.
- Fourth re-review: PASS on source digest `4b7fef8f…6524`. m6 (Undo notice position, app-wide)
  is the one minor left open.
- Migration `supabase/migrations/20270118120000_chronicle_note_restore.sql` (n4 and N2):
  - Deleting a note leaves a tombstone in `private.chronicle_note_tombstones` for a day: id,
    campaign, chapter, kind, revision, author, creation time, who deleted it and a sha256 of the
    text, not the text.
  - When the person who deleted it re-creates that id in the same chapter, of the same kind and
    with the same text, the note gets back its author, creation time and revision plus one;
    `updated_by` is that person. Anything else is a new note by its writer: nobody can put words
    under another person's name or bring back a note someone else deleted.
  - A Player cannot tell a shared note the DM hid from one the DM deleted: both answer the same.
  - A retried Undo answers with the same note. A create under an id ends its tombstone; another
    campaign cannot replace one. Tombstones older than a day are ignored and pruned on the
    campaign's next note write. `delete_my_account` clears their user ids in public and PRE.
  - PGlite covers each of these, and that the table is closed to clients. `npm run test:db`:
    778/778.
  - Security review: CHANGES_REQUIRED first (M1: a Player could tell a hidden note from a deleted
    one by re-creating it; L1 to L5), all fixed as above; re-review PASS.
  - Hosted apply, 4 December 2026, production project `ekscdsmniukuxqjixapu` (PROD and PRE):
    no earlier version or table existed. A self-rolling-back run of the whole text succeeded with
    the same md5 (`59076602570e156358fb3144dab711ed`, 18037 bytes), then it was applied as
    `chronicle_note_restore` (version `20261204164940`) with the same md5 stored.
  - Both tombstone tables exist with RLS on and no client access; the PRE functions hold no
    `public.` reference; both `delete_my_account` functions clear `created_by` and `deleted_by`.
    Anon has no execute on the note RPCs in `public` or `pre`; authenticated keeps execute.
  - Rolled-back denial check as anon and as an outsider: 10 of 10 refused with 42501 (reads of
    both tombstone tables, `delete_chronicle_book_note` in public and pre, and
    `save_chronicle_book_note`). Advisors on the new objects: only the usual RPC-only notices.
- All Crónicas specs after the fixes: 93 passed, 27 skipped. Two desktop map cases timed out at
  cold start under load and passed when rerun alone.
- Captures: `docs/evidence/ui-review/ryt-217/`.
