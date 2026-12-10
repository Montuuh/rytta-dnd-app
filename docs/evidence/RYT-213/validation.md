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

## Round ten: Reparto, Libro and Álbum with a real campaign (7 December 2026)

A visual review of the imported campaign (Astyr, PRE "Mesa de pruebas", read as its DM through
admin access) found the chapter 9 changes list at 109 flat lines, a change mark on nearly every
name, a summary filling the phone's first screen, prophecy cards repeating the paragraph before,
four "MA" monograms and a cast toolbar of four rows on the phone. The owner chose every
recommended option (C1 A, C2 A, L1 A, L2 A, L3 A, L4 A, A1 A):

- Monograms are distinct within what a viewer can see: when two people would share letters, the
  second becomes the last letter of the name, then any later free letter (`monograms`); initials
  skip joining words ("El capitán del barco" CB).
- The phone cast toolbar is two rows: search with a 44px add button, then grouping and episode.
- "What changed in this chapter" gathers each person once (first time, status, milestone; a first
  appearance drops "alive"), threads by kind for those that start and end, and plot threads
  opened and fulfilled, as folds; People starts open.
- A mention carries the changed mark only for a person's own change, not for threads or plots.
- On the phone the chapter summary reads upright and folds at three lines.
- A named prophecy card reads folded: its name and state, the text on a tap.
- A fresh album is one invitation with Add pictures; the DM keeps the "DM only" switch there so a
  first secret picture is never shared by mistake (a deliberate deviation from the option text).
- Chapter thread lines read "Kind: A and B" and "Kind ends: A and B".

Checks: `npm run check` passes (unit tests for `initials`, `monograms`, `changedPeople`,
`groupChanges`). e2e chronicles-cast, -album, -blocks, -book: 71 passed, 15 skipped before the
review fixes, and chronicles-album, -blocks, -cast 56 passed, 12 skipped after them;
chronicles-map and -live-notes 50 passed, 15 skipped. New e2e: distinct monograms and the phone
add button beside search; a fresh album with the 44px switch and a DM-only first upload; folded
prophecy text and the gathered changes.

Captures from PRE data in the UI review folder for RYT-213 (`r10-*`): cast 390 Hearth ES and 820
Parchment EN, chapter head, prophecy card, changes and the open threads group at 390, the
changes and chapter head at 820, and the fresh album at both sizes. Independent UI review:
changes required (the DM-only switch was 24px tall and faint in Parchment; thread pairs ran
together; two stale captures; folds animated under reduced motion; a weak card name), all fixed,
then a focused re-review passed.

Not tested: the Book in EN Hearth and ES Parchment, WebKit/Safari, real devices and a screen
reader; the reviewer read PRE only from the captures. Data left for the owner: "Misterios" is a
place in the import, and the PRE byline shows the technical accounts (production signs as the
DM). On tablet the chapter 9 summary still reads in full, as chosen.

## Round eleven: everything changed where it is read (7 December 2026)

The owner asked for every piece of the module, from the episode list to a small milestone, to be
created and changed in place, and chose every recommended option (E1, E2, M1, F1, P1, G1, N1, H1):

- E1: the episode stepper and the Book chapter date open one Episodes sheet: number (go there),
  title, date, and for the DM a remove when nothing names the episode, with Undo. A new episode
  comes last, dated today, with its title focused. On the phone it is a bottom sheet that opens on
  the current episode. A date not set reads muted.
- E2: a chapter and its episode share one title. `chronicle_chapter_names_episode` and
  `chronicle_episode_names_chapter` keep them in step; a chapter title longer than an episode
  title (120) stays apart; a pen held on the chapter refuses the rename ("Pen taken").
- M1: the life line ends in a one-line milestone at the stepper episode (Enter saves); «Más»
  opens the full composer.
