# ADR 079: Notices on the phone leave from the database, and no operation waits for them

Date: 2026-12-22. Status: accepted for `RYT-264`; the migrations are not applied to the hosted project yet.

## Context

The owner chose on 2026-12-22 (A1–A8, in `docs/evidence/RYT-264/design.md`) that Rytta tells a phone four
things: your turn, something you were given, the next session and, for a DM, somebody who asks to join. A
notice reaches a locked screen that anybody at the table can read, minutes or seconds after something that
a DM may still want hidden, and through a service of Google, Apple, Mozilla or Microsoft.

## Decision

1. **The database decides, a function only sends.** Triggers write a row per device in
   `private.push_outbox` in the transaction of the operation. The Edge Function `push` (`push-pre` in PRE)
   leases rows, composes the text, encrypts and sends. It decides nothing about who may know.
2. **An observer cannot fail its operation.** This is the opposite of the news (ADR 072), where a fault must
   be seen. Here each observer works in a block of its own: an error undoes the notice, leaves a warning with
   the trigger and the SQLSTATE, and the operation goes on. It skips a device that another call holds. Two
   exceptions to "never": a lock can delay the operation by up to 250 ms, and a statement timeout is not
   caught, so one that expires inside an observer ends the operation as it would anywhere else in it.
3. **Who may know is checked twice**: when the row is written and when it leaves (`private.push_check`,
   `private.push_facts`), against what is true then. A turn that passed, a gift undone, a member removed, a
   date moved, a DM made Player: not sent. The turn of a creature or of anybody hidden writes no row, wakes
   nobody and changes no answer.
4. **The queue keeps ids and dates.** No text, name, place or amount. The words are made when it leaves.
5. **Wake after the commit, and look each minute.** `pg_net` sends one request per transaction once it is
   committed; the cron job `rytta-push-tick` wakes the function again while something may leave, sweeps
   what is no longer true and writes the reminders. Either one alone loses notices or arrives late.
6. **The wake token only wakes.** `pg_net` keeps headers in its own table, so the token must be worth
   nothing by itself: reading and marking need the platform's service key as well.
7. **The function makes its own signing pair** on its first run. It lives in Vault, so a dump does not hold
   it in clear, and nobody types, copies or sees it. Its name is written `private.push_vapid`, which the PRE
   remap changes: PRE and production have a pair, a token, a queue and a function each, and cannot cross.
8. **A device belongs to a sign-in.** Each row names the session that registered it. A session that is gone
   ends the notices in the database, whatever the browser did.
9. **Four push services and no other.** The address pattern is a CHECK of the table and is checked again
   before each request, so nobody can make the server call an address of their choice.
10. **Production applies closed.** `private.push_settings.open_from` is infinite: nobody registers, nothing
    is queued and nothing is sent, except for the accounts in `pilots`, for the trial on real phones.

11. **PRE is open to every account.** Anybody signed in may register a device there, unlike production before
    its release. Accepted: Auth is shared between both, so a list of accounts would protect nothing that
    membership does not, PRE holds no device, queue or date of production, and its notices tell only of PRE
    campaigns to their members.
12. **Two limits an hour**: 60 for a device and 40 for a device and campaign, so one table cannot use up what
    another needs. What is being sent counts, and an event over the limit does not wake the function.
13. **A notice of a date or of its answers is worth three days**, or until the start if that comes first: a
    phone that was off for weeks does not ring for a date set long ago.
14. **A device added less than two minutes ago is never taken for one that is gone.** Google's service can answer
    410 to a new address for some seconds, seen on the real service on 23 December 2026. The notice is tried
    again instead (`20270228120000_notices_new_device.sql`).

## Alternatives rejected

- **Sending from the application of whoever acts.** Their phone would decide who gets a notice, and need
  addresses it must never see.
- **Only `pg_net`** (it does not retry, and its tables are lost in a restart) or **only cron** ("te toca" half
  a minute late, when the turn is often over).
- **A library for Web Push**: third-party code beside the signing key, for about 120 lines over WebCrypto.
- **The pair in a plain table, or encrypted with a key derived from the service key.** The first is in every
  dump; the second loses every subscription the day the service key changes.
- **A row per person instead of per device.** Silence, presence and switches belong to the device in hand.

## Consequences

- An observer that breaks is silent for the table. Its warning in the database log is the only sign: look
  for `notice observer`.
- A date waits 90 seconds, the answers one minute and a drop-out two, so that a correction is one notice.
- If a goodbye is lost, "te toca" may take up to 105 seconds: 45 of presence and one tick.
- A database that is asleep sends no reminders. They are caught up during three hours.
- One person who withdraws and asks again can ring a DM twice in two days, not once, when their first
  request was told by the notice of another's.
- `functions_url` names the production project. Another project (staging) must set its own, or its wakes
  reach production's function and are refused there.
- What PRE's copy cannot keep: constraint names. SQL here names the columns of a conflict, never its
  constraint.
