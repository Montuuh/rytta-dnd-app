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

## Round nine: the map with a real campaign (7 December 2026)

Reviewed with the imported Astyr record in PRE (51 people, 6 zones, 101 threads, 45 open plot
threads). The owner chose every recommended option on the options page:

- R1: below half size a plot thread folds into a wax seal with its number of people, 46 to 50px
  on screen at any zoom; up close the card returns. Tapping a seal opens its panel, rings the seal
  and draws its links in the accent colour.
- R2: opening the map and Fit the map show the whole map; zone names keep their size on screen.
- R3: with zones on, a thread without a motive between two people of the same zone (the party's
  companions) is drawn only when one of them is focused or open. It stays in the List and panel.
- R4: List and panel rows read "From → motive → To" in the thread's direction, the row's own
  person quieter; the kind shows below only when there is a motive or the thread ended.
- R5: the phone tools fit one row (episode, search, More tools, Add) and wrap with larger text;
  More tools holds Map/List, layers (44px rows), undo/redo and Rearrange.
- R6: the phone opens on the zone holding most played characters, keeping its name in view; with
  no such zone it opens at a legible zoom.
- Status labels ellipsize within their cell, milestone pennants sit centred above the person.

Checks: `npm run check` passes; `tests/e2e/chronicles-map.spec.ts` and `chronicles-cast.spec.ts`:
54 passed, 17 skipped (single-size tests). A new test covers the seal size far out, opening a
seal, the one-row phone tools, 44px layer rows and no horizontal overflow at 150% text with
More tools open.

UI review: PASS after two focused re-reviews (findings and fixes in the review record).

Not tested: a fresh 820px capture of the PRE map after the last seal size change (whether 46px
seals at the whole-map fit cover the outer column of people next to a zone edge), real devices,
screen readers, desktop at 1280 and 820 at 150% text. The whole-map fit of the imported layout
lands near zoom 0.1, so names read only after zooming in; seals with no linked people show 0.

## Round thirteen: the map in orbit (8 December 2026)

With the imported record, Rearrange left everyone far apart and outside their zones: it moved
people but never the zone rectangles. The owner chose on the options page O1 A, O2 A, O3 A, O4 B,
O5 A and O6 A (ADR 065, "Map arrangements"; docs/chronicles-design.md section 10):

- Rearrange is one action with no menu (O3 A). `orbitLayout` puts the party zone (most played
  characters) in the centre and the other zones on one ring around it, 72px apart, zones that
  share threads side by side and the zone most tied to the party on top (O1 A). Inside an orbiting
  zone the most connected people sit on the edge facing the centre (O2 A). Plot cards sit between
  their people, clear of every zone and person. Zones shrink or grow to fit their people.
- `arrange_chronicle_map` writes people, zones, plot cards and notes in one transaction with every
  revision checked, records the step in `private.chronicle_arrangements`, and
  `undo_chronicle_arrangement` reverts it as one step; Undo in the notice and in the toolbar both
  revert by arrangement id, and redo is the undo of the undo.
- Everyone who can edit the map can rearrange; hidden elements are carried with their zone and
  never returned to a Player (O4 B).
- Dragging a zone carries its people, plot cards and notes live and in the database, one Undo
  (O5 A). A plot card outside every zone follows the zone holding most of its people; for a card
  Players can see only what Players can see counts, whoever drags (migration 20270125120000).
- After Rearrange or its Undo the tablet fits the whole map (zones as cards, down to zoom 0.2);
  the phone goes back to the party's zone in the centre. Rearrange waits while any write is in flight and keeps
  focus (aria-disabled instead of disabled).
- d3-force is removed.

Database: migrations 20270124120000 and 20270125120000, PGlite denial and behaviour tests in
`tests/database/chronicles-arrange.test.ts` (anon, outsider, inactive member, another campaign's
DM, a Player naming hidden elements, a Player's undo skipping hidden changes, carry by visible
zones, equal-area tie-break by id, plot carry by people, PRE remap and grants). Two security
reviews: the first found three issues (DM-only zones revealed by a Player's carry, a Player's
undo revealing hidden changes, empty arrangements evicting history), the second one (a visible
plot card's carry counting hidden people in the DM's drag); all fixed before applying. Both
migrations are applied on the hosted project (production and PRE) with matching md5, PRE
functions reference only `pre`/`pre_private`, and execute grants are authenticated only.

