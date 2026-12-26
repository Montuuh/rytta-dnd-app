# RYT-182 validation

Opened on 25 November 2026 from the notes left open by RYT-181
([validation record](../RYT-181/validation.md)). Closed point by point on 22 December 2026 with
RYT-260.

## The eleven points

| # | Point | Outcome |
| --- | --- | --- |
| 1 | The status line after adding a creature pushes the second attack under the fold | Accepted |
| 2 | In the 820px pane the count has no minus and plus | Already closed |
| 3 | Escape in the search leaves the open pane open | Fixed |
| 4 | At 820px and 150% text the menu button wraps alone | Already closed |
| 5 | English says "given to" in one place and "receives" in the other | Fixed |
| 6 | In Hearth a disabled checkbox has the ring of an enabled one | Fixed |
| 7 | Creatures and items are ranked by two helpers | Accepted |
| 8 | The `after` captures of RYT-181 predate its review fixes | Accepted |
| 9 | The invitation status in Members breaks at a different point at each width | Fixed |
| 10 | The kind of a creature row shrinks to a sliver, and the pack comes before the type | Fixed |
| 11 | At 820px and 150% text the search field is 176 to 224px wide | Already closed |

### Fixed

- **3.** In the storeroom, Escape clears the search first and closes the open pane the next time; focus
  stays in the search. Test: `campaign-items.spec.ts` "RYT-182 Escape in the storeroom search".
- **5.** Both sentences read "{character} receives {item}." (`store-en.ts`), as in Spanish.
- **6.** The strong ring of an unchosen checkbox or radio no longer applies to a disabled one, which
  keeps the faint ring in every theme (`styles.css`). Test: `control-contrast.test.ts` "a disabled choice".
- **9.** The status wraps only after its dot: "Invitación ·" and then its date, whole. From 48em it takes
  the character and role columns, since an invitation has no role; before, at 820px and 150% text, the
  narrow column cut its words. Test: `identity.spec.ts` "RYT-182 an invitation status that wraps", at
  820 and 390 and up to 60px narrower, at 100% and 150% text.
- **10.** A row names the type before the pack, and a fact that does not fit leaves whole with its dot.
  Test: `bestiary.spec.ts` "RYT-260 a row keeps two lines under its name".

### Already closed by later deliveries

Measured on the current source on 22 December 2026.

- **2.** The creature opens in a centred window (RYT-227) whose count has both buttons at 390, 820 and
  1280px, also at 150% text.
- **4.** The heads were redesigned (RYT-205, RYT-227). At 820px and 150% text the bestiary's menu button
  shares its row with other controls, and the creature's menu closes the row of its main action.
- **11.** At 820px and 150% text the bestiary's search field has a row of its own, 449px wide. The
  storeroom's has 219px inside: an eight-letter word ("armadura") passes it by 20px, and the field
  scrolls with the caret.

### Accepted as they are

- **1.** Since RYT-227 the stat block opens with the creature's picture, which already puts the attacks
  below the fold at 390x844 and at 1280x800, with or without the status line. The line stays beside the
  button because it carries Undo and the link to the encounter.
- **7.** The two searches have different matching rules on purpose: a creature is also found by its name in
  the other language, ranked after the names on screen.
- **8.** Those screens were redesigned since (RYT-204 to RYT-206, RYT-226 to RYT-228), so new captures of
  RYT-181 would show another delivery. The old ones stay as the record of their date.

## Not verified

iOS Safari and Android devices, VoiceOver and TalkBack, hosted data.
