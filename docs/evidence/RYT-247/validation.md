# RYT-247 validation

## Data layer (20 December 2026)

- Rules data: the starting equipment and gold of the twelve classes and four backgrounds, the
  cantrip counts and the suggested cantrips and spells, read from the SRD 5.2.1 with each line
  compared against the document, in the class and background entries of the SRD fixtures
  (`index.start`, `index.cantripCounts`, `index.suggested`); `starting-kit.ts` with its schemas
  and pure functions. The largest index is 1192 bytes of the 4096 allowed.
- `20270214120000_starting_kits.sql`: `preview_starting_kit`, `claim_starting_kit` and
  `undo_starting_kit`. The server reads class and background from the saved sheet and the kit from
  the base pack; the client sends only the options and the picks of open choices. Once per
  character, Players only for characters without history and at most four per Player and
  campaign; kit items cannot be sold; the main weapon and the armour arrive equipped; gold moves
  through the journal as kind `starting`.
- PGlite: `starting-kits.test.ts` (denial for anon, outsider, inactive member, another Player,
  cross-campaign DM and a Player calling undo; replay; a second claim; a tampered pick; a custom
  pack declaring gold; re-creating characters up to the cap; archived storeroom items; gold only;
  equip conflicts; undo after spending and undo twice).

## Security review

First verdict: changes required, nothing high. Fixed and confirmed:

- A Player could claim as one class and then save the sheet as another. While a kit is granted
  only the DM changes class or background (`Starting kit granted`).
- The gold journal of a client older than this delivery would not parse the new kind. The read
  answers `manual` unless the caller asks for `starting`, and this client asks.
- The data export gained a section for starting kits; an account deletion in PRE no longer resets
  the cap of four; undo takes back only from the kit's own stacks.

Accepted, to be written in the security document: a Player can pass kit gold to another Player's
character by trade before the DM undoes the kit; the undo then reports what is short.

To verify hosted: parallel claims, and the patched functions in the PRE mirror.

## Interface text

Two new strings, "Equipo inicial" and "Starting equipment", name the new kind in the gold journal.
Their UI review goes with the screens of this ticket.

## Checks

- `npm run check` on the integrated layer of the three tickets: 248 test files, 2400 tests, build
  included. Run after each round of fixes.
- Independent security review of the migration before any hosted change, verdict PASS after its
  findings were fixed and reviewed again (see below).
- Not done yet: nothing is applied to a hosted database; the screens, their e2e, captures, design
  critique and UI review; real concurrency and live delivery, which PGlite cannot show.