Repair (O6 A): the PRE Mesa de pruebas map was rearranged as its DM through admin access; the
arrangement record keeps the old positions and can be undone. Production Astyr waits for the
release: production still serves the previous app, so its DM rearranges once the release is out.

Checks: `npm run check` passes (2028 unit tests); `tests/database` 843 tests pass;
`tests/e2e/chronicles-map.spec.ts` 43 passed, 14 skipped (single-size tests);
`chronicles-cast.spec.ts` 23 passed (a race in its role assertion now waits for the write).
Captures with the real 51-person record through the fixture backend at 820 and 390, Hearth and
Parchment, ES and EN: `docs/evidence/ui-review/ryt-214/r13-*.jpg`.

Known limits: a Player's Rearrange fits the zones to the people that Player sees, so hidden
people are scaled into the tighter zone and may overlap visible ones in the DM's view until the
DM rearranges; nested zones are flattened onto the ring. Present people get no priority for the
inner slots. In the fixture, the "changed by" chips appear after one's own Rearrange because the
fixture stamps writes with another user id; in production the writer's own changes carry no chip.

Design critique (two independent reads of the captures and the source): the detector was clean.
Fixed from it: far away, a bundled line between two zones around the party bows away from the
party zone and is lighter, so the lines crossing the middle are the ones ending there; the map's
notices (Rearrange with its Undo, "Undone", "Redone") sit at the foot of the screen, above the
phone's bottom bar, instead of covering the header. Recaptured near Eryndor (its most connected person, Celia, on the edge facing the party)
and with a plot open (its card below the zone, between its people). Left as known limits: up
close, lines between zones still fan into the party zone (one person's ties read by touching them);
floating controls and the minimap cover part of the map (older framing). The critique also asked
the phone to show the ring after Rearrange; at 390 the zone cards keep a legible size and the
ring does not fit (the UI review found 4 of 6 cards cut), so the phone keeps the party's zone and
the ring is seen on the tablet or by zooming out.

UI review round thirteen: CHANGES_REQUIRED with two blockers, both fixed. B1: on a phone, a fit
landing between the zone-card zoom and a legible one (a small map with one zone, 0.305) skipped
the legibility fallback; it now steps out to the zone cards (zoom 0.28). B2: the whole-map fit
after Rearrange cut the ring at 390; the phone goes back to the party's zone (above) and the
three documents say so. Also fixed: "Undone: Rearrange" no longer covers the header (m2).

Re-review: B1 and B2 for Rearrange, Undo and Redo resolved; B2 remains for the phone's Fit button,
which at zoom 0.2 cut four of six zone cards (the owner's R2 says Fit shows the whole map).
Narrower phone cards were tried and rejected: at 390 the ring only fits with the cards overlapping
and the party's card hidden. Fit on the phone now centres the party's zone when the ring does not
fit, so the party and the ring around it read and the side zones reach past the edges. Whether
the phone's Fit may cut the outer ring this way is the owner's decision; until then the UI review
stays CHANGES_REQUIRED.

The owner declined that framing ("Busca otra solución") and, from an options page with three
phone sketches built from the real zones (whole map with names in the zones, edge markers, a
ring fitted to the screen), chose E1 C (the ring) and E2 A (whenever the phone is far, pinch out
included). Implemented as `zoneRing` (domain, unit tests: sides kept, no overlap on the record
at 390, many zones stack and scroll, no party zone, input order) and the `ZoneRing` layer on the
phone's far view; Fit, Rearrange and Undo on the phone now fit the whole map and so show the
ring. New e2e: the phone's Fit shows one card per zone inside the frame, none over another, each
at least 44 px tall, the map beneath out of the tab order, and a tap on a card opens its zone.

Design critique of the ring (design review and detector, both from the r14 captures): detector
clean on the ring; contrast, targets, focus, reduced motion and clipping pass. Fixed: lines
between two outer zones ran under the party's card; they now bow away from it as on the tablet
(`ringLine`, unit tests), and each card tells screen readers which zones it shares threads with
and how many. Left as known limits: cards packed at 390 hide most of each line (the ring is for
finding a zone, the threads are read up close); once many zones make the ring scroll (or text is at 150 %), a pinch on it scrolls instead of zooming and only a card leads into the map; a card leads into its zone
at the legible zoom, so a wide zone is entered at its left edge (as on the tablet); the undo notice
covers the map's bottom controls while it shows (m3).

Not tested: hosted RPC calls as a real Player, real devices, screen readers, desktop at 1280.
