# ADR 089: What is worn counts, and only while it works

Date: 2027-01-01. Status: accepted for `RYT-290`.

## Context

An item had a slot and a few numbers, and only the armour class read them. Magic was text. The owner asked for
equipment that follows the rules and shows on the sheet (`docs/evidence/RYT-290/design.md`). Three things had to
be settled: where the magic of an item is written, who is attuned to what, and where the numbers are summed.

## Decision

1. **The magic of an item is data of the item.** `item_definitions.properties` gains `attunement`, `effects` and
   `bases`. `effects` has a closed list of keys, each with its range, checked by `private.item_effects` and by
   `itemEffectsSchema`. An unknown key is refused when it is written: a mistyped one would be an effect that
   nobody applies. When it is read, a word that this version does not know is left out and the rest counts.
2. **Armour and dice always count; magic waits for the attunement.** `base`, `dexCap`, the dice and a shield's own
   bonus are the object. `effects`, `attackBonus`, `damageBonus`, `speedBonus` and the rest of `acBonus` are its
   magic.
3. **The attunement is a mark on a row, read by character and item.** Nobody can be attuned to two copies, so
   `inventory_items.attunement` on any of the units answers for all. A trigger hands the mark to another unit when
   the row empties, and ends it when none is left. Three is checked under the lock of the campaign.
4. **A rest completes it.** One item waits at most. `private.rest_apply`, which already runs once for each
   character who rested, completes it in the same transaction. The DM may complete it without one.
5. **The sheet keeps what it was written with.** What is worn never changes `build`. Abilities, saves, skills and
   attacks are summed when they are read (`characters/domain/worn.ts`). Two numbers are stored because others read
   them without the inventory: the armour class, and the part of the maximum hit points that comes from what is worn
   (`character_sheets.equipment_hp`), so that it can be taken back exactly.
6. **Two places reckon, and a test holds them together.** `private.recompute_worn` and `acBreakdown` with
   `wornHitPoints` are the same rule. `tests/database/worn-parity.test.ts` puts 300 random outfits of real SRD
   items on characters of several classes and compares both. The rest and the initiative's limit read the same
   abilities through `private.worn_score`.
7. **Wearing is one step.** `public.wear_item` puts on, puts away what was there and answers what went. The web
   does not take off and then put on: a lost answer in the middle would leave a character without armour.
8. **Nothing is forbidden that the rules allow.** Armour without training, too heavy or with disadvantage is worn
   and told. Training comes from the class, and `build.training` corrects it. An unknown class knows everything.
9. **The ledger keeps its kinds.** An attunement is written as `equip` or `unequip` with a mark in `after_value`.
   A released web refuses the whole ledger when it meets a kind it does not know (ADR 080).
10. **An item without a type is made into one, once.** `bases` lists what it may be. The one that is chosen becomes an
    item of the storeroom with the dice of its base and its own magic, and is used again the next time.

## Alternatives rejected

- **A table of attunements.** A second place to keep in step with every way a unit has of leaving a satchel: trade,
  sale, stash, discard, undo.
- **Effects written in the sheet when something is put on.** Taking it off has to undo exactly that, and an edit in
  between makes it impossible. It is how the manual armour class went wrong.
- **An engine of formulas in the item.** The 630 published items need twenty keys. What depends on a choice, an action
  or a target stays in the description, where the table decides.
- **Refusing armour without training.** The rules allow it, and a DM's homebrew class would be locked out.

## Consequences

- A new effect needs its key in both schemas, its sum in `worn.ts`, its words in `worn-es.ts` and `worn-en.ts`, and
  `recompute_worn` if it touches the armour class or the hit points.
- Packs with the new keys are published in production only after the web that reads them: the released one checks
  each entry strictly and would leave those items out.
- Unidentified and cursed items need their own design (RYT-293): today whoever carries an item reads all of it.
