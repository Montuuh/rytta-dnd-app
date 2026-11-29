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

- Production: see the panel slice below.
- The level up dialog was not driven level by level; level up grants features with the same
  `classFeaturesFor` the unit test runs for every level.
- The Intelligence, Wisdom and Charisma suits were not created in the app, only in the unit test.

## Tarot hand panel (2026-11-29)

Owner choices on the options page (2026-11-29): `P1: A · P2: A · P3: A · P4: C · P5: A · P6: A ·
P7: A · P8: A · P9: A · P10: A · P11: A`, with "P4 quiero tener tanto A como C, que haya un botón
de intercambiar vista", and a house rule: "En lugar de escoger una carta por descanso largo, se
roban dos cartas aleatorias del mazo cada descanso largo. A nivel 15, de momento dejamos en que se
roban 3 aleatoriamente."

### Rules applied to the content

- P9 A: the Strength weapon cards add the Wisdom modifier to their damage.
- P10 A: Bulky Creations raises every damage die one size (d4 to d6 … d10 to d12, d12 to 2d8).
- P11 A: Efficient Burn adds +3 per burned card to a roll outside combat.
- House rule: Major Arcana draws two major arcana at random after each long rest (three from 15th
  level, Major Master). How many can be activated is kept from the source: one per long rest, two
  from 15th level. Both texts say it is a Rytta rule.
- 14 entries changed; PRE version 3 published (dry run 0 new, 14 updated, 107 unchanged).

### The panel

- **Where.** A "Mano de tarot / Tarot hand" tile on the sheet, only for a class
  `<ref>--tarot-master`, opening in the sheet's block drawer; its glance shows the cards against
  the hand limit.
- **State.** `character_vitals.tracker_uses`: `tarot-hand-<suit>-<rank>`, `tarot-major-<card>`
  (1 drawn, 2 activated), `tarot-reservoir`, `tarot-forced-shuffle`, `tarot-redraw`, `tarot-scry`,
  written with the sheet's existing revision-checked vitals write.
- **Rests.** Migration `20261230120000_tarot_state_survives_short_rest` lets a short rest keep
  `tarot-` uses except the reservoir and Scry; a long rest clears all of them. The client preview
  (`applyRest`) mirrors it.
- **Parts.** Major arcana: a draw button (crypto random, two or three distinct cards), each card
  with its line, Activate up to the uses of the level, Undo. Class uses as pips computed from level,
  suit and Wisdom. Hand: typographic cards (suit glyph, rank, suit word; colour never alone, a
  check on the chosen card) or list rows with each card's line, switched by a Cards/List segment;
  the chosen card shows its full pack text with Play and Discard. Add: suit, then card, with the
  text before adding; cards already held are marked and cannot be added twice. Burn: choose cards,
  the damage formula through the dice RollPoint (1d4+1 per card, 2d4+2 from 13th), the roll bonus,
  Healthy Fate at 10th for the Intelligence suit, the cards drawn after, then Burn or Store in the
  reservoir up to its room.
- **Widgets.** Mantine buttons and UnstyledButton cards, the sheet's Pips, the shared
  `.ink-segments` and `.select-toggle`, the kit's `Item` rows, the glossary's rules text through a
  new `GlossaryEntryText`.

### Checks

- `npm run check`: typecheck, lint, architecture, docs, private content, 1371 unit and PGlite tests
  in 160 files, build: pass.
- `src/features/characters/domain/tarot.test.ts` (8 tests): deck names match the pack, keys fit
  the 40-character limit, add/remove order, random draws distinct and replacing, limits by level,
  suit and Wisdom, burn maths, the short and long rest.
- `tests/database/group-rest.test.ts` (PGlite, public and pre): a short rest keeps the hand, the
  drawn major arcana and long-rest uses and drops the reservoir and Scry; a long rest clears them;
  the helper stays denied to player, outsider, DM and anon, with definer rights, fixed search path
  and a closed ACL.
- `tests/e2e/tarot-hand.spec.ts` on identity-mobile (es/en × dark/light) and identity-tablet:
  9 pass. Axe wcag2a/2aa/21aa inside the dialog, no horizontal overflow, 44px buttons, read, list
  view, add with the held mark, burn to the reservoir with the saved vitals, Escape back to the
  tile; a level 15 draw of three; no tile for other classes. `character-sheet`, `rest` and
  `pack-classes` specs: 115 pass in the shared run; two `character-sheet` cases timed out under
  load and passed alone (57 of 57).
- Security review of the migration: go, no critical, high or medium finding. Low: a build tracker
  whose id starts with `tarot-` or `font-slot-` would show as recovered in the rest preview but
  keep its uses (pre-existing pattern, not fixed); the ACL assertion it asked for was added.
- **Hosted migration.** Staging first, then production (PRE twin in the same project): stored
  statement md5 `de29ac13…` equals the committed file, both helpers patched, definer rights,
  `search_path=""` and `{postgres=X/postgres}` kept, execute false for anon and authenticated. A
  rolled-back call on Madame Arcana in PRE: the short rest keeps the eight `tarot-` uses, the long
  rest returns `{}`.
- **PRE in the browser.** Madame Arcana (level 20, Strength): drew three major arcana, activated
  two of two (the third disabled), added and read cards, list view, burned three (6d4+6, +9, draw
  1); the vitals row holds the hand and the activated cards.
- **Production content.** Imported with the library's Import dialog on rytta.app as the super
  admin: dry run 121 new, 0 refused; the MD5 of each kind in production equals PRE and the local
  file (feature `a60764c6…`). Version 2 published in production after the UI review PASS (121 new,
0 changed, 0 deleted); the pack stays private, offered to the campaigns its owner adds.

### UI review

Independent UI review, three rounds (report kept with the local review records):

- Round 1, CHANGES_REQUIRED: focus fell to the page when a mode changed; the selection check
  covered the list row text; storing in the reservoir kept only part of the selection silently;
  the activated major's visible label differed from its accessible name; plurals and agreement in
  announcements, the roll label, 11px text on the small cards, `aria-pressed` on the majors.
- Round 2, CHANGES_REQUIRED: everything fixed except focus after Activate and Undo, which targeted
  a control still disabled while saving.
- Round 3, PASS (2026-11-29): focus waits until it really lands; the picker scrolls into view
  whole. Accepted: the word "Mayor" ellipsized on the 64px card at 150% text (the name beside it
  carries the meaning).
- Not tested by the review: read-only viewers, glossary text load errors, a failed save, dice in
  the app, iOS Safari and screen readers, English and Parchment at 820px.

The panel's design-critique pass ran only through the design hook's automatic scan (one finding,
a side accent border on the card reading, fixed); no separate critique session was run.

## Not verified (panel)

- A Player's own account on a real device; the browser checks used the super admin in PRE and the
  fixture backend.
- A group rest in the app end to end: the hosted helper was called directly in a rolled-back
  transaction.
- Production campaigns: none uses the pack's classes yet; a DM enables them in Content.
