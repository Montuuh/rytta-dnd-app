# ADR 070: a new campaign is ready to play

Date: 2026-12-21. Status: accepted for `RYT-246`. Amends [ADR 012](012-dm-command-center-and-module-visibility.md)
(Players' modules at creation) and [ADR 060](060-campaign-content-by-pack.md) (nothing reaches the
storeroom in bulk by default). The data layer is built and applied to the hosted project (PROD and
PRE) on 2026-12-20; the screens are being finished and no journey has been checked with a real DM
session.

## Context

A campaign created today starts empty. Players see only the party (the column default of
`player_modules`), the storeroom has no items until the DM brings them in, and nothing tells the
DM what to do next. The December 2026 audit of every flow found that a DM needs several visits to
Settings and the storeroom before a first session can start.

The owner answered an options page with phone mockups on 2026-12-20 (C1–C8) and accepted the
recommended option for every point of the technical plan (K1–K7). Decision C5 differs from the
recommended option: the basic item set is offered in both places, a switch when creating and a
notice in the storeroom.

## Decision

1. **Players' modules are chosen at creation, as presets.** Creating a campaign on a phone is two
   short steps: name, optional description and a cover; then "Tu mesa", with what Players will
   see, the content line and the storeroom line (C1). Three presets (C2):
   - **Full table**: the eight modules the app ships to Players: party, combat, tabletop,
     inventory, shops, quests, chronicles and glossary.
   - **Essential**: party, inventory and combat (C3).
   - **Custom**: the DM picks among the eight switches.

   The client turns the preset into a list and `create_campaign_with_content` stores it,
   deduplicated and sorted (at most 12 entries; the existing check on module keys still applies).
   Settings › Active modules shows the same three presets as a segmented control above the
   switches, grouped by moment: at the table (party, combat, tabletop), between sessions
   (inventory, shops, quests, chronicles) and reference (glossary) (C4).

2. **The column default stays `party` only.** It is the least-privilege floor for any path that
   does not choose modules: the older three-argument call, `create_campaign`.
   Changing it would silently widen what Players see in every such path. Existing campaigns are
   untouched (K1).
3. **The basic item set enters inside the creation transaction.** The create screen has a switch,
   on by default, "start with the basic equipment" with the number of items (200 with the default
   packs). It brings in the common items of the chosen packs, without treasure or quest items, as
   the storeroom's "basic" preset does today; a test keeps the server's set equal to the client's.
   It is capped at 500, skips an entry whose draft does not validate and skips a reference that
   the storeroom's key rule refuses (see the open finding below). Pictures are not copied: the
   items show through their pack's picture (K3).
4. **An Undo archives them.** The first time the DM opens the storeroom, one line on top says the
   basic items came in and offers "Undo", until it is closed (C5). Undo archives exactly the
   recorded items through the same function as the storeroom's bulk archive, with its campaign
   lock and its refusal when an order is open.
5. **Creation is idempotent by request id.** The same account repeating the id gets the same
   campaign back; another account gets `Request mismatch`. A creation that fails creates nothing.
6. **A start record makes the campaign "new".** A call that uses any of the new arguments writes a
   row in `campaign_starts`: the ids of the starter items, the state of the storeroom notice
   (open, closed or undone) and whether the preparation card is hidden. The app reads it through
   `get_campaign_start` and writes it through `update_campaign_start`; only the campaign's DMs
   reach either, and the table has no client grant. Campaigns created before have no row, so they
   never show the card or the notice (K1).
7. **"Prepara tu mesa" replaces "Pendiente" while the campaign is new.** After creating, the DM
   lands on the command centre with a list card of five lines: what Players see, the storeroom,
   invite Players, the first encounter and the first session. Lines tick themselves and link to
   where each thing is done; the next one is the only filled action. Opening the first session
   counts at the first live note or the first encounter started (K2). With the five lines done the
   card leaves and "Pendiente" returns (K4). "Ocultar" hides it for good, stored per campaign and
   valid for every DM (K5). These screens are pending.
8. **The cover is stored on the campaign.** `campaigns.cover` is null or one of the eight painted
   covers (city, coast, desert, forest, frost, mountains, swamp, underdark). The hub reads it
   through `list_my_campaigns_with_modules`; rows without one keep deriving their cover from the id.
   Changing the cover after creation is a separate ticket (K7).
9. **After creating, the DM lands inside the campaign** on the command centre (C7). The content
   line keeps "SRD and Rytta basics · Change" and opens the existing pack choice (ADR 060).

## What "full table" opens to Players

Turning on the glossary lets Players read and write any homebrew entry of the campaign, and
turning on chronicles lets the whole table write the book, the map and the cast (ADR 025,
ADR 065). That is what those modules already allow when a DM switches them on. The owner accepted
it for the full table (K6). The DM can switch either module off at any time.

## Alternatives rejected

- **Changing the column default to the full table.** It would widen what Players see for every
  path that does not go through the new call, including calls from clients cached before this release.
- **A second client call after creation** to set modules and bring in the items. A failure
  between the two calls would leave a half-prepared campaign, and a retry would need its own
  idempotency. One transaction avoids both.
- **Copying the pictures of the 200 basic items.** It would duplicate files for no change in what
  a Player sees; the pack's picture already shows (K3).
- **The basic set only as a notice, or only as a switch.** The recommended option was a notice
  alone. The owner asked for both ways to learn about it (C5): the switch before creating and the
  notice afterwards.

## Consequences

- A campaign is playable after one create call: modules, content, items and the preparation
  list. A DM who wants an empty storeroom turns the switch off or taps Undo.
- `take_pack_item` now shares its draft helper with the basic set. An entry whose price does not
  validate reads `Item unavailable` there; it read `Invalid request` before. Every other answer is
  unchanged.
- Open finding: `item_definitions_basic_key_check` requires a key that starts with a letter, so a
  pack item whose reference starts with a digit cannot enter the storeroom by any route today.
  The basic set skips those items. It needs its own ticket.
- Account deletion: the start record goes with its campaign, and creation requests go with their
  account in production and in PRE.

## What remains to verify

- PGlite covers creation with modules, cover, basic set and replay; bad input creating nothing;
  equality of the server's set with the storeroom preset; and denial for anon, outsider, Player,
  cross-campaign DM, removed DM and inactive member, in both schemas. After the apply, anon and a
  signed-in outsider were refused on `get_campaign_start`.
- Not checked on the hosted project: any journey as a real DM, parallel calls and the creation
  of a campaign with the 200 items under real load.
- The screens, their end-to-end tests, captures, design critique and UI review are pending.

## Addendum: the preparation list for older campaigns (RYT-255, 2026-12-21)

Decision K1 (campaigns created before have no row, so they never show the card) is revised by the
owner's M9: "Prepara tu mesa" also shows for older campaigns, worked out from what they have, read by
`get_dm_home` ([ADR 073](073-the-dm-landing-shows-what-is-going-on-now.md)). Existing campaigns are
still not written: nothing is stored until their DM presses "Ocultar", when `hide_prep` inserts a
`campaign_starts` row with `origin = 'hidden'`. `get_campaign_start` and `undo_starter_items` read only
`created` rows, so the storeroom notice and the starter undo are unchanged. The card replaces the
first-session rows the landing had; "Pendiente" itself is gone from the landing.
