# RYT-293 validation

Unidentified and cursed items. Decisions in the [design record](design.md), architecture in
[ADR 091](../../decisions/091-what-an-item-hides.md).

## What was built

| Decision | What happens now |
| --- | --- |
| I1 | The DM writes a name, what is noticed and what it looks like. A wax seal with a closed eye lies over the picture, and "Sin identificar" takes the place of the rarity. Without the seal nothing says that there is a secret. Nine plain pictures (IMG-755 to IMG-763) replace the backpack for what is worn and has none of its own. |
| I2 | The numbers of the character are those of what it seems. Under the figure and under each character of "Equipo del grupo", the DM reads "Con lo oculto: CA 16 → 17". |
| I3 | "Examinar en el descanso" on the card and on the place. The rest says what was found out, or that nothing was. A potion has "Probar un sorbo". |
| I4 | The seal breaks over whatever screen of the campaign is open: the name, what it was called until now, what it gives, what changes and "Sintonizar". It is told once. The phone says "Has averiguado qué es un objeto". |
| C1, C2 | A curse opens the same way, with what it holds and its text. It stays in "Activo ahora" on the sheet while it acts, also with the thing in the satchel. Each refusal says that it takes the spell Remove Curse. The DM has "Levantar maldición". |
| D1 | "Lo que parece" on the sheet of the storeroom, with both faces while it is written. When it is given, a switch with both faces. On the loot shelf each magic thing has a button to hide it, and only what is prepared or cursed is asked about. The cart says what each hidden thing is. |
| D2 | In "Equipo del grupo", what each one wears without knowing it hangs from their line, with "Contárselo" in two presses. "Solo lo oculto" adds what waits in the satchels. |
| V1 | The shop's list says "Antes de comprarlo quiero saber qué es". What was sold as ordinary is listed for the DM for 30 days. |

The forge and the editor of the packs write a curse: what it does, in each language, what it does not let do and what
the item is called until it is told. The four cursed items of the SRD have theirs.

## Found and corrected on the way

- **Security review, first round: seven high findings and five medium.** An item that hid something could be told from an
  ordinary one by its author, its origin, a property and the answers of a call; a curse in bold reached its Player; a
  trade took the gold for something hidden afterwards; the other side of a trade heard of a curse. All were corrected, each
  with its test.
- **Second round: two high.** Two faces of one thing had the same moment of creation, and a refusal still named a curse by
  another way. Corrected, with the picture of an item whose curse alone is hidden and the count of spare units.
- **Third round: one high and one medium.** The path of a picture has the id of the item it was uploaded for, and named the one
  that was hidden; and a connected assistant could put a cursed item on sale as it is. Corrected.
- **Design critique on the captures.** The backpack in place of a ring; the whole text of a curse in every list; examining as the
  first thing for the DM; the way out of the curse below the edge of the phone. The browser suite found that the
  loot asked about every magic item, which stopped the DM each time.

- **UI review, first round: five blocking findings and seven more.** The forge and a saved lot gave things without asking, and told
  everything; "Levantar maldición" told all that was hidden with one press; the warning of "Contárselo" was far from its
  button; "Sintonizar" failed without a word with three attunements; the trade's picker called "Común" what nobody
  knows. Also the keyboard after each step, a phone lying down, and a tap outside that ended the moment. All
  are corrected and have a test.
- Found while correcting them: a shop could put on sale what was prepared or cursed as it is. It asks now too, with the
  price of what it seems, and the DM's stock says what each one is.
- **Second round: one blocking, one medium.** The second question in a row could not be answered nor closed; and what looked
  ordinary went on sale at its true price. Corrected, with a test of two secrets in a lot and in a shop.
- **Third round: one blocking.** Letting go of an armed "Contárselo" moved the rows under the finger, and a tap on another one armed
  a third. It lets go once the press is over now, with a test of real taps.
- **Fourth round: one blocking.** A double tap on "Contárselo" told the secret before its warning could be read. The second tap of a
  double tap does nothing now.
- The fifth and the sixth pass. Three minor things stay: a double tap lets go of the button, so its warning shows for a
  moment; four quick taps are not a double tap; and after lifting a curse that was told already, the card's focus starts again
  from its top.

## Checks

- Database suite, 2281 tests: in the last whole run one waited too long with the machine busy (the refresh of PRE), and it passes alone. `tests/database/hidden-items.test.ts` has 58, in `public` and PRE. One reads every table and call that a Player can
  read and looks for what is hidden. Another compares, column by column and answer by answer, something that hides with
  something that does not.
- `tests/e2e/secrets.spec.ts`: 26 tests at 390 and 820, both languages and schemes at 150% text, with axe, the 44px measure
  and the keyboard.
- The whole signed-in browser suite: 4478 pass, 616 do not apply and 20 failed. Two were this delivery's, and are
  corrected. Three need the usual port. The rest pass alone or fail as often without this delivery: five of them, three times
  each, 8 of 45 with it and 7 of 45 on the branch without it (RYT-117 the glossary's index, RYT-213 the life line).
- After the corrections of the UI review: 346 browser tests of the campaign's items, loot, shops, trades, stash, inventory, equipment, proposals and
  the market pass, and 3755 unit tests.

## Hosted project (2 January 2027)

- `20270313120000_hidden_items.sql` (78454 bytes, md5 `7ff1c6d91c660c9877f256035c900fc0`) applied to production and PRE in one
  transaction, from the text of the pushed commit, after a run that undid itself. The stored statement has the same md5.
- Read back, in both: the four tables have RLS and no grants, anon runs none of the seven calls, no new function lacks its
  search path, and nobody signed in reads when an item was made. The columns that the released web asks for are still read.
- In PRE, in a block that undid itself: a Player cannot hide nor tell, and the storeroom's notes are empty for them (in production
  too); a DM hid something, its Player read what it seems and not what it is, and after it was told they read it and had one
  thing to see; an outsider and anon were refused.
- Packs in PRE: the four cursed items of the SRD pack, at version 9 with its baseline, and the four of a private pack, each
  accepted by the database's own check. A word that was split in the Spanish text of the berserker axe is corrected.

### Left for the release

1. The web application and the Edge Functions of the connector and of the notices go out after the migration, which is already
   there.
2. **Only then, the packs in production**, with the steps of PRE: `curse` in the drafts, the corrected word, publish as the owner,
   and move the baseline of the SRD pack. The web of today refuses an entry with a key that it does not know. It goes with the
   step that RYT-290 left.

## Not verified

- Real phones, Safari and a real screen reader.
- The notice on a phone of something found out, and two people acting at the same moment on one thing.
- A connected assistant with the new answers.
