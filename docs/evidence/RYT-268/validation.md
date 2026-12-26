# RYT-268 validation

The ten decisions of the [design record](./design.md). Decisions kept as
[ADR 082](../../decisions/082-the-cheat-sheet-carries-its-rules.md). Commits `d7a2f6f4` (database and rules), `04e52b08`
(the four leaves, without connection too), `0fefbf50` (the DM's own leaf, the party, the side and the whole sheet), and
`06aee7d4`, `9c24c985` and `3c7a35de` (corrections of the reviews).

## What was built

| Decision | What happens now                                                                                                    |
| -------- | ------------------------------------------------------------------------------------------------------------------- |
| D1       | "Chuleta", in English "Cheat sheet".                                                                                |
| D2       | A button of its own in the DM's header, beside "Buscar", on every screen of the campaign. Closing it moves nothing. |
| D3       | At the side of the fight and the map on tablets and computers, and whole, four leaves at once, with one touch.      |
| D4       | Five leaves with fixed names on the phone: Combate, Estados, Pruebas, Camino and Lo tuyo. Touch the name or swipe.  |
| D5       | The fifteen conditions one after another, each with what it does. Touching a line opens the whole rule.             |
| D6       | The ruler from 5 to 30 with the party standing on it, "CD 13: Sael y Bruna", and AC and spell DC under it.          |
| D7       | In a fight it opens at Combate, with "Ahora" on top. Outside, where it was left.                                    |
| D8       | Pins from the Glossary, the bestiary, an item or the search, and a paper that saves itself. Only that DM has them.  |
| D9       | Six names with a trade at a time, of five places, and "Apuntar" writes one on the paper.                            |
| D10      | Only the DM has it: no Player, no Player view, no table screen.                                                     |

## Differences from the design

- **D3.** At the side only in the fight and on the map; on the other pages it opens over them.
- The design record promised it in "Más" on the phone's map. That mode is the Players'; the DM's map keeps the header on a
  phone, with the button in it, so there is nothing in "Más".
- **D3.** Whole, the lines that do not fit a tablet lying down have a shorter wording, used only there. Its rows are 24 px
  high and its tabs 30, an exception to the 44 of the rest, written in the design system.
- **D7.** Hidden creatures appear in "Ahora", marked, except while the encounter shows its table view. There, the state of a
  Player who does not share it, or who plays under another name, is left out as well.
- **D8.** A pinned creature shows AC, hit points and challenge, without its attack. In the search only the best match can be
  pinned.
- "Envenenado" and the like do not agree with who has it: Rytta does not know, and says it so on every screen.
- After a reload without connection there are the four leaves of rules and the names. The party, "Ahora", the pins and the
  paper need the campaign.
- An administrator inside somebody else's campaign has no button.

## The rules and their numbers

- Every line and number comes from the free rules (SRD 5.2.1; the damage by level, from page 196 of the SRD 5.1 in English),
  and the tests compare them with the Glossary's entries in both languages. The shorter wordings are tested the same way, and
  the effects that a line leaves out are listed one by one (`content/condition-effects.ts`).
- The Spanish document prints 3 gold for a "Lujosa" meal where the English one has 3 silver; the sheet has 3 pp.
- Eighty split words were corrected in sixty entries of the Spanish Glossary
  ([list](./glossary-corrections.md)). The files are corrected; the published pack is not until the owner publishes it from
  their account. Until then ten spells keep their numbers with either text.

## Database

Two migrations: `20270304120000_cheat_sheet.sql` and `20270304130000_cheat_sheet_account_data.sql`.

- `tests/database/cheat-sheet*.test.ts`, 65 tests with the ones they touch: anonymous, outsider, a former member, a Player, a
  DM of another campaign, a second DM of the same one, administrator access, an outside application, two devices at once,
  the limits, export, deletion and the clean-up after thirty days without being a DM.
- Security review: passed, with four low findings, all fixed before applying.
- Applied to the hosted project on 24 December 2026, both schemas at once, and read back: 11346 and 5679 bytes, md5
  `ef685a42…` and `bf591386…`. Before applying, the same text ran with a real DM and a real Player of each schema and was
  rolled back: the DM reads and saves their own, a former revision is refused, the Player is refused, the export has it.

## Reviews

- Code review: eight findings and three misleading lines, none high. A second tab wrote over the unsaved words of a closed
  one; the last words stayed on the device when the campaign was left during a save; "Ahora" showed on the table view what
  a Player does not share. All fixed.
- Security review of the browser side: that same leak, and three low ones. All fixed.
- Design critique: twelve points. The six that it required and two more are applied. Not applied: cover before the
  actions (the approved drawing has it after), larger text on a computer, and the pins above the names.

## UI review

Three rounds on 24 December 2026 on the built application, at 360, 390, 820, 1180 and 1440 and with the phone lying down, in
Chromium and WebKit, by touch and keyboard, both themes and languages, at 150% text, with a cut connection and refused
saves. No Player, Player view or table screen had anything of the sheet.

- Round 1, changes required: in the DM's fight each turn scrolls to whoever acts, so after two or three turns the button was
  out of sight and opening the sheet lost the place. Now the header's row stays there while the fight is led, on phones and
  tablets, where there is height for it; each turn shows the whole row of whoever acts; and closing leaves the page where it was.
- Round 2, changes required: with that row staying, a request to join covered the button for twenty seconds, and in Safari
  closing from the side moved the page. Both corrected, and with them two found on the way: at the first opening Safari
  could send the fight to the top, and a map that finished loading took the focus from whoever was writing beside it.
- Round 3, passed on source digest `9a87fa09d6c5ba301f9e333627bf478cbe3223e5315031641cb580fa767e1a5d`, commit `3c7a35de`.

## Without connection

- The four leaves and every whole rule open without connection on a device where the sheet was opened before, also after a
  reload, on My campaigns and with a session that has run out (`offline-shell.spec.ts`, Chromium).
- An older defect was found and fixed on the way: after a release, whoever had opened Rytta only once could not start it
  without connection.

## Checks

- `npm run check` green on 24 December 2026 on `06aee7d4`: 5371 tests, build included.
- Full browser suite on the standard configuration, the same day, on `9c24c985`: 4173 passed, 599 skipped, 5 failed, in 47
  minutes. One was the map taking the focus, corrected since. One was a glossary test whose held clock let the editor's first
  focus arrive late, corrected too. Two were the machine: out of network buffers, and too slow for a page of its own; both
  pass repeated. The last one is RYT-267, older than this ticket.
- After those corrections, on `3c7a35de`, every file of the cheat sheet, the fight, the map, the notices at the top, joining a
  table, the Glossary, the dice, the stash, "Mostrar" and the search, whole: 1278 passed, 122 skipped, 1 failed, RYT-267 again.
  The full suite was not run again on that commit.
- With the sheet closed, the fight and the map were as before when it was built: 126 captures compared with the former build,
  at 390, 820, 1180, 1440 and between thresholds, in both themes, without a difference beyond the machine's own. Since then the
  DM's fight changes on purpose: its header stays.

## Release check, 26 December 2026

The browser tests of the release request run on Linux, whose browser gives each letter a whole number of pixels and drops the
kerning, so a word can be up to 4% wider. Laid open whole, the longest names lost a letter to a second line ("Incapacitado",
"oportunidad", "Opportunity", "Incapacitated", "Suffocation") and the leaf of the fight scrolled 7 px on an installed tablet.
On Windows they fitted by one pixel, so a device could show the same. The margins of the names are now as wide as those names
with whole letters, the lines a little closer (1.1) and the fight's leaf 2 px wider at the cost of the ruler's. Checked here by
rounding each letter: the old stylesheet gives exactly the failures of Linux, and the new one none, at 1180 and 1440 in both
languages, with nothing to scroll.

The review of that change found an older defect: with finished sheets and a character's name of about 13 letters or more, the
table of the party was wider than its leaf and the spell DC of everybody was cut, with no way to reach it. Names take a second
line now and the figures never break. A test holds it at 1180, 1152, 1440 and 820 in both languages; it fails on the former
build. With several long names "Pruebas" scrolls at 1180, and a single long word may split at its last letter in Spanish. The UI review
passed on the second round; every test of the cheat sheet, 217, passes.

## Left open

- The ruler does not say on screen that its values are passive. The approved drawing does not either; the review suggests it.
- Cover comes after the twelve actions, as drawn. On a phone it is the slowest thing to find; the critique would put it first.
- Whole, on a tablet standing up, and in a fight with people in "Ahora", the leaf of the fight still scrolls. So does the one of
  the ruler with seven characters.
- With the sheet at the side at 820 and the page scrolled, a request to join covers its title and first two tabs for up to
  twenty seconds.
- On a phone lying down at 150% text the ruler does not fit whole; it can be scrolled.
- On the other long pages the header leaves with the page, and the button with it, as the search always did.

## Not verified

- A real iPad or phone, their on-screen keyboards, Firefox and a screen reader.
- Real sessions of a DM on the test schema, with the paper on two devices at once.
- The published Glossary with its eighty corrections, which waits for the owner.
