# RYT-302: reading what the packs hold costs the server less

2 January 2027. Migration `20270312130000_lighter_content_reads.sql`.

## Where the time went

The content library was the reading of the application that took most of production's database: 1,010 calls since November, 513 ms each on
average and 7.2 s the worst. Three causes, seen in production by reading only:

| Cause                                                                                         | State                          |
| --------------------------------------------------------------------------------------------- | ------------------------------ |
| The released web asks for it on every opening                                                 | On `next` no opening does (RYT-288) |
| The first call of a connection: pictures 252 ms and then 15, rules 326 and then 122           | The server kept awake (RYT-301) |
| The work itself: what is not published compared entry by entry, the rules unpacked many times | This delivery                  |

The time of one same reading changes with the server: the comparison took 728 ms in one run and 71 to 97 minutes later, with nothing changed.
So the work is what can be lowered, and the times below were taken one after the other in the same minute.

## The work, before and after

Campaign with the most packs (15 parts, 2,243 entries, 367 kB), in production, reading only, five or six runs:

| Reading                                    | Before         | After       |
| ------------------------------------------ | -------------- | ----------- |
| Index of the rules, asked on each opening  | 112 to 125 ms  | 66 to 68 ms |
| Texts of the rules, all the packs          | 131 to 133 ms  | 80 to 88 ms |

"After" is the same statement as the migration's, run by hand, and its answers were equal to those of the function.
What is not published is had from an index that is empty when all is published, instead of 3,380 comparisons.

The list of pictures was tried in the same way and left as it is: 15 ms before, 13 after.

## Tests

`tests/database/lighter-content.test.ts`: what counts as not published is what `private.content_entry_state` says, for the nine states of an
entry; it is had from the index in both environments; the rules are equal to those of the previous function for each pack, category, version
and part; over 8 MB they are refused; who may call what.

## Not tested

The times after applying it.
