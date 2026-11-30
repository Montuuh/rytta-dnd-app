# RYT-197 validation

Glossary entries cite their own pack; Players choose options without pack names.

## Finding

The hosted data was right: in production and PRE the rule packs serve entries of every pack other
than the base one as `<kind>.<ref>--<key>` with their own titles, and every Tasha, Xanathar,
Player's Handbook 2024 and Rytta Homebrew spell, feature and rule body carries a page (checked on
30 November 2026 with read-only queries). The source line of such an entry already named its pack
(RYT-187). What made every pack read as the SRD:

- read alone (phone and tablet), every entry sat right above the SRD 5.2.1 and SRD 5.1 licence
  notice, so an entry of another pack read as SRD material;
- Rytta Homebrew entries, which have no book, cited a placeholder "page 1";
- the sheet's link from a written spell name to its definition said "SRD definition" for entries
  of any pack.

## Change

- `entrySourceOf` (`src/features/glossary/ui/pack-mark.ts`) is the one source rule: another pack
  by its title and page (page 1 read as no page), base pack text by its SRD 5.2.1 or SRD 5.1 page,
  changed base pack entries by the SRD page and the pack, own base pack entries by the pack. A
  pack that is not loaded cites nothing rather than the wrong book. `citesSrd` says whether the
  source is SRD material.
- The glossary page shows the SRD licence wherever SRD text is on screen (lists, landing, wide
  layout with its list, SRD entries) and not under an entry that is not SRD text read alone.
- The sheet link reads "Definición:" / "Definition:".
- Glossary rows name their pack for the campaign's DM (`isDm` on the glossary layer); Players
  read names alone, except on rows whose category and name two or more packs share (the base pack
  counts as one), which keep their pack (UI review rounds 1 and 2: same-named entries of one pack,
  such as each class's Spellcasting, are told apart by their class and stay unmarked). The row mark may now take 16ch before it truncates. The Library
  and campaign content keep their pack names.
- Class cards, subclass, species, background and feat choices (blank sheet, full and quick
  wizard, level up, hero block, subclass fields, sheet library) name an option by itself and add
  its pack only when an option of another pack in the same list shares its name (`packWhenShared`,
  `src/features/characters/domain/pack-label.ts`). Production has such pairs: Tasha's and the
  Player's Handbook 2024 both have a Psi Warrior, Soulknife, Oath of Glory, Fey Wanderer and
  several feats; Xanathar's and the 2024 book both have Zealot, Glamour and Gloom Stalker.

## Checks

- Unit: `src/features/glossary/ui/pack-mark.test.ts` (a Tasha entry cites Tasha's with its page,
  a Rytta Homebrew entry its pack without page, an unloaded pack nothing, base pack text the SRD,
  changed and own base entries their pack) and
  `src/features/characters/domain/pack-label.test.ts` (pack only on shared names).
- E2E updated: `pack-rules` (DM rows keep marks, Player rows have none except on two entries
  of two packs with the same name, fixture `rulePackState.twin`, and none on same-named features
  of one pack; a Rytta Homebrew entry
  cites its pack with no SRD licence read alone, an SRD entry keeps its SRD line and licence),
  `pack-classes` and `pack-origins` (pack options chosen by name with no pack).
- Captures at 390px and 820px in this folder: glossary pack entry (Player), glossary rows (Player
  and DM, and Player rows of two same-named entries), level up subclass, wizard class cards,
  quick species.

## Results (30 November 2026)

- `npm run check`: passed (typecheck, lint, architecture and docs contracts, 166 unit files /
  1415 tests, build).
- E2E `pack-rules`, `pack-classes`, `pack-origins`, `glossary`, `level-up`, `characters`,
  `tarot-hand` on identity-desktop, identity-tablet and identity-mobile: 254 passed, 38 skipped
  (project-limited), 2 failed in the full run: `level-up.spec.ts:219` (a second tap right after a
  save) and `level-up.spec.ts:303` (guided sheet), both on identity-mobile, both timing checks the
  change does not touch. Re-run alone they passed (2 passed); recorded as load flakes.
- Not tested: hosted Supabase (no data or migration change), a real campaign with two
  same-named subclasses in the browser (covered by the unit test only).

## UI review

Independent UI review: CHANGES_REQUIRED twice (Player rows of two packs looked identical; then
same-named features of one pack were marked "SRD"), both fixed, then PASS on 30 November 2026 on
the final source. Not browser-tested by the review: the blank sheet, full wizard origin step,
identity editing, subclass fields and library feats (same `packWhenShared` path as the level up
it tested), the "Definition:" link, the wide glossary and real production packs.
