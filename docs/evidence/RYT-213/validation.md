# RYT-213 validation

Started on 3 December 2026 after the third Crónicas options page (R1–R9, all recommended options,
`docs/chronicles-design.md` section 5). Implemented on 3 December 2026; independent UI review PASS
on its second round.

## Database

- Migration `supabase/migrations/20270110120000_chronicles_cast.sql` (ADR 065):
  `chronicle_episodes`, `chronicle_people`, `chronicle_facts` and `chronicle_signals` in `public`,
  `chronicle_notes` and `chronicle_revisions` in `private`. RLS is on everywhere and no table has a
  client grant except `chronicle_signals` (SELECT for authenticated, one secret-free row per
  campaign, followed by realtime). Eleven RPCs: `get_chronicles`, `save_chronicle_episode`,
  `delete_chronicle_episode` (DM), `save_chronicle_person`, `archive_chronicle_person`,
  `save_chronicle_note` (DM), `save_chronicle_fact`, `delete_chronicle_fact`,
  `list_chronicle_history`, `list_chronicle_person_history` and `restore_chronicle_revision`.
  `delete_my_account` clears chronicle authors in `public` and `pre`.
- Visibility: a person, status or milestone marked DM only never leaves the server for a Player,
  nor does its history. Hiding an element marks its whole earlier history (and a person's facts'
  history) DM only; a deleted element is as visible as its last logged state. The signal does not
  move for changes a Player cannot see.
- `tests/database/chronicles.test.ts` (PGlite): anon, outsider, Player with the module off and
  cross-campaign DM are denied on every RPC; a Player creates, edits, archives and restores but
  never sets DM only, reads or writes a DM note, touches a DM-only row or deletes an episode;
  invalid facts are refused; a status from episode 4 until 7; stale revisions; a retried create is
  a replay; restore of a deleted fact; hiding by edit, by moving a fact to a DM-only person and after deletion; the
  signal staying still for DM-only changes. `account-deletion` and `pre` suites updated for the new
  tables. Chronicles, account-deletion and pre suites: 31/31.
- Hosted, applied with the same LF content everywhere (md5 `be381764adda221f0e509847ca6c0f25`,
  50474 bytes), checked against `supabase_migrations.schema_migrations`:
  - Staging (`lynyorwnfpzhvlyjqqxr`, no PRE schema): md5 matches; 25 functions, security definer
    where they read data, `search_path` pinned; anon cannot execute any; authenticated cannot
    execute the private helpers; RLS on the six tables; realtime publishes `chronicle_signals`.
  - Production project (`ekscdsmniukuxqjixapu`), PRE and PROD in one apply: prerequisites checked
    first (`pre.campaigns`, `pre_admin.remap`, the `pre_private` helpers, the `delete_my_account`
    anchors). After it: md5 matches; 11 RPCs in `public` and `pre`, 14 helpers in `private` and
    `pre_private`, all with `search_path` pinned (the two input parsers are not security definer);
    no anon execute, no authenticated execute on helpers; RLS on all twelve tables; only the two
    signal tables have a SELECT grant and both are in the realtime publication;
    `delete_my_account` patched in both schemas. A rolled-back check as anon and as an outsider
    was denied 6 of 6 times (`get_chronicles` and `save_chronicle_person` in `public`, `pre.get_chronicles`,
    direct reads of the tables). Advisors: only the usual RPC-only notices (RLS without policies,
    security definer RPCs executable by authenticated) and the new indexes, not used yet.

## Interface

- `npm run check` passed (typecheck, lint, contracts, unit and SQL tests, build).
- Lazy route `chronicles/*`: the page chunk `chronicles-page-*.js` is 30.75 kB and loads only when
  Crónicas opens.
- Unit tests: `src/features/chronicles/domain/chronicle.test.ts` (status at an episode with
  exclusive ends, grouping, alias search, Player history filter).
- `tests/e2e/chronicles-cast.spec.ts` at 390px and 820px: 19 passed. Search by alias, grouping,
  the episode stepper, creating a person, adding, editing and removing a status and a milestone,
  history and restore, archive with Undo and the archived list, the DM note, the DM previewing as a
  Player (and the module closed when it is not shared), focus after menu Escape, Edit, Cancel and
  Remove, Escape order over the phone sheet, axe and 44px targets. Four cold-start failures in a
  first run under machine load passed on rerun with no change.
- Captures: the `*.png` files in this folder (the full matrix, 390 and 820, Hearth and Parchment,
  ES and EN, DM and Player, and 150 % text, went to the UI review).
- Fix, 4 December 2026: the four "cold-start" failures above were a race, not load alone. After
  Restore the row loses its button and the focus sits on the page until the history takes it back;
  an Escape then closed the phone sheet too, because Mantine's window listener runs before
  `useEscapeFirst` and the hook never marked the body. The hook now marks it while its overlay is
  open. A new test blurs to the page before Escape: it failed before the fix and passes after.
  `chronicles-cast.spec.ts` on the phone, 6 workers × 6 repeats: 72 passed (3 of 30 failed before);
  cast, fixes, reward and treasury specs at 390 and 820 px: 92 passed, 10 skipped. UI review: PASS,
  with two earlier low observations left open: the hook takes every Escape while its overlay is
  open (a dropdown added inside one of these sheets would close the sheet), and a failed Restore
  leaves the focus on the page.
- Fix, 4 December 2026, second part: a refused Restore puts the focus back on its button. The
  "focus follows editing" test failed now and then on the phone because Escape pressed before an
  open menu had taken the focus reached the sheet and closed the card; Mantine closes a menu on
  Escape only from inside its dropdown. `useMenuEscape` (`src/shared/ui/use-menu-escape.ts`) marks
  an open menu's button so the sheet skips that Escape, closes the menu itself, and gives the
  focus back to the button once the dropdown has closed. It serves the card menu, each life line
  entry, the portrait menu and the thread picture menu. New tests: a refused restore, and Enter
  then Escape at once on each card menu. A throwaway probe of 75 fast Enter, Escape runs per size
  lost the focus 7 times out of 150 before the last change and 0 after.

## Accepted risks

- The DM note is last-write-wins (no revision check); the history keeps every version.
- Revision ids are per campaign with gaps after trimming; ordering stays correct.
- A Player can make old history fall off through the 20000-change cap per campaign.
- Making a hidden person public again does not reveal the history logged while hidden.

## Not tested

- The quotas (500 people, 5000 facts, 500 episodes, 20000 changes) and an inactive member have
  no dedicated test.
- The interface against hosted Supabase, hosted realtime, a real Player account in hosted PRE,
  grouping by faction in the browser, laptop and landscape widths, real devices and a screen
  reader.
