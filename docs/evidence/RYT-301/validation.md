# RYT-301: the first answer after a pause

1 January 2027. Decision: [ADR 090](../../decisions/090-the-first-answer-after-a-pause.md).

## Where the time goes

From production's own records of that day, by how long the server had been without requests:

| Pause             | Requests | Half of them take less than |
| ----------------- | -------- | --------------------------- |
| Less than 1 s     | 3,345    | 78 ms                       |
| 10 to 30 s        | 420      | 145 ms                      |
| 1 to 10 minutes   | 4        | 1,001 ms                    |
| More than that    | 23       | 1,294 ms                    |

Inside the database a new connection takes 430 ms until its first statement. The functions of an opening take 5 to 69 ms the first time and
0.2 to 1.6 ms the second.

## With the live application

The released web with a real session, reading only, My campaigns, on a computer. The time is that of the list of campaigns.

| Case                                                             | Answer |
| ---------------------------------------------------------------- | ------ |
| Reload at once                                                   | 228 ms |
| Reload after 40 s                                                | 718 ms |
| Six connections asked for, then the reload, after 45 s           | 274 ms |
| Six calls every 20 s for a minute, then the reload 20 s later    | 246 ms |

One run of each. An opening after a long pause took 2.7 s until the list: 1.0 to run, 0.96 to renew the session and 0.65 for the data.

## Tests

- `tests/database/first-answer.test.ts`: the server is kept awake only while somebody is in, and for a quarter of an hour after the last
  change; off without a key; only a publishable key and an address of this kind; who may call what.
- `tests/unit/boot-shape.test.ts` and `tests/e2e/network-budget.spec.ts`: six plain requests before the application asks for anything, only with
  a session, and nothing left unsaid without signal.

## Applied

The migration was applied to production and PRE on 2 January 2027, and the server is kept awake since then. The same page, reading only:

| Case                                 | Answer          |
| ------------------------------------ | --------------- |
| Reload after 40 s, two runs          | 255 and 323 ms  |
| The same before                      | 718 ms          |

Nine runs of the job and no failure. The calls answered 200, and stopped once the page was closed.

## Not tested

What the page asks for as it starts to load, against the real server: it comes with the release. A real phone.
