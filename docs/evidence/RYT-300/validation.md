# RYT-300: an open screen asks only for what changed

1 January 2027. Decision: [ADR 088](../../decisions/088-a-campaign-says-what-changed.md).

## What production said

The project's own records, read on 1 January 2027. One person had a sheet open.

- 306 of the 384 requests of that hour were that sheet, reading itself again: eight every 20 seconds.
- One of the eight was the whole list of the campaign's things: up to 216 kB before compression.
- Since November, the statement that reads the live channel takes 53% of the time of the database. The signal adds one small row for each
  operation to it.

## Requests of a screen open and untouched

Five minutes at 390 px with the live channel up, with the browser tests' backend. The bodies are those of the tests, so only the
requests are compared.

| Screen      | Before | After |
| ----------- | ------ | ----- |
| The sheet   | 242    | 64    |
| The satchel | 162    | 41    |
| The party   | 147    | 53    |

Of what a screen shows, each reading goes once in the five minutes; before, 15 or 30 times. What is left are other readings, most of
them once a minute: the campaigns, the rest, the trades, the news, what is being shown and the dice log.

## Tests

- `tests/database/campaign-changes.test.ts`, in production's schema and in PRE's: which part each change says, once for each operation;
  nothing when nothing changed; a fight only while it can lock a sheet, never a draft nor a creature; stamps that move whatever the
  order in which the operations end; the members and nobody else; nobody writes; the daily cleanup; a campaign that is deleted.
- `tests/e2e/network-budget.spec.ts`, nine cases, in Chromium and here also in WebKit: the budget of the three screens; what the DM gives is at
  once in the open satchel without the rest of the campaign; a thing made and given in one go; ten seconds without the live
  channel; the old interval when the stamps cannot be had, and quiet again when they can; what changed while the screen was opening; who
  is no longer the DM.
- `src/shared/lib/rounds.test.ts`: signals that never stop neither starve the question nor multiply it.
- `tests/e2e/live-changes.spec.ts`, twelve cases, here in Chromium and WebKit: a change that arrives in the middle of something. With the first
  version of this delivery six of them fail; the others are of its repairs.

## Security review

An independent review before the migration reached production. Nobody who should not could read or write anything. It asked for these, and
all are done:

- The signal told that a fight was being prepared and that a hidden creature joined or left one.
- A steady stream of changes cancelled each question before its answer, and everybody's screens stood still.
- Six readings were not told that a character had changed hands.
- A role that changes kept what was read with the former one.
- The recovery in the header had an order that stopped the nightly cleanup.

Accepted, and written in the decision: a Player can know that the health of somebody who does not share it changed, without knowing whose.

## Interface review

An independent review found what my tests had missed: a change that used to come every 20 seconds now comes while one is pressing, and some
screens did not expect it. Repaired:

- The DM's counters lost presses, in 4 of 23 bursts, and the number jumped back in 11: the signal of the first press read the list while the
  others were on their way.
- The gold editor wrote over a change that came while it was open. Now it is refused, as the other editor did.
- A change whose reading failed was seen after five minutes. Now after the reading's own interval.
- A blow that landed while the Player's own change was unanswered was never seen. It was already so.
- The character wizard lost what was written when a reading failed. It was already so.
- "Actualizado hace 3 min" on what had been checked a moment ago, and "Actualizando…" at each blow.

- Two characters pressed by turns still lost a press now and then. It was already so.
- The first repair of the counters hid for five minutes what others changed just after a press, while any other reading was slow.
- In English with large text, "Damage" did not fit its key. It was already so.

- With a list of things that takes more than four seconds, the second of two renames was missed for five minutes.

Left: with a health reading of six seconds and a blow every three, the sheet waits for the blows to stop, and is right seven seconds after.

Two more belong to the inventory and go in its own delivery: a thing that is taken away while it is open closed without a word, and a
note on one's own copy that was refused once was refused for ever.

## Not tested

The live channel of the real project with several people at once, a phone's battery and a real iPhone.
