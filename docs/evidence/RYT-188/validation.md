# RYT-188: Tarot Master class in the Rytta Homebrew pack

Status: in progress. First slice delivered on 2026-11-28: the pack renamed, the class content
written, tested and imported in PRE. The tarot hand panel waits for the owner's design choices.

## The pack

`rytta-basics` (id `e9712236-7c45-4bb5-bb74-bfe72bc481c7`, reference `e9712236`) keeps its slug:
the item import, the default campaign content and the storeroom keys read it. Renamed in PRE and
production through `save_content_pack` as the super admin:

| Field       | Before                                             | After                                                                                     |
| ----------- | -------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Title EN/ES | Production "Rytta · Custom basic items"; PRE "Rytta · Basic items" | "Rytta Homebrew" in both languages and environments                       |
| Description | Backpacks and expedition packs                     | Rytta's own content: backpacks and expedition packs, and the Tarot Master class           |
| License     | Rytta                                              | Rytta; Tarot Master: GFDL 1.3                                                             |
| Attribution | Rytta homebrew.                                    | Adds the D&D Wiki source of the Tarot Master under the GNU Free Documentation License 1.3 |

Visibility unchanged (public in PRE, private in production).

## Content

Source: "Tarot Master (5e Class)", D&D Wiki, https://dandwiki.com/wiki/Tarot_Master_(5e_Class),
GNU Free Documentation License 1.3. `scripts/packs/tarot-master/entries.mjs` holds the entries;
`node scripts/packs/tarot-master/build.mjs` writes the import file (ignored, under
`content-private/rytta-homebrew/`).

| Kind       | Count | What                                                                                                                                         |
| ---------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `class`    | 1     | `tarot-master`: d6, Wisdom and Intelligence saves, three of seven skills, no spellcasting, suit at 3rd, improvements at 4, 8, 12, 16 and 19  |
| `subclass` | 4     | `strength-suit`, `intelligence-suit`, `wisdom-suit`, `charisma-suit`                                                                         |
| `feature`  | 16    | Class features by level, plus a 1st-level traits entry (hit points, proficiencies, equipment, multiclassing, the class table)               |
| `feature`  | 21    | Suit features at 3, 6, 10 and 14 (with a 3rd-level overview of each suit)                                                                    |
| `feature`  | 56    | Minor arcana `tarot-master-card-<suit>-<rank>` (ace, 2–10, page, knight, queen, king): option features of the class, no level               |
| `feature`  | 22    | Major arcana `tarot-master-major-<card>`, The Fool to The World: option features of the class, no level                                     |
| `item`     | 1     | `tarot-deck`: tool, 0 lb, 5 sp (the price of a set of playing cards; the source gives none)                                                 |

English edited for grammar and units; Spanish is a working translation with metric distances,
not reviewed by a person. The Strength cards that create a weapon add that weapon's SRD damage
die (versatile weapons with their versatile die, as the source says), which the source leaves
implicit. The source has no feats: "feats" in the request has nothing to import.

### Ambiguities kept as the source says (owner to decide)

- Strength cards: the attack uses proficiency and Wisdom; whether Wisdom also adds to damage is
  not said.
- Bulky Creations upgrades "1d12 becoming 2d8", but no Strength card weapon uses a d12.
- Burn adds "+2 per burned card to any out of combat roll"; Efficient Burn says "3 added to your
  next roll" (kept as +3 per card).
- Scry draws X cards where X is the burn reservoir, which only Slow Burn (7th level) fills.
- True Strength returns cards on a short or long rest; the other three suits on a short rest.
- Several cards have no duration (Page of Intelligence, Knight of Intelligence).
- The table's 18th level repeats "Extra Play": stored as "Extra Play (three cards)".

## Checks

- `npm run content:check`: 121 entries, 121 valid.
- `src/features/characters/domain/tarot-master-pack.test.ts` with `tests/fixtures/packs/tarot-master.ts` (6 tests, pass): every entry passes the library's own
  checks; the class index row reads as the class table and its four suits through the glossary
  pack reader and the class catalog; for each level 1 to 20 `classFeaturesFor` grants the class
  features of the table, and each suit grants features at 3, 6, 10 and 14; no card is ever
  granted as a feature; all 56 minor and 22 major arcana are present; every text parses in both
  languages, with no feet in Spanish and no metres in English; the deck reads as a pack item.
- **PRE import** with the library's Import dialog as the super admin on the local app: dry run
  121 new, 0 updated, 0 refused; import as drafts; the MD5 of each kind's stored entries (key,
  names and data ordered by key) equals the local file's (class `e3111320…`, feature
  `6277c937…`, item `99c38302…`, subclass `e3dcd37c…`). Version 2 published in PRE (121 new).
- **PRE character**: a disposable campaign "RYT-188 Tarot (prueba)" (id
  `431dac5d-6ef1-4060-a75e-e5b77940ed5a`) created with the pack's classes and items. The full
  wizard lists "Maestro del tarot · Rytta Homebrew · d6, salvaciones SAB, INT" and the four suits
  as subclasses; the quick path lists SRD archetypes only, as designed (RYT-168). Madame Arcana,
  level 20, Suit of Strength: 122 hit points suggested (6 + 2 + 19 × (4 + 2)), Intelligence and
  Wisdom saves proficient (+7), three class skills chosen from the class list, and the stored
  build holds the 16 class features and the 6 Strength suit features with their levels, no card.

## Not verified

- Production holds the rename only: the class is not imported or published there yet.
- The level up dialog was not driven level by level; level up grants features with the same
  `classFeaturesFor` the unit test runs for every level.
- The Intelligence, Wisdom and Charisma suits were not created in the app, only in the unit test.
