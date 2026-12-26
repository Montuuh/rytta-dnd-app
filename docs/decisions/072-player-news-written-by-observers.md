# ADR 072: Player news written by observers

Date: 2026-12-21. Status: accepted for `RYT-254`. Amends [ADR 013](013-character-sheet-and-creation.md),
[ADR 064](064-economy-treasury.md), [ADR 050](050-quest-journal.md), [ADR 022](022-player-trades.md) and
[ADR 069](069-joining-a-table-by-code.md) (see their addenda). Applied to the hosted project (PROD and
PRE) on 2026-12-21; in production nothing is shown until the release step below.

## Context

A Player got no notice or mark when loot or gold arrived (audit finding F-031). No record existed of
quests revealed, shops opened, chronicles revealed, a level up or a rest decided; the gold journal was
DM-only, so gold reached a Player without its reason; and only quests had a navigation dot.

The owner answered an options page on 2026-12-21 (N1–N12, in `docs/evidence/RYT-254/design.md`): a
bell with a count on every campaign screen, a tray behind it, a short notice that folds several
arrivals, a one-time loot card, dots on the bar, a mark on the hub, 30 days, and the DM not seeing
whether a Player saw it. The owner then accepted the recommended option for every point of the
technical plan (Q1–Q8).

## Decision

1. **One record per recipient.** `private.player_news` holds one row per event and recipient Player:
   campaign, recipient, the recipient's character (null for party-wide kinds), kind, module, subject
   id, actor, a payload whitelisted per kind, the writing transaction and the chronicle session open
   at the time, plus the Player's own marks (seen, loot card shown, undone). Fourteen kinds in five
   modules (inventory, shops, quests, chronicles, party). Hit points and conditions in combat never
   enter (N2). RLS is on and no client has a grant; five RPCs read and mark it: `list_my_news`,
   `news_summary`, `mark_news_seen`, `mark_news_module_seen` and `mark_news_card_shown`, all about
   `auth.uid()` with no user argument. `private.player_news_reads` keeps when a Player last entered
   each module, for the bar dots.
2. **Observers on the tables the operations already fill.** Thirteen `after` triggers watch
   `gold_movements`, `inventory_events`, `item_proposals`, `shop_orders`, `trades`, `rest_requests`,
   `starting_kits`, `quests`, `shops`, `shop_access`, `chronicle_people`, `chronicle_chapters` and
   `campaigns.party_level`. None of the money, inventory or shop operations was rewritten. All of
   them go through `private.news_put`, the only writer.
3. **An observer never fails the operation it watches.** Observers do not catch exceptions, because
   a swallowed error would hide a real fault. Instead every value they pass is bounded (names cut to
   80 characters, lists capped) and `news_put` returns without writing, instead of raising, on a
   payload it would not store. Marks skip rows a running operation holds, so opening the tray never
   makes a money transaction wait.
4. **Who gets a row.** Nothing without an actor (`auth.uid()` null: cron, the PRE refresh,
   migrations); nothing for the actor themselves; nothing for anyone but an active Player member.
   Only the campaign's DM (or admin access) reveals chronicles.
5. **Replays write nothing.** An idempotent replay of a grant, a gold movement or a trade inserts no
   new row in the watched table, so no observer fires. Starting kit events are never news; the
   inventory observer runs at the end of the transaction to see the kit stamp.
6. **Undo strikes the part undone.** Rows of one transaction fold per recipient and character: the
   higher kind wins and gold joins an item row. A row lists every item event and gold group it holds;
   an undo marks that part undone in the payload, and the row is struck through, not deleted, only
   when every part is undone (Q4). A struck row does not count again.
7. **Folding by subject while unseen.** Quests, shops, chronicles, level and rests fold into an
   unseen row of the same subject and character instead of adding rows. On screen, several arrivals
   at once fold into one notice.
8. **Names and visibility resolved at read.** Names of party-wide subjects are never stored. At read
   the module must be on for Players, the row's character must still be the viewer's, a quest or a
   shop must still be visible to them, a person must not be DM-only again and a chapter must still
   exist. A subject the DM hides again stops showing; unpublishing a quest, hiding a shop or
   withdrawing access deletes its rows.
