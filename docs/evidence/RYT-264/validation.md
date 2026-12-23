# RYT-264 validation

The eight decisions of the [design record](./design.md). Decisions kept as
[ADR 079](../../decisions/079-notices-on-the-phone.md). Commits `0bcc34cf` (server), `56bc30aa` (browser and
screens), `a08bf7c2` and `69cdb023` (corrections of the reviews)
and `befefe82` (the fourth migration).

**Notices are closed in production.** The gate is `private.push_settings.open_from`. Nobody can turn them on there, and
no device means that no operation writes a row.

## What was built

| Decision | What happens now |
| --- | --- |
| A1 | Four kinds: the turn, something given, the next session and, for a DM, who asks to join. |
| A2 | "Te toca, Bruna" and the campaign's name. Never what was given, how much, where one plays or who asks. |
| A3 | "Avisarme cuando me toque" while waiting in a fight, "Recordármelo" on the card of the date. The phone asks only after that touch. |
| A4 | Three drawn steps on iPhone and iPad, and that one signs in again the first time. |
| A5 | One notice per character and round. The next takes the place of the last, and opening Rytta removes them. |
| A6 | One switch per kind for this device, and "Silenciar hasta mañana", until 9:00 of the device. |
| A7 | At 18:00: the day before to who comes, two days before to who has not answered. |
| A8 | The DM hears when all have answered, and who drops out after that. |

## Differences from the design

- **A5.** On iPhone the last notice is closed before the next is shown, because Safari does not replace it by
  itself. A notice already shown cannot be taken away when the turn passes.
- **A5.** With Rytta on the screen nothing is sent. If the phone loses its goodbye (no signal, no battery), a turn may
  come up to 105 seconds late.
- **A6.** The switches start off: each line turns on only what it says.
- **A7 and A8.** The campaign's name is added only for people with several campaigns, as those drawings had none.
- Gold alone also reads "Tienes botín nuevo": naming gold would say what was given.
- A change of date waits 90 seconds, so a correction is one notice. There is no reminder when the day was set less
  than six hours before it.
- After an expired session, notices have to be turned on again.
- After refusing the phone's question the line says so and leads to Ajustes, where it says how to allow them.

## Database and sender

Four migrations, `20270227120000` to `20270227140000` and `20270228120000_notices_new_device.sql`, and the functions
`push` and `push-pre`.

- `tests/database/notices*.test.ts`, 201 tests over both schemas: every denied role, the hidden creature, the limits,
  the silence, each answer of a push service, and each operation with its observer made to fail.
- `tests/functions/push-*.test.ts`, 130 tests: the example of RFC 8291 byte for byte, the signature, 36 refused
  addresses, the texts in both languages, and that no address, name or text reaches a log.
- Security review: two rounds on the first three migrations and the sender, passed. No high finding.
  The fourth migration has its own check, passed.
- Applied to the hosted project on 23 December 2026, both schemas at once, and read back: 47367, 26815 and 6013 bytes,
  and 2152 for the fourth, md5 `311e630615b1f4810b14cc72f35d22dc`. The minute task has succeeded in all its runs.
- The function made its own pair of keys on its first run, one for production and another for the test schema.
  Nobody has seen or typed them.
- The internal schema `net` belongs to the platform, so the migration could not withdraw its default grants. It is not
  exposed by the interface. `docs/security.md` has the condition and the query to repeat after each upgrade.

## The real push services

Tried on 23 December 2026 from a computer, with a throwaway pair of keys, invented names, the built worker and
the sender's own code; Rytta's server was not in it.

- Google (Chrome) and Microsoft (Edge) accept the signature and the encrypted text. Each send took 0.12 to 0.23 s.
- The worker shows "Te toca, Sael" with the campaign's name in place of "Te toca, Bruna", and nothing while the page
  is in sight.
- **Found:** Google can answer "gone" to a new address during its first seconds. The device would have been deleted
  by the first turn. Corrected in `20270228120000`: during two minutes it is tried again.

## Checks

- `npm run check` green on 23 December 2026 on `67db035b`: 342 test files, 4062 tests, build included.
- Full browser suite on the standard configuration, 23 December 2026 on the same commit: 3447 passed, 536 skipped, 5
  failed. The five are specs of other deliveries and ran out of their 30 seconds. Repeated together, six times each
  and with ten at once, all 60 runs pass.
- Two of the five are one real thing, older than this ticket: the question about the username opens two and a half
  seconds after the page and can land over a dialog in use. To be corrected apart.

## Reviews

- Code review: three findings in this part, all fixed. A touched notice did not open its screen when the window
  there did not answer; a second tab could cancel what the first had turned on; Ajustes stayed over the new page.
- Design critique, shared with RYT-263: 15 points, 13 applied.
- UI review, shared with [RYT-263](../RYT-263/validation.md#ui-review).

## Before opening it in production

1. Done on 23 December 2026: the owner approved the sentence of the privacy policy about push services (`77cca564`). It has
   to be published with the web.
2. The trial on an iPhone and an Android phone, with the owner's account as a pilot
   (`private.push_settings.pilots`). An iPhone cannot reach the test schema.
3. `update private.push_settings set open_from = now(), pilots = '{}';` in production.

## Not verified

- iPhone, iPad, Android and Firefox: replacing a notice, the question from the touch, touching a notice with the application
  closed or half written, and signing out without signal.
- A whole notice from an operation in Rytta to a phone, with real sessions.
- The delay between the operation and the sender on the hosted project.
- A screen reader.
