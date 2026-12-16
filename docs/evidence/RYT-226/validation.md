# RYT-226: creature stat block and picture viewer redesign, sources and estimated CRs

Status: in progress. Options page answered by the owner on 2026-12-15 (P1 B, P2 A, P3 A, P4 B,
P5 A, P6 A, P7 A, P8 V2; see the ticket's sources).

## Sources

Astyr (production) uses the base pack (330 creatures, all SRD 5.2.1 unchanged since its
baseline) and Tasha's Cauldron of Everything (15 creatures). The base creatures already cite
"SRD 5.2.1, p. N" with the CC-BY attribution and the Tasha creatures already cite the pack (fixed
in RYT-207); what read wrong was "p. 0": the Tasha pack stored no pages.

- `creatureSource` names the pack alone when the pack stores no page for the language
  (`creature-source.test.ts`).
- The Tasha creatures now carry their printed English pages (PDF page minus one, from the book's
  extracted text). Spanish pages are unknown and stay 0, so the Spanish line names the pack alone.
- Base pack cards keep "SRD" (P7 A). The source stays at the foot of the stat block (P4 B).

## Estimated challenge ratings

The book gives these summons no CR ("proficiency bonus equals yours"). Each CR is the DMG 2014
"Creating a Monster" estimate at the lowest level the creature can be used: defensive CR from hit
points (resistances ×1.5) adjusted by AC, offensive CR from damage per round adjusted by attack
bonus, then the rounded average. The reaper spirit was lowered from 4 to 3 by hand: it only
attacks the creature it haunts.

| Creature           | Pack  | Computed for                      | HP   | AC  | Attack | DPR  | Def | Off | CR  | Page |
| ------------------ | ----- | --------------------------------- | ---- | --- | ------ | ---- | --- | --- | --- | ---- |
| Bestial spirit     | Tasha | spell level 2 (caster level 3)    | 30   | 13  | +7     | 10.5 | 1/8 | 3   | 1   | 109  |
| Fey spirit         | Tasha | spell level 3 (caster level 5)    | 30   | 15  | +7     | 13   | 1/4 | 3   | 1   | 112  |
| Shadow spirit      | Tasha | spell level 3 (caster level 5)    | 52.5 | 14  | +7     | 12.5 | 1/2 | 3   | 2   | 113  |
| Undead spirit      | Tasha | spell level 3 (caster level 5)    | 45   | 14  | +7     | 10.5 | 1/4 | 3   | 1   | 114  |
| Aberrant spirit    | Tasha | spell level 4 (caster level 7)    | 55   | 15  | +7     | 25   | 1   | 4   | 3   | 109  |
| Construct spirit   | Tasha | spell level 4 (caster level 7)    | 60   | 17  | +7     | 25   | 2   | 4   | 3   | 111  |
| Elemental spirit   | Tasha | spell level 4 (caster level 7)    | 75   | 15  | +7     | 27   | 2   | 5   | 4   | 111  |
| Celestial spirit   | Tasha | spell level 5 (caster level 9)    | 60   | 16  | +8     | 28   | 1   | 5   | 3   | 110  |
| Fiendish spirit    | Tasha | spell level 6 (caster level 11)   | 75   | 20  | +9     | 46.5 | 4   | 8   | 6   | 112  |
| Steel defender     | Tasha | artificer 3                       | 20   | 15  | +5     | 6.5  | 1/4 | 1   | 1/2 | 19   |
| Homunculus servant | Tasha | artificer 3                       | 7    | 13  | +5     | 4.5  | 1/8 | 1/2 | 1/4 | 21   |
| Beast of the land  | Tasha | ranger 3                          | 20   | 15  | +5     | 10.3 | 1/4 | 2   | 1   | 61   |
| Beast of the sea   | Tasha | ranger 3                          | 20   | 15  | +5     | 7.5  | 1/4 | 1   | 1/2 | 61   |
| Beast of the sky   | Tasha | ranger 3                          | 16   | 15  | +5     | 7.5  | 1/4 | 1   | 1/2 | 61   |
| Wildfire spirit    | Tasha | druid 2                           | 30   | 13  | +5     | 5.5  | 1/8 | 1   | 1/2 | 39   |
| Deck defender      | BoMT  | a level 1 character               | 10   | 16  | +5     | 7.5  | 1/4 | 1   | 1/2 | 72   |
| Reaper spirit      | BoMT  | spell level 4 (caster level 7)    | 60   | 15  | +11    | 23   | 1   | 6   | 3   | 50   |

Each entry stores `index.cr`, `en.cr`/`es.cr` and a new optional stat block field `crEstimate`
(EN and ES) that says for which level the CR was computed and why the book gives none. The stat
block shows "VD 3 estimado" / "CR 3 estimated" with that line under the meta (P5 A).

### Pack versions

Edited server-side per schema as the super admin with `import_content_entries` (dry run first,
then real) and `publish_content_pack`, from a generator kept out of the repository
(`content-private/_stage/ryt-226-cr.mjs`). The SQL held no `\u` escapes.

| Environment | Pack                | Dry run (updated / refused) | Import (updated / refused) | Version | Signature MD5                      |
| ----------- | ------------------- | --------------------------- | -------------------------- | ------- | ---------------------------------- |
| PRE         | Tasha               | 15 / 0                      | 15 / 0                     | 2 → 3   | `e248ce56b1822c7386f9acfe6f834db6` |
| PRE         | Book of Many Things | 2 / 0                       | 2 / 0                      | 2 → 3   | `17a8d898055cf1471eae8242fad7eb25` |
| Production  | Tasha               | (PRE dry run)               | 15 / 0                     | 2 → 3   | `e248ce56b1822c7386f9acfe6f834db6` |
| Production  | Book of Many Things | (PRE dry run)               | 2 / 0                      | 2 → 3   | `17a8d898055cf1471eae8242fad7eb25` |

The signature is the MD5 of `key|cr|en page|crEstimate en|crEstimate es` per edited creature,
ordered by key; it matches the one computed locally from the generator's rows, so the accents
arrived intact. After publishing no creature of either pack has CR 0 and no entry is a draft.

Campaigns moved to the new versions: Astyr (production) from Content → "Actualizar" as the super
admin, now Tasha version 3 in every category (BoMT is not enabled there); Mesa de pruebas (PRE)
with `pre.update_campaign_content_pack` as its DM, now Tasha and BoMT version 3.

### Low CR review and the homunculus servant's hit points (2026-12-16)

The owner asked whether every creature at CR 0, 1/8, 1/4 and 1/2 is right. Production holds 115:

- 107 base pack creatures. Stored `index.cr`, XP and the English and Spanish stat block CR agree,
  and every CR matches the printed SRD 5.2.1 PDF (`docs/dnd_books/srd-en`, matched by name).
- Aspirant of the Comet and Minotaur Archaeologist (BoMT) carry their book CR.
- Six estimated summons (steel defender, homunculus servant, wildfire spirit, beast of the sea, beast
  of the sky, deck defender): their CR is the estimate above at the lowest usable level, and
  their stored hit points match that level (Int +3 where the formula uses it), except one.

The homunculus servant stored `index.hp` 4 (Int +0) instead of the 7 its estimate was computed
with (1 + Int +3 + artificer 3). Fixed as Tasha version 4 with the same method as above
(`content-private/_stage/homunculus-hp.mjs`: dry run, import as the super admin, publish), then
each campaign using the pack moved to version 4 through audited admin access
(`admin_enter_campaign`, `update_campaign_content_pack`, `admin_exit_campaign`).

| Environment | Dry run (updated / refused) | Import (updated / refused) | Version | Campaign moved          |
| ----------- | --------------------------- | -------------------------- | ------- | ----------------------- |
| PRE         | 1 / 0                       | 1 / 0                      | 3 → 4   | Mesa de pruebas, v4     |
| Production  | 1 / 0                       | 1 / 0                      | 3 → 4   | Astyr, v4               |

In both environments the version 4 entry equals version 3 apart from `index.hp` (4 → 7), the pack
still has 15 creatures and no admin access is left open. Fights already started keep the hit points
their creatures were added with.

## Stat block (P1 B, P2 A, P3 A)

- An 84px portrait beside the name opens the picture's window.
- Under the name: the meta line with the CR (or the estimated CR and its line).
- A parts index of text links (actions, bonus actions, reactions, traits, legendary actions,
  then abilities and senses) brings each heading to the top and gives it focus.
- The numbers strip, then the sections in table order, then "Características" (Abilities) with the
  ability scores and details.
- Once the strip has scrolled away a condensed head (name, AC, HP, initiative) stays at the top:
  under the pinned bar beside the list, at the top of the phone and tablet sheet. It is a visual
  copy (`aria-hidden`); the strip stays the source for assistive technology.

## Picture window (P8 V2)

`ArtViewer` is now a window over the dimmed page (Mantine Modal), full screen on phones with the
actions on the last row: the picture as large as fits, the name and what the creature is, the
credit in one line ("author, licence") with Details for the source and the rest, then Change
picture, the removal or restoring of the DM's own image, and Full screen, which opens the zoom
viewer of RYT-098. Escape closes the zoom viewer alone, then the window; × and Back close it too,
and focus returns to the picture that opened it. The same window serves the combat pictures.

## Importer schema

The AI importer's committed JSON schema (`supabase/functions/_shared/ai/import-schema.json`) is
generated from the app's zod schemas, so it now accepts the optional `crEstimate`. The deployed
function keeps the previous schema until the next functions deploy; nothing depends on it.

## Checks

- `npm run check`: typecheck, lint, architecture and docs contracts, 2042 unit tests and the
  build pass (`creature-source.test.ts` covers the pack line without a page).
- e2e at 1440, 820 and 390 px: `bestiary`, `bestiary-official`, `encounter-builder` and `combat`
  specs, 260 passed and 29 skipped by the matrix; one failure in "RYT-145 preparation targets and
  focus remain usable at 150% text" (mobile, the preparation dialog, untouched here) passed when
  run alone: a load flake. After the phone scroll fix below, the RYT-226, RYT-046, RYT-053/088,
  RYT-184 and RYT-145 targets ran again: 13 passed.
- New e2e: "RYT-226 the table book" (estimated CR and its line, the pack named alone without a
  page, the parts index giving focus to a heading, the condensed head shown and never covering
  that heading, axe); "RYT-046" now also checks the condensed head stays under the pane's pinned
  bar; "RYT-053/088" covers the window (credit line, Details, full screen, Escape closing the zoom
  viewer and then the window, Change picture from the window, the own-image note and restore
  action, focus back on the portrait, axe and touch targets). The combat and encounter-builder
  picture checks follow the window.
- Found while capturing: on phones the parts index used `scrollIntoView`, which also shifted the
  sheet (overflow hidden) and left a gap under its bar; it now scrolls only the nearest scrolling
  box. The phone window's actions now take full rows.
- Captures in this folder: `<state>-<width>-<lang>-<theme>.png` at 390, 820 and 1280 px, Spanish
  on the dark theme and English on parchment: the Aboleth stat block at the top and after the
  last index link, the estimated-CR pack creature, the picture window and its details.
- Design critique: no blockers; the deterministic detector found no issues. Notes kept: the CR
  line of base creatures stays long (it was), and a credit can repeat its author when author and
  licence holder match (data).
- Independent UI review: PASS after two rounds of fixes. Fixed from the first round: the
  condensed head wraps at 150% text instead of cutting the name, and the parts index clears its
  real height; the window's actions stay on its last row when Details make it scroll; the side
  pane opens each creature at the top; the heading reached from the index shows its keyboard focus
  ring; a change made from the window gives focus back to the portrait; the credit line no longer
  repeats its author; the condensed head's rule is 1px; `docs/design-system.md` describes the
  stat block, the window and how combat portraits reach the full-screen viewer. From the second
  round: keyboard focus inside the window never lands under its sticky actions (checked at 1280x720
  and 1180x820). e2e after the fixes: 63 passed, plus the picture test at three sizes; unit tests
  2042 passed. Not tested: iOS Safari and real devices, phones in landscape, reduced motion in a
  browser (reviewed in code) and removing a campaign creature's own image from the window.