9. **30 days.** The tray reads the last 30 days; the daily retention deletes rows after 31 days, keeps
   the newest 300 per Player and campaign, and deletes signals after a day.
10. **The DM cannot read a Player's tray or seen state (N12).** For the campaign's DM the list returns
    no rows, the summary zeros and the marks change nothing. No operation returns another person's
    rows.
11. **An administrator's change reads as the DM's.** The actor's name is the Rytta username only,
    never the sign-in profile's full name or email, and only for a member of the campaign. A super
    admin acting through admin access reads as the DM, unnamed.
12. **No access for third-party tokens.** The five RPCs refuse an OAuth token (the MCP server,
    ADR 067) with `Forbidden`, and the signal table carries the restrictive `mcp_first_party` policy.
13. **A secret-free signal.** `public.news_signals` is append-only (user, campaign, time), with no
    kind or count, readable by its own user and in the realtime publication of `public` and `pre`. One
    event may signal several Players in any order; an upsert per user would take row locks in
    arbitrary order inside money transactions. The bell polls every 20 seconds when the live channel
    is down (Q8).

### The release gate

`private.news_settings.visible_from` is one row with no policy and no grant to any client or to the
service role. Every read (list, counts, dots, loot card, export) ignores rows created before it, also
after it opens. Observers write from the start.

- Production applies closed (`infinity`) and opens only with an owner-run statement when the web that
  tells the DM the Player reads the gold reason is published:
  `update private.news_settings set visible_from = now();`. No RPC can open it.
- The test schema opens at apply, and the PRE refresh opens it again from the refresh on; the refresh
  never copies production's gate.

Why: production and the test schema share one Supabase project, so the migration is applied to both
before the web is published. Without the gate, gold reasons DMs typed under a form that did not say
the Player would read them would be shown, and the tray would fill with events from before the
release. Nothing written before the web is published is ever shown or counted.

### Account data

`delete_my_account` deletes the caller's news, module visits and signals and clears the caller as the
actor of other people's news. `export_my_data` gains a `news` section with the caller's own rows since
the gate opened, without actor ids.

## Alternatives rejected

- **Editing each writer** (`award_gold`, `distribute_loot`, orders, trades and the rest) to write news.
  About fifteen money and inventory operations carry idempotency, undo and earlier patches; recreating
  each from its latest body was the largest regression risk of the ticket. Observers also cover
  writers added later (the MCP tools, the landing's settling in place) without anyone remembering to
  call a helper, and they can be dropped in one file without losing data.
- **Backfilling the past.** Old gold reasons were typed when only the DM read them, and quests, shops,
  chronicles and rests have no past record, so a backfill would be lopsided. The tray starts empty with
  a line that says so (Q1).
- **A DM tray.** It would double the DM's places to look; what Players ask of the DM waits in "Te
  esperan" on the command centre (Q5, ADR 073).

## Consequences

- A Player reads the amount, the reason and the balance of gold moved on their own purse from the
  release on; the DM's gold forms say so under the reason field.
- A new writer of a watched table produces news without changes here; a new kind of event needs a
  kind, a payload rule and an observer.
- Dropping the observers file stops all writing; the tables and RPCs stay.
- Join acceptance, combat and a Player's own actions are not news.

## What remains to verify

- PGlite covers the writing, folding, striking, visibility, gate, deletion, export and the denial
  matrix; it shows neither real concurrency of the observers nor hosted realtime delivery.
- Real sessions on the test schema with two accounts, a second device, a screen reader and iOS
  Safari. See `docs/evidence/RYT-254/validation.md`.

## Addendum: a told episode (RYT-258, 2026-12-22)

The chronicle observer is unchanged: it writes news when the DM creates a chapter. A summary written
into a chapter that exists, or by a Player, raises none, so a session close is news only when it
creates the chapter ([ADR 075](075-chronicles-opens-on-a-cover-and-grows-with-the-table.md)). With
Crónicas off for Players that row is not shown, as before.
