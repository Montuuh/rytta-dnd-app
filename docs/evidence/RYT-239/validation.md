# RYT-239 validation: factions on the map of threads

Status: review. Interface built and tested with fixtures; the conversion migration is applied to
PRE and waits for the release to reach production.

## What was built

- `src/features/chronicles/domain/faction-map.ts`: a faction's frame (the zone named like it, or a
  rule around its members at the episode), its banner point, each member's state at the episode
  (in, left in N, joins in N), who to dim, and folding (inner threads go, outer ones merge per
  other end and kind).
- Map (`threads-place.tsx`, `thread-nodes.tsx`, `threads.css`): the banner node on the frame's top
  edge, in the faction's colour with ink chosen by luminance, where faction threads end and with the
  same handles and radial menu as a person; members out of the faction at the episode in grey with
  a door mark and "salió en el ep. 9" / "entra en el ep. 9"; folding into one node with the
  members' faces and merged threads with "×n", kept per reader in the browser; the banner opens the
  faction in the panel. Factions are left out of Rearrange (they follow their members and zone) and
  of the off-map row when they have a frame.
- `latestEpisode` counts memberships; `playerView` drops hidden memberships for the DM's Player
  preview.
- Migration `20270204120000_chronicle_factions_convert.sql`: runs the RYT-238 conversion for every
  campaign, in production and PRE.

## Design flow

- Brief: no match in the design database for grouping graph nodes, so the direction follows its
  general rules (contrast, 44px targets, readable dimming) on the map's existing language.
- Direction: the pennant is the one memorable element (swallowtail, faction colour, Literata
  name, member count as text, not a pill); everything else quiet. Widgets: Mantine `ActionIcon`
  for fold; the banner and frame are React Flow nodes like the existing ones (nothing in Mantine
  or the shadcn kit draws a map node).
- Critique (two isolated assessments): the detector found nothing in the new code (two older
  side-tab warnings elsewhere in `threads.css`). The design review's P1 and P2 findings were
  applied: the computed frame is a solid rule so it no longer looks like a zone; the away state
  uses a corner mark instead of a dashed outline, which the plot ring already uses; aria labels
  carry the away note, the member count and the folded state; the focus and selection ring follows
  the pennant's shape; the fold button hangs from the pennant, keeps 44px down to the far-view
  zoom and has one label with `aria-pressed`; "ep." before episode numbers.
- UI review: three rounds. Round one, CHANGES_REQUIRED: a selected zone drew over the pennant;
  Enter on the fold button also opened the faction; merged lines could not be read (a tap opened
  one hidden member's thread). Round two, CHANGES_REQUIRED: opening a faction did not bring it into
  view (its card covered it); the "×n" sat among other people; the merged label's name said
  "Edit". All fixed: faction nodes stand above a selected zone, buttons inside a node keep their
  keys, a folded faction lights its members' threads and a merged line opens its other end (whose
  card lists each thread), the reveal uses the banner or folded node, and the count and label sit
  next to the folded faction with the name "Abrir a Rose: 2 hilos de Plot". Also: a picking ring
  on the pennant, fold icons that do not read as close, the fold button above the pennant (beside
  it when folded), "Persona o facción" in Connect with…, and the factionInUse error says what to
  do. Round three: PASS on the committed content (fingerprint
  `39b1706afda151374e44b207b046b2285c6bee1725a408dcb4a5f31a4820b589`, computed in a clean worktree
  because other sessions were editing unrelated files in this checkout).
- Copy audit: no candidates; the six strings are states and an accessible name.

## Acceptance

| Criterion | Evidence |
|---|---|
| El grupo shows one banner with Evran, Gobta and Conga's threads; stepping episodes shows who is in | `chronicles-factions.spec.ts` "the party is a banner…": 6 members, Leovigildo and R0B3R "salió en el ep. 9" at 10, Lilia "entra en el ep. 9" at 8; opening the banner lights "Nos paga" and "Juró seguirnos…" |
| Folding leaves one node with merged threads and counts; unfolding restores; nothing is written | "folding the party…": four faces and "+2", Vakkrak hidden, Leovigildo (left) stays, the two members' threads to Rose are one line "×2" that opens Rose, kept on reload, unfolds, Enter on the button folds without opening the card; fold state is local only |
| A thread to a faction with the + handle, Connect with… and long press | Connect with…: "a thread starts from the faction…" saves `from_person` = the faction. The UI review checked long press on the banner (radial menu) and a person's Thread action ending on the banner; the + handle drag onto a banner was not tried |
| Keyboard and screen readers reach the banner, the fold control and faction threads | Banner nodes are in the map's roving tab order; fold is a labelled button with `aria-pressed`; axe passes at 390 and 820 px in es/Hearth and en/Parchment |

## Checks

- `npm run check`: 234 files, 2202 tests, build.
- Unit: `faction-map.test.ts` 5/5; `chronicle.test.ts` adds the Player preview of memberships.
- E2E, `identity-tablet` and `identity-mobile`: `chronicles-factions.spec.ts` 7 passed, 3 skipped
  (the phone skips the tablet map flows; the UI review checked them at 390 px by hand). `chronicles-map.spec.ts` and
  `chronicles-cast.spec.ts`: a first run alongside `npm run check` had 15 failures, then 1, all of
  the cold-start kind (board or URL not ready in time); each failed test passed when run again
  alone.
- Captures: `docs/evidence/RYT-239/captures/` (390 and 820 px, es Hearth and en Parchment, episode
  10 and 8, opened, folded).

## Hosted

- Dry run of the conversion on production, rolled back: 10 factions in Astyr (9 new, "Mercenarios
  del círculo y la estrella" turned into the faction it names), 38 memberships, a second run 0.
- PRE converted on 17 December 2026: 9 factions, 36 memberships. Production unchanged (0 and 0).
- Applied in the [release of 26 December 2026](../releases/2026-12-26.md): `20270204120000_chronicle_factions_convert.sql` and the MCP
  functions (`mcp`, `mcp-pre`) with the RYT-238 tool changes.

## Not verified yet

- The + handle dragged onto a banner; long press on a real device; screen readers, iOS Safari.
- The real Astyr map after the conversion, a computed frame (a faction without its own zone) and
  two folded factions at once.
- Minor findings left from the review, fixed with RYT-240 on 18 December 2026: merged labels now
  come over the other labels (m8; e2e checks the label's centre reaches it or its own line); a
  folded line that stands for one thread opens that thread under its own name, and only lines for
  several threads open the other end (m9).
