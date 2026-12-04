# RYT-223 validation

Started on 3 December 2026 after the item proposals options page (P7 A, P8 A). Implemented on 3
and 4 December 2026. No migration.

## Interface

- The storeroom search shows pack pictures; a pack picture is copied to the storeroom item when the
  item is brought in, and the storeroom menu offers to copy the pack pictures of items brought in
  before (items that already have a picture keep it). The notice says the copy is running and how
  many were copied and failed.
- Uploads go through the private `item-images` bucket and `set_item_image`, as any storeroom
  picture.
- `tests/e2e/pack-items.spec.ts` and `campaign-items.spec.ts` passed; `npm run check` passed.
- Untested: a successful bulk copy in the browser (the fixture serves no pack picture bytes).
- Hosted rollout and UI review: `docs/evidence/RYT-220/validation.md`.
