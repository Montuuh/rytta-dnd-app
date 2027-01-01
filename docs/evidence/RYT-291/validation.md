# RYT-291 validation

Equipment on a figure, and what it changes on the sheet. Decisions in the [design record](../RYT-290/design.md).

## What was built

| Decision | What happens now |
| --- | --- |
| E1 | The portrait at full height with its places around, hands and armour larger at the foot. Under each piece, what it gives. A number on an empty place says how many things of the satchel go there. Without a portrait, a painted armour stand (IMG-754). |
| E2 | A place opens with its piece, the attunement and everything that fits, each with its numbers before and after. One press changes it. What is put away is said before and after. |
| E5 | A magic weapon or armour without a type asks which one it is when it is given to a character, laid in the loot, put on sale or found in a satchel by the DM. "Arma +1" and a longsword make "Espada larga +1", which stays in the storeroom. |
| E6 | The Player reads "Sin datos de daño" on the piece. The DM gets each of those weapons beside the one of the rules it is called like, and gives it those dice with one press. |
| F1 | The sheet's numbers come summed. A score that an item changes says by which, and the row "Equipo" opens the same figure. |
| F2 | "Activo ahora" under the abilities: what goes against the character first, then resistances, senses, advantages and charges, each with its item. |

## Differences from the design

- Two copies of an item that asks for attunement can be worn, and one works: the rules do not let anybody be attuned to both. The
  other says so.
- The numbers stand above the figure and not under it, so that the phone's bottom bar never hides what a change did.

## Checks

- `tests/e2e/equipment.spec.ts`, at 390 and 820, both languages and schemes at 150% text, with axe and the 44px measure: the change
  of a piece, a two-handed weapon and the shield, the attunement with its rest, its limit and the DM, the training corrected
  by hand, the sheet, the magic weapon without a type, the group's equipment, the stash and the ledger.
- It found four faults that were corrected: the DM's page that did not open, two columns that overflowed at 150% on a tablet, a
  message lost with the last weapon that was given dice, and buttons that let the keyboard go while they waited.
- Design critique on the captures: the things of each character lined up in the group's list on a phone, and the two columns of
  "Activo ahora".
- UI review: three rounds on 1 January 2027, the last one on the source of this delivery and RYT-300 together. It passes. The
  first asked for 18 changes and the second for five. Among them: a second tap could end another attunement, somebody
  else's change moved the keyboard onto "Quitar", and in a long list neither the wait nor the failure was seen. What is left is low and
  is RYT-294.
- Forced colours, a phone lying down and the chooser in the shops were tried in that review.

- The whole signed-in browser suite, on the source of this delivery with RYT-300: 4470 pass, 615 do not apply and 15 failed. Three of
  the 15 need the usual port and pass on it. Ten pass alone. The other two fail as often without this delivery: RYT-246 ("A medida"),
  4 of 14 on both, and RYT-260 (the press that closes a menu), 1 of 32 on both.
- Database suite: 2208 pass.

## Not verified

- Real phones, Safari and a real screen reader.
