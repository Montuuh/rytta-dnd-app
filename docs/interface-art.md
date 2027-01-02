# Interface art

Painted illustrations for the interface itself (RYT-112): the brand emblem and app icons, the
landing hero, campaign covers, default shop banners, class emblems, item category pictures and
empty-state plates. Creature portraits and map sprites have their own guides
([bestiary art credits](bestiary-art-credits.md), [generated sprite art](sprite-art.md)).

## Where it lives

| Set              | Shipped files                                        | Size                 | Used by                                                    |
| ---------------- | ---------------------------------------------------- | -------------------- | ---------------------------------------------------------- |
| Brand            | `public/art/brand/{hero-wide,hero-tall,emblem}.webp` | 1920×1080, 1080×1440 | landing, header, loading screen                            |
| App icons        | `public/icons/icon-{32,180,192,512}.png`, maskable   | PNG                  | `index.html`, `public/manifest.webmanifest`                |
| Share image      | `public/icons/share.jpg`                             | 1200×630             | Open Graph and Twitter meta                                |
| Campaign covers  | `public/art/covers/*.webp` (8)                       | 1280×720             | hub cards, picked by campaign id; no schema field          |
| Shop banners     | `public/art/shops/*.webp` (12, one per shop type)    | 1280×720             | shops without an uploaded image (no type: general store)   |
| Class emblems    | `art/paintings/classes/*.webp` (14) and `thumbs/`    | 512×512, 128×128     | creation, default portraits, tokens, the end of a level up |
| Item categories  | `public/art/items/*.webp` (9) and `thumbs/`          | 256×256, 96×96       | item tiles of 40px or more without an uploaded picture     |
| Basic items      | `art/paintings/items/basic/*.webp` and `thumbs/`     | 256×256, 96×96       | item tiles by basic key (RYT-170)                          |
| SRD magic items  | `art/paintings/items/srd/*.webp` and `thumbs/`       | 256×256, 96×96       | item tiles by library key (RYT-178)                        |
| Empty states     | `public/art/empty/*.webp` (6)                        | 480×480              | whole-panel empty states, not-found and error screens      |
| Empty pages      | `public/art/empty-pages/*.webp` (8)                  | 1200×800             | pages with nothing in them yet, across the page (RYT-269)  |
| Stash table      | `public/art/stash/planks.webp`                       | 768×768, repeats     | the wood under the group's stash                           |
| Scenes           | `public/art/scenes/campfire.webp`                    | 1280×720             | group rest                                                 |
| Equipment figure | `public/art/equipment/stand.webp`                    | 720×1080             | a character without a portrait, in Equipment (RYT-291)     |

