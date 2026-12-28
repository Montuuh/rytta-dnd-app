# RYT-276: validation

28 December 2026. Branch from `next` at `a491132a`, brought up to date before delivery.

## What was there

- `ErrorBoundary.componentDidCatch` was an empty place since the foundation, and nothing listened to `window`.
- The hosted log of the 24 hours before had one operation refused, five times: `ensure_campaign_join_code`, `Forbidden`, to an
  account that is not a DM, which is right. No failure of Rytta: what fails on a phone does not reach the server.

## Checks

| Check | Result |
|---|---|
| `tests/database/failure-reports.test.ts` | 72 passed, public and PRE: who writes and reads, limits of rate and room, one opened again, the mail and its shares, deletion, export and retention, a PRE refresh |
| `tests/functions/failure-mail.test.ts` | 8 passed: the words of the mail, and the function with a false database and a false mail service |
| `src/shared/lib/failures/*.test.ts` | 30 passed: one cause for six wordings of the same mistake, nothing of what somebody wrote leaves, the queue, the frames |
| `tests/e2e/failures.spec.ts` | 390 and 820 px, both schemes and languages, axe, touch targets, focus, keyboard |
| The whole unit and database suite | 5,702 tests on the joined source: 10 failed in three files (below), which pass since |
| Security review | Two rounds. First: not yet, 13 findings. Second: safe to apply; its five small ones are in too |
| A trace read with the maps of a build | The failure caused in the browser test leads to `src/features/admin/ui/use-date.ts:7` |

## What the security review changed

- Nothing capped the total, only the rate: a stranger could fill the disk of the free plan in days. Now the newest rows
  of each kind stay.
- Quotes were taken out of an error's message, and engines also print without quotes: `'attrs' in note` prints the note. Now
  only messages that are known leave, in words of our own.
- A build dated in the year 5000 kept a failure resolved for ever, invented failures took the five mails of the day, and
  reports dated last week escaped the hourly limit.

## Hosted, 28 December 2026

- Both migrations rehearsed in the hosted project inside a transaction that undoes itself, with real roles in production
  and PRE: signed out and an account report, neither reads, a report of another account is not taken, the super admin
  reads the two as one failure, and the retention runs. Then applied and recorded; the stored text is the reviewed one (MD5).
- 0 table privileges for `anon`, `authenticated` and `service_role`; RLS on the six tables; the six patched functions hold
  their addition; the job `rytta-failure-mail` runs each quarter of an hour. The advisors say nothing of a new kind.
- `failure-mail` and `failure-mail-pre` deployed: 401 without the token, 503 `unconfigured` while there was no key. With the
  owner's key, a failure caused in PRE through its API sent one mail to the super admin: the database woke the function,
  the mail service took it and the owner received it. PRE's mail is off again and the probe was deleted.
- Through the real API of PRE, signed out: a report is taken (200), reading is refused (401), `pre_private` is not exposed
  (406). The probe was deleted.

## Initial failures

- The browser test broke a screen with an arrow function in the place of a constructor, so the cause was another. The
  test was wrong.
- One report arrived twice after a reload that cut its first answer. It is the same report and counts once; the test
  expected one request.
- The open trace made the page wider than a phone. Fixed.
- The first interface review asked for changes: the mail's link opened the list and not the failure, a problem sent while its
  sheet closed was not said and invited a second one, and a refused report took away what was being written. All
  three have a test now. While repairing the second, two brothers in the frame had the same React key and the sheet
  could not be closed; the tests found it.
- Three tests of the profile menu and the panel expected the menu without its new entry and Campaigns as the first tab.
- The whole suite, run after joining the loot cart: `pre.test.ts` counts the tables and lists those that PRE receives
  empty (three more, on purpose), `chronicles-cover.test.ts` compares the limits (four more), and
  `identity-scope.test.ts` expected silence on the first account. The provider used to say "nobody" first and the account
  later; now it says nothing until the session is known, and the account is a change as before.

## Not checked

- Real Safari and Firefox: their messages are tested as text, not on the engine.
- Administración with the real session of a super admin: the page is checked with false data, and the hosted reading with
  the role of a super admin in the database. The owner sees the first real one after a release.
- A real phone, its keyboard and a real screen reader.
