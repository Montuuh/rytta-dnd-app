# RYT-254 design decisions

The owner answered an options page with phone and tablet mockups on 21 December 2026, taking the recommended option of every question. Decisions for what a Player sees of what arrived:

- N1. a bell with a count in the header of every campaign screen; bottom sheet on phone, side panel on tablet.
- N2. everything someone else did for or to you outside combat: loot, gold, trades, decisions on your
  proposals and shop orders, quests, shops opened, chronicles revealed, level up available, rests, kit undone.
  Not hit points or conditions.
- N3. a short notice at the top with "Ver"; several arrivals fold into one ("3 novedades").
- N4. the first time the app is opened after loot arrives, a card with the item's painting, once
  ("Ver" / filled "Guardar en la mochila"); afterwards it is a row in the tray.
- N5. count on the bell and a dot on the bar entry where it happened.
- N6. gold shows amount, who and the DM's reason.
- N7. opening the tray marks what it shows as seen; a module's dot clears when the module is visited.
- N8. touching a row takes you to the thing and closes the tray.
- N9. grouped by day/session, newest first.
- N10. the last 30 days.
- N11. the hub marks a campaign with novedades (dot and "3 novedades").
- N12. the DM does not see whether Players saw it.

## Plan decisions

21 December 2026: the owner accepted the recommended option for every point of the technical plan.

- Q1. The tray starts empty and fills from the release on, with a line that says so.
- Q2. The Player reads every reason the DM types from now on when giving, taking or sharing out gold, also when editing the sheet; the DM's form says "Lo verá Bruna" under the field. Reasons typed before this are not shown.
- Q3. A Player sees only their own things, not what others received.
- Q4. When the DM undoes a gift the row stays, struck through, and does not count again.
- Q5. The DM gets no tray in this ticket; what Players ask of the DM waits in the command centre.
- Q6. Production migrations are applied within the delivery, after the test schema pass, the security review and the md5 check.
- Q7. "Revealed in Crónicas" is a person the DM makes visible and a chapter the DM adds.
- Q8. The bell updates live, with a check every 20 seconds when the live channel fails.
- E1. Built by layers at the same time as RYT-255.

## As built

- N7. The tray marks what it showed as seen when it closes, not when it opens, as the approved mockup reads ("on closing, the bell goes to zero"). While it is open the bell counts exactly the rows shown as new, arrivals included. Marking at opening also marked rows of pages not yet loaded. A reload or a hidden page with the tray open marks what was shown.
- The primary action of the loot card keeps the approved label "Guardar en la mochila".
