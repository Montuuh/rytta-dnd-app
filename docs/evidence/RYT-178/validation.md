# RYT-178: SRD magic items show their own painting

Status: planned. First slice on 2026-11-24: the requests are in the image queue and the item
prompt the app copies matches them. Nothing is painted, imported or shown yet.

## Inventory of the two packs (2026-11-24)

Only creature, item and class entries carry a picture (RYT-172). Counts read from the hosted
library and the repository:

| Pack        | Kind with a picture | Entries | State                                             |
| ----------- | ------------------- | ------- | ------------------------------------------------- |
| Base (SRD)  | creature            | 330     | 330 painted                                       |
| Base (SRD)  | class               | 12      | 12 painted                                        |
| Base (SRD)  | item, basic         | 200     | queued, IMG-001 to IMG-200 (RYT-170)              |
| Base (SRD)  | item, magic         | 268     | queued here, IMG-201 to IMG-468                   |
| Handbook    | none                | 405     | subclasses, features, feats, backgrounds, one species and spells: the app draws none of them |

## Delivered

- **Queue.** 268 requests in nine batches by kind of item (armour and shields 23, weapons and
  ammunition 37, potions, oils and the scroll 25, rings 22, rods, staffs and wands 34, worn
  items 29 and 28, wondrous objects 35 and 35), set `interface`, saved at
  `art/generated/items/srd/<library key>.png`, with the style sentence of the basic items. Each
  prompt describes the object from its SRD entry; an entry that stands for several objects
  shows one representative. The queue holds 468 pending requests with 468 different paths.
- **Import rule.** `scripts/art-gen/build.py` turns `art/generated/items/srd` into
  `public/art/items/srd` and its thumbs, like the basic items.
- **The app's item prompt.** "Copy art prompt" in the item form now opens like a queue request
  ("Create a square (1:1) image … Item icon: …"), adds the item's description on one line (cut
  near 300 characters at a word) and ends with the queue's style sentence, so a picture made
  from it matches the app's own. A unit test compares the sentence with the queue's item
  batches. Names and descriptions lose their double quotes, which closed the quoted name.

## Checks

- `npm run check` passed before the review fix; after it, the prompt's unit tests (7),
  typecheck and lint passed.
- Browser, 390px and 820px: the tests that copy a prompt in the item form, shop image, map
  import, story card and creature image pass (10).
- UI review: round 1 CHANGES_REQUIRED (a double quote in the item name closed the quoted name;
  a word ending exactly at the limit was dropped). Both fixed; round 2 PASS.

## Not verified

- No prompt was tried in an image tool: the 268 descriptions were written from the entries and
  not looked at as pictures.
- The manual copy box shows eight lines of a longer prompt (it scrolls); the copied message at
  150% text size and Safari's clipboard were not tried.

## Pictures reviewed and imported (2026-11-30)

The owner painted every queued item (IMG-001 to IMG-468, RYT-170 and this ticket). Each source
passed the automatic checks (PNG, 1254 px square, C2PA manifest naming ChatGPT) and was looked at
on contact sheets against its acceptance criteria; a perceptual hash of all 583 queued pictures
looked for duplicates.

- Approved 467. Breastplate (IMG-013) and half plate (IMG-014) were saved on each other's request;
  the files were swapped back and marked again before approval.
- Rejected 1: horseshoes of speed (IMG-439) was the same file as horseshoes of a zephyr
  (IMG-438). Its prompt now asks for horseshoes on the ground with straight motion streaks; it is
  pending again and ships nothing, so it keeps its category painting.
- `scripts/art-gen/build.py` wrote `public/art/items/basic` (200) and `public/art/items/srd` (267),
  each 256 px with a 96 px thumbnail: 6.2 MB in all. Provenance in
  [interface art](../../interface-art.md).

## Shown in the app (2026-11-30, RYT-170 and this ticket)

- `itemPaintingUrl` (`src/shared/ui/art-url.ts`) finds an item's painting by its storeroom
  `basic_key` (the old catalogue's key, `bagOfHolding`) or its library key (`bag-of-holding`),
  comparing without case or hyphens; `<ref>--<key>` items of other packs never match. The key list
  `src/shared/ui/item-paintings.ts` is written by `scripts/art-gen/build.py`.
- Order: the campaign's upload, the pack picture, the item's own painting, the category painting,
  in tiles of 40px or more: satchel, item card, paper doll, loot, shop shelf and cart; and in the
  library list and editor ("Pintura de la app.") and the campaign content entry rows.
- Checks: `npm run check` passed (1443 unit tests, build); the lookup test covers every basic and
  SRD magic item of the fixtures but horseshoes of speed. E2E at 820px and 390px: inventory,
  shops, pack-items, pack-images, library, campaign-content, magic-items, network-budget and
  campaign-items, 268 passed; the pack picture spec now expects the app's painting, and new specs
  check the inventory tile, the shop shelf and the cart.
- UI review: round 1 CHANGES_REQUIRED (the cart kept the category painting; the shop fixture had
  no `basic_key`). Both fixed; round 2 PASS.

## Still to do

- IMG-439 when the owner paints it again.
- Out of scope, noted by the review: a trade partner's item sheet and the storeroom editor's
  picture slot still show the category painting.
