# RYT-243 validation: reordering quests and their objectives

Owner, 17 December 2026: "Poder reordenar subtareas de las misiones. Poder reordenar las
misiones." Answers the same day: Players see the DM's order; a grip as in the Libro index (drag,
or press for the moves); reordering visible objectives does not mark the quest as changed.

## What changed

- `20270207120000_quest_order.sql`: `quests.position` (backfilled in the order the DM saw, last
  updated first; a new quest takes the top), `list_quests` ordered by position for everyone,
  `reorder_quests(campaign, ordered ids)` for the DM (the listed quests take the places they
  already hold, so one status group never moves another; no revision bump; the quest signal only
  when the order of published quests changed), and `save_quest` keeping a reorder of visible
  objectives from setting `player_changed_at`.
- Shared `ReorderGrip` (Mantine menu: Move up, Move down, To the top, To the bottom) and
  `useDragReorder` (pointer drag on the grip; a press without movement opens the menu), with
  `moveBefore` / `reorderWithin` in `shared/lib/reorder.ts`.
- Quests page: a grip on each quest for the DM in Active, Rumours and the closed list (completed
  and failed together, in the DM's order); the journal shows the new order at once and goes back
  with an alert if the save fails. A saved quest keeps its place in the cache instead of jumping to
  the top. Editor: a grip on each objective; the move is part of the draft and Save keeps it.

## Checks

- PGlite `tests/database/quests.test.ts` (13): `reorder_quests` refused to anon, outsider, Player
  and the DM of another campaign; empty, repeated, unknown, foreign and null lists refused; new
  quests on top; Players see the DM order without drafts; a group reorder keeps other groups'
  places and every revision; repeating the order or moving only a draft does not signal; a reorder
  of visible objectives signals without a new `changed_at`, moving only a hidden one does neither.
- Unit `src/shared/lib/reorder.test.ts`.
- e2e `tests/e2e/quests.spec.ts` at 820 and 390: the menu moves a quest up and calls
  `reorder_quests` with the group's ids; dragging the grip puts it back without opening the menu;
  an objective moved to the top is saved first; a failed reorder shows the alert and the saved
  order; axe and touch targets on the editor with grips. Earlier RYT-006 specs still pass (their
  name matchers now anchor on the quest title, since each grip is named after its quest).

## Security review (before production)

No critical or high findings. Acted on: the backfill runs only when the column is added (so the
production apply does not reset PRE's order), publishing a draft moves it to the top (its place no
longer tells Players when it was written), a column comment states the one-quest-per-place
invariant, and `docs/security.md` describes the ordering guarantees. Noted: the Oracle's quest
context (first 40 quests) now follows the DM's order instead of the latest change.

## UI review

First round CHANGES_REQUIRED (`docs/evidence/ui-review/ryt-243/review.md`): Escape on an
objective's grip menu closed the phone sheet; the objective text was too narrow at 390; plus the
error that never cleared, a disabled grip on lone rows, no drop line at the end of a list and moves
not announced. All fixed: the grip reports its menu so the sheet leaves Escape to it (e2e), the
objective row wraps on phones so the text keeps more than 200 px (e2e), the error clears on the next
action or after 8 s, lone rows keep a spacer, the drop line shows under the last row and not for
moves that change nothing, and a polite status line says where the row landed (e2e).

Second round CHANGES_REQUIRED for the editor at 820 with text at 150% (the phone rule depended on
the window, not the editor) and a menu closed with Escape on its grip still counted as open. Fixed:
the two-line objective row is a container query on the editor (text over 180 px at 150%, both
sizes), and the grip reports every close (e2e: Escape closes the menu, the next one the sheet).

## Production (hosted project, 17 December 2026)

Applied from the committed text: `quest_order` as hosted version 20261217215638, stored statement
md5 `c07d9f1d6816fe5202c9684509e4e3d9` (15452 characters), equal to the file. `public.quests`
(4 quests) and `pre.quests` (6) got their positions with no two quests sharing a place in a
campaign; `reorder_quests` executes for `authenticated` and not for `anon` in both schemas, the
PRE copy reads `pre.quests`, and the helper `quest_visible_unordered` is not executable by
clients. Security advisors list `reorder_quests` with every other definer RPC (by design: it
checks the DM itself). Not tried with a real DM session on rytta.app: the web app with the grips
ships with the next release.
