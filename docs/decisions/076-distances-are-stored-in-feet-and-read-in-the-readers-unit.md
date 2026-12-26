# ADR 076: Distances are stored in feet and read in the reader's unit

Date: 2026-12-22. Status: accepted for `RYT-262`.

## Context

The sheet, the items, the load and the map wrote every distance in feet, in Spanish too, while the
Spanish rulebooks use metres (audit finding F-016). The owner answered an options page on 2026-12-22
(B3, in `docs/evidence/RYT-262/design.md`): metres, feet or squares, chosen beside the weight unit.

## Decision

1. **Feet are the only thing stored.** No column, RPC, export or tool of the MCP server changes. The
   unit is presentation: `src/shared/lib/distance.ts` converts and `useDistanceFormat` writes.
2. **The conversion is the one of the Spanish rulebooks:** 5 feet are 1.5 metres and one square, so
   30 feet are 9 metres. It is exact with one decimal for whole feet, in both directions.
3. **The unit follows the language until the reader chooses:** metres in Spanish, feet in English. The
   choice is kept on the device for the signed-in account, as the weight unit is.
4. **Fields work in the reader's unit and store feet.** A step is one square. A field nobody changed
   keeps the exact feet it had. A value that is not a whole number of feet is refused: the message
   offers the squares on both sides, and a field that must have a value goes back to the one it had.
5. **Only structured numbers are converted.** Long texts of rules, spells, creatures and prose keep
   what their book says. A wrong number is worse than a number in another unit.
6. **On the map, the ruler gives the chosen unit first and the squares after.** With squares chosen,
   the language's unit comes second.

## Alternatives rejected

- **Exact metres (30 feet are 9.14 m).** No table plays with them, and squares would not add up.
- **Storing the unit with each value.** Two people at one table may read different units.
- **Converting distances found inside texts.** A pattern cannot tell a range from a measure in a story
  or an area from its height.

## Consequences

- A sheet may show "9 m" beside a trait that says "30 feet". It is what its source says.
- The Oracle and a member's own AI go on speaking in feet or as their source does.
- A new screen that writes a distance uses `useDistanceFormat`, never a number with "pies".