- F1: a fact is edited in place by tapping its line, kind included.
- P1: place and faction suggest the names in use with their counts, aliases are tags, «Aparece en
  el ep.» is editable and «En el mapa» lives in the card.
- G1: the DM renames a place or faction, or merges it into another, for everyone at once
  (`rename_chronicle_group`); Undo moves back exactly the people it moved. Players see no menu.
- N1: New person starts with the open person's place or faction and the stepper episode, and
  creating opens the new card.
- H1: the Hilos Add menu offers Persona (placed near the view centre, card open) and Hilo (a
  "New thread" dialog with From and To).

Database: migration `20270122120000_chronicle_groups_and_titles.sql` (group rename RPC, shared
titles, `delete_chronicle_episode` refusing an episode in use by a chapter, kept picture, fact,
first appearance, thread, plot or session). Security review: one medium and three low findings
fixed in the migration; one low accepted (an episode rename carried to the chapter is logged on
the episode without a new chapter version).

- PGlite: 93 chronicle database tests pass, with denial tests for anon, outsider, Player and
  cross-campaign DM on the new RPCs, the long-title case and every in-use refusal.
- PRE: applied; renaming "El mar" to "El mar abierto" moved 10 people and Undo returned all 10
  (checked by SQL).
- PROD: applied as version 20261207191859 after a rolled-back dry run; the stored text matches the
  file (md5 of the LF text); grants checked (authenticated only).

Checks: `npm run check` passes (unit tests for `episodeNamed`, `groupNames` and the new error
codes). New e2e `chronicles-edit`: episodes rename, add, focus, remove and undo, pick; group
rename and undo; no group menu for a Player; New person preset (tablet); Persona and Hilo from the
map. chronicles-cast updated for the quick milestone and in-place facts. The full chronicles
suite ran 129 passed, 31 skipped and 1 failed: the phone map toolbar wrapped to two rows, because
the stepper's new episodes button was 12px wider. On the phone the stepper now takes the space the
tools leave and drops that padding; chronicles-map and -edit then ran 42 passed, 13 skipped.

Captures from PRE data in the UI review folder for RYT-213 (`r11-*`): card 820 Hearth ES and 390
Parchment EN, episodes 390 Hearth ES and 820 Parchment EN, merge 390 Hearth ES, map Add 390
Parchment EN, New person 820 Hearth ES and the Book date 820 Hearth ES. A design critique of the
captures muted the unset dates and added counts to the merge suggestions.

Independent UI review: changes required. Blocking: an alias typed and left without Enter was
lost; Enter on a highlighted place suggestion saved the letters typed; Escape in an episode title
closed the sheet, and on the phone Escape in the quick line closed the card. To fix: at 150% text
the shapes ran off the card and the quick field shrank to 60px. Minor: focus fell to the page after
removing an episode, Enter in a title, a rename or merge and its Undo, and closing New thread; the
merge list covered its buttons; from the Book the sheet marked the stepper's episode and a pick
did nothing; «Más» had no context; one capture was stale. All fixed: the alias being typed is
kept on leaving; Enter on a highlighted suggestion keeps the suggestion; the title and quick fields
keep Escape while they hold a change; the shapes go two by two and «Más» goes under the field when
the card is narrow for the text; focus goes to the neighbouring title, the field, the renamed
group's menu or Add; a name typed in full drops the merge list; the Book opens the sheet on its
chapter's episode and a pick turns to that chapter; «Más» is named "Más detalles del hito". New
e2e: alias on leaving, the highlighted place with Enter, Escape in the quick line and the sheet.
`npm run check` passes; chronicles-cast and -edit pass; the full suite's remaining failures were
load bursts (the desktop map specs pass alone, 9 passed). A focused re-review passed with three minor notes, then fixed: a chapter whose episode has no row
gets one (titled as the chapter, undated) when its date is tapped, so the sheet can set it; a pick
from the Book turns to that chapter with focus on its date; at 150% text the size labels have
tighter sides and fit. New e2e for all three; `npm run check` passes; chronicles-edit, -book,
-blocks and -cast pass. The re-review passed but found the Book's focus return unreliable, a
double tap making the episode twice, and the DM offered a remove the server would refuse. Now the
return starts from the date that opened the sheet, a second tap while the episode is made waits,
and the remove shows only when nothing names the episode: the cast, a chapter, a picture still in
the album, a thread or a plot thread (`episodeInUse`, read as the server reads them; sessions stay
with the server). Unit test for `episodeInUse`; e2e for the double tap and the hidden remove. New capture: the card at 150% text on
the phone (`r11-card-390-150-hearth-es.jpg`).

