# RYT-240 validation: factions in the cards, the phone and Reparto, and the conversion

Status: review. Built and tested with PGlite and fixtures; the batch RPC is applied to PRE and
production; the conversion of Astyr in production was done in the
[release of 26 December 2026](../releases/2026-12-26.md).

## What was built

- `supabase/migrations/20270210120000_chronicle_batch.sql`: `apply_chronicle_batch(campaign,
  operations)` runs thread, membership and person writes in one transaction by calling the RPCs
  that do each write (`save_chronicle_thread`, `delete_chronicle_thread`,
  `save_chronicle_membership`, `delete_chronicle_membership`, `save_chronicle_person`), so every
  gate, revision check, quota, log entry and hiding rule holds as one write at a time. All or none.
  Up to 400 operations for the DM and 100 for a Player, each element once, a Player's batch only
  creating people (two at most). `private.chronicle_signal` waits inside a batch and the batch
  signals once at its end, so a conversion reaches each reader as one realtime change.
- `src/features/chronicles/domain/faction-convert.ts`: `findConversion` finds bundles (same faction,
  other end, direction, kind, motive, certainty and DM-only flag; threads with a picture or a note
  stay out), deduces the memberships they need (a member whose copy starts after the faction
  thread joins then; one whose copy ends before it leaves then), and keeps a bundle only when
  every member reads the same threads in every episode afterwards and, for the DM, when Players
  would too (a hidden copy must not let a visible faction thread through). `conversionOps`,
  `groupOps` and `invertOps` build the batch, the group-entry change and the undo and redo batches.
  `groupEntries` offers people entries whose names read as groups.
- `src/features/chronicles/domain/factions.ts`: `groupByFaction` for Reparto.
- Map (`threads-place.tsx`, `thread-list.tsx`, `thread-panels.tsx`, `map-actions.ts`): inherited
  threads computed once per map; the person's card and the list (phone and keyboard) show them
  read as one's own with "por El grupo" under them, which opens the faction; the list counts them.
  A quiet line over the map while bundles exist ("Revisar", "Ahora no", remembered per bundle set);
  the assistant also in the Add menu. Converting and turning a group entry into a faction are one
  step on the map's undo stack, with an Undo notice.
- `convert-dialog.tsx`: bundles per faction with a checkbox, "8 hilos → 1", the threads kept, who
  joins and leaves once converted, entries that look like groups (DM only) one by one, and
  "Convertir · 101 → 81 hilos" recomputed for the bundles kept ticked.
- `memberships.tsx` in the card: a faction's members on a ruler of the episodes (span in the
  faction's colour on the map, neutral in Reparto; a tick at the episode read; grey when out), and a
  person's factions; add, edit and remove with Undo through `save_chronicle_membership`.
- Reparto: factions listed first in their own group; grouped by faction, people stand under the
  factions that hold them at the episode, and the faction's name opens its card.
- New person: Persona or Facción; a faction typed for a person is found by name or created, with a
  main membership from the first episode, in one batch. The card and New person no longer write the
  faction text (ADR 068 updated).

## Database and hosted results

