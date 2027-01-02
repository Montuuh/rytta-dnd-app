# RYT-285: a release takes less

## Before, measured on real rounds

- GitHub, round 52415514678 (28 December 2026): 47 minutes. 4,413 browser tests, 329 minutes of them, on
  four machines with two workers each: 42.8, 36.3, 42.6 and 45.6 minutes. On 17 December it was 25
  minutes and 2,355 tests. `checks`: 8.5 minutes.
- The same suite on the owner's computer before a release: 25 to 57 minutes.
- After the merge, the same round again on main: 8 times since 14 December, 270 minutes, all passed.
- Since 14 December, 10 of the 28 rounds that ended on a pull request failed, and each is known at the end.

## What changed

- `.github/workflows/ci.yml`: twelve shards, a `safari` job, and a `tested` job that runs only on main.
- `scripts/quality-result.mjs`: says whether GitHub passed the exact code of a commit.

## Checks

- Twelve shards, listed and added up with the time each test took in round 52415514678: 14.1 to 18.1
  minutes, so no shard waits long for another.
- `quality-result.mjs` on the last merges to main (59, 58, 55) and on two tips of `next`: each names the
  round that passed. On a failed round (88ee763f) and on a commit that was never pushed: "test it".

## After, measured on a real round

Round 52734928576 (30 December 2026), started by hand on the branch of this ticket, all 14 machines at
once: 21.5 minutes from start to end, against 47 to 51 in the last three rounds.

- Browser tests: 11.2 to 21.4 minutes a machine, 4,456 passed, none failed or repeated. The round of 28
  December ran 4,452, so nothing was left out.
- `safari`: 3.2 minutes, 21 passed and 1 skipped. It is the first time they run outside the owner's computer.
- `checks`: failed in 6 minutes because of one unit test, unrelated to this work: the search has to rank
  2,000 documents in under 8 ms and that machine took 9.3. On GitHub the limit is now 16 ms; the check
  that runs before each push keeps 8.

## On main

The release of 31 December 2026 was the first time of the `tested` job there: it found the round of the pull request on the
same files, and the browser tests and Safari's were skipped. The merge took 75 seconds to be live.
