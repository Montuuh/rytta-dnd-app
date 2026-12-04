# RYT-214 / RYT-215 validation: Hilos, the map of threads

Owner decisions: round five of the Crónicas options page, H1–H12 (4 December 2026: H4 B and H10 B,
the rest A, plus a Rearrange button by place or by forces with Undo and a "?" mark on suspicions
and rumours), recorded in `docs/chronicles-design.md` section 7 and both tickets' sources.

## Database

- Migration `supabase/migrations/20270112120000_chronicles_threads.sql`: thread kinds, threads,
  sticky notes, zones, open plot threads and saved positions, `private.chronicle_map_state`, the
  map RPCs (`get_chronicle_map`, save and delete for each element, `move_chronicle_people` in one
  batch), revision checks, history entries and the seven suggested kinds created once in the
  first reader's language.
- `tests/database/chronicles-threads.test.ts` (PGlite), 18 cases:
  - map tables closed to clients, anon out of every function;
  - outsiders and the DM of another campaign refused everywhere;
  - Player create and edit with revision checks and an idempotent create;
  - hidden threads, notes, plot threads and people never reach a Player, including a DM-only
    picture on a shared thread and the history that names a hidden person;
  - kinds: taken names refused, threads moved before a kind in use is deleted, the kind cap, and a
    Player deleting a kind only hidden threads use without learning about them;
  - one batch of moves, a stale batch refused whole, others' moves kept;
  - change signals for Player-visible changes only;
  - a deleted thread's notes turn loose; restore from history; notes of a deleted hidden thread
    stay hidden;
  - the module switch closes the map; account deletion clears map authors; a deleted campaign
    takes its map with it.
- `pre.test.ts` (99 tables) and `account-deletion.test.ts` updated for the new tables.

### Security review

Run before production. Findings, all fixed:
- **High H1:** deleting a hidden thread exposed its notes.
- **Medium M1:** sticky notes had no campaign foreign key.
- **Medium M2:** history leaked hidden ids.
- **Medium M3:** deleting a kind was an oracle for hidden threads and edited them.
- **Lows:** picture replace, the plot cap as an oracle, unlogged suggested kinds.

### Hosted

Production project `ekscdsmniukuxqjixapu` (PRE and PROD).
- Applied on 3 December 2026 as `20261203234949 chronicles_threads`, sent in checked chunks
  through a staging schema that was dropped afterwards.
- The stored statement matches the committed file: md5 `0b9ce2d4d8a257400d8b07eb11d8ed19`,
  78,244 characters.

## Interface

- `npm run check` passes: typecheck, lint, contracts, unit and SQL tests, build.
- `src/features/chronicles/domain/threads.test.ts`, 12/12: episode moments, a person's threads in
  order, the Player view, grouped and force layouts, free spots, zones, search by alias, the
  milestone pennant, and others' changes for the glow.
- `tests/e2e/chronicles-map.spec.ts` at 390, 820 and 1440 px: 30 passed, 12 skipped (language
  matrix at 390 px only; phone tests on phones only). On the way: after the critique fixes the first
  matrix test failed at 390 and 820 px on a cold dev server and passed on rerun (6/6). Each audits axe, horizontal overflow and
  44 px targets. It covers:
  - the Player matrix in es/en × Hearth/Parchment: threads, "¿…?" and "dicen que…" with the "?"
    mark, no DM-only people, the row of people off the map, and the stepper back to episode 3
    hiding later threads and keeping the ended one;
  - a thread opened in the panel, its certainty saved, Escape closing the panel;
  - Connect with… from the person panel;
  - Rearrange by forces and Undo from its notice putting every position back;
  - the first map grouped by place and a tap placing someone from the row;
  - the legend editing a kind; the DM seeing DM-only people and threads;
  - the list view opened with the keyboard;
  - a refused write reloading the map;
  - RYT-215: the phone opening on the busiest person, long press opening the radial menu, the
    bottom sheet, and Show everyone; a long press and one slide onto Thread and on to Elenor
    drawing the thread; the pick notice's search reaching someone the focused map hides;
  - the side panel taking the focus, Escape closing it, and the focus back on the label or row.
