# RYT-267 validation

## The defect

A screen that reads something for the first time has nothing to show. If a live signal says in that moment that the thing
changed, the application asked for it to be read again, and the data library (TanStack Query 5.105) answered with the reading
that was already on its way: it only leaves a reading for a new one when there is something on screen. That first reading may
have left before the change, so the screen learned of it at its next poll, up to a minute later.

## The correction

One place: the application's only cache is now a `LiveQueryClient` (`src/shared/lib/live-query-client.ts`). A first reading that
is told of a change is followed by one more.

- The fourteen live subscriptions pass through it, and so does every operation that asks for something to be read again.
- However many signals arrive during one reading, there is one more, and none when nothing had left yet.
- A refusal counts as an answer from before the change: it is asked once more. A new try after a failure does not, because it
  leaves later.
- Whoever waits for the new answer waits for the reading of now, on the screens in use.
- `scripts/check-architecture.mjs` refuses another client in `src`.

## Checks

- `src/shared/lib/live-query-client.test.ts`, 13 tests. Four of the first nine failed with the library's own client; the other
  four come from the code review.
- `tests/e2e/live-first-reading.spec.ts`: a signal while the first answer is held back, in eleven modules: the fight, the map,
  quests, the stash, rests, trades, the chronicle, the notes of the session, what is shown, news and who asks to join. The
  eleven fail with the library's own client, and read exactly once more with this one.
- The request of a Player that lapses (`table-join.spec.ts`), where it was found: 80 of 80 on tablet and phone with the machine
  at its limit. It used to fail about once in forty.
- Full browser suite on the final code, 24 December 2026, with seventy per cent of the machine: 4181 passed, 599 skipped, 10
  failed, in 46 minutes; five of them one after another. The request that lapses is not among them, for the first time.
  Repeated six times each, nine pass always; the tenth read the page in the middle of its own reload, and is corrected. At
  ninety per cent two still fail now and then, on the code without this change as well: the page that takes too long to open
  and the second tap on "Cambiar".

## Code review

No blocker. Two signals were still lost, and are corrected: one that came after an "it is old" that reads nothing, and one whose
reading ended in a refusal. Two more readings than needed in rare cases, corrected too.

## UI review

Nothing of the interface changes, and it was looked at all the same: passed on 24 December 2026 on source digest
`ee5e0e30eb6368b81e5623d21b98bc05f4c09ab4b5a7a81bbe4b052658a006b0`, in Chromium at 390 and 820, frame by frame against the
library's own cache. In 36 openings of seven screens no skeleton came back, focus and scroll stayed and nothing was said
twice; what was being written and the dialogs that were open stayed. When a refused first answer is followed by a good one,
the content appears by itself.

## What it costs

A channel that connects says "read again", because what changed before it was up was not heard. When it connects during the
first reading of a screen, that screen is now read twice at its opening. The request budget (`network-budget.spec.ts`) holds.

## Left open

- In the quests on a tablet, "Actualizando…" now also shows at the opening, and "Nueva misión" moves 59 px when it changes, as in
  every refresh before.
- "Comprar" waits for one reading more when another screen of the campaign is being read for the first time: about a second
  with slow answers. It waits for the whole campaign (`shops/api.ts`).
- A first answer refused twice says so some three seconds later than before.
- A signal in the pause between two tries of a reading asks for one more than needed.
- The rolls and the changes that a connected assistant proposes have no browser test of their own for this; they use the same
  cache.
- `fetchQuery` with nothing kept joins a reading in flight in the same way (a forged encounter, a glossary entry being
  saved). Nothing live depends on it.
