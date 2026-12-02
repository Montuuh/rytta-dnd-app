# RYT-207: pack for The Book of Many Things

Status: review. Delivered on 2026-12-02: the pack with text in English and Spanish, version 1
published in PRE and production (public since the owner asked), checked in the app in PRE, and
pictures for its items, creatures and cover (version 2 in both environments).

## The pack

| Pack                  | Title (EN / ES)                                        | PRE id                                 | Production id                          |
| --------------------- | ------------------------------------------------------ | -------------------------------------- | -------------------------------------- |
| `book-of-many-things` | The Book of Many Things / El libro de las muchas cosas | `0594d9cf-0337-4209-87c2-0d96032c1033` | `959d2f8f-82ae-442f-ba5c-70823d34a44e` |

Edition 2014, license "Private use", public, version 1, owned by the super admin, created
through `save_content_pack` as the super admin. The attribution names the book and says it is
for private play. Made public on the owner's request (see below).

## Content

152 entries, 149 with text in both languages (the two backgrounds and the feat carry index data;
their texts are the `feature` entries `background-rewarded`, `background-ruined` and
`feat-cartomancer`).

| Kind         | Entries | What they are                                                                                     |
| ------------ | ------- | ------------------------------------------------------------------------------------------------- |
| `item`       | 58      | Every magic item of the book's item table (chapter 5, the decks of chapter 6 and chapter 9 items) |
| `creature`   | 37      | Every stat block of the challenge rating table, plus the reaper spirit and the deck defender      |
| `spell`      | 3       | Spray of Cards, Antagonize, Spirit of Death                                                        |
| `feat`       | 1       | Cartomancer (general, level 4)                                                                    |
| `background` | 2       | Rewarded, Ruined; three abilities and two skills each, feat left to the player's choice           |
| `feature`    | 26      | The feat and background texts and 23 supernatural gifts (charms) as options                       |
| `rule`       | 22      | Deck of Many Things DM tools (encounter deck, inspiration hand, zodiac and more) and DM advice     |
| `hazard`     | 3       | The chapter 4 trap rooms                                                                          |

Left out: adventure locations and NPC lore, random tables (Heroes of Destiny, encounters), riddle
texts (only their answers appear), art captions and Asteria's notes.

## Sources and checks

- **Sources.** The PDF has no reliable text layer: its pages were rendered and OCR'd, and every
  number, stat block and table was checked against the page images by the writers.
- **Local files.** Line files, text modules and a build script under the ignored
  `content-private/bomt/`. Every text module passed `check-module.mjs` (the app readers and the
  text lint; the remaining lint findings are false positives: `ñ` words and kebab keys). The
  whole import file passes the library parser and the origin catalog: 152 entries, no problems.
- **Spanish.** One build-time pass keeps names consistent with the Spanish SRD and the Tasha pack
  (deck cards, "infrecuente", creature and spell names).
- **Import.** PRE through the library's Import dialog; production by owner SQL as the super admin,
  copying PRE's stored entries through `import_content_entries` per kind: 152 added, none
  updated or refused, in both.
- **Stored content.** The MD5 of each kind's stored entries (key and data ordered by key) equals
  the local build's for all 8 kinds, in PRE and production.
- **In the app (PRE, Mesa de pruebas, pack enabled through admin access).** Glossary: the spell
  *Lluvia de cartas* with its spell block and page, the trap room *Equilibrio y ruina*, the rule
  *Baraja de encuentros* with its two 22-row tables and no overflow, the feat *Cartomante*.
  Bestiary: *Aurnozci* with its stat block, legendary actions and lair actions. Storeroom import:
  the pack lists its 58 items by category (18 weapons, 10 armor, 3 shields, 24 gear, 3
  ammunition). Library: the item editor reads *Coraza del equilibrio* in both languages.

## Fixed in passing

The stat block of a creature from any pack other than the base pack cited "SRD 5.2.1, p. N ·
Wizards of the Coast LLC, CC-BY-4.0" with that pack's page (Tasha's and Xanathar's creatures too).
It now cites the pack and its page ("El libro de las muchas cosas, p. 167"); base pack creatures
keep their SRD line. `src/features/combat/ui/creature-source.ts` with unit tests.

## Public pack (2026-12-02)

On the owner's request ("Hazlo público como Tasha y Xanathar"), after a warning that every DM
would read the book's text and that it risks a copyright claim, the pack was switched to public
with `set_content_pack_visibility` as the super admin, in PRE and production (revision 3 in
both); licence and attribution unchanged. As an ordinary production DM (rolled back),
`get_content_choices` offers it at version 1 beside the Tasha and Xanathar packs. Recorded in
the ADR 051 addendum.

## Images

96 requests in the image queue, ticket RYT-207: IMG-584 (cover), IMG-585 to IMG-642 (58 items,
batch `bomt-items`, the Tasha items' style) and IMG-643 to IMG-679 (37 creatures, batch
`bomt-creatures`, the bestiary style). Pictures apply to creatures, items, classes, subclasses and
the pack cover; this pack has no classes or subclasses, so these 96 cover it.

Imported on 2026-12-02. The owner painted all 96 in ChatGPT (gpt-image, C2PA manifest naming
ChatGPT and OpenAI on every file); each passed the queue's automatic checks and a visual review
against its acceptance criteria, and was approved and marked imported. Encoded to WebP at quality
85 (items and creatures 1024 × 1024, the cover 768 × 1024; 11.5 MiB in all), uploaded to R2
`rytta-media-pre` and `rytta-media` under `<env>/<pack id>/<uuid>.webp`, each with its
`media.objects` record (owner the super admin, MD5 eTag, size). As the super admin,
`save_content_entry` set `data.index.image` on the 58 items and 37 creatures and added the `pack`
entry `cover`; `publish_content_pack` then published version 2 (1 added, 95 changed, revision 4)
in PRE and production. Every one of the 96 files answers 200 with its size on
`media-pre.rytta.app` and `media.rytta.app`, and every entry's picture has its file record. The
pictures were not looked at in the app.

## Not verified and known gaps

- Spanish texts are a working translation, not the Spanish edition's.
- Several items and DM-tool rules are complete in substance but worded by the writers rather than
  verbatim; the Deck of Many More Things refers its original 22 cards to the Dungeon Master's
  Guide, as the book does.
- Magic armor and weapons carry no base armor class or damage properties (as in the Tasha and
  Xanathar packs): equipped, they add nothing to the sheet until the DM fills them in.
- Character creation with the new backgrounds was not run in the browser; the background entries
  pass the app readers.
- Production was checked by stored data only, not in the app.
