# ADR 091: What an item hides is another item

Date: 2027-01-02. Status: accepted for `RYT-293`.

## Context

A DM gives items that nobody has identified, and some are cursed (`docs/evidence/RYT-293/design.md`). Whoever carries
an item reads its whole definition, and so does everything that shows it: the satchel, the sheet, the ledger, the
stash, a trade, the news, the export of an account and the connected assistants. Players can open their browser's
tools. The secret has to hold in the data, not on the screen.

## Decision

1. **What it seems is a definition of its own, and the only one that the satchel points to.** Every reading goes on
   showing the definition of the row, and none had to learn that something is hidden. What an item hides is not
   filtered: it is not there.
2. **Layers.** `private.item_layers` says what comes after each definition: what it is (`identity`) and its curse
   (`curse`). Telling one changes `definition_id` of the row in its place, so that its slot, its note and its name stay.
3. **Only the DM reads the layers**, in one call with the values of the storeroom (`get_storeroom_notes`). The tables are
   in `private`, without grants.
4. **Nothing sets it apart.** What seems ordinary has every column as an item that the DM writes: author, origin,
   `looks`. No list changes when something is hidden: what has a curse in the rules is out of the Players'
   search always, and the rest stays in it. Nobody reads when an item was made, which would pair two faces. A
   refusal that other people may hear does not say that there is a curse.
5. **A curse is held by a constraint trigger.** `curse_holds` looks at the end of each operation whether something
   that is held has gone, whatever function did it. The ways known today and those of tomorrow pass through it. The DM
   and what runs without a person are free.
6. **The refusal tells the curse.** The same transaction that refuses cannot write, so the web asks next with the step
   `face`, which answers only to who is held already.
7. **The ledger keeps what was known.** Each line points to the definition of its moment, and `private.item_past` lets
   its character go on reading it. Something found out is a line of kind `equip` with a mark, for the reason of ADR 089, point 9.
8. **The moment is told once.** `private.item_reveals` keeps it until its Player has had it on the screen, and the
   notice of the phone never names it.

## Alternatives rejected

- **A flag on the item and a filter in each reading.** There are more than twenty ways of reading an item, and one
  forgotten is a leak. Each new one would have to remember.
- **A secret text beside the item.** The name, the picture, the rarity, the numbers and the price tell as much as the text.
- **The curse checked in each function.** Nine functions move things today, and the order of a sale that the DM approves
  is another. The trigger sees the result.
- **One item with two readings by role.** A DM also plays in other campaigns, and the same cache would hold both.

## Consequences

- Any new column of `item_definitions` that a Player reads must be the same for what hides something and for what does
  not. `tests/database/hidden-items.test.ts` compares both, column by column and answer by answer.
- The DM's lists leave out what only makes something seem another thing (`kept`), and the forge opens what an item is.
- What was prepared to be given and was not is cleared after 30 days, when the next one is prepared.
- The packs with `curse` are published in production after the web that reads them (ADR 089).
