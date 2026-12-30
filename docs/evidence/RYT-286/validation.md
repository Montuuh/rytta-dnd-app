# RYT-286: the check before each push takes less

## Before, measured on the owner's computer on 30 December 2026

`npm run check` with little else running: 21 seconds of quick checks, 134 of tests and 26 of build, three
minutes in total. With other work on the same computer it takes about seven.

The 116 databases of `tests/database` took 1,905 seconds of work, shared by 16 processes: 425 to start
PostgreSQL, 372 to apply migrations, 167 to copy PRE, 242 to apply the migrations after that copy, and 700 to
test. Two thirds of the time went into preparing databases, most of them the same.

## What changed

- `tests/database/kept.ts`: runs a sequence of SQL from the furthest state of it that is kept, under the hash
  of every step up to there and of PGlite's version. Kept for a week at most, up to 1.5 GB, then what has gone
  longest without use goes first.
- `tests/database/migrated.ts`: the database of a suite, in one line. 95 files used to write it in about 25
  lines each; 2,000 lines less.
- `npm run check` ended with `npm run build`, which checks the types again. It now runs `vite build`: the
  types were checked at the start, by the same command.

No test was removed or shortened. The three suites that build a database where PRE does not exist start from
the migration they are about, and read its notices as before.

## Checks

- A fingerprint of each of the 116 databases when its suite ends (functions, tables, columns, constraints,
  triggers, policies, permissions, publications, roles, and the rows of every table), with the code before and
  after, without the names that copying PRE makes at random. 111 are the same. The other five:
  - `bestiary` rolls a die until it comes up, so it writes a different number of rows each time, also with the
    code before.
  - `pre` and `staging-seed`: the same permissions in another order, and spaces inside `auth.uid()`.
  - `one-roll-per-fight-and-rest` and `sheet-concentration`: their second database now also gives members the
    use of the schemas `auth` and `storage`, as in the other suites.
  `audit-defects` makes packs until an id starts with a digit: two runs of the code before differ as well.
- Every suite on databases prepared with the clock 6.9 days back, close to the longest they are kept: 2,137
  passed. Ten of the heaviest had been built again in that run, because what was kept had reached its limit and
  the oldest went first; they passed as well on their own (22 databases, all kept, 704 tests). Since then a
  database takes a third less space and what goes first is what has gone longest without use.
- `tests/database/kept.test.ts`: a change anywhere in the sequence, an old or broken file, a sequence that
  fails, two suites on the same one, and what is left of the session. Three faults put in on purpose (the hash
  of a step alone, the session kept, no limit of age) made it fail.

## After, on the same computer with other work running

| All the unit tests         | Seconds | Processor, start and end |
| -------------------------- | ------- | ------------------------ |
| After, nothing kept        | 194     | 57%, 44%                 |
| After, with databases kept | 118     | 44%, 54%                 |
| Before                     | 190     | 88%, 46%                 |
| After, with databases kept | 113     | 46%, 38%                 |

In this order, one after another. The computer was busier when the third started, so part of that difference is
not of this change.

## Left

- The round on GitHub starts with nothing kept, so its `checks` job gains little; it is not what the round
  waits for.
- One suite, `stash`, takes a third of the time by itself: two tests of 300 operations at random.
