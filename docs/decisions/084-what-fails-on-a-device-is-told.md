# ADR 084: What fails on a person's device is told to whoever runs Rytta

Date: 2026-12-28. Status: accepted for `RYT-276`.

## Context

A screen that broke on a Player's phone left no trace: the error boundary had an empty place for it since the
foundation, and the server only sees what reaches it. Most failures do not even break a screen. Data that the
application does not understand, or a statement that takes too long, ends in "No se ha podido…", which reads like a
connection problem. The owner learned of a failure only when somebody told them.

On 28 December 2026 the owner chose (F1 to F7, in `docs/evidence/RYT-276/design.md`): it is sent by itself and whoever
has it may add what they were doing; it covers what breaks and what Rytta does not manage to do; anybody may tell a
problem from the profile menu; the owner sees the username and the campaign; one line for each failure; a number on
their profile and a mail; and the text of the privacy policy.

## Decision

1. **It stays in Rytta's own database.** No outside service: it would receive the technical data of every Player, and
   the free plans of those services ask for a script of theirs in the page.
2. **A failure is what the program did not expect.** Four places tell it, and no screen has to:
   - the error boundary, for a screen that breaks;
   - `window`, for an error that escapes from a handler of the application's own files;
   - the data cache, for data that does not match its schema, or code that breaks while reading it;
   - the client's own `fetch` (`tellingFetch`), for an answer of the server.
3. **The database's codes tell a refusal from a failure.** Its functions refuse with `P0001`, `P0002`, `22023`, `42501`
   and `40001`; none of them is told. Any other is: a time out, a constraint, a function that is not there. The lack of
   a connection is not a failure, and neither is a tab older than the last version whose files have gone.
4. **What is known leaves the device, never what is left after cleaning.** An engine prints in its messages what it was
   working on, with quotes or without: taking phrases out let some through, as the security review showed. So the known
   messages are recognised and said again with our words and the names of the code; of any other, only its kind and the
   file that threw it. One lowercase word may still pass: a key read from data looks
   like a property of the code. Accepted. A stack loses its first line and every frame that is not in a file of the program. An address
   becomes the words the router knows and `:id`. The browser's line becomes two words of a closed list. The server takes
   out addresses and ids again, and refuses a report whose parts are not of their shape.
5. **One cause on every build and engine.** Each browser words the same mistake its own way, and each build renames the
   variables; the cause keeps the kind of error and the property. The server joins reports by kind, screen, operation,
   code and cause.
6. **Resolved is a claim about a build.** A failure opens again when it happens on a build newer than those it was seen
   on: a tab from before the repair does not open it. One of the server opens again whenever it happens after.
7. **It waits on the device** until the server takes it, for a week, under a key that signing out forgets. The id is made
   there, so the same report counts once. A report of an account leaves only while that account is signed in, and the
   server takes it from no other.
8. **Anybody may report, with limits of rate and of room**: 40 a day for an account and its newest 300; 60 an hour for
   everybody signed out together and the newest 1000; 500 for each failure; 90 days. The function answers whether it took
   the report and nothing else.
9. **The mail names nobody.** The function `failure-mail` gets the kind, the screen, the device and the hour, and writes
   from closed lists. Five a day at most, of which one for failures that nobody signed in has had and two for those of one
   account alone, so that junk does not hide the rest. Its key is the one secret set by hand (`BREVO_API_KEY`); without it the failures
   are in the application all the same. The database wakes it with the token of the notices (ADR 079), which only wakes.

## Alternatives rejected

- **Sentry, GlitchTip** (the launch audit named them): see 1. They would also give source maps and alerts; the first is
  a small script away and the second is the mail.
- **Asking before sending**: the owner's choice. In the middle of a game nobody would.
- **The server's log alone**: it had nothing wrong in the 24 hours before this, which is the problem.
- **Failures without names**: the owner's choice. They need to ask.
- **Reporting from each screen**: some fifty notices of failure exist, and the next one would forget it.

## Consequences

- The privacy policy says what is kept, why and for how long; its date moved to 28 December 2026.
- What breaks before the application starts (its first file, the language) is not told.
- When the whole server is down nothing can be told until it is back.
- A new function of the database that refuses with another code would be told as a failure: use one of the five.
- A new route needs its words in `src/shared/lib/failures/place.ts`; a test says so.
- A minified stack says little by itself: `scripts/failures/trace.mjs` reads it with the build's source maps.
