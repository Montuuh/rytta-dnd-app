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

## Follow-up: the small and medium open points (8 December 2026)

The owner asked for every small and medium point left open by the earlier reviews:

- Keyboard (m1, n3): Ctrl+Z, the toolbar's Undo and Redo, and Undo in the notice no longer drop
  the focus on the page. When the control that had it turns off or goes, the focus lands on the
  map's tab stop (the ring's first card on the phone). A zone opened from the ring, or from its
  card far away, hands the focus to its first person or note. In More tools the focus moves to the
  other step button when the pressed one turns off. The notice's Undo gives the focus back to the
  control that opened it, or to a fallback; the Libro uses that for Restore on the phone, whose
  comparison closes, so the focus goes back to Versions.
- Tab order (n4): the ring comes before the zoom and the legend, as it stands above them.
- 150 % text (n5): a ring that scrolls does so in the room above the controls, opens with the
  party's card in the middle and shows whole names; a two-finger pinch (or Ctrl and the wheel, at
  the map's own step) on it zooms the map beneath.
- Notices (m3, n1, map errors): on the map, notices never cover the floating controls, so Fit,
  the zoom, the kinds and the plots stay in reach while Undo is offered: beside them where there is
  room (a tablet), above them where there is not (a phone, where the ring closes up above the
  notice when it still fits, and otherwise lets it cover its foot; a notice never makes it scroll);
  a wide screen leaves them where they were. Undo and Redo in More tools say
  what they did under their buttons instead of in a notice over them. A refused map write reports at
  the foot, like the rest.
- Counts (m5): "2 plots" never breaks across lines.
- Reparto: an overlay's Escape no longer takes the key from a list, menu or picker open inside it
  (a combobox or popup button that is expanded, a listbox or a menu; plain toggles are not).
- Reduced motion now stops the ring's slide and fade: the rule came before the ring's own and lost.
- Open plot thread on the phone (m4): the view frames the card with its people above the sheet.
- A wide zone is entered on the middle of what it holds, as far as its name stays on screen.
- An open plot thread whose card and people only fit too small to read shows the card alone, at
  a size its words read at.
- New person on the phone (N1): the card's menu offers "Nueva persona en Orvannis" (the place or
  faction the list is grouped by), which closes the card and starts the new person there.

Left as a design decision for the owner: lines between zones still fan into the party's zone up
close.

New e2e: focus kept after Undo by keyboard from the notice and after Redo; Enter on a ring card
puts the focus in the zone; the ring for the DM (a DM-only zone shows) and for a Player (it does
not); a refused Rearrange reports at the foot with Fit still reachable; More tools says
"Deshecho: Reordenar" under its buttons and no notice shows; the open plot card clears the phone
sheet; the Libro's Undo after Restore on the phone gives the focus back to Versions; New person
from the phone card's menu keeps the place. The fixture now hides DM-only zones from Players, as
the server does. A one-off WebKit run of the whole map spec (phone and tablet, from a local config
copy) passed after one fix: Safari does not focus a clicked button, so the notice no longer
returns the focus to a page region that took it on load.

Design critique of this follow-up (two independent reviews, the r15 captures at 390, 820 and
1280, both themes and languages): no blockers. Fixed from it: the lifted notice covered the
ring's foot and a tablet zone (now beside the controls on a tablet, the ring closes up on the
phone); at 150 % the dock covered ring names (the ring now scrolls above it); entering a wide zone
on the phone cut its name; the open plot card was too small to read; the pinch could zoom the page
(`touch-action: pan-y`, and only cancellable touches are held); Ctrl and the wheel zoomed four
times faster than the map; the zone opened from the ring had no fallback for the focus; the Escape
exception matched plain toggles; two Undo steps with the same name were announced once; the More
tools status line used the muted colour; "Nueva persona aquí" did not say where and sat under
Archive.

Not tested: hosted RPC calls as a real Player, real devices (touch pinch), screen readers.

UI review round fifteen: CHANGES_REQUIRED, two blockers, both fixed. R15-B1: on the tablet the
toolbar's Undo by keyboard (and Ctrl+Z from a zone) still left the focus on the page, because the
one attempt to move it fell in the few frames while the map re-lays itself out and no node takes
the focus; it is now tried each frame for about half a second, and only a target that takes the
focus ends it. R15-B2: at 150 % on the phone the page scrolls and the notice stayed where the
controls had been; it now follows them on scroll. Also fixed: the notice beside the tablet's
controls stops short of the minimap (n7); cancelling a new person started from the phone card's
menu opens that card again (n9); the empty status line in More tools takes no room (n10); a zone
opened from far away hands the focus to its first person (hidden far away, shown up close), else
to the zone. Left as the documented trade-off: on the phone at 100 % the Rearrange notice covers
the ring's foot for its ten seconds when the ring cannot close up above it (n8). New e2e: the
toolbar's last Undo by keyboard keeps the focus on the map and Redo by keyboard still works
(tablet and desktop), Fit stays reachable under the notice at 150 % on the phone, and cancelling
New person from the phone card opens the card again. These tests were written after the fix; they
were not run against the code before it.

