# RYT-244 validation: UX audit of every flow, and the defects fixed without a design decision

Owner, 18 December 2026: "quiero que hagas un análisis y una auditoría de todo el flow y de toda
la aplicación [...] lo que sea difícil pues habrá que anotarlo y habrá que rehacerlo".

## How it was audited

- Real flow in PRE with two accounts, DM and Player, on two local servers: create a campaign,
  invite by email, accept, create a character in quick mode, turn every Player module on, create a
  quick creature and an encounter with three of it, bring the 205 basic items into the storeroom,
  deliver one item and 50 gp, equip the item. Test data left in PRE: campaign "Auditoría: La Torre
  de Ceniza" (`93e96b7a-5012-4c5a-b36f-e29db58594bc`), marked as deletable in its description.
- 50 screens captured against the fixture backend at 390, 820 and 1440 px (sign-in, hub, settings,
  every DM panel, every Player module, library, administration, legal pages), each with console
  errors, horizontal overflow, targets under 44 px, unnamed controls and an axe run with every
  rule on.
- 20 inner states at 390 and 1440 px: live combat for DM and Player, sheet blocks, the damage pad,
  rest, edit mode, profile menu, quick switcher, the phone's "Más" drawer, new item, new quest,
  member sheet, creation wizard, shop cart.
- Parchment theme, English and 150% text on eight phone screens.
- Not covered: shops, quests, combat turns, session close, rest, level up and trades in PRE (seen
  through fixtures only); a real screen reader; a keyboard-only pass of every screen.

## Result

No horizontal overflow at any size and no unnamed button or link. Findings by severity: 5 high,
12 medium, 21 low, plus four kinds of accessibility defect. The owner has the full report with
captures and the decisions to take (options page of 18 December 2026); the reworks open their own
tickets once answered.

### High

- F-008 Invitation is by email only, one address at a time, and no email is sent; no link, QR or
  table code.
- F-014 A character made in quick mode has 0 gp, no equipment and no spells, and the sheet does
  not say what is missing.
- F-018 A new campaign shows Players one module; the other seven are off behind eight switches in
  Settings, and "Pending" does not mention it.
- F-020 The storeroom of a new campaign is empty although item packs were ticked at creation; the
  difference between a pack and the storeroom is not explained there.
- F-031 A Player gets no notice or mark when loot or gold arrives.

### Medium

- F-002 A campaign cover loads late as an empty dark box; so does a campaign without one.
- F-004 Create campaign on a phone: 28 pack checkboxes by kind, the footer scrolls away, the dialog
  is not full screen.
- F-005 After creating a campaign or accepting an invitation the member stays on the hub.
- F-019 "New creature" is inside the "⋯" menu of the bestiary.
- F-021 Sign-in on a phone: three left-aligned buttons of different widths, helper text over the
  painted dice.
- F-024 "Cerrar sesión de juego" reads as signing out; the empty journal gives no lead.
- F-026 The SRD licence text opens the glossary.
- F-030 Crónicas receives a Player on Reparto with "Tras el ep. 1" and no introduction.
- F-035 The landing has no picture of the product in use (RYT-152).
- F-036 The DM's party on a phone takes about 500 px per character.
- F-037 At 150% text the bottom bar cuts its labels and the header cuts the campaign name.
- F-038 The DM command centre is a menu of equal tiles; it does not show what is going on now.

### Low

F-001 cold start shows the emblem alone for about 8 s on a cold dev server (not measured in
production); F-003 the hub card is not a link as a whole; F-006 a hidden measuring textarea in the
tree; F-009 an invalid invitation email shows the browser's bubble; F-010 "Copiar instrucciones"
does not show what it copies; F-011 the invitation does not say who invites; F-013 the character's
name is asked twice; F-015 two minus glyphs on the sheet; F-016 distances in feet only; F-017 the
phone's Player-view switch has no visible label; F-022 bestiary rows wrap to three lines with a
dangling "·"; F-025 a lone accent dash in the party level card; F-027 "Resumen para los jugadores"
orphaned under an empty party; F-028 the floating "Nota" button covers content; F-029 two empty
messages in a Player's quests (fixed here); F-032 an item's name twice when both languages match;
F-033 "Equipado en Mano principal" twice in the page text, to verify; F-034 a satchel whose items
are all equipped says nothing is carried (fixed here); F-039 "Publicar" and "Guardar borrador"
weigh the same in a new quest; F-040 the "Editando la ficha" notice takes a third of a phone
screen; F-041 "Abandonar campaña" sits right above "Ajustes" in the profile menu.

### Accessibility

- A-1 WCAG 2.5.3: accessible names without the visible words. Fixed here where the words were
  absent: the new-character slot ("Nuevo personaje") and an undated chapter ("Sin fecha"). Left as
  they are, because the name holds the visible words in another order or beside a decorative
  wordmark or monogram, which the analyser joins to them: the header's campaign link, the HP ring,
  the stat breakdowns, inventory tiles, "Mis personajes" and the people row of Hilos.
