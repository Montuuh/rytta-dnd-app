# RYT-260 validation

The findings of the December 2026 audit ([RYT-244](../RYT-244/validation.md)) whose fix needed no
design decision, with seven follow-up tickets closed against their own criteria. Commits `b5a083cf`,
`af4885c3`, `7a06cc92`, `1004d37d` and
`de6cabed`.

## Findings of the audit

| Finding | What happens now |
| --- | --- |
| F-002 | A campaign cover waits on a skeleton, fades in, and falls back to a themed drawing in the same box. |
| F-003 | The whole card opens the campaign through one link; "⋯" and selecting text stay their own. |
| F-010 | The invitation instructions have Share where the device offers it, and copy as before. |
| F-011 | An invitation says who invites, by Rytta username only. |
| F-013 | The full wizard shows the name as a line with "Cambiar" and no longer asks for it twice. |
| F-015 | One minus sign (U+2212) on every screen, from `src/shared/lib/signed.ts`. Number fields accept it typed or pasted. |
| F-022 | A creature takes two lines on a phone, and no dot starts or ends one. |
| F-041 | "Abandonar campaña" is last in the profile menu, in a group of its own, in its warning colour. |
| F-032 | Checked in a browser: an item's name does not appear twice. Closed without a change. |
| F-039 | Checked in a browser: "Publicar" and "Guardar borrador" look alike only while both are disabled. Closed without a change. |
| A-1 | The accessible name of a control holds the words on screen. A sweep checks it (`expectNamesHoldText`). |
| A-3 | One banner while a drawer or a dialog is open. |

## Follow-up tickets

| Ticket | Outcome |
| --- | --- |
| RYT-182 | Its eleven points have [their own record](../RYT-182/validation.md): five fixed, three closed by later deliveries, three accepted. |
| RYT-248 | The key of a storeroom item may start with a digit. The reason is in the header of the migration. |
| RYT-249 | One switch style and one field border. Lowest field border 3.4:1 in any theme. Thumb on its track 6:1 or more, except the Warlock theme when on, 5.71:1, the limit of that accent. |
| RYT-250 | "Oro" stays on one line at 390 px with 150% text. |
| RYT-253 | The waiting card names the DM and the code boxes measure 44 px. **Its third point was dropped**, see below. |
| RYT-256 | Long scene and note keep to two lines, a notice leaves the tab bar free, news loads with the application, and the Álbum does not overflow. |
| RYT-259 | A part that did not load says so in its place and comes back with Reintentar, also in WebKit. A small extra that fails leaves its page alone. |

**Dropped from RYT-253.** Someone who arrives from a join link signed out is not told the campaign's
name. ADR 069 shows the campaign on the confirmation screen, after signing in, and the server refuses
the preview to a signed-out visitor.

## Database

One migration, `20270224120000_audit_defects.sql`: two last columns (`inviter_username` in
`list_my_invitations`, `dm_name` in `my_join_requests`) and the relaxed key check.

- `tests/database/audit-defects.test.ts`, 42 tests over both schemas: anonymous, outsider, player,
  the DM of another campaign, requests in every state, and a reference that starts with a digit.
- Security review: passed. One low finding, a DM's name that outlived the request, was fixed before
  applying: it is returned only while the request waits.
- Applied to the hosted project on 22 December 2026, both schemas at once. The recorded statement was
  read back: 9513 bytes, md5 `f3bd42098da7cba483554c135e56ec68`, the same as the file.
- References over 80 characters are still refused, as before. No pack has one: of 630 items the longest
  key has 46 characters.

## Checks

- `npm run check` green on 22 December 2026 on `7a06cc92`: 310 test files, 3245 tests, build included.
- Full browser suite on the standard configuration, 22 December 2026 on `7a06cc92`: 3115 passed, 466
  skipped, 8 failed. All 8 passed when repeated alone. Four of them were then repeated under load, and
  two still failed now and then, so they were not put down to the machine:
  - removing a portrait from the album could close the viewer instead of moving to the next picture, a
    defect older than this ticket. Fixed in `1004d37d` and `de6cabed`; 80 of 80 repeats pass under
    load, half of them pressing Back right after the removal.
  - the search spec took the first result, and a kind that arrives late goes below on purpose. The spec
    now opens the result by its name; 50 of 50 repeats pass.
- `npm run check` green again on `de6cabed` (310 files, 3245 tests), with the album and session close
  specs complete: 92 passed, 10 skipped. The full suite was not repeated after `7a06cc92`.

## UI review

Five rounds on 22 December 2026, rendered at 390, 820 and 1280, in Chromium and WebKit, both themes,
at 150% text.

- Round 1, changes required: pressing a card to close its "⋯" menu opened the campaign, the combat log
  kept the hyphen, "Abandonar campaña" had lost its warning colour, and the point dropped from RYT-253
  was not recorded.
- Round 2, passed, with minor points: controls inside a row asked for two presses while a menu was open,
  and a failed connections part still took its page. Both fixed.
- Round 3, passed on those fixes.
- Round 4, changes required: with the first fix of the album viewer, Back pressed right after removing a
  picture kept the removal from being sent.
- Round 5, passed on source digest `2476dafa4cd799cba863f6afd8a99032e87b99e1b106447342c128d77a8cece0`: 446
  removals tried with Back at different moments, each sent once.

## Left open

- The album viewer: three older points about Back and the focus, and two quick presses right after a
  removal, which on a phone can open the viewer again or undo a step: RYT-261.
- On a phone a creature row leaves out the size and the legendary actions, and at 150% text the
  initiative too. That is what buys the two lines; whether to show them is a design question.
- With a menu open, some ability rolls on the sheet may take the press that closes it and others not,
  by the width of their text. Read from the widths, not pressed.
- At 820 px with 150% text the storeroom search shows a long word cut by about 20 px.

## Not verified

- Real sessions on the test schema.
- iOS Safari, iPad and Android devices, and the phone's own share sheet.
- A screen reader.