### Second audit of the follow-up (9 December 2026)

Three independent read-only audits of the working tree (correctness; structure and CSS; tests and
accessibility) found no blockers. Fixed from them:

- The notice beside the tablet's controls kept its old place when the plots column opened, because
  the column moves the controls without resizing them; it is placed again when the column opens or
  closes (`use-notice-clearance.ts`). The new e2e for it fails on the tablet without the fix. The
  r16 captures then showed the notice lifted above the controls over the plots column on the
  tablet; with the column open it is now centred over the map beside the column, and the same
  e2e checks it clears both.
- More tools closed before Undo or Redo answered: the result was said nowhere and showed, stale,
  the next time More tools opened. It is now said in the usual notice when More tools has closed,
  and the status line is emptied when More tools opens. The status is refilled after 100 ms, so a
  step with the same name is announced again.
- Entering a zone took the focus back after its glide even when the user had moved it meanwhile
  (the search field); now only what had it when the zone was entered is moved on.
- The notice's Undo button was 30 px high; it is at least 44 px everywhere in Crónicas.
- The party's card in the phone's ring says that it is the party's zone to screen readers.
- Escape inside an overlay that closes first: only an open picker's field, a popover's or menu's
  dropdown wait for it; a popover's own button no longer swallows Escape, and a list always shown
  no longer blocks it.
- Structure: one `focusLost` helper for the four places that asked whether the focus fell out; the
  undo notice's fallback now places the focus itself (`onLost`); the zone tests use the domain's
  `inZone`; named constants for the sheet's share (shared with the peek sheet), the plot card and
  note sizes, the readable zooms, the focus retries and the wheel step; the notices' root selector
  is one constant.

Tests strengthened: Enter on Eryndor's ring card now checks the focus lands on a person, not the
zone; the notice-clears-the-controls checks wait for the notice and poll the geometry, and at 150 %
on the phone the page is scrolled first; the open plot card is measured once the glide stops;
Ctrl and the wheel over a scrolling ring zoom the map; with reduced motion the ring's cards do not
slide (the app-wide reduced-motion rule also covers this); More tools shows no old step when opened
again; cancelling New person leaves the focus in the reopened card.