- A-2 WCAG 4.1.2: the phone sheet of Hilos put its label on the drawer's root, a `div` without a
  role, so the dialog had no name. Fixed here.
- A-3 best practice: two banner landmarks while a drawer is open (the app header and the drawer's
  own header). Open.
- A-4 WCAG 1.4.4: F-037. Open.

## What changed

- `roster.newSlotLabel` and `book.date.add` start with the words on screen.
- `PeekSheet` names its dialog through the drawer's `attributes.content`.
- Quests: the "pick a quest" placeholder shows only when there are quests, so an empty journal has
  one message.
- Satchel: with nothing loose and something equipped, the empty panel says "Lo que llevas está
  equipado: míralo en Equipo."
- Loot drawer: with items and gold ready the button reads "Entregar N objeto(s) y el oro".

## Checks

- `npm run check`: passed (typecheck, lint, architecture and docs contracts, unit and SQL tests,
  build).
- E2E at 820 and 390 on a private config (own port and output folders, because another session
  shares the checkout): quests, gold, roster, chronicles-edit, chronicles-map, chronicles-factions,
  inventory, campaign-items and session-journal. 356 passed, 1 failed:
  `chronicles-factions.spec.ts` "RYT-239 folding the party leaves one node" at 820, which fails the
  same way with `peek-sheet.tsx` reverted, so it does not come from this delivery; it stays open
  for RYT-239.
- New assertions: `gold.spec.ts` "RYT-244 the loot button names the gold it delivers with the
  items"; `inventory.spec.ts` "RYT-244 a satchel whose items are all equipped says so" (with the
  axe and 44 px audit); `quests.spec.ts` the empty journal has no "pick a quest" line. Labels pinned
  in `roster.spec.ts` and `chronicles-edit.spec.ts` updated.
- Full signed-in suite on the same private config (1440, 820 and 390): 2298 passed, 11 failed,
  none from this delivery. Five are pinned to the standard port and cannot pass on a private one
  (`identity.spec.ts` "Google sign-in uses PKCE and an exact Pages callback" at the three sizes,
  `offline-shell.spec.ts` "RYT-128 a reload without signal" at two). Three passed when run alone
  (`bestiary.spec.ts` RYT-227 centred window, `dice.spec.ts` RYT-137 initiative focus,
  `offline-shell.spec.ts` RYT-013 parchment). Three fail the same way with this delivery's file
  reverted: `chronicles-factions.spec.ts` "RYT-239 folding the party" at 820 and
  `offline-shell.spec.ts` "RYT-161 quests keeps its data after a failed refresh" at 820 and 390
  (the quest it waits for never shows; cause not investigated here). They stay open.
- Not run: the demo and security-header projects of `npm run test:e2e` (they build on the shared
  ports); this delivery does not touch what they cover.

## UI review

Independent review of 18 December 2026 on the reviewed source: PASS. It rendered the fixes at 390
and 820 in Spanish and English, both themes and 150% text; the phone sheet of Hilos is found by its
name in both languages and axe reports nothing on it. Findings left open, none blocking:

- Low: the satchel's empty texts speak to "you" also when the DM reads a Player's satchel (true of
  the earlier text too).
- Low: at 820 the lone empty-journal panel keeps the left column; it could span the row.
- Low: no e2e names the phone sheet's dialog, and the map's axe pass looks only at the main
  content.
- F-042, medium, earlier than this delivery: at 390 with 150% text the "Oro" title of the gold
  line in the loot drawer is squeezed to one letter per line.

Not checked in a browser: the undated chapter's button (code and its updated e2e only), the
satchel in the DM's Player view, the empty journal on parchment.

## Owner's answers

20 December 2026, on the decisions of the report. He added that each is iterative: every design or
plan is discussed with him in detail before it is built.

- P1 Invitation: a link, a QR and a table code; email stays as an alternative.
- P2 Modules of a new campaign: all on, with three presets at creation.
- P3 Quick sheet: starting equipment, gold and spells set automatically, plus a list of what is
  left on the sheet.
- P4 Storeroom at creation: the basic set enters by itself, with Undo.
- P5 Notices to Players: a tray of what arrived, a brief notice and a mark on the bar.
- P6 Command centre: a strip of what is going on now and a list to prepare the table, tiles below.
- P7 Glossary: out of the bar and into the search; the licence goes to the foot.
- P8 Crónicas: a cover with three first steps and a simple mode of one summary per session.
- P9 New modules wanted in the plan: next session and attendance, party loot, show to the table,
  DM screen, notices on the phone.
- P10 New art: painted in the owner's ChatGPT from his browser by the delivery, approved by him in
  the image queue.
- P11 Order: "from zero to playing" first (P1 to P4 in one delivery).

Revision, 21 December 2026: the owner revised P7 when answering the options page of RYT-257 (G7). The
glossary does not leave the bar: it stays a module, with the same place and switch, and the search is
added beside it. The licence goes to the foot, as answered. See
[RYT-257's design](../RYT-257/design.md) and
[ADR 074](../../decisions/074-one-search-over-what-the-reader-already-has.md).

