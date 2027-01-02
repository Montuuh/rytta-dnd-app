# RYT-290 validation

What a character wears counts. The decisions are in the [design record](./design.md) and kept as
[ADR 089](../../decisions/089-what-is-worn-counts.md).

## What was built

- **The magic of an item is data.** `attunement`, `effects` and `bases` in the properties of an item, checked key by
  key in the database and in the browser.
- **Attunement.** Three, one waiting at most. The group's rest completes it, and its panel says so. The DM completes it
  without a rest. With three in use, the sheet asks which one ends.
- **Training.** Armour, shields and weapons by class, corrected by hand. An unknown or homebrew class knows everything.
- **Numbers.** Armour class, hit points, speed, abilities, saves, skills, initiative, spells and attacks with what is
  worn. The satchel's limits and the shop's basket use the Strength of a belt or of gauntlets. The initiative
  of a fight, its limit in the database, the Constitution that heals with hit dice and the passive values of the DM's
  cheat sheet count it too.
- **One step.** `wear_item` puts on and puts away. Taking off keeps the name, picture and note of a Player's own copy, which
  were lost before.
- **The DM writes magic.** The editor of the storeroom and the one of the packs have the attunement and the most
  common effects. The importer knows all of them.
- **A connected assistant** wears with the same function, reads the attunement of each item and can ask for it, cancel it or
  end it.

## The published items

The 630 items of the six published packs were read one by one. Of the 268 of the SRD pack, 142 ask for attunement, 93
have effects and 33 need a base. What depends on a choice, an action, a target or a table stays in the text. The
effects of the SRD pack are in `scripts/items/data/magic-effects.mjs`; those of the private packs are not in this
repository.

No campaign of the hosted project had a magic item of a pack on 1 January 2027, in production or in PRE, so there is
nothing to correct in what people already carry.

## Database

`20270312120000_worn_equipment_rules.sql`, both schemas at once.

- `tests/database/worn-equipment.test.ts`, 46 tests in both schemas: attunement and its limit, the rest, what is put away,
  hit points, training, effects refused, names kept, initiative and hit dice, twins and things made one; denied to anon,
  an outsider, another Player and the DM of another campaign.
- `tests/database/worn-parity.test.ts`: 300 random outfits of real SRD items, over seven classes and twenty levels. The
  database and the sheet give the same armour class and the same hit points in all of them.

## Security review

Three rounds on the migration, the browser's readings and the connector. The first found one high, three medium and nine
low findings; the second, three more in the corrections. All are closed but two low ones, accepted with their reasons:

- The name of an item attuned by a rest reached every member of the campaign through the row of the rest. Now that column
  cannot be read, the outcome keeps only which row it was, and `get_rest_state` gives the name to its owner and the DM.
- Numbers written by hand in an item (a fraction, a huge one) could break the recompute of a sheet. They are read with the
  same ranges as in the browser.
- Two copies of one item counted twice. One attunement makes one copy work, in the database and on the sheet.
- Making two items one, or emptying a character into the stash, could leave a unit behind, without a word. The loops over
  a satchel no longer lock as they go; the lock of the campaign is the one that counts.

Accepted:

- A connected assistant can lower the maximum of hit points without an approval, by taking off or ending what gives them. It
  is what the same person does with one press, and `docs/security.md` says so.
- The ledger signs an attunement completed by a rest with whoever ended the rest. Its sentence names nobody.

## Hosted project (1 January 2027)

- `20270312120000_worn_equipment_rules.sql` (58219 bytes, md5 `38a5cc7023891011c1cd816ecb4379e7`) applied to production and PRE
  in one transaction, from the committed text sent in ten checked parts, after a run that rolled itself back. The stored
  statement has the same md5. No character's armour class or maximum hit points moved, in either schema.
- Read back, in blocks that rolled back: an outsider gets `Forbidden`, anon cannot execute, nobody reads the `outcome` of a
  rest, and its other columns are still read. A DM took off an armour and put it on again with the same armour class, in both.
- In PRE, a ring of protection from the published pack: armour class 9 before, 9 worn, 10 attuned, 9 when it ended.
- Packs in PRE: 174 entries of the SRD pack, compared by hash with the files of this repository, and 119 of four private
  packs, compared by hash with the reviewed ones. Every item passes the database's own check. Published, with the SRD pack at
  version 8 and its baseline with it. Campaigns keep the version they had until their DM updates.

### Left for the release

1. The web application and the Edge Function of the connector go out after the migration, which is already there.
2. **Only then, the packs in production.** The web of today refuses an entry with a key that it does not know, and would leave
   those items out. The steps are the ones of PRE: write the effects in the drafts, compare by hash, publish as the
   owner, and move the baseline of the SRD pack to its new version.
3. A tab that stays open from before the release needs a reload when a campaign gets bracers, which have a place of their own.

## Not verified

- The connector's `attune_item` with a real assistant.
- A rest of a real table that completes an attunement, with everybody's phone open.
