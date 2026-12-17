# RYT-241: private pack for Strixhaven: A Curriculum of Chaos

Status: review. Delivered on 2026-12-17: the pack with text in English and Spanish, in PRE and
production, private and unpublished, as the owner asked ("De momento privado").

## The pack

| Pack                               | Title (EN / ES)                                                            | PRE id                                 | Production id                          |
| ---------------------------------- | -------------------------------------------------------------------------- | -------------------------------------- | -------------------------------------- |
| `strixhaven-a-curriculum-of-chaos` | Strixhaven: A Curriculum of Chaos / Strixhaven: un plan de estudios caótico | `04e559b3-37ad-48a0-a721-366f3b1d3cae` | `5dde63cc-65f8-4e0b-85c4-5d9b5d1f7397` |

Edition 2014, license "Private use", private, version 0 (not published), owned by the super admin,
created through `save_content_pack` as the super admin. The attribution names the book and says it
is for private play.

## Source

The owner first shared a link to an online flipbook; that third-party copy was not used. The owner
then placed a Spanish copy of the book in `docs/dnd_books` (232 PDF pages with a text layer; book
page = PDF page − 2). The Spanish texts are a cleaned version of that copy in the vocabulary of the
Spanish 5e books (metric units, "CD", condition names); the English texts are a translation of it.
College names follow each language: Lorehold, Prismari, Quandrix, Silverquill and Witherbloom in
English; Sapiéntium, Prismari, Quándrix, Plumargéntum and Flosmarcitus in Spanish, as the copy
names them.

## Content

81 entries, 73 with text in both languages (the species, the five backgrounds and the two feats
carry index data; their texts are `feature` entries).

| Kind         | Entries | What they are                                                                                                    |
| ------------ | ------- | ---------------------------------------------------------------------------------------------------------------- |
| `species`    | 1       | Owlin: small or medium, speed 30, traits Darkvision, Flight and Silent Feathers                                  |
| `background` | 5       | The college students; two skills each, three abilities chosen to fit each college, feat Strixhaven Initiate      |
| `feat`       | 2       | Strixhaven Initiate (origin, so backgrounds can grant it) and Strixhaven Mascot (general, level 4)               |
| `feature`    | 10      | The three Owlin traits, the five background texts and the two feat texts                                         |
| `spell`      | 5       | Silvery Barbs, Borrowed Knowledge, Kinetic Jaunt, Vortex Warp, Wither and Bloom                                  |
| `item`       | 8       | Cuddly Strixhaven Mascot, Strixhaven Pennant, Bottle of Boundless Coffee and the five college primers            |
| `creature`   | 44      | Every chapter 7 stat block: founder dragons, mascots, Oriq, the Oracle, monsters and the twenty college scholars |
| `rule`       | 6       | Extracurriculars, Jobs, Exams, Relationships, Fellow Students (year, college and bonds) and Thorny Blessings      |

Left out: the four adventures and their encounters, campus and college lore, student biographies,
random encounter tables and the tracking sheet.

## Checks

- **Local files.** Line files, text modules (`text/*.mjs`), a stat block helper and the build under
  the ignored `content-private/strixhaven/`. Every module passed `check-module.mjs` (app readers and
  text lint). The whole build passes `check-app.mjs`: 81 entries read, 8 storeroom items, 44
  bestiary creatures. Its two remaining findings are expected: Kinetic Jaunt and Vortex Warp list
  the artificer, whose class lives in the Tasha pack. The remaining lint findings are false
  positives ("pequeño o mediano" read as a doubled word, DC counts that miss "CD de salvación de
  conjuros N", kebab keys read as English words).
- **Import.** Production through the library's Import dialog as the super admin (81 entries, all
  added); PRE by copying production's stored entries server-side through `pre.import_content_entries`
  per kind as the super admin: 81 added, none updated, unchanged or refused.
- **Stored content.** The MD5 of each kind's stored entries (key and data ordered by key) equals the
  local build's for all 8 kinds, in PRE and production.

## Readings and corrections of the copy

- Archaic: the copy's Multiattack gives no count ("realiza ataques"); two Force Strike attacks used.
- Oriq Blood Mage: Blood Sense ignores undead and constructs (the copy says "una Criatura").
- Oriq Recruiter: defense and spellcasting use Charisma (the copy says "encantado").
- Prismari Mage Emeritus: the copy repeats the apprentice's spellcasting line (DC 12); DC 13 used.
- Silverquill Mage Emeritus: Ink Blade's "5 (1d8 + 3)" corrected to 7.
- Lorehold Professor of Chaos: Voice of the Past, headed as a legendary action with no count, is a
  bonus action.
- Witherbloom Professor of Growth: "curación en masa" read as *mass cure wounds*.
- Lorehold Apprentice: the creature table says CR 1/2, the stat block 2 (450 XP); 2 used.
- Tanazir Quandrix: passive Perception 28 kept as printed.
- Kinetic Jaunt: the spell text says divination, the spell table transmutation; transmutation used.
- Intramural Gymnastics Club: skills read as Acrobatics and Performance.

## Cover

On the owner's request ("La imagen, accede tu mismo a chatgpt en mi navegador y genérala"), the
cover was painted in the owner's ChatGPT from an original prompt (a magical academy of spires and
bridges at dusk, owls, five coloured quarters; no text, logos, book art or known characters). The
1086 × 1448 PNG was encoded to WebP 768 × 1024 at quality 85 (177 KB, kept in
`content-private/strixhaven/cover.webp`) and set as the pack cover in production through the
library's cover dialog as the super admin. It reaches campaigns with the first published version.
PRE has no cover yet.

## Not verified and known gaps

- The pack was not read in the app (no campaign has it enabled); only through the readers' code.
- Character creation with the Owlin and the backgrounds was not run in the browser.
- The backgrounds' three abilities are a Rytta requirement the 2014 book does not set.
- Magic items carry no cost: the book's campus sale prices (100 gp for the common items, 300 gp
  for the primers) are not stored yet.
