# RYT-228: items from packs, a mirror list in the storeroom

Status: review (UI review PASS 2026-12-16 after two rounds of changes). Options page answered by
the owner on 2026-12-16: option A for all ten questions (see the ticket's sources).

## What changed

- The storeroom has two views (P1 A): "En el almacén" and "En los paquetes" (`?view=packs`).
  The second lists every item of the campaign's enabled item packs, grouped by category, as a
  mirror (P2 A): ticked means in the storeroom. A row says what Apply will do to it ("Se traerá",
  "Se quitará", "Está en el almacén"); nothing changes until Apply. A category header ticks or
  unticks its group (tri-state) and Shift ticks a range.
- Presets that only tick (P3 A): Equipo básico (every common item that is not treasure or
  quest), Armas y armaduras (common weapons, armor, shields and ammunition), Nada mágico
  (unticks uncommon and rarer items not yet in the storeroom) and Un paquete entero.
- A sticky bar counts what will be brought in and taken out, Descartar and Aplicar. Adding
  applies at once and the bar offers Deshacer (P6 A); taking out asks first (P4 A) in a dialog
  that names, per item, the characters that keep theirs and the shops that lose the listing, and
  refuses when an order is open. A removed item ticked again comes back with its own price and
  picture (restore, not a new import). Undo takes back both what was added and what was removed.
  A request that fails halfway keeps what landed undoable ("Se detuvo a medias").
- Hide (P5 A): the row "···" hides the entry in the campaign (the Content hide); the "Ocultos"
  filter shows them again. Content's "Ver y ocultar objetos" opens this view on that pack (with `show=hidden`
  when the category hides some).
- "Con cambios" (P7 A): storeroom items whose pack changed, with what changes, none ticked;
  "Actualizar N objetos" updates only the ticked ones.
- Desktop (P8 A, panel ≥ 880px): a rail with presets, packs, category and rarity beside a table
  (name, rarity, price, pack when several, state). Phones and tablets get a Filters drawer and
  presets that scroll sideways.
- The Players switch (P9 A) moved to the storeroom "···" ("Qué cogen los jugadores…") and under
  the items category in Content. The old import drawer, its menu entries and the take notice
  are gone (`basic-import.tsx` deleted, 35 dead strings removed).
- The empty storeroom (P10 A) shows one state: Equipo básico (opens the list with the preset
  ticked), Elegir de los paquetes and Nuevo objeto.

## Database

Migration `20270127120000_storeroom_pack_choice.sql`: `storeroom_removal_impact` and
`set_items_archived` (active DM of the campaign only, ≤ 500 ids, campaign lock, idempotent
request ids with the id list hashed, open orders refuse an archive, archiving archives live
listings and never touches holdings). Documented in `docs/security.md` (RYT-228 section).
Security review: PASS; its findings (documentation, extra denial tests, hashed payload, a
complete PRE guard, archived characters left out of the holders, chunked impact reads and a
partial apply kept undoable) are all addressed.

## Checks

- `npm run check`: pass (221 files, 2053 unit tests, build).
- `pack-choice.test.ts`: mirror plan, hidden rules, presets, filters and counts.
- PGlite `tests/database/storeroom-pack-choice.test.ts` (6 tests): anon has no execute; outsider,
  Player and another campaign's DM get Forbidden, and that DM's own campaign cannot reach these
  items (`Item unavailable`); empty, oversized (501) and null lists are refused; replay and
  `Request mismatch`; a DM demoted to Player is refused on replay; open orders refuse the whole
  request; listings archived, holdings kept; restore keeps the item's own price and leaves
  listings archived; archived characters are not named. Inactive members are refused by the
  shared `is_campaign_dm` check, not by a test of this file.
- e2e (`campaign-items`, `item-proposals`, `pack-items`, `campaign-content`, mobile and tablet):
  190 passed, 26 skipped, 0 failed. New RYT-228 cases: changed items, take out, undo and a preset;
  hidden items and the pack filter; the empty storeroom; focus after Filters, the removal and
  Apply, ticks surviving the other tab and 44px group boxes; Content's link opening on its own
  pack; 150% text at 1440 with no sideways scroll. An earlier full run had six `campaign-content`
  tablet failures under load that passed on a rerun with fewer workers.
- UI review: round 1 asked for the 150% desktop overflow, focus after the overlays, 44px group
  boxes and filter rows, and five fixes (presets under other filters, ticks lost on the other
  tab, one filled button in the empty state, gender-neutral hide messages, a one-row bar);
  round 2 asked for a text Discard; round 3 PASS. A fourth round after the follow-up below:
  PASS; its one minor (an open order met by Undo said "apply again") was fixed with its own
  message ("…press Undo again"), covered by e2e and passed a fifth round.
- Follow-up (2026-12-16): the bar's error names the write that failed (apply, undo or update).
  New e2e: a failed Apply keeps the ticks and the second press applies; an Apply stopped
  halfway by an open order keeps what landed and Undo takes it back; a failed Undo and a failed
  update each say so and work the second time; Shift ticks a stretch of rows; "A whole pack"
  opens and picks from the keyboard. Affected specs: 196 passed, 26 skipped, 0 failed.
- Captures: eleven scenes at 390, 820 and 1440 px, ES/EN, dark and parchment, plus the empty
  storeroom and 150% text in both.

## Hosted rollout (2026-12-16)

- Staging (`rytta-staging`): applied as version `20261216000305`; stored statement md5
  `452b5351719740fba3eed412e9306108`, 8253 bytes, equal to the committed file without its final
  newline. Grants: `authenticated` execute, anon none, `private.storeroom_ids` owner only.
  Actor check inside a rolled-back block: outsider, Player and cross-campaign DM Forbidden on
  both functions; anon permission denied; the DM reads the impact; another campaign's id is
  `Item unavailable`; a no-op archive reports 0 changed.
- Production (`Rytta`): applied as version `20261216000404`, same md5 and length. The PRE mirror
  (`pre.storeroom_removal_impact`, `pre.set_items_archived`, `pre_private.storeroom_ids`) was
  created by `pre_admin.remap` with the same grants and no reference to `public`. The same actor
  check, rolled back, gives the same results in `public` and `pre`. Security advisors list only
  the project-wide "security definer callable by authenticated" notice for the two RPCs, as for
  every RPC.

## Follow-up: counts follow the filters (2026-12-16)

Owner request: the counts beside the categories counted every item, as if no filter applied.

- `filterCounts` (domain/pack-choice.ts) counts each facet with every other part of the filter
  applied (search, packs, category, rarity, show choice), not its own: picking a category leaves
  the category counts alone and narrows the pack and show counts. The category list stays put;
  a category the other filters empty reads 0. The category headers in the list ("1 de 3") count
  the rows shown.
- Unit test "counts each choice with the rest of the filter applied"; e2e "RYT-228 the counts
  beside packs, categories and shows follow the other filters" (mobile and tablet). All 20 RYT-228
  e2e pass; `npm run check` exit 0 (2054 tests).
- UI review: Re-review 6 asked for the list headers to follow the filters too (fixed);
  Re-review 7 PASS. Captures `20-counts-*`, `21-header-*` in the UI review folder.
- Not changed: zero counts are not dimmed; the Spanish search placeholder "Buscar en 3 paquetes"
  can be cut at 390px (earlier, noted by the review).

## Not tested

- The failure messages in English and Parchment in a browser (e2e cover Spanish, dark).

- Real concurrency between two DMs applying at once on hosted (covered by the campaign lock,
  tested in PGlite only).
- The app against hosted PRE with a signed-in DM: the localhost run used the e2e fixture backend.
