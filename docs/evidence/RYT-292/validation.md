# RYT-292 validation

The group's equipment, the satchel, the stash and the ledger. Decisions in the [design record](../RYT-290/design.md).

## What was built

| Decision | What happens now |
| --- | --- |
| D1 | "Equipo" beside "Alijo" in the DM's inventory: each character with their armour class, what they hold, what they wear, their three attunements and what breaks a rule. A line opens that character. |
| M1 | The satchel shows the things in four piles: to use, to wear, everything else and worn. The load takes one line and opens on a press; the search and the filters open from an icon. |
| L1 | The sheet of something of the stash that can be worn says what it would change, and "Coger y ponérmelo" takes it and puts it on. If it cannot be put on, it stays in the satchel and that is said. |
| B1 | The ledger goes by days, whole, with filters: everything, in and out, used and equipment. What was bought says where and for how much, and a change of equipment is one line. |

## Checks

- `tests/e2e/equipment.spec.ts` covers the four. The specs of the inventory, the stash, the loot cart and the materials were
  brought up to the new screens.
- The ledger asks for pages by date and id together: rows written in one transaction share their date, and a page by date alone
  would lose some of them.
- UI review: the three rounds of RYT-291 cover this ticket. It found that "Ver anteriores" could not be seen nor pressed, because its
  class name was also that of the shade of the tables: the keyboard reached it, and so did the test. The test presses it now.
- Somebody else's changes reach the group's equipment and the ledger through the signal of RYT-300.

## Not verified

- Real phones, Safari and a real screen reader.