- `chronicles-cast.spec.ts` and `chronicles-album.spec.ts` still pass after the stepper moved to
  the Crónicas page (one cast run failed once at 390 px under load and passed on rerun).
- Rendering the map found and fixed: a render loop from a resize handler in node data, the notice's
  Undo reading a stale stack, the map not filling the screen, the legend covering the tablet map,
  fit zooming too far to read names, a wrapped focus banner, two buttons both named "Ver a todos",
  the muted ended-thread text under 4.5:1, and 28 px number steppers.

### Design critique

Run on the rendered map at 390, 820 and 1280 px in both themes. The pattern detector was clean.
Fixed:
- names, statuses and pennants were about 8 px at the opening zoom: they now keep a readable size
  as the map zooms out;
- the phone's focus view showed only the focused person: a lower legibility floor keeps the
  neighbours in view;
- the open panel hid the person or thread being edited: the map slides it clear of the panel;
- the legend covered part of the map: it starts collapsed;
- one name was shared by the map, its toolbar, the zoom group and the bottom sheet: each has its
  own;
- the Rearrange icon read as "shuffle": now a grid;
- pale thread colours were faint on Parchment: lines are inked darker there.

### UI review

First round: changes required, five blockers, all fixed:
- the side panel took no focus and Escape did not close it from the map or the list: it now takes
  the focus, Escape closes it from anywhere on the board, and the focus goes back to what opened
  it;
- motives, notes and plot threads were 6–9 px on screen at the opening zoom: every word on the map
  now keeps about 12 px, and a label that would cover a person or another label folds to its mark;
- creating a thread from the phone menu could only reach people already in view, and took taps
  instead of a slide: a long press and a slide onto Thread and on to a person draws it, and the
  pick notice has a search that lists everyone;
- the first map put everyone in one row: groups are now staggered blocks, refitted once placed;
- with 150% text the phone map shrank to about 190 px: it keeps at least 360 px and the page
  scrolls.
Also: view changes jump under reduced motion, and the phone fit keeps the bottom controls clear.

Second and third rounds: the "changed by" tag stayed small, then covered the name and status once
it scaled; it now stacks under them. Tapping Thread moves the focus to the pick notice, Escape
cancels the pick and the focus goes back to the person. Fourth round: **PASS** on the current
source (4 December 2026).

Open observations from the review, not blocking:
- the phone fit can leave someone under the bottom controls or cut an edge label;
- a pennant can cover a folded thread label, and a note can cover a zone's name;
- after a thread is created the panel focuses History instead of the motive;
- the list does not show episodes on active threads or the certainty when the motive is empty;
- thread labels and the + handle are small for a finger (their actions are also in the panel);
- the map's accessible names do not include the certainty;
- "Agrupados por lugar" and "Por fuerzas" are not parallel;
- the Undo notice wraps at 390 px.

Kept as observations: the phone toolbar takes three rows (the accepted H1 layout); in-place edits
use the shared inline field reviewed in RYT-213; the radial menu has five actions (H10).

Captures in this folder: the first map placed by place (tablet), the thread panel (tablet), the
Parchment map (desktop, English), the phone's focus view, its radial menu and the list view.

## Not tested

- Dragging a thread from the + handle in a real browser, and Connect with… driven by the keyboard
  alone end to end.
- Deleting a kind in use from the interface (covered in the database tests only).
- Two members editing at once against hosted Supabase; PGlite runs one connection.
- The live glow with a real second member (covered by unit tests of `changedByOthers`).
- Real devices (iOS Safari, Android Chrome), pinch zoom and long press with a finger.
- The PRE map end to end with a signed-in browser.
