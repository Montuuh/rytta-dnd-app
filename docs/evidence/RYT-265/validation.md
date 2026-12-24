# RYT-265 validation

The ten decisions of the [design record](./design.md). Decisions kept as
[ADR 080](../../decisions/080-the-stash-is-a-place-of-its-own.md). Commits `30d8721c` (database and screens) and
`2042a9ea` (corrections of the code review and the design critique).

## What was built

| Decision | What happens now |
| --- | --- |
| G1 | Alijo is a view of Inventario, for the Players and the DM. The sheet of something of yours offers "Dejar en el alijo". |
| G2 | "Alijo" in Spanish, "Stash" in English. |
| G3 | The things lie on a table, large and with their quantity, with the purse at the top. |
| G4 | Anybody takes something at once. The tile says who took it, and "Devolver" undoes it. |
| G5 | Nothing: no list of who wants what. |
| G6 | "Meter", "Sacar" and "Repartir": equal parts among those chosen, and what does not divide stays. |
| G7 | "Al alijo" is the first destination of the loot and comes marked, gold included. |
| G8 | The DM gives to a character who is absent, and its Player finds it on returning. |
| G9 | Selling in a shop asks whether the gold is for the seller or for the stash. |
| G10 | Movimientos, with "Devolver" on one's own. |

## Differences from the design

- **G7.** "Dar oro" and the payment of a promise stay for people. The owner decided it on 23 December.
- **G9.** The sale comes marked for the seller, with the stash one touch away. The owner decided it on 23 December.
- **G1.** A note of the thing goes with it and the group reads it; Rytta says so before leaving it. The owner decided it on
  23 December.
- From 25 things on there is a search field, and "Dejar algo" stands beside it. The mockup showed a small stash.
- The Treasury shows what the stash is worth in things and in gold.

## Database

Five migrations: `20270302120000_stash.sql`, `20270302125000_stash_rpcs.sql`, `20270302130000_stash_loot_and_sales.sql`,
`20270302140000_stash_news_and_economy.sql` and `20270302150000_stash_account_data.sql`.

- `tests/database/stash*.test.ts`, 59 tests: anonymous, outsider, Player, a member who left, a DM of another campaign, two
  people taking the last one, a request repeated, sharing with a remainder, selling, export and deletion.
- Security review: passed on the third round. One medium finding fixed before applying: a character in reserve or
  archived could sell for the stash.
- Applied to the hosted project on 23 December 2026, both schemas at once, and read back: 32035, 31522, 32429, 22728 and
  5691 bytes, md5 `525131f3…`, `84910be5…`, `c415537a…`, `b299a1d3…` and `d2522e04…`. Loot to the stash, taking two of three and giving back
  were run in the test schema with simulated users and rolled back.
- With 300 things the answer weighs 348 KB, over the 150 KB of the plan. No campaign is near that today; it was left.

## Reviews

- Code review: 14 findings, 2 of them high, all fixed. "Reintentar" could repeat the movement of another thing, and an
  unanswered request retried without a connection could be delivered twice. The same correction went to the shop, the
  cart and the DM's answers to orders.
- Design critique: 18 points, all applied.