Not tested: WebKit/Safari, real devices and a screen reader. On the phone New person cannot take
the open person's place, because the open card covers the list.

## Round twelve: the module audit (8 December 2026)

An audit of every Crónicas screen and its data found 6 blocking, 30+ important and 60+ minor
issues, and no DM data reaching Players. Clear faults were fixed directly. The owner chose the
recommended option of every design decision on the options page.

- **Hilos (RYT-214/215).** H1 D: a calm map near, zones as cards far away. H2 A: open plots move to
  a «Tramas» list that rings their people. H3 A: the legend filters and edits each kind. H4 A: the
  phone sheet opens at 40%. H5 A: the list is grouped by zone and folds each person to their
  threads.
- **Reparto.** R1–R3 A.
- **Libro (RYT-216).**
  - L1 A: on the tablet the index stays at the left, and notes wait behind «Notas (n)», remembered
    per device.
  - L2 A: a deleted chapter goes at once with Undo and waits 30 days in «Quitados» for
    «Recuperar».
  - L3 A: the picture picker has «Subir foto»; the picture goes to the episode's roll and, for a
    one-picture layout, straight into the chapter.
- **Data.**
  - D1 A: renaming an episode whose chapter is being written waits for the pen, and names the
    writer.
  - D2 A: the DM erases a history entry or a chapter version; it then reads «Borrado por el DM».
  - D3 A: thread kinds, zones and albums can be DM-only.
- **Fixed without a decision.**
  - Back closes every Book dialog.
  - The touch writing toolbar also shows on touch tablets.
  - Links to a missing person, chapter or picture say so and clean the address.
  - An admin acting as DM reads «el DM».
  - A local draft keeps a title the server changed.
  - Signing out takes this device's unsent live notes, chapter drafts and their pictures away, and
    asks first if any remain. An expired session keeps them.
  - DM devices poll for DM-only changes.

Database: `20270123120000_chronicle_audit_fixes.sql` (redact revision or version, list and restore
removed chapters, DM-only kinds, zones and albums, the pen rule on renames, lock order, and
retention of removed chapters). PGlite denial tests are in `tests/database/chronicles-audit.test.ts`
(13 cases: DM only, Players refused, cross-campaign DM refused, account deletion, idle pen). The
migration was applied to PRE and production.

Checks: `npm run check` passes. e2e for chronicles-* plus identity, account-help, characters,
offline-shell, session-journal and username: 458 passed, 0 failed. New e2e: restore from
«Quitados», a photo uploaded from the chapter landing in it, a link to a missing chapter. New unit
tests: sign-out device cleanup, and a draft keeping a server title. Captures `r12-*` at 390 and
820, Hearth ES and Parchment EN; the DM-only switch and the erase action are captured from PRE.

UI review: PASS. It had six minor findings, all fixed: focus after deleting, undoing or restoring
a chapter; the cover running past the page beside the notes; the Undo notice and the page bar at
150% text; the 44px DM-only switch row; and focus and button order in the sign-out question. A
focused re-review also passed. One minor note remains open: on the phone with the index drawer
closed, focus after Restore or Undo falls to the page.

Not tested: real devices, WebKit/Safari, screen readers, and a sign-out with real unsent live
notes on a phone.
