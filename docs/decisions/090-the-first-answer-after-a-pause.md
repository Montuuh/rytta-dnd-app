# ADR 090: The first answer after a pause is as quick as the others

Date: 2027-01-01. Status: accepted for `RYT-301`.

## Context

The API server keeps its connections with the database for 30 seconds without use. Each new one costs its start and the first
reading of every function it calls, and an opening asks for some twelve things at once. Measured with the live application on 1 January 2027,
for the list of campaigns:

| When                                             | Answer |
| ------------------------------------------------ | ------ |
| With the server awake                            | 228 ms |
| After 40 seconds without use                     | 718 ms |
| The same, with six connections opened beforehand | 274 ms |

At the table a phone sleeps between two turns, so that is nearly every time somebody looks at it. ADR 088 makes it more frequent: nobody asks
every 20 seconds any more.

## Decision

1. **The page asks for six connections as it starts to load**, in the boot script, when the device has a session. They are plain requests to
   `awake()`, which answers true and reads nothing. The application needs half a second or more to run, and by then they are open. There is
   also a `preconnect` to the server, for everybody.
2. **The server is kept awake while somebody is in.** Every 25 seconds a job of the database calls `awake()` six times, if there is any live
   subscription or something changed in a campaign in the last 15 minutes. With nobody in, it does nothing.

## Consequences

- During a game, waking a phone costs what it costs with the server awake.
- The first opening of the night still renews the session, which takes close to a second: that server has connections of its own, and nothing
  that is free of side effects reaches them.
- A tab left open for days keeps the server awake: some 20,000 tiny requests a day. They show in the project's logs as `rpc/awake`, so whoever
  counts requests there has to leave them out.
- Each run of the job leaves a row in the scheduler's log, also with nobody in. The nightly cleanup keeps two days of them.
- The key is set by hand in each project, in `private.awake_settings`. Without it the job does nothing.

## Rejected

- **Keeping it awake always.** It is of use for a few hours a week.
- **Each phone calling every 25 seconds.** It spends what ADR 088 saved, and the phone that sleeps is the one that needs it.
- **A call to a table that refuses it**, which also opens the connection: each one would be an error in the logs.
- **Sessions that last longer**, to renew them less often. It is a decision about security, and the owner's.
