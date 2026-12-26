# RYT-254 validation

Decisions: [design.md](design.md) and [ADR 072](../../decisions/072-player-news-written-by-observers.md).

## Release step (must be done when the web is published)

Done on 26 December 2026 at 04:10 UTC, see the [release of 26 December 2026](../releases/2026-12-26.md).

Production applies with Player news closed: Players see no news until the owner runs, in production,
once the web that tells the DM the Player reads the gold reason is published:

```sql
update private.news_settings set visible_from = now();
```

Nothing written before that moment is ever shown or counted. No operation of the application can run
it. The test schema is already open (since 17:27 UTC on 21 December 2026).

## What was built

- `20270216120000_player_news.sql`: `private.player_news`, `private.player_news_reads`,
  `private.news_settings` (the release gate), `public.news_signals` in the realtime publication with
  `mcp_first_party`; the writer `private.news_put`, visibility at read, and five RPCs
  (`list_my_news`, `news_summary`, `mark_news_seen`, `mark_news_module_seen`, `mark_news_card_shown`).
- `20270217120000_player_news_observers.sql`: thirteen observer triggers on the tables the existing
  operations fill; none of the operations was rewritten.
- `20270218120000_player_news_account_data.sql`: `delete_my_account`, `export_my_data` (a `news`
  section) and `prune_stale_rows` patched in place, for `public` and `pre`.
- `src/features/news`: the bell, the tray, the notice, the loot card, the bar dots and the hub mark.
  The DM's gold forms (give, charge, loot gold and the sheet's gold field) say who will read the reason.

## Checks

- `npm run check` green on 21 December 2026: 274 test files, 2663 tests, build included.
- Database tests: 1149 in 89 files in total; Player news 54 in three files
  (`tests/database/player-news.test.ts`, `player-news-observers.test.ts`,
  `player-news-account.test.ts`): denial for anon, an OAuth token, outsider, another Player, a DM of
  another campaign, the campaign's own DM and admin access; replays; undo of a part and of large and
  folded deliveries; visibility at read; the gate closed and open; deletion, export and the PRE mirror.
- e2e on private configurations at 390 and 820: `news.spec.ts` 28 passed. Identity, campaign-ready,
  table-join, quick-switcher and rest: 299 passed at 390 and 820 and 84 at 1280, with one sign-in test
  failing only because it expects the standard port. Network budget: 8 passed.
- Full e2e suite on the standard configuration, 21 December 2026. First run on commit `c7064dee`: 2705 passed, 429
  skipped, 33 failed; repeated alone, 30 passed, two were the RYT-161 offline check of quests (its locator had matched
  two buttons since RYT-243; the test now finds the quest by its entry) and one was a real, intermittent defect of
  RYT-254: losing the connection right after the campaign list opened took the whole application to its error page,
  because the lazily loaded news part failed to load. Fixed in `4ba84f49`: news is optional, and the list and the
  campaign open without it; the check that found it passed 40 of 40. Second run on `4ba84f49`: 2718 passed, 429
  skipped, 20 failed; repeated alone, 19 passed and one fails as it did before this work
  (`chronicles-factions.spec.ts` "RYT-239 folding the party" at 820).

## Security review

- First verdict changes required: an administrator's name reached Players; an undo could not strike
  large or folded deliveries; a signal was written on every module visit. Fixed: an administrator's
  change reads as the DM's, unnamed; a row lists every part it holds and an undo strikes only that
  part; a visit signals only when a dot actually clears.
- Second verdict changes required: one unstable test. Fixed, then PASS.
- The release gate was reviewed separately: PASS, with two low leaks of existence closed afterwards.

## Hosted (21 December 2026)

Project of production and the test schema.

- The four migrations of RYT-254 and RYT-255 applied in order, each after a dry run that rolled itself
  back. The statement stored in `supabase_migrations.schema_migrations` has the same md5 and length as
  the file:

  | File                                          | md5                                | Length |
  | --------------------------------------------- | ---------------------------------- | ------ |
  | `20270216120000_player_news.sql`              | `ddc446036b84f62880131b78f52f1a38` | 51080  |
  | `20270217120000_player_news_observers.sql`    | `50cd95ce85e8b14cfdabe0eead8948de` | 27163  |
  | `20270218120000_player_news_account_data.sql` | `445c339924c30006a4611fa623f49447` | 5872   |
  | `20270219120000_dm_command_centre.sql`        | `32fb970fb45fb24b0f9a1c8e75aa1d89` | 16445  |

- Production gate `infinity` (closed); test schema gate open since 17:27 UTC.
- 13 observers per schema; `news_signals` in the realtime publication.
- Anonymous cannot execute the seven new operations (the five of news, `get_dm_home` and
  `open_chronicle_session`). `news_settings` has no privileges for any client or for the service role.
- Anonymous and outsider probes refused.
- A check in the test schema inside a transaction that was rolled back: the DM gave 5 gp with a reason
  and the Player's tray returned one row with the amount, the reason, the balance and the DM as actor;
  nothing remained after the rollback.
- Production holds 0 news rows.
- Advisors: only the by-design notes (row security without policies on private tables; signed-in
  users may execute the new operations).

## Design critique

Fixed from it: the tray's rows as round neutral stamps, with their full text at 150% text; the loot
card names who gives it; the bell no longer shifts the header.

Left on purpose: "Guardar en la mochila" kept as approved by the owner; the actor's face on rows and the
item's stats on the loot card left out.

## UI review

Four rounds on 21 December 2026, each rendered by the reviewer in a browser at 390 and 820, both themes, both languages, at 150% text, with keyboard and touch, slow answers and warm caches.

- Round 1, changes required: the loot card covered the whole page; focus was lost after closing the card and on "Ver más"; a notice at large text cut its title and pushed "Ver" out of reach; an arrival with the tray open showed as read while the bell counted it; rows of the second page never showed as new.
- Round 2, changes required: on phones the bell did not answer while a notice showed; "Ver" on the loot card was cut at 150% text; a reload with the tray open marked nothing as seen.
- Round 3, PASS on source digest `428fd069e40e49069f7dc99bb4db39fb98e489f177d3e9e61fb2c80c814a4091`. Left open, not blocking: at 820 the notice covers half of the tab bar for eight seconds.

- Round 4, after the fix of the lost connection, PASS on source digest `58da186819655aa7b2c8121b6cbf9c478e2ce2fbe412e746b820c7b726518236`: with the news part refused, the list and the campaign open without an error page or a gap. Left open, not blocking: in that case the bell stays away until a reload (RYT-256).

After round 1 what the bell counts, which rows are new and where focus goes come from one pure function with a test per case.

## Not verified

- Real sessions on the test schema with two accounts (a DM and a Player).
- A second device.
- A real screen reader.
- iOS Safari.
- Hosted realtime delivery of the news signal.
- Real concurrency of the observers.
