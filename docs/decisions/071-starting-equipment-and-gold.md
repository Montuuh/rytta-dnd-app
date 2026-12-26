# ADR 071: starting equipment and gold, once per character

Date: 2026-12-21. Status: accepted for `RYT-247`. Makes the first exception to decision 3 of
[ADR 013](013-character-sheet-and-creation.md) (gold stays with the DM) and amends
[ADR 035](035-character-sheet-redesign.md) (quick creation) and
[ADR 051](051-campaign-content-packs.md) (the class and background index). The data layer is built
and applied to the hosted project (PROD and PRE) on 2026-12-20; the screens are being finished and
no journey has been checked with a real DM and Player session.

## Context

A character made with the quick build is a sheet with no equipment and no gold. The Player then
waits for the DM to hand over the class's starting equipment by hand, item by item, or does without.
The rules already say what each class and background starts with. The owner answered an options page
with phone mockups on 2026-12-20 (S1–S9, all the recommended option) and accepted the recommended
option for every point of the technical plan (L1–L7).

ADR 013 keeps a Player's gold, water, rations and exhaustion DM-only, so that a Player cannot give
themselves money. A starting kit needs gold in a Player's purse without the DM at the table.

## Decision

1. **A starting kit gives a Player's character gold without a DM action, and the server computes it.** The
   client sends the options and the picks of open choices, never items and never gold. The server
   reads the character's class and background from the saved sheet, reads the kit from the rules
   data (decision 6) and writes the items, the gold, the journal and the history in one
   transaction. Calls are idempotent by request id and take the campaign lock.
2. **Once per character.** Rytta grants the kit when the character is created (S3). It is written in
   the character's history and in the gold journal as "Equipo inicial" / "Starting equipment", and
   the DM can undo it. After an undo only a DM can grant that character a kit again (L6).
3. **Who can claim.** The Player of a character can claim for it only when the character has no
   history: no inventory event and no gold movement. Existing characters therefore receive a kit
   only if they are untouched (L7). A Player has at most four kits per campaign, counted through
   the kits recorded for their account, so deleted and archived characters still count (L3). A DM can
   grant a kit to any character of the campaign without these guards.
4. **What arrives.** Per class and per background the Player picks one of the options the rules give
   (equipment lines, or the equivalent gold, S2) and, where a line is an open choice, one of its
   allowed items. The main hand, off hand and body lines arrive equipped where the slot is free
   and Armour Class is recomputed (S8); the rest goes to the satchel. A line whose item the DM
   archived or hid, or that no item pack offers, is skipped and listed as missing, and the
   Player sees the list before creating. An item the storeroom lacks enters it when the kit is
   granted (L2).
5. **Kit items cannot be sold.** They arrive as stacks of source `player`, which resale cannot turn
   into gold (L4), and never count as rations or water.
6. **Where the rules data lives.** The class and background entries of the base SRD pack carry,
   in their index, `start` (the options with their gold and lines), `cantripCounts` and `suggested`
   (the suggested cantrips and spells). The twelve SRD classes and four backgrounds were
   read from the SRD 5.2.1 and each line was compared with the document. The server reads the
   kit only from the base pack, at the version the campaign pins for the classes category, when
   that category is enabled and the entry is not hidden. No other pack, and so no custom class,
   can give a kit or mint gold. Campaigns move to the version that carries the kits without the
   DM's review (L1). Caps: at most 40 lines per option, quantities 1 to 100, at most 40 references
   per choice, gold at most 1000 per option and 2000 per kit; a kit over the caps is refused as
   invalid.
7. **Spells are suggestions on the sheet.** Rytta marks the suggested cantrips and spells of the
   class and the review row shows the counters, with a way to swap (S4). The server grants items and
   gold only.
8. **Class and background are locked for the Player while a kit is granted.** Otherwise a Player
   could claim as one class and then save the sheet as another. A Player's change of the class or
   the background in `save_character_sheet` or `apply_level_up` is refused (`Starting kit
granted`) while a granted kit exists; the DM may change them, and the Player may after the DM
   undoes the kit.
9. **The DM's undo takes back what is left and reports the rest (L5).** For each granted line it
   takes back, up to the granted quantity, what the kit's own stacks still hold, unequipping when
   needed, and as much of the gold as the purse still holds. It reports items and gold that came
   back and those that did not. Units within a stack are interchangeable, and a unit the Player
   equipped out of a stack of several leaves the kit's stacks, so it is not taken back.
10. **The gold kind `starting`.** It is one more kind of the gold journal. It stays out of the
    economy flows and the river of gold, as `opening` does. `undo_gold` refuses it; the kit's own undo reverses it. A client that does not ask for
    it reads the movement as `manual`, so web clients released before this kind keep parsing the
    journal; the current client asks for `starting`.
11. **The quick build gains a step.** See the addendum to ADR 035. The full wizard gets the same step
    of equipment, gold and spells (S9).

## Accepted residual risk

Before the DM undoes a kit, a Player can pass its gold to another Player's character through a
trade. The undo then takes back what the purse still holds and reports the gold that is short. The risk is accepted: the kit's gold is capped at 2000, the trade is in the journal and the undo reports the shortfall. The same goes for a unit equipped out of a stack of several.

## Alternatives rejected

- **The DM approves each kit.** It keeps gold DM-only, but it needs the DM at every character
  creation and defeats the point of a character ready to play.
- **A campaign switch to turn kits on and off.** One more setting to find, with the same effect as
  the DM's undo and the limits above. Kits are always available; the DM undoes what they do not want.
- **Rules data in the app with a mirror in SQL.** It would keep two copies that can drift. The data lives in
  the pack entries, which each campaign already pins by version (ADR 051).

## Consequences

- A grant of gold can now reach a Player's purse without the DM, once per character and within the caps above, not only sales, trades and the DM's own changes.
- The base pack's class and background indexes grow: the largest is 1192 bytes of the 4096 allowed.
- `export_my_data` gains a `starting_kits` section: the kits the account owns, gave or undid. A kit
  row keeps its owner when the account is deleted in PRE, whose shared Auth user survives, so a
  PRE deletion does not reset the cap of four; the rows go with their campaign. The actor columns
  are cleared.
- The gold journal shows the new kind with two strings, "Equipo inicial" and "Starting equipment".

## What remains to verify

- PGlite covers denial for anon, outsider, inactive member, another Player, a cross-campaign DM and a
  Player calling undo; replay; a second claim; a tampered pick; a custom pack declaring gold;
  re-creating characters up to the cap; archived storeroom items; gold only; equip conflicts; undo
  after spending; and undo twice. After the apply, anon and a signed-in outsider were refused on
  `claim_starting_kit`. The database is PostgreSQL 17, which the foreign key that sets only the
  character column to null needs.
- Not checked on the hosted project: parallel claims, the patched functions in the PRE mirror and
  any journey as a real DM or Player.
- The screens, their end-to-end tests, captures, design critique and UI review are pending.
