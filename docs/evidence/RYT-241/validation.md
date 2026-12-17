# RYT-241: pack for Strixhaven: A Curriculum of Chaos

Status: review. Delivered on 2026-12-17: the pack with text in English and Spanish, in PRE and
production, private and unpublished, as the owner asked ("De momento privado"). Published and
made public on 2026-12-17 on the owner's request (see "Published and public").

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
cover was painted in the owner's ChatGPT. A first picture (an academy landscape) did not follow the
pack-cover convention, and the owner asked for it again ("la imagen no ha seguido las convenciones
del resto de libros"). The replacement is image queue request IMG-680, batch `strixhaven-cover`,
with the style of the other pack covers (IMG-583, IMG-584): one closed tome straight on in deep
violet leather with gold corners and an embossed gold owl with spread wings under a ring of five
stars. Its colours and owls evoke the book, but the cover does not copy the book's illustration or
logo; the owner had asked for it to look as much like the book's cover as possible.

- **Painted** 2026-12-17 in ChatGPT (gpt-image; C2PA manifest naming ChatGPT, gpt-image and
  OpenAI), 1086 × 1448 PNG. The queue's checks passed and it was approved after a look against its
  three criteria. The source is `art/queue/source/pack-cover-strixhaven-a-curriculum-of-chaos.png`
  (ignored).
- **Production.** Encoded to WebP 768 × 1024 at quality 85 (145,252 bytes, MD5
  `7811886fd4838a23d71e133ce022d99a`), uploaded with Wrangler to R2 `rytta-media` at
  `public/5dde63cc-65f8-4e0b-85c4-5d9b5d1f7397/3317740a-64bd-42f6-9fe0-7b7e65257819.webp`
  (`media.rytta.app` answers 200 with that size and ETag). It has its `media.objects` record
  (bucket `pack-images`, owner the super admin). `save_content_entry` as the super admin points the
  pack's `cover` entry at it. Chrome no longer held the super admin's session on rytta.app, so the
  library dialog was not used. The first cover's object
  (`…/c73f5266-c7c1-4b31-b1d4-83005514e6d1.webp`) is no longer referenced and stays in the bucket
  for media housekeeping.
- **PRE** (owner: "importa bien la portada"). The same WebP is uploaded to R2 `rytta-media-pre`
  at `pre/04e559b3-37ad-48a0-a721-366f3b1d3cae/258ed4a1-635a-40cf-8f97-66df3eeec256.webp`, where
  `media-pre.rytta.app` answers 200 with the same size and ETag. It has its `media.objects`
  record. A new `cover` entry was saved as the super admin and version 2 published in PRE (1
  added). Mesa de pruebas was moved to version 2 by its test DM, and the campaign's pack list now
  gives that cover for the pack.

## Image requests

On the owner's request ("pon en la cola de imagenes el resto de imagenes que faltan"), the queue
holds IMG-681 to IMG-732. These are the 8 magic items (batch `strixhaven-items`, the style of the
other pack items) and the 44 creatures (batch `strixhaven-creatures`, the bestiary style), at
`art/queue/source/strixhaven/…`. Their prompts describe original designs from what each entry
does. They name no character and do not follow the book's or the cards' designs of the founder
dragons, the Oracle or the mascots.

- **Painted** 2026-12-17 in the owner's ChatGPT, one at a time and on the owner's request ("quiero
  que vayas tu al navegador de chatgpt ... y vayas generando 1 a 1 las imagenes"). The items went in
  one conversation and the creatures in five, since a long conversation froze the page. Each prompt
  is the request's own prompt plus its batch style. Every PNG is 1254 × 1254 and has a C2PA
  manifest naming ChatGPT, gpt-image and OpenAI. The queue's checks passed. A duplicate check
  against the already saved files guarded the downloads. Every picture was looked at against its
  criteria and approved; none was rejected.
- **Imported.** Each was encoded to WebP 1024 × 1024 at quality 85 (70 to 264 KB) and uploaded with
  Wrangler to `rytta-media-pre` and `rytta-media` under `<env>/<pack id>/<uuid>.webp`. All 104
  objects answer 200 with their size on `media-pre.rytta.app` and `media.rytta.app`. Each has its
  `media.objects` record (bucket `pack-images`, owner the super admin, MD5 eTag, size). As the
  super admin, `save_content_entry` set `data.index.image` on the 8 items and 44 creatures in both
  environments (52 saved in each). PRE published version 3 and Mesa de pruebas moved to it (all
  five categories at version 3). In production the pictures are drafts of the private,
  unpublished pack. The local manifest is `content-private/strixhaven/media.json`.
- Not looked at in the app's screens.

## PRE: published and enabled in Mesa de pruebas

On the owner's request ("Yes, check it"), version 1 was published **in PRE only**
(`pre.publish_content_pack` as the super admin). The pack was then offered to Mesa de pruebas
(`af1c8235-…`) and enabled by its test DM with `pre.set_campaign_content_pack`, which turned on all
five categories at version 1. Production stays private and unpublished.

- **What the DM's app receives** (the campaign RPCs called as the PRE test DM, rolled back):
  - `get_campaign_rule_pack`: spells (5 index rows, 5 bodies in English and in Spanish), classes
    (18 index rows: species, backgrounds, feats and features; 10 feature bodies per language) and
    rules (6 rows, 6 bodies per language).
  - `get_campaign_creature_pack`: 44 index rows, plus the English and Spanish stat block parts
    (105 KB and 112 KB).
  - `get_campaign_item_pack`: 8 items.
- **In the browser.** Only the test player's session was open on localhost (the glossary is not
  open to players in that campaign), so the glossary, bestiary, storeroom and character creation
  were not looked at as the DM. The app readers were run on the same data locally (`check-app`).

## Published and public (2026-12-17)

On the owner's request ("publica el paquete de strixhaven en producción, y dejalo publico
tambien"), the same case as The Book of Many Things (ADR 051 addendum, where the copyright warning
is recorded), as the super admin:

- Production: `publish_content_pack` published version 1 (82 entries added, revision 2), then
  `set_content_pack_visibility` made the pack public (revision 3).
- PRE: `pre.set_content_pack_visibility` made the pack public (revision 5); it stays at version 3.
- Licence and attribution unchanged ("Private use").
- As an ordinary production DM (rolled back), `get_content_choices` offers the pack as not
  private at version 1, with the IMG-680 cover and its five categories (creatures 44, spells 5,
  classes 18, rules 6, items 8), beside The Book of Many Things.

## Not verified and known gaps

- The pack was not looked at in the browser as a DM; PRE was checked through the campaign RPCs and
  the readers' code (see above).
- Character creation with the Owlin and the backgrounds was not run in the browser.
- The backgrounds' three abilities are a Rytta requirement the 2014 book does not set.
- Magic items carry no cost: the book's campus sale prices (100 gp for the common items, 300 gp
  for the primers) are not stored yet.