- Security review (read-only, before the hosted apply): no High. Applied: one realtime signal per
  batch and a lower limit for Players (Medium: 400 signals and a long lock per call); a Player's
  batch only creates people, two at most (Low: a rolled-back batch probing the people quota); each
  element once per batch (Low: replaying an element's history away); revisions must be whole
  numbers (Low: raw cast errors); all five PRE functions checked before the PRE remap (Info); the
  client keeps only `id`, `revision` and `deleted` from the answers (Info). Accepted: a Player's
  rolled-back batch can still learn whether the thread or membership quota (3000) is near.
- Applied to PRE and production as `20261217222237 chronicle_batch`; the stored statements' md5
  `f7db4cd7a3cb11bc36c1e0637150b693` equals the file's (7448 characters, LF). `anon` cannot execute
  `public.` or `pre.apply_chronicle_batch`; `authenticated` can; the PRE copy calls
  `pre_private.chronicle_signal`, which carries the batch setting.
- PRE run as the DM of "Mesa de pruebas" with the batch the client code builds: 28 operations
  (3 faction threads, 23 deletes, 2 memberships), 101 → 81 threads, El grupo's spans Bío from 6,
  Lilia and Vera from 9, Leovigildo and R0B3R until 9. The inverse batch from `invertOps` (25
  saves, 3 deletes) brought back 101 threads with their own ids and the memberships without an
  end. PRE is left as it was before the run.
- Security advisors after the apply: only the usual notice that `apply_chronicle_batch` is a
  security-definer RPC callable by `authenticated`, as every chronicle RPC is.
- Production data is untouched: no conversion ran there.

## Data checks

- PRE (copy of Astyr in "Mesa de pruebas", 101 threads, 9 factions, 36 memberships after the
  RYT-239 conversion), computed with the client code: three bundles, Evran 8 → 1, Gobta 8 → 1,
  Conga 7 → 1 with Serrano McQuinn's own thread kept, 101 → 81 threads, Leovigildo and R0B3R
  leave in 9 (memberships edited), Bío from 6 and Lilia and Vera from 9 already right. Group
  entries offered: Pin y Pon, El consejo de nobles, Las sirenas, Los cuervos.
- Production Astyr has 77 threads today and no factions until the release migration runs; with the
  same data the conversion gives 77 → 57.

## Validation

- `npm run check`: passed on the final source (239 files, 2259 tests, build).
- `src/shared/ui/use-back-to-close.ts`: a silent `history.back()` (an overlay giving back its
  entry) no longer closes the overlays under it. A router `replace` while a sheet is open writes a
  history state without the sheet's token, so closing a dialog over it used to close the sheet too
  (the map's sheet after "por El grupo"). New unit test (7 pass).
- PGlite `tests/database/chronicles-batch.test.ts` (8): anon, outsider and other-campaign DM
  refused; a bundle turned into a faction thread with memberships and undone; a failing operation
  writes nothing and a batch run twice fails at its first revision check; malformed batches
  (empty, 401, unknown element, person delete, missing payload, text, fractional and huge
  revisions, the same element twice); a Player converts what they see and is refused hidden
  threads, hidden factions, DM-only writes and kind changes with nothing written; a group entry
  turned into a faction keeps threads and history; module off closes it to Players; one signal for
  a 400-write batch, 100 the Player's limit; a Player batches only new people, two at most, gets
  answers without the DM note, cannot reach a hidden membership; another campaign's entry is
  refused. Not covered: inactive member, demoted DM and admin access through the batch (the gate
  is the one these RPCs already test), and hosted timing of a 400-write batch.
- Unit `faction-convert.test.ts` (9): the Astyr bundles and memberships, exact give-back of the 23
  copies, deduced joins, a member without a copy blocks the bundle, a noted copy kept as an
  exception, a hidden copy blocks the bundle for the DM, only some bundles, batch and its inverse and
  redo, group entry ops.
- e2e `tests/e2e/chronicles-factions.spec.ts`, identity tablet (820) and mobile (390): 21 passed, 7
  skipped (tablet-only or phone-only). Also overlay-back, chronicles map, cast, edit and book: 123
  passed; earlier runs had 4 and then 1 cold-start failures under load that passed on rerun. RYT-240: Vakkrak's card lists Evran, Gobta and Conga by El
  grupo and opens the faction with its 8 members; the phone list counts and lists them; the
  assistant shows the three bundles, Serrano's exception and who joins and leaves, recounts when a
  bundle is left out, converts (23 deletes, 2 membership saves) and Undo restores all 23; Reparto
  groups by faction; axe and 44px targets in the dialog and the card; EN on Parchment; group
  entries readable at 150% text, turned into factions with an Undo in their own row that takes the
  focus; the member dialog gives the keyboard back to what opened it and one Escape closes it only,
  in Reparto and in the phone map's sheet.
- Captures: `docs/evidence/RYT-240/captures/` (390 and 820, ES Hearth and EN Parchment).
- Load flake: one run of the RYT-239 folding test failed at its forced click on the merged label
  while the whole spec ran; it passed twice alone.

## Design flow

- Brief: the design database has no entry for membership timelines or dismissible notices; its
  colour-alone and bulk-action rules apply (the ruler repeats its text, the assistant uses a
  checkbox per bundle and one primary action).
- Direction: the members ruler is the one new element (span in the faction colour, amber tick at the
  episode); everything else reuses the thread rows, section titles and monograms. Widgets: Mantine
  Modal, Checkbox, Select, NumberInput, SegmentedControl, Menu, Button.
- Critique (separate assessment on the captures): applied the pinned footer of the dialog, stacked
  full width on the phone; "por El grupo" on its own 44px line in the card and the list; a taller
  tick with a paper halo; quiet buttons for group entries; factions first in Reparto; a fixed column
  for kind marks; a capture of the notice alone. Left: the kind marks' colours and names come from
  campaign data (English kinds in the fixture).
- UI review: three rounds. Round one, CHANGES_REQUIRED: group rows broke into a one-letter column at
  150% text on the phone (blocker); focus was lost after turning a group into a faction and its
  Undo notice could not be reached from the dialog; the member dialog lost focus on close and one
  Escape also closed the phone sheet; footer tab order, a Checkbox where New person has a Switch,
  focus rings, "101 → 101" with nothing ticked, the Add menu label and the kept plural, the faction
  heading's affordance and a stale capture. Round two, CHANGES_REQUIRED: a second group conversion
  sent the focus to the first one's Undo; on the phone map Escape in the member dialog still closed
  the faction sheet (the back-stack cause above). Round three: PASS on fingerprint
  `e95d9636792fddbfc8ec8bca02ac0c0c83601267538666e97de7b9ebe75e2d94`.
- Follow-up on 18 December 2026 ("Arregla los fallos que haya"): the two minors left after round
  three are fixed. Group entries have a rule between them, so a button that wraps under its name
  stays with it (R3a). Switching cards inside an open sheet (`keepingOverlays` in
  `use-back-to-close.ts`, used by the map's `open()` and Reparto's `select`) puts back, once the
  entries settle, the history tokens the router's replace dropped, for the overlays still open; one
  Back with a member dialog open now closes the dialog only, a second the sheet (R4). Unit tests 9
  pass; mobile e2e covers Back on the map. A first try that rewrote every `replaceState` broke
  "close a dialog, then open the new card" (N1 and three other e2e tests) and was dropped. UI
  review round four: PASS on fingerprint
  `435e764075906b70cce017e6178979cfc9988713b9ee53afd9b23ee777926114`, with no open findings; not
  seen by the reviewer: a folded single-thread line of a member opened by tap (the fold control
  moved under load), and where the focus goes when a card in the sheet is switched by tap.

## Follow-up on 27 December 2026: the toolbar over the notice

The owner reported it with the Astyr campaign on a computer: in Threads the toolbar covered the
notice of repeated threads and the map was not there.

- Cause: from 62em up the toolbar floats over the map and takes no row, but the rule for the notice
  still counted one for it. The map fell in an `auto` row, and with nothing in flow to size it that
  row had no height. The browser tests for the notice ran at 820 and 390 px only.
- Fix (`threads.css`): on wide screens the notice has the first row and the map the second, with the
  toolbar floating inside the map's row. With the notice shown the map also keeps a least height
  (440 px on wide screens, 23rem on tablets, 360 px on phones) and the page scrolls on short screens.
- Test: "the notice of repeated threads leaves the map its height" at 1366x768, 1366x600, 1024x768,
  820x1180 and 390x844. On the build before the fix the three wide sizes fail; with it the five pass
  (30 of 30 when repeated on both projects).
- First run of the map and factions specs: 94 passed and 2 failed, both in the new test before it
  measured anything: the map stayed far away after the shared `open` helper went into the party's
  zone. The likely reason is that the helper saw the banner before the opening view stepped back to
  the zone cards; it now tries again. The cause is not confirmed: 60 single presses on the zone card
  afterwards, on the builds before and after the fix, all opened it. Factions specs after that: 31
  passed, 7 skipped by design. `npm run check` passes.
- UI review: PASS on fingerprint
  `449d8d4466ebd2afa99543f907436c838c4dca141291132a0edd65bdc9358c85`, with two low findings left as
  they are: on wide screens the keyboard reaches the toolbar before the notice above it, and the
  notice is above the toolbar in the map but below it in the list.
- Not tested here: the open plots column with the notice shown, turning a tablet, iOS Safari, a
  screen reader and the hosted Astyr data.

## Follow-up on 28 December 2026: Threads read with the real record

The owner asked for the small findings left open, a copy of Astyr in PRE and an audit of Threads.

- PRE copy: the campaign was added to `pre` with its own id by one transaction as the database owner,
  after a rehearsal that rolled itself back. 2,046 rows of the tables that name a campaign; left out:
  join codes and requests, invitations, session dates, notices to phones, assistant and
  administration access. Content packs were matched by slug and version, since PRE keeps its own ids.
  Every foreign key was checked before the commit, and the threads are equal to production's by md5.
  The other five PRE campaigns were not touched and `public` was only read. Uploaded files were not
  copied.
- Fixed:
  - far away, the banner of a faction without a zone of its own covered the cards of the zones where
    its people stand: seven banners, four of them over a card at 1366 px and six at 820 px. Now none;
  - threads that end at a faction were missing from the lines between zones;
  - "Their threads" and an open person left out what reaches them through their faction, which their
    card does list;
  - a pennant that would cover another person's name folds to its flag; faded people show none, and a
    faded banner goes behind people;
  - far away the search shows which zones hold whom it finds; its count no longer touches the edge;
  - the notice of repeated threads stands over the tools in the map and the list at every width, and
    putting it away leaves the keyboard on the first tool. The switch between map and list comes
    before the search, so it keeps its place in both views;
  - a zone just entered shows its name below the toolbar, and the opening view, which waits for the
    fonts, no longer takes back a view chosen meanwhile. That race was found in the code; it was not
    reproduced in the browser;
  - the list no longer offers Layers and Rearrange, which act on the map alone.
- UI review, first round: changes required. The switch had moved sideways when the list hid its
  tools, so a second press landed on the search or on Add; the line "Only … and their threads"
  covered someone at 1366 px; on the phone's ring the search box covered the zone it had found; a
  folded flag could touch another person's words. Second round: the four no longer block, but on a
  tablet the count left no room for the words typed in the search; the field now keeps 16rem. Left
  knowingly: a folded flag may still touch the end of someone's state lines, and at 1024x768 the
  line of "Their threads" still covers some people, fewer than before.
  Third round: PASS on fingerprint
  `d937239ddbfb40f8046734accd8173a5b21e0d16c3f628e6cc1c4e9d26092a8f`. Low, left open: from 992 to
  about 1024 px wide a long name is cut beside the count in the map.
- Tests: five new ones in `chronicles-factions.spec.ts`. Its first runs failed at 820 and 390 px on
  assertions that expected the notice below the tools; corrected, that file and
  `chronicles-map.spec.ts` give 106 passed and 68 skipped by design. One case of `chronicles-cast.spec.ts` (a Player writes a life
  line, Spanish, Parchment, 390 px) failed under the scratch configuration, and fails the same on the
  build before these changes. `npm run check`: 5,550 tests passed.
- Left for the owner to decide, on an options page of eight questions (H1 to H8): how "Their threads"
  is laid out (names measure 5.6 to 8 px today), the flat list of open plots, what changed in an
  episode, zones and factions that overlap, "plot" meaning two things, the list, what opens first and
  how many tools are in sight.

## Not tested

- The real batch from the web against hosted Supabase (PRE was exercised through SQL as the DM),
  a Player's real session, New person with a typed faction against the server, member save and
  remove against the server (fixtures only), reduced motion, iOS Safari and a screen reader.
