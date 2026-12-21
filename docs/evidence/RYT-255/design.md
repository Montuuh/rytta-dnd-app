# RYT-255 design decisions

The owner answered an options page with phone and tablet mockups on 21 December 2026, taking the recommended option of every question. Decisions for the DM command centre:

- M1. "Ahora" with a live encounter: name, round, whose turn, party portraits with a life line, filled "Continuar".
- M2. nothing live: "La última vez: <next scene>" from the last session record, filled "Empezar sesión".
- M3. session is a state on the strip: "Sesión abierta · 1 h 20", last note, "Añadir nota", "Cerrar sesión".
- M4. several live things: one main card and thin lines under it, each with its action.
- M5. the party at a glance always under "Ahora" (portraits, life line, conditions); touching opens the sheet.
- M6. "Te esperan": settled in place where possible (join request, shop order, rest), the rest links; hidden when empty.
- M7. three large shortcuts (Abrir la mesa, Repartir botín, Diario de sesión) and a compact list (Bestiario, Almacén, Ensayar).
- M8. campaign settings folded into one row "Ajustes de la campaña" that opens the seven.
- M9. "Prepara tu mesa" also for older campaigns, worked out from what they have, with "Ocultar".
- M10. tablet/desktop in two columns (Ahora, party, Te esperan left; shortcuts and campaign right; a slot kept for "Próxima sesión").
- M11. on the phone the bottom bar shows on the landing too, with "Inicio" first.

## Plan decisions

21 December 2026: the owner accepted the recommended option for every point of the technical plan.

- R1. "Empezar sesión" opens a session also when Crónicas is off for Players; the notes are the DM's and the chapter is visible to the DM only.
- R2. Accepting or refusing in place is shown at once with "Deshacer" for 5 seconds; nothing is sent until they pass.
- R3. "Conceder" a rest from the landing rests now for the whole group, with the votes shown in the row.
- R4. During an encounter "Ahora" shows what the table screen shows: hidden creatures stay unnamed.
- R5. "Cerrar sesión" opens the existing session close (journal, then chapter).
- R6. On the landing the side list of panels is gone below 1200 px; it stays on wider screens and inside every panel.
- R7. Only shop orders at the listed price settle in place; an order with an offered price opens the ledger.
- M9 revises K1 of RYT-246 (existing campaigns are not touched): the preparation list is worked out for older campaigns from what they have, and nothing is written until the DM hides it.
- M11 corrected: the bottom bar already shows on the phone landing; the change is the entry "Inicio" first.
- E1, E2. Built by layers at the same time as RYT-254; test schema and production migrations within the delivery.

## As built

- M1, M5. When a fight starts the party moves into the "Ahora" card, so the standalone party row leaves in that change by design; between the calm states it holds its place.
- Requests to join, shop orders and proposals always wait in "Te esperan"; under "Ahora" only the session line during a fight, another live encounter and a rest request appear, at most three.
- Above 1200 px, with the side list visible, the landing does not repeat its destinations: Bestiario, Almacén and the settings row are not drawn; "Ensayar en solitario" stays because the side list has no entry for it.
- When the thing the DM acted on leaves, focus goes to the next row or to the heading "Ahora", never to another action.
