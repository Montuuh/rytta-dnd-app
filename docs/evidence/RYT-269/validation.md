# RYT-269 validation

25 December 2026. The decisions are in [design.md](design.md). In review, released on
26 December 2026.

## What was built

- `EmptyPage` (`src/shared/ui/empty-page.tsx`): a painting across the page, the title on its dark foot, one
  sentence and the page's own action. In the light theme it is a framed print with the words below; on a
  phone lying down it is a print beside the words. The space is reserved, so a late picture moves nothing,
  and a lost one leaves the words and the action. Each painting has its own crop.
- It is used in Misiones, Tiendas, Combate, the DM's empty party, Mapas, Libro, Reparto, Álbum, La última vez
  and Inventario without a character.
- One rule for the class emblem (`src/shared/lib/class-emblem.ts`): the pack's picture, then the painting, then
  the adventurer. It fills the plate of a character without a portrait. While a portrait or the pack's
  pictures are on their way the plate is plain ground, so no emblem shows and then changes.
- The last step of a level up shows the emblem, large.
- Eleven paintings and the horseshoes of speed; provenance in [interface art](../../interface-art.md).

## Different from the design record

- Inventario without a character shows the painting only while the stash is empty too. With things in it, one
  line and the button, so that the group's things stay in the first screen.
- Fight and campfire tokens keep the initial with the emblem as a badge: a dark emblem alone reads there as
  defeated (RYT-126).
- An order of a character who is no longer active keeps the initial: the page does not read their class.
- A Player's own orders show no face: beside the shop's name it read as the shop's picture.
- "Nueva misión" and the form of a new encounter are inside the empty page and go back to the top of the
  page with the first quest or encounter. Reparto with nobody hides its search and its grouping.

## Found on the way

- Deleting the last chapter of a book hid the list of removed chapters, the only way back after the notice
  goes. It was never reachable on a phone. It is now under the empty book.
- A failed reading of the characters showed the error and "Aún no tienes personaje" together in Tiendas.
- `ai-connections.spec.ts` counted on a picture being read twice. Since RYT-267 a signal during the first
  reading asks for one more, so the picture arrived by itself. The test now fails it until Retry is pressed.
- The first version of this delivery left some faces blank for ever when a class could not be read. The second
  look at the code found it; now that face is the initial.

## Checks

| Check | Result |
| --- | --- |
| `npm run check` | 408 files, 5397 tests passed |
| Whole browser suite, before the last style rule | 4279 passed, 600 skipped, 1 failed (`table-join.spec.ts:215`), which passes when repeated |
| Book and empty-page specs on the final source | 29 passed, 3 skipped |
| Earlier whole runs | Two, with 31 and 41 failures on a machine busy with other work. Repeated with three workers all pass but the picture test above, corrected |
| Code review | Two rounds. A high finding in each, both fixed with a test |
| Design critique | Nine points, all fixed |
| UI review | Changes required (focus in Misiones on a phone, a jump in Inventario), then pass, and pass again on the final source |
| Paintings | Eleven approved by the owner on 25 December 2026; the six files of the media bucket read back with the same MD5 |

The last style rule gives a book with parts and no chapters its side margin on a phone. Its test failed before
it (0 instead of 16) and passes with it.

## Not verified

Safari, real devices, a real screen reader, hosted data, and where the focus goes after deleting the last shop,
person or picture. `combat.spec.ts` "RYT-141 reopening a menu" fails now and then, also without this change.
