# RYT-210 validation

Opened on 2 December 2026 from the economy helper design
([design analysis](../../economy-design.md), [ADR 064](../../decisions/064-economy-treasury.md)).
Implemented on 3 December 2026; independent UI review PASS on its third round.

## What was validated

- Unit tests (`src/features/economy/domain/reward.test.ts`): the target, gap, moments left, weights
  and the x0.75 to x1.25 range at levels 1, 5, 11 and 20; a custom curve; the party above the curve;
  no reward moments left; the level falling back to the sheets and to none; the server count of
  moments preferred over the flows, never both; selected characters setting the split; whole-gold
  shares with their remainder; the magic still due; and dice within 5% of the mean from 5 gp up,
  parsed by the dice feature, with no flat number larger than the dice.
- Browser (`tests/e2e/reward.spec.ts`, 390px and 820px, fixture build, test data only): opening from
  the quick switcher (`?do=reward`, consumed once), the loot drawer and the end of a fight (opening on
  the fight's difficulty); choosing a moment and ticking characters; rolling through Rytta dice and
  copying the amount; the above-the-curve state; loading, error with retry, nobody ticked and no
  characters; Escape closing only the sheet over the loot drawer; focus returning to the opener; Hearth
  and Parchment, Spanish and English at 390px; axe (wcag2a, 2aa, 21aa), no horizontal scroll and 44px
  targets inside the sheet.
- Also run: `quick-switcher.spec.ts` (option count now 16) and `campaign-items.spec.ts`.

## After the first UI review (3 December 2026)

Re-validated with `reward.spec.ts` (20 runs at 390px and 820px) and the unit tests of `impactFor`:

- The impact rows, the remainder and the budget follow the amount being given (the roll when one is
  current), as do the Give and Copy figures.
- A partial-reading notice keeps its whole sentence while the sheet scrolls (measured in the browser).
- Enter on Roll leaves focus on it while the server rolls; "Back to the suggestion" moves focus to Roll.
- At 390px the closing actions are one row of at most 84px, and a recipient row stays on screen with a
  roll showing. Copy moved beside the figure; above the curve "Add items" is the filled action.
- Singular and plural remainder, the party named as subject, "their band", the suggested range
  worded beside a roll, moment cards at 56px with a 3px focus ring and a corner check, the dice
  formula kept on one line, always-rendered live regions, and the same icon on every notice.
- At 150% text size on a 390px phone the figure stays on one line (Copy and Roll take their own rows when
  short of room) and the dice formula clears its button; asserted in `reward.spec.ts`.
- Not re-checked: a screen reader.

## Limits

- The suggestion reads the DM snapshot only; nothing is written. Give gold (RYT-211) joins through the
  sheet's `giveSlot`; until then copying the amount is the primary action.
- The roll is logged by the fixture's `log_roll`, not by a hosted database.
- The no-level state is covered by the unit test, not by a browser capture.
- Captures: `reward-*` in this folder (mobile and tablet; rolled, loading, error, nobody and
  no-characters states included).

## Acceptance (3 December 2026)

The owner accepted RYT-208 to RYT-212 as Done after the combined UI review passed (Re-review 8)
and CI on `next` was green, without a check on a real iPhone or iPad or with VoiceOver. Those
layers stay untested. A WebKit accessibility-tree read at 390 px named every finding, purse
meter (value and status), section and dialog control.
