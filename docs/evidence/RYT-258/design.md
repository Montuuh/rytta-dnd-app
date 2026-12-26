# RYT-258 design decisions

The owner answered an options page with phone and tablet mockups on 21 December 2026, taking the recommended option of every question. Decisions for the entry to Crónicas:

- H1. Crónicas opens on a cover: the campaign's painting, "La última vez" with the last summary, and the earlier episodes threaded below, one summary each. The other places are one touch away.
- H2. On an empty cover, three first steps for the whole table that tick themselves: "Cuenta la primera sesión", "Apunta a quien habéis conocido", "Sube una foto". They leave when done.
- H3. The module grows with the table: at the start only the cover shows; Reparto, Álbum and Hilos appear when someone adds the first thing or opens them from the "+" ("Añadir a la crónica"); the Libro when an episode grows from summary to chapter.
- H4. Campaigns that already have a chronicle stay complete, with the cover in front. Nothing is hidden or lost.
- H5. The summary of each session lives in one place, the summary of the episode's chapter. Closing the session writes it there, it is what Players read as "La última vez", and the next one does not overwrite it.
- H6. Anyone at the table may write it, as in the rest of Crónicas; at session close the DM gets a draft to check.
- H7. It is written in one box with three optional prompts ("Qué pasó", "A quién conocisteis", "Qué queda pendiente"), a title and an optional picture.
- H8. "Episodio 3" is written out, never "ep."; the selector appears from the second episode on and reads "Cómo estaba todo tras el episodio 3".
- H9. "Resumen para los jugadores" in Grupo becomes a card at the top, "La última vez", one line that opens the cover; it is not drawn while there is no summary.

## Plan decisions

21 December 2026: the owner accepted the recommended option for every point of the technical plan.

- T1. The recap already written in the journal stays whole as it is: it is "La última vez" until the first new summary, then the last entry of the cover.
- T2. Players see the summary when the DM presses "Guardar y cerrar". Chapters get no draft state.
- T3. With Crónicas off, Players read that summary and only that, in Grupo. The close says so and the DM can untick it; nothing written earlier in a hidden chronicle appears.
- T4. As today, the night's notes become the chapter's text at close, so the Libro appears after the first session with notes.
- T5. The three first steps also leave once the second episode is told.
- T6. The full sentence in Reparto; in Hilos "Tras el episodio 3". Screen readers hear the full sentence in both.
- T7. The box at close starts with the night's shared notes, in order, cut at a whole note to fit; never DM-only notes nor notes naming someone hidden. Without notes, the empty box with its three prompts.
- E1, E2. Built by layers at the same time as RYT-257; the migrations reach the test schema and production together within the delivery, after the security review, a rolled-back rehearsal and a check that the published web still closes sessions.
