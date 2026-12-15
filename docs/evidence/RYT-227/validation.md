# RYT-227: the creature window, stepping between creatures, and every creature's origin

Status: review (UI review PASS 2026-12-15 after one round of changes). Options page answered by the owner on 2026-12-15 (P1 A, P2 B, P3 A, P4 A,
P5 A, P6 A, P7 A, P8 B, P9 A, P10 A; see the ticket's sources). After seeing it locally the owner
asked for the picture to show whole: "se ve rectangular y la imagen es cuadrada, por lo que se
corta mucho... Intenta que se vea entero."

## What changed

- One window for cards and list (P2 B, P8 B): a centred Mantine modal, full screen on phones.
  The side pane, its close button and the tablet side sheet are gone; the list keeps the
  panel's whole width.
- The window head steps (P3 A, P4 A, P5 A, P6 A): arrows with the names before and after and
  "N de M", the left and right keys (not while typing in a field or a menu), and a sideways swipe
  on touch (60px, mostly horizontal, never from the screen edges, the parts index, tables or
  sideways scrollers). Steps follow the list as filtered and sorted, stop at the ends, replace the
  history entry, start the new creature at the top and announce "name, N de M". The list behind
  marks the creature and scrolls it into view (P7 A); closing focuses its row or card.
- The plate (P1 A): the picture across the head of the stat block, shown whole (square, `contain`)
  on a blurred and darkened copy of itself, at most 22rem tall; name, kind, origin and the
  challenge (with the estimated CR note) follow under it; AC, HP, initiative and speed are four
  tiles (two by two on phones) with the book's extra text small under each number. Pressing the
  plate opens the picture window. A creature without a picture keeps the RYT-226 portrait head.
- Origin (P9 A, P10 A): accent text under the kind on every card and row. Base pack creatures
  that are the SRD say "SRD"; those the pack changed or wrote name the pack. Other packs show the
  words before their subtitle ("Tasha's Cauldron of Everything"); the campaign's own say
  "Propia de la campaña". The window names the pack in full ("SRD 5.2.1", "Rytta, a partir del
  SRD 5.2.1", the full title).

## Superseded check

RYT-181 asked that a phone's first screen show AC, HP and the first two attacks. With the whole
picture as the plate (P1 A and the owner's follow-up), the phone's first screen shows the picture,
the name, AC and HP above the add bar; the attacks follow on the first scroll. The e2e test now
checks AC and HP above the bar.

## Checks

- `npx tsc -b`, `npm run lint`: pass.
- `pack-origins.test.ts`: `packLead` keeps the words before a subtitle.
- e2e (desktop 1440, tablet 820, phone 390): `bestiary.spec.ts`, `bestiary-official.spec.ts`,
  `combat.spec.ts`, `security-headers.spec.ts`, `overlay-back.spec.ts`: 246 passed, 22 skipped,
  1 failed under load (RYT-047/049 on the phone, a click timeout) that passes alone.
  New: "RYT-227 the creature opens in one centred window at every width and text size" (820,
  1280 at 100% and 150%, 1440) and "RYT-227 the window steps through the list as filtered"
  (arrows, keys, two quick presses, the ends keep focus, announcements, touch swipes, a single
  result shows no steps).
- After the UI review fixes: `bestiary.spec.ts`, `bestiary-official.spec.ts`, `combat.spec.ts` on
  desktop, tablet and phone: 235 passed, 22 skipped (single-width tests), 0 failed.

## UI review

Round 1 CHANGES_REQUIRED (F1 focus lost on a disabled arrow at the ends, F2 no announcement
back on the first creature; F3-F9 minor). Fixed: arrows use `aria-disabled` and keep focus, any
step announces, quick presses step on from the last step, a portrait head keeps 12px under the
window head, the plate's CR follows the name in a narrow plate (container query), Enter in the
search reads the live query, no steps for a single result, `touch-action: pan-y` on the window's
frame, dead drawer CSS removed. Round 2 PASS on the same source fingerprint.

## Not tested

Real iOS Safari and Android Chrome (swipe and the system Back gesture), real screen reader
speech, a pack creature with both a picture and an estimated CR (no fixture has one), and a
creature changed by the base pack ("Rytta, from the SRD 5.2.1").