The class and item paintings, like the creature art, are not shipped with the app (RYT-198, ADR 063):
they are kept in `art/paintings/`, served from `https://media.rytta.app/paintings/<path>` through
`paintingUrl` (`src/shared/lib/paintings.ts`), and uploaded with `npm run paintings:sync` (Wrangler,
logged in to the owner's account). `npm run check` fails while a painting is not uploaded.

Components use `ArtPlate` (`src/shared/ui/art.tsx`) and `artUrl` / `pickByKey`
(`src/shared/ui/art-url.ts`); URLs always go through `import.meta.env.BASE_URL`. The pictures are
decorative (`alt=""`) unless a caller passes text. An uploaded image always wins over a default.

## Rules

- One visual language: painterly still lifes and scenes, warm amber light on deep umber, the
  palette of [the design system](design-system.md). Square plates sit on a near-black umber
  ground (`#140F0B`) so they read as framed prints in both themes.
- Item pictures have nothing behind the object but that ground, with a faint smoky amber glow in the
  upper left corner. The item prompt the app copies says so (`src/shared/lib/art-prompt.ts`).
- No text, numerals, logos, borders, people or faces in a picture. Wide scenes keep their lower
  third dark for a title; the hero keeps its upper part calm.
- Prompts never name an artist, a studio, a product or an existing work, and use no third-party
  image as a reference.
- A painting is not used below 40px; small tiles keep their glyph.
- Sources are PNG under `art/generated/` (not committed, like the other art sources); only the
  WebP, PNG icon and JPEG outputs are committed.

## Glyphs

The things of the game are filled silhouettes from [game-icons.net](https://game-icons.net) (RYT-270); the
verbs of the interface (search, add, close, back, more, sort, filter, edit, delete, undo, copy, settings)
stay Lucide line icons. A module has one drawing, its `glyph`
(`src/features/campaigns/ui/module-catalog.ts`): the top bar, the phone's bottom bar, "More", Settings and
the search show the same one (RYT-287).

- `scripts/glyphs/list.mjs` is the choice: our name and the drawing's place in the game-icons repository.
  `node scripts/glyphs/build.mjs` reads them from a pinned commit and writes one module per drawing in
  `src/shared/ui/glyphs/drawings/`, the credits data (`credits.ts`) and [the credit table](glyph-credits.md).
  The output is committed: neither the build nor the application fetches anything.
- A glyph takes Lucide's props and type (`GlyphIcon`), fills with `currentColor` and is hidden from
  assistive technology unless it is given a name. Import it from its own module, never through a barrel,
  so a screen loads only what it draws.
- **Same thing, same drawing.** Ask the map of the concept before choosing one:

  | Concept                                           | Map                                                       |
  | ------------------------------------------------- | --------------------------------------------------------- |
  | Conditions, with exhaustion                       | `shared/ui/glyphs/conditions.ts`                          |
  | Damage types                                      | `shared/ui/glyphs/damage-types.ts`                        |
  | Schools of magic                                  | `shared/ui/glyphs/spell-schools.ts`                       |
  | Abilities                                         | `shared/ui/glyphs/abilities.ts`                           |
  | Gold, water, rations, hit points, armour class... | `shared/ui/glyphs/resources.ts`                           |
  | Item icon keys                                    | `features/inventory/ui/icons.ts`                          |
  | Item categories, equipment slots                  | `features/inventory/ui/item-visuals.ts`                   |
  | Creature types                                    | `features/combat/ui/bestiary-glyphs.ts`                   |
  | Modules, panels of the DM                         | `features/campaigns/ui/{module-catalog,dm-panel-meta}.ts` |
  | Glossary entries, categories and facts            | `features/glossary/ui/{entry-glyph,icon-maps}.ts`         |

  The flame is fire and nothing else, the skull is defeat, the open book is something to read, the chest
  is an item, the scroll a quest, the campfire a short rest and the bed a long one.

- A silhouette reads smaller than a line icon in the same square: give it 2px more. Under 16px it is a
  smudge. Its word always travels with it.
- To add one, look at the candidates at 20, 24 and 40px on dark and on parchment, write its line in the
  list, run the script and put it in the map of its concept. The drawing has to be one shape; the script
  refuses the rest.

## Regenerating

New interface pictures are requested through the [image queue](art-queue.md) and painted by hand in
ChatGPT (set `interface`); the steps below only render the existing first delivery again.

The scripts in `scripts/art-gen/` are local tools and are never imported by the application:

1. `node scripts/art-gen/build-batch.mjs` writes the prompt list (`batch.json`).
2. `node scripts/art-gen/generate.mjs --batch scripts/art-gen/batch.json` renders the missing
   sources through the Google Cloud image API with the machine's own application-default
   credentials. It needs `GOOGLE_CLOUD_PROJECT` in `.env.local` (never a `VITE_` variable) and
   skips files that already exist.
3. `python scripts/art-gen/build.py` crops and encodes the shipped files.

Inspect every new picture before committing: reject text, frames, hands, cut-out backgrounds
and anything that breaks the rules above, delete the source and render it again.

## Provenance log

| Set                                                                                                | Date       | Model                                                  | Prompts                                                  | Notes                                                                                                                                                                                                             |
| -------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------ | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| All 51 pictures of the first delivery                                                              | 2026-11-17 | Google Gemini image model, `gemini-3-pro-image`        | `scripts/art-gen/build-batch.mjs`                        | Three rejected and rendered again: `items/ammo`, `items/tool`, `covers/underdark`.                                                                                                                                |
| Items: 200 basic, 267 SRD magic                                                                    | 2026-11-30 | ChatGPT (gpt-image), painted by hand by the author     | `art/queue/requests.json` IMG-001 to IMG-468             | C2PA manifest naming ChatGPT on every source. Breastplate and half plate were saved swapped and swapped back; horseshoes of speed (IMG-439) was a copy of the zephyr picture and was painted again on 2026-12-25. |
| Empty pages (8), emblems of the Tarot Master and the adventurer, stash planks, horseshoes of speed | 2026-12-25 | ChatGPT (gpt-image), in the author's account           | `art/queue/requests.json` IMG-733 to IMG-743 and IMG-439 | C2PA manifest naming ChatGPT on every source; approved by the author. The adventurer was painted twice: at 48px the first one was only a thin staff.                                                              |
| Equipment figure: the armour stand                                                                 | 2027-01-01 | Google Gemini, "Create image", in the author's account | `art/queue/requests.json` IMG-754                        | Converted with `from_download.py --opaque`; the PNG names the generator and the SHA-256 of the download.                                                                                                          |
| Nine plain things that are worn, for an item without a picture of its own                          | 2027-01-02 | Google Gemini, "Create image", in the author's account | `art/queue/requests.json` IMG-755 to IMG-763             | Painted in one conversation, the ring twice for a darker ground. Converted with `from_download.py --opaque`.                                                                                                      |

## Credits

The glyphs are the work of the authors of game-icons.net, under CC BY 3.0: [glyph credits](glyph-credits.md),
also in the application under "Créditos" in the terms of use. They are not covered by what follows.

The pictures under `public/art/` and `public/icons/` were made by the Rytta author with Google's
image generation (Gemini) from the prompts in `scripts/art-gen/build-batch.mjs`, and cropped and
encoded by `scripts/art-gen/build.py`. Google does not claim ownership of generated output under
its terms of service. The basic and SRD magic item pictures (2026-11-30) were painted by the author
in ChatGPT from the image queue prompts; OpenAI assigns its output to the user under its terms.
The compass emblem carries the four cardinal letters as part of the object.
