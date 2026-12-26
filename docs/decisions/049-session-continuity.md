# ADR 049: campaign session continuity

Date: 2026-11-19. Status: accepted.

Closing a game session records one current handoff per campaign. The DM chooses the encounter to resume, records pending rewards and a next scene, and can keep a private note. Each successful close replaces the current handoff. A revision check keeps a second device from overwriting a newer save. The wizard keeps the last saved values when the DM skips a step.

The optional player recap is a separate record. The DM writes the text for players explicitly. Withdrawing the recap removes it from the player view. Combat history remains with the encounter and item deliveries retain their own receipts. Handing out items takes effect on confirmation even if the DM later leaves the session wizard.

## Addendum: the recap leaves the journal (RYT-258, 2026-12-22)

The summary for the table is now written in the last step of the close and lives in the chapter of the session's episode ([ADR 075](075-chronicles-opens-on-a-cover-and-grows-with-the-table.md)), so a close no longer replaces the previous one. That step always shows, also when no session was open. The private note, the next scene and the pending rewards stay in the journal and are read by the DM only. The journal saves first: if the episode fails, the journal is kept and the DM can retry.

A recap written before stays whole in the journal. The application no longer writes it (`save_session_continuity` with a null recap leaves it alone) and the DM can remove it. What is typed in the close is kept on the device until it is saved.