Checks: `npm run check` passes (2037 tests); the map, edit, book and cast e2e pass on mobile,
tablet and desktop (113 passed, 30 skipped); the map spec passes in WebKit. Not tested: the
Escape change in an overlay with a nested picker (none of the hook's three users has one today),
real touch devices, screen readers.

UI review round sixteen: PASS, with two should-fix points, both at 150 % text. R16-S1: on a
1280×800 laptop with the plots column open the notice lifted above the controls rose over the
toolbar; when it would rise over the toolbar (or the map's top) it now sits beside the controls,
narrower (down to 12rem), and the plots-column e2e checks it at 1280×800 and 150 % (it fails
without the fix). R16-S2: on the phone at 150 % a ring card the keyboard reaches can rest fully
under the Rearrange notice. A first fix (scroll padding and room under a scrolling ring) was
removed: the notice is about 190 px tall there and leaves about 35 px of the ring above it, less
than one card, so no scrolling can show a card above it. Instead Escape on the map (a ring card
included) now closes the Rearrange notice first, so the keyboard can uncover the card it is on;
an open menu, popover or sheet, or a field, keeps its own Escape and the notice stays. Undo stays
in More tools and on Ctrl+Z. Also fixed: the notice centred beside the plots column is
centred within the map, not the window (N1).

Re-review of round sixteen: PASS, with R17-S1 (on a laptop at 150 % with the plots column open,
two stacked notices, Rearrange and "Undone: Rearrange", rose over the toolbar) and R16-S2 still
open. Fixed: Undo or Redo of a Rearrange from the toolbar, Ctrl+Z or More tools closes the
Rearrange notice, which had nothing left to offer (this also settles n11), so the two never stack;
Escape closes that notice first, as above; the notice placement waits a frame after a resize, so
placing the notices no longer resizes what the observer watches in the same frame (R17-N1). New
e2e: the toolbar's Undo closes the notice (tablet, desktop) and Escape on a ring card closes it
while the ring stays (phone at 150 %); both fail without the fix. Checks: `npm run check` (2037
tests), Crónicas e2e 113 passed on mobile, tablet and desktop, the map spec in WebKit (38 passed).

Round seventeen: PASS, with R18-S1: each Undo or Redo opened its own three-second notice, and four
in a row on a laptop at 150 % with the plots column covered the toolbar. Each such notice now takes
the place of the one before (the toolbar test checks one notice after Undo then Redo; it fails
without the fix). R18-N1: one Escape closed both an open menu or popover and the Rearrange notice;
the notice is now closed only when no menu, popover, sheet or field takes the Escape. Left: R18-N2
(pre-existing, closing a plot opened from the column drops the focus on the tablet) and a
"ResizeObserver loop" console message on the phone with no visible effect.

Re-review of round seventeen: PASS, with R19-N1: Escape on "Open plots", which stays expanded
while the column is open, did nothing. The Escape exception now covers only controls that own a
popup (`aria-haspopup` or an expanded combobox); Escape there closes the Rearrange notice, and
from a panel field still closes the panel.

Minor items closed after it:

- Phone at 150 %: a ring card the keyboard reaches under the Rearrange notice closes that notice,
  so the card the user is on is never hidden (Escape still closes it too). Ring cards carry one
  accessible name (name, counts, "the party's zone", shared zones), without the stray space before
  each sentence that the hidden parts gave screen readers.
- The keyboard waits on an invisible holder on the map while a ring card gives way to its zone,
  so it never passes through the page body.
- Closing a plot picked from the plots column puts the keyboard back on the map: the row is noted
  as the panel opens, since on the tablet the column closes before the panel takes focus (R18-N2).
- Opening More tools puts away the short Undo/Redo notice that would cover its last row (R16-N2).
- The map's minimum height grows with the text size (27.5rem), so at 150 % on a laptop the toolbar
  no longer sits on the map's controls; the map takes its measure from the top again when the text
  size changes on the spot.
- The ring's observers wait a frame like the notice placement, so none of ours resizes what it
  watches in the same frame. One "ResizeObserver loop" message remains on the phone after
  Rearrange: it comes from React Flow measuring its nodes as the far view folds their labels
  (traced through a wrapped observer); nothing visible follows from it.
- Every notice's close button is 44 px (R16-N3), app-wide through the theme.

New e2e, each failing without its fix: Escape on "Open plots" closes the notice (tablet,
desktop), a ring card the keyboard reaches uncovers itself (phone, 150 %), closing a plot picked
from the column keeps the keyboard on the map (tablet, desktop), More tools puts the short notice
away (phone), and the toolbar clears the controls at 150 % (desktop). Checks: `npm run check`
(2037 tests), Crónicas e2e 115 passed on mobile, tablet and desktop, the map spec in WebKit (39
passed).

Round eighteen: PASS. Open: R20-S1 (pre-existing): from 62em the floating toolbar covers the
plots column's header (title and close button), and at 150 % also its first row, a side panel's
top over Redo, Rearrange and Add, and the top row of zones after Fit; the column and panel use
fixed offsets instead of the toolbar's measured height. R20-N1: on the phone the first ring card
follows the toolbar in tab order, so reaching it closes the Rearrange notice before Tab reaches
the notice's Undo; Undo stays in More tools and on Ctrl+Z.

R20-S1 fixed: the toolbar's height is measured into `--thr-bar` (again when the text size or the
toolbar's wrapping changes), and on wide screens the plots column, the side panel and the banner
start below it, the legend stops above it, and fitting the map pads its top by it. New e2e at
1280×800, at 100 % and 150 %: after Fit every zone starts below the toolbar, and so do the plots
column's header and a panel opened from it (fails without the fix, at the column's header).
Checks: `npm run check` (2037 tests), Crónicas e2e 116 passed on mobile, tablet and desktop, the
map spec in WebKit (39 passed).

Re-review of round eighteen: PASS (R20-S1 fixed, also checked at 1180×820, at 150 % applied live
and from load, and with the toolbar on two rows at 1000 px). Open, minor and pre-existing: R21-N1
(within ten seconds of Rearrange, the notice can cover part of a side panel opened meanwhile),
R21-N2 (at 150 % with the column open the focus band rides 4 px over the column's edge), R21-N3
(Fit leaves no room for an open plots column; at 1000 px an open panel half covers the legend
dock), R20-N1, and at 150 % the legend keeps its 230 px width and breaks a long kind name.

Every open item from the re-review closed:

- R21-N1: the notice's room ends at an open side panel, as it ends at the minimap: centred only
  where it clears the panel, beside the controls short of it, or above them centred between the
  plots column and the panel.
- R20-N1 (and the same case anywhere on the map): what the keyboard reaches on the map is never
  under the notice, which no longer closes for it. A ring that scrolls brings the card up above
  the notice; otherwise the notice moves above the element, or below it where it still clears the
  map's controls; where neither fits, it steps out of sight until the keyboard moves on. Tab
  carries on to the notice's own Undo.
- R21-N2: with the plots column open, the focus and picking banner starts past the column.
- R21-N3: Fit pads the side of an open plots column and of an open panel by their width, while
  they leave at least half the map (on a tablet a panel would squeeze the story into a strip;
  the panel gives way first, then the column). Where
  the column and a side panel would leave no map between them (a map under 1100 px), they never
  stand together: a panel opening closes the column, the column opened over a panel closes the
  panel (its fields were saved as they were left; the keyboard stays on the plots button), and a
  window made that narrow closes the column.
- The legend's width is in rem (14.375rem, 230 px at 100 %), so at 150 % a long kind name keeps
  its line.
- The "ResizeObserver loop" message on the phone: traced with a wrapped observer and a mutation
  log to React Flow's queued `fitView`, which ran inside its own node measuring; the move then
  rescaled the text and folded the far view in that same frame. Fit now waits for the nodes drawn
  on screen to be measured and sets the viewport at once (`getViewportForBounds`), and the notice
  is watched for changes (a MutationObserver), not for its size. No such message in the phone probe
  or the capture runs.

New e2e: the notice, the focus banner and Fit keep clear of the plots column and a panel
(desktop, 100 % and 150 %); a narrow map shows the column or a panel, never both (tablet, and
desktop at 1000 px including a window narrowed with both open); on the phone, at 100 % and at
150 %, Tab from the ring's first card reaches the notice's Undo with neither the focused element
nor the controls ever under the notice. The phone branch of "Hilos round ten" asserted Andy's
ring while the map was still gliding to the plot's card (the phone settles on the card alone, by
design); it failed about one run in three in WebKit and now checks that whoever is drawn on the
way is ringed only when the plot holds them.

### The re-review's three remaining items, closed

- R22-S1: where the notice has no room beside the controls and none above them (the kinds open
  beside a panel, large text on a laptop), it stops below the toolbar and lies over the open
  kinds' upper rows; it never covers the toolbar. Between the plots column and a panel it starts
  inside the map frame.
- R22-S2: Fit pads by an open column or panel only while the whole map still fits beside them at
  the least zoom; otherwise it frames the map over the whole frame (they can be closed), so no
  zone or person is cut at the frame's edge.
- R22-S3: under 1100 px, with something being added (a plot, a note or a zone not yet created),
  the plots button leaves the draft open and returns the keyboard to its field; the draft is
  never thrown away. Existing elements still close for the column, as their fields are saved.

New e2e (tablet, and desktop at 1000 px): the notice stays below the toolbar with the kinds open
at 150 %, and a typed draft keeps its words and the keyboard when the plots button is pressed;
Fit beside the column (tablet) or a panel (desktop) keeps every zone and person inside the frame
on a story spread 4.5 times wider. Each of the three checks fails with its fix taken out.
Map spec: Chromium 65 passed, WebKit 43 passed; `npm run check` exit 0 (2037 tests).

### The second re-review's items, closed

- R23-S1: the notice is placed before it is measured, so a notice narrowed between the plots
  column and a panel, its words on more lines, is measured at its real height. It clears the
  dock's controls themselves (the zoom buttons, the kinds), not the dock's box with its empty
  corner. Where it does not fit above them between the column and the panel, it moves right of
  the zoom buttons, down to 10rem wide, above the kinds alone. Only where nothing fits does it lie
  over the controls' top, and then never over the toolbar.
- R23-N1: with something being added on a narrow map, the plots button shows "Crea o cancela esto
  para abrir las tramas." / "Create or cancel this to open the plots." in a status line above the
  draft's buttons, and the keyboard returns to the draft's field.
- R23-N2: the notice lifted above the controls also clears the minimap where it stands under it.
- R23-N3: Fit with the plots column open pads past the zoom buttons beside the column, and without
  the column by the zoom buttons' measured width (wider at 150 %).

E2e: the 1180 desktop test now Fits with the column open at 100 % and 150 % (no zone under the
column or the zoom buttons), checks the notice against the minimap, then opens the kinds at
150 % in Spanish with the column and a plot panel open (the reviewer's case): the notice stays
below the toolbar and clear of both. Notice checks compare with the dock's controls. The draft
test reads the status line. Map spec: Chromium 65 passed, WebKit 43 passed; Crónicas e2e 174
passed; `npm run check` exit 0 (2037 tests).

### The third re-review's items, closed

- R24-S1: Fit tries, in order, to keep the whole map clear of everything (the plots column, a
  panel, the zoom buttons, the kinds and the off-map row, the minimap) in three shapes: above all
  the controls at the foot, past the zoom buttons and above the rest, or between the dock on the
  left and the minimap on the right. It takes the nearest of those that holds the map at the least
  zoom. Failing that it keeps clear of the column, the panel and the zoom buttons, then of the
  column and panel alone, and only then frames over them (they close). At 1000 × 800 with the
  column open no readable zoom clears the zoom buttons too, so the map keeps clear of the column
  and the bottom-left zone may sit by the zoom buttons; at 1180 × 820 with the column and the
  off-map row both open, the bottom-left zone may sit under the kinds. In both cases closing the
  column and pressing Fit again clears everything.
- R24-N1: the narrow (tablet) fit uses the same tries, so at 820 px and 150 % no zone stays under
  "+".
- R24-N2: far away the zones are cards and the people are hidden, so the minimap, which then drew
  an empty frame, steps out of sight (it keeps its place, and the notice and Fit ignore it there).
  Fit clears the dock and, when it lands near, the minimap.
- R24-N3: the kinds stop short of an open side panel (and of the column and the panel together):
  every row's "⋯" stays in reach at 150 %.
- R24-N4: once the window is wide enough for the column beside a draft (a tablet turned to
  landscape), the waiting line clears; pressing the plots button opens the column beside the draft.
- R24-N5: a notice narrower than 12rem drops Undo's icon and keeps its word; a place where Undo's
  label would still be cut is not taken.
- R24-N6: the two episode fields of a plot or a thread stand one under the other where their
  words would not fit side by side (a tablet panel at 150 %), side by side at the usual size.

New e2e: a six-zone story in two rows (Fit at 1000 and 1280 on desktop, 820 on tablet, 100 % and
150 %: no zone or person under the column, the zoom buttons, the kinds, the off-map row or a shown
minimap; at 1000 and 1180 with the column, none under the column, and at 1180 none under the zoom
buttons); the kinds clear of the panel and the plot's episode fields stacking at 150 % in the 1180
test, with Undo's label whole in the narrow notice; the draft test widens the window and opens the
column beside the draft. Each fails with its fix taken out.
Map spec: Chromium 67 passed, WebKit 44 passed; Crónicas e2e 176 passed; `npm run check` exit 0
(2037 tests).

### The fourth re-review's items, closed

- R25-S1: Fit, a zone's own framing, Reveal and the view's middle measure the map's own pane, so
  the row of people still off the map at its foot is never counted as room.
- R25-S2: Fit no longer frames boxes; it scores where the words land. It tries the room beside the
  column or panel and over them, with wide and narrow edges, five zooms from the nearest that
  holds the whole map down to the least (a little further out where the cards keep their size),
  and the map set at the middle, the edges or the quarters. Far away each zone's card is sized from
  its own words (name and counts, wrapped as the card wraps them); up close, each person and each
  zone's name. It keeps, in order: the whole map inside the pane across (and down where it fits);
  the fewest cards, names or people hidden under the column, the panel, the toolbar, the zoom
  buttons, the kinds, the off-map and plots buttons, the minimap or another card; clear of the
  column where the count is equal; then the nearest zoom. A zone card taller than its zone on
  screen now hangs from the zone's top instead of reaching over the zone above. At 1000, 1180 and
  1280 (100 % and 150 %, with and without the column) on the six-zone story, no card text is
  hidden; on a tablet with the column (an overlay there) two cards stay under it, since the map
  beside it would be too small to read.
- R25-N1: on desktop the open kinds stop below the toolbar, so their own button stays in reach.

E2e: the six-zone test now has someone off the map, checks the zone cards (their words, not the
zone boxes) against the column, the zoom buttons, the kinds, the toolbar, the off-map row and the
minimap, adds 1180 × 820 with the column and 1000 × 800 with the column (100 % and 150 %), checks no
card covers another and that the open kinds sit below the toolbar. It fails with the pane taken
back to the whole frame (R25-S1), with the kinds' height cap removed (R25-N1), and failed on the
box-only fit at 1000 and 1180 (R25-S2).
Map spec: Chromium 67 passed, WebKit 44 passed; Crónicas e2e 176 passed; `npm run check` exit 0
(2037 tests).

### The fifth re-review's items, closed

- R26-S1: with someone off the map and the column open, a laptop 800 px tall left no clean place
  for the map beside the dock. Beside the open column the kinds (while closed) and the plots
  button now fold to their icons and stand in one strip under the zoom buttons; their names stay
  as their accessible names and show as tooltips, and the kinds' icon takes the accent while some
  kinds are hidden. Opening the kinds unfolds them as before. Fit also tries a narrow 12 px edge.
  On the six-zone story as laid out (not yet rearranged), with and without three people off the
  map, at 1000, 1180 and 1280 (100 % and 150 %, column open or closed), no card, name or count lies
  under any control or another card. After Rearrange this did not hold; see the sixth round.
- R26-N1: on a tablet, the column open (an overlay there, closed with its ×) still hides the two
  left cards, and at 150 % the "+" sits over a corner of El mar's card, its words clear. Without
  the column nothing is touched any more.

E2e: the six-zone test (someone off the map) now holds every desktop case to the full list of
controls, the column open at 1000 × 800 and 1180 × 820 included, and checks the folded buttons
beside the column. It fails with the folding taken out.
Map spec: Chromium 67 passed, WebKit 44 passed; Crónicas e2e 176 passed; `npm run check` exit 0
(2037 tests).

### The sixth re-review's items, closed

- R27-B1: the kinds' toggle and rows drew their focus ring outside a box that clips it; inside the
  kinds the ring is now drawn 3 px inside each control.
- R27-S1: the folded kinds and plots buttons now match the zoom buttons above them (2.75rem,
  Mantine's default surface, radius and shadow; the accent border only while open).
- R27-S2: after Rearrange the zones lie close around the party, and far away their cards (which
  keep their size on screen) came over each other. Overlapping cards now step apart, half each,
  the shorter way, as the map draws them; Fit predicts the same shift and also places the map by
  the cards' own extent, so a card hung above its zone is not cut by the toolbar. Fit now puts
  "nothing under a tool or another card" before "nothing under the column". At larger text a long
  zone name takes wider lines (10rem on a wide screen, 9rem below it while the column is closed),
  so the cards stay short enough for a laptop's map. The search field gives way first so the
  toolbar keeps one row longer, and the episode stepper keeps room for two digits.
- R27-S3: folded, the kinds open as a box beside their button, which stays in place; the box stops
  short of an open panel and below the toolbar.
- R27-N1: Escape closes the open kinds, then the plots column, and the keyboard returns to the
  button that opened each.
- R27-N2: the English kinds button reads "Thread kinds (2 hidden)".
- R27-N3: while kinds are hidden the folded button shows a filter icon, not only the accent colour.
- R27-N4: the off-map row's people are sized in rem, so names keep their line at larger text.

Measured on the six-zone story at 1000 × 800, 1180 × 820 and 1280 × 800 (100 % and 150 %, column
open or closed, with and without three people off the map), Fit as laid out and Fit after
Rearrange: no card covers another, and no name or count lies under a tool, except one case:
1000 × 800 at 150 % with the column open, people off the map and the zones rearranged, the top
line of La Mano Hundida's card passes under the toolbar (the map there is about 300 × 390 px).
On a tablet (820 × 1180) without the column nothing is covered; with the column (an overlay there,
closed with its ×) the cards under it stay under it, as before. The Rearrange notice (10 s, with
Undo) may cover the counts of a card at the map's foot while it shows; Fit does not make room for
it, since doing so pushed the map against the tools.

E2e: a new test rearranges the six zones and, at 100 % and 150 %, fits the map far away and checks
no zone card overlaps another (it fails with the stepping-apart switched off); another opens the
column at 1000 × 800, checks the kinds' focus ring is drawn inside, that opening them leaves their
button in place, and that Escape closes the kinds and then the column with the focus returned
(it fails with the Escape handling or the beside-the-button box taken out). The six-zone Fit test
now checks the folded buttons are as wide as the zoom buttons, and the notice test checks the
folded kinds stop short of the panel. A unit test covers the stepping apart.
Map spec and Crónicas e2e: 179 passed, 1 failed (the cast spec, mobile; 23 passed on rerun);
WebKit 46 passed; `npm run check` exit 0 (2040 tests).

### The seventh re-review's items, closed

- R28-S1: a card stepped off its zone could lie under the next zone's fill, tinted and crossed by
  its border, and a tap there opened that zone. Far away, a zone whose card lies over another zone
  is now drawn above it, so the card is whole and takes its own taps.
- R28-S2: the Rearrange notice covered two of the six cards while it showed. The notice now shows
  first and the map frames itself once it is in place; Fit keeps the cards clear of a notice where
  the map has room, after the tools and the column (so it never pushes the map under a tool). At
  100 % no card lies under it at 1000, 1180 or 1280. At 150 % this did not hold (see the eighth
  round): one card, two with the column open, stay under it until it closes.
- R28-S3: on a tablet the open column lies over the map, which keeps only the room right of it;
  there the tool strip now lies along the map's foot instead of beside the column, so the cards
  stand above it. At 820 × 1180 (100 % and 150 %), as laid out and after Rearrange, no card's
  words lie under a tool, except with people off the map at 150 % (see the eighth round); cards
  under the column stay under it, as before.
- R28-S4: below 70em Rearrange shows its icon (its name as tooltip and accessible name), as layers
  and undo do, and the search never narrows below 12rem: at 1000 × 800 a typed name has 137 px
  beside its count (it had 42), with the toolbar still one row at 100 %.
- R28-N1: the folded kinds and plots buttons ring as the zoom buttons do (2 px, 2 px out, the
  accent); the inset ring stays only inside the kinds' scrolling box.
- R28-N2: the dock's empty box lets taps and drags through to the map; only its buttons and the
  kinds take them.
- R28-N3: in English the column and its button both read "Open plots".
- R28-N4: a one-letter word ("y", "a", "o") on a zone card goes to the next line with the word
  after it ("La Mano / Hundida / y el puerto"). Also fixed: below 70em the card's 9rem width
  rule also applied on wide screens, so Fit planned for wider cards than it drew.

Measured on the six-zone story (desktop 1000 × 800, 1180 × 820, 1280 × 800; tablet 820 × 1180;
100 % and 150 %; column open or closed; with and without three people off the map; as laid out
and after Rearrange, with its notice showing): no card covers another, and no name or count lies
under a tool, with two exceptions, both at 150 % with the column open, people off the map and the
zones just rearranged: at 1000 × 800 (and 1024 × 768) three of the four lines of La Mano Hundida's
name pass under the toolbar, and on the tablet Eryndor's counts lie under the tool strip, also
after the notice has closed and Fit is pressed (the
map there is about 770 × 330 px between the column, the notice and the off-map row). On the
tablet the cards under the open column (an overlay there, closed with its ×) stay under it.

E2e: the stepping-apart test now also taps a grid of points on every card and expects each to be
its own (it fails with the zones' order left as it was). A new test, on a story the size of the
owner's (six zones, 51 people), at 1000 × 800 rearranges and checks no zone card lies under the
notice once the map has framed itself (it fails with Fit blind to the notice), that the search has
at least 120 px for a name (it fails with the old width and Rearrange's label), and that a point
of the dock's box beside its buttons belongs to the map (it fails without the pass-through). The
folded kinds test checks their ring is the zoom buttons'. Unit tests cover the stepping apart and
the one-letter words.
Crónicas e2e 181 passed; WebKit 46 passed; `npm run check` exit 0 (2041 tests).

### The eighth to twelfth re-reviews' items

- R29-B1 and R30-B1, closed: at 150 % the Rearrange notice moved under a press, so its Undo and ×
  missed the first press. It is no longer placed again by a focus that starts inside it, nor
  between a press inside it and its release (it is placed after the click); it is placed again
  once it has grown in, and when the map's far view hides the minimap. E2e at 150 %: at 1180 × 820
  with and without the column, 1280 × 800 with it and 1000 × 800 without it, a press held 120 ms
  on Deshacer undoes (the undo call is made) or on × closes it, and a window resize after it has
  settled leaves Deshacer where it was. With the round-25 placement three of the five lose their
  first press; the round-24 placement loses one of three even to an instant click.
- R29-B2, closed: on a tablet, with the strip as a row, the folded kinds covered the plots button
  and at 150 % ran past the screen. There they now open upwards above the strip, from its start,
  no wider than the room right of the column. E2e at 820 × 1180, 100 % and 150 %: the list lies
  inside the map, every row menu in sight answers a tap there, and the plots button stays
  reachable (it fails without the change).
- R29-S4, closed: Rearrange keeps its name below 62em (a tablet, where the toolbar has a second
  row and a touch shows no tooltip); it is an icon with a tooltip only between 62em and 70em, on a
  laptop whose toolbar is one row. The search's 12rem floor now applies from 62em up only, so a
  tablet's toolbar keeps two rows at 150 %.
- R29-N1, R30-N1 and R31-N3, closed: the seventh round's text above and this section say what
  holds.
- R31-B1, closed: Undo filled the notice's body, which clips, so its focus ring showed only on its
  left. The body no longer clips (its words wrap). E2e: with the keyboard on Deshacer, its ring
  (width and offset) lies inside every clipping ancestor; it fails with the body or the
  description still clipping. Every chronicle undo notice shares this.
- R31-N1, closed: beside the tools the notice ends 8 px inside the map's edge, not the window's.
- R29-S1, mostly closed: the Rearrange notice no longer covers a zone at 150 % on a laptop with
  the column closed (1000, 1024, 1180, 1280 and 1366 wide), at 1180, 1280 and 1366 with it open,
  or on the portrait tablet with it closed, people placed or off the map. What changed:
  - The notice says "Mapa reordenado." / "Map rearranged." (one line; the action's own name), and
    its Undo and close keep a finger's 44 px instead of growing with the text: 64 px tall at 150 %
    instead of 96. Every chronicle undo notice shares this.
  - Above 48em it no longer rises by the phone's bottom bar, which is only shown below 48em: it was
    64 px higher than it needed to be over the map on tablets and laptops.
  - Rearrange brings the whole map into the window when it fits there, so the notice at the
    window's foot sits at the map's foot beside the tools.
  - On the tablet's row of tools it sits beside them on that row when it fits on one line (Undo
    without its icon if need be); below the map, where there is room under it, it sits there.
    Wherever it goes, Undo drops its icon where its words would otherwise take a second line.
  - It never covers the people still off the map, nor their row's title (R31-S2); it may lie over
    that row's empty room. Where it would cover them, it rises to the map's foot.
  - It shows (fading in, 150 ms; hidden at once, with no ghost) once the map is framed and it is
    in its place, so it no longer jumps from under the toolbar to the map's foot as the far view
    begins (R31-S1, R32-N1): 0.9 to 1.9 s after Rearrange, so it is in sight for about 8 to 9 s of
    its 10. Until then it is in the page, announced, but unseen and not pressable.
  - With reduced motion the framing is instant and the far view starts before the minimap hides:
    the notice now counts the minimap gone from the far view's start, so it moves into that room
    and the zones are framed once more around it (R32-B1).
  - With reduced motion the page's own rule (styles.css) gives every change a 0.01 ms transition,
    so on the map what was drawn lagged its styles by a frame: the zone cards were measured where
    they had been and stepped apart wrongly (cards over each other, R33-B2), and the notice was
    measured at its old width and missed the tablet's row (R33-B1). On the map and in its notice
    nothing transitions at all with reduced motion now. The cards also step apart again when one
    is drawn anew or the zoom the cards follow changes.
  - After an early Undo the Rearrange framing still in flight could draw the card the keyboard
    had gone to anew, leaving the keyboard on the page's body (WebKit phone, 5 of 8 runs): when
    either framing ends, the keyboard goes back to the map if it was lost (10 of 10 runs).
  - When the far view hides the minimap and the notice moves into that room, the view is framed
    once more, so the zones stand clear of where it went.
  - E2e at 150 %, six zones: 1180 × 820 with and without the column, 1280 × 800, 1366 × 768 with
    the column and the 820 × 1180 tablet: no line of a zone card lies under the notice, and the
    notice is at most 66 px tall, no person still off the map nor their row's title lies under it,
    and the zone cards stand apart inside the map; with reduced motion too, at 1180 × 820 150 %
    and 1000 × 800 100 % with the column (both fail without the R32-B1 change), 1366 × 768 150 %,
    and the 820 × 1180 tablet at 150 % and at 100 % with the column (all three fail without the
    reduced-motion change), and 1000 × 800 150 % with the column, where only the cards are checked
    (R34-N3). The notice's buttons take no keyboard or press until it is seen, so an Undo cannot
    land while the map is still being framed (R34-N1); the focus-ring check waits for the notice
    to settle before measuring (R34-N2). Without the second
    framing and the tablet row, two of the first five fail. A press held on Deshacer from the
    first frame the notice is seen undoes (R32-N2).
- Open as limits of room, all at 150 % text:
  - With the plots column open at 1000 × 800 (people placed), the notice covers Eryndor's count
    line; at 1024 × 768 it covers Eryndor's count line and, after Fit, El mar's "2 tramas" too
    (both motion modes, R34-N4); on the portrait tablet with the column open it covers El mar's lines
    (placed) or Eryndor's (people off the map, where the tool strip also cuts Eryndor's card);
    with the people placed it now covers Eryndor's counts, and his name too where the campaign's
    name takes two lines in the header (R38-M1: 26 px less map than a one-line name). Right of a 300 px column the six cards, which keep their size far away, fill
    the map's height down to the tools, and no framing clears both.
  - Tablet 820 × 1180, people off the map, column open, after Rearrange and Fit: Eryndor's counts
    lie under the tool strip. Placing the map further left hides whole zones, the party's
    included, under the column, which reads worse.
  - 1000 × 800 and 1024 × 768, people off the map, column open, after Rearrange: three lines of
    La Mano Hundida's name lie under the two-row toolbar. Wider cards there (10rem) put other
    cards under the column or the tools in the cases that are now clear.

### The later re-reviews' items (Inter, ADR 066)

- Inter is self-hosted for the interface text (ADR 066): Windows, Apple devices and CI draw the
  same face, so the room checked here is the room the table gets.
- R37-M1, closed: a name in the row of people off the map takes a second line instead of losing
  its end; e2e checks no name there overflows at 100 % and 150 % (red without the change).
- R37-M3 and R38-M1, closed: the campaign's name in the header is no longer cut beside the actions
  (820 px, 150 %): it takes a second line there, and the actions stay on its row, so the page
  keeps its height. Phones keep it on one line. E2e checks both on the tablet and the laptop
  (red with either earlier header).
- R38-B1, closed: the off-map row scrolls sideways, so it clipped a person's focus ring to its
  corners; the list now leaves the ring its 6 px. E2e checks the ring lies inside the list at
  100 % and 150 % text on the phone, the tablet and the laptop (red without the change).
- R39-M1, closed: in the phone's sheet at 150 % the row's own title left the list narrower than a
  person, whose ring was cut on its right; there the sheet's title names the row, so the row
  gives its whole width to the people (the 150 % check is red without the change).
- R38-M2, closed: after Rearrange at 820 × 1180, 150 %, reduced motion, El mar's card sometimes
  grew a line and reached under "Tipos de hilo". The framing measures the cards' counts in
  proportional figures, but the cards drew tabular ones, 4.6 px wider: where the framing chose a
  zoom just wide enough, the count wrapped. The counts now draw proportional figures, the
  estimate keeps a pixel spare, and the framing waits for the faces it measures with. The
  Rearrange matrix also checks no zone card lies under the zoom buttons or the dock's tools, and
  runs the 820 case under a short campaign name (one-line header, a taller map): 8 of 24 runs
  failed without the change, 24 of 24 pass with it.
- R40-M1, closed: a row of people longer than its room scrolls, and the keyboard could land on a
  person only partly in view. The row now scrolls each person it reaches whole into view with its
  ring (only the row, never the page). E2e Tabs through six people off the map at 100 % and
  150 % on the phone's sheet, the tablet and the laptop (red without the change on the phone and
  the tablet, where the row overflows).
- R41-M1, closed: Chromium focuses a button on a press, so a press on a person cut by the row's
  edge scrolled the row under the pointer and missed. The row now scrolls only for the keyboard
  (`:focus-visible`); the e2e presses 2 px inside the edge and expects that person placed (red
  without the change on the phone and the tablet). R41-O1: the scroll is rounded up to whole
  pixels, which WebKit keeps.
