# Architecture

## Shape

A modular React SPA with a managed Supabase backend. One package keeps operations simple;
feature boundaries prevent a return to a browser monolith.

```mermaid
flowchart LR
  Phone[Phone / tablet] --> SPA[React + Mantine on Pages]
  SPA --> Query[TanStack Query]
  Query --> Adapter[Feature repository]
  Adapter --> Demo[Explicit demo]
  Adapter --> Auth[Supabase Auth SDK]
  Adapter --> API[PostgREST / RPC]
  API --> DB[(Postgres + RLS)]
  DB -. future .-> RT[Realtime invalidation]
  RT -. future .-> Query
  SPA -. future .-> Media[Private Storage]
```

Google sign-in, PKCE callback handling and the campaign hub are implemented. The Rytta
Supabase project has the initial schema and hosted SQL/API probes pass. The user confirmed
one completed local Google sign-in, corroborated by a Google identity in hosted Auth.
The Pages deployment also passed a real single-account Google callback and session reload.
Two-account access flows remain unverified; fixtures do not prove them.
Dashed connections are future tickets.

## Boundaries

- app: providers, router, layout, theme and navigation composition.
- pages: route views; no SDK calls or domain rules.
- features/name/domain: pure contracts, validation and invariants.
- features/name/data: external adapters and error mapping.
- features/name/api.ts: query/mutation options and use cases.
- features/name/index.ts: public API for other modules. Its screens come from `screens.ts`, already lazy (ADR 087): an index is
  never fetched on demand.
- shared: generic API client, config and UI primitives.

Shared cannot import features/app/pages. Features cannot import app/pages. Cross-feature
imports use index.ts. The architecture script checks literal static/dynamic imports;
it is a guardrail rather than a complete dependency parser. Add feature directories only
when implementation starts; navigation entries do not justify empty module scaffolding.

## State and lifecycle

React owns interaction state; TanStack Query owns remote state; the server owns truth.
Mantine Form is available for upcoming forms. Mantine and the shadcn kit in `shared/ui/kit` share
the interface (ADR 059); Base UI is imported only inside the kit. No second global state store is needed yet.
Zod validates external data at adapter boundaries.

The campaign adapter is selected by explicit configuration. Demo mode loads samples and
never contacts Supabase. The real adapter checks session presence, propagates cancellation,
validates responses and surfaces retryable errors. Session presence is not authorization:
the database verifies JWT identity and RLS.

Auth subscribes to identity changes and clears/cancels private queries before showing a
different identity. Keys include user and campaign IDs. Do not persist private query caches.
Realtime invalidates authorized keys; reconnect/foreground refetches authoritative
data. Stale, connecting and offline states must be visible. No offline mutation queue yet.

The cache is a `LiveQueryClient` (`src/shared/lib/live-query-client.ts`, RYT-267), and there is no other. A
signal or an operation says "read it again" with `invalidateQueries`. The library keeps the first reading of
a screen when it is told so, although that reading may have left before the change; this client follows it
with one more, however many signals there were, and with none when nothing had left yet.

The sheets, the satchels, the party, the storeroom and the lists of characters share one signal (ADR 088, RYT-300).
Triggers write in `campaign_changes` which part of a campaign changed; `FollowChanges`, in the campaign's frame, asks
`get_campaign_stamps` which ones moved and reads again only what shows them (`campaigns/domain/changes.ts`). Their
interval is `quietInterval`: five minutes while the campaign is followed, their own when it is not.

## Routing and auth

Routes are plain paths under the Vite base (ADR 061). Pages answers unknown paths with
index.html (no top-level 404.html); old `#/` addresses are rewritten to the same path on load.
Browser tests run at /rytta-dnd-app/. For OAuth/magic links use PKCE with an exact allowed
base URL. The auth adapter consumes and scrubs the query-string callback before private
route rendering. SDK URL auto-detection is disabled to avoid duplicate exchanges.
Implicit-flow fragments are rejected.

## Backend extension

Current schema: campaigns, campaign_members, campaign_invitations, characters and
character_resources, including character_events added by the applied RYT-003 migration. RPCs create campaigns, list authorized data, invite/respond/revoke
and change membership. Client membership writes remain closed. Each membership mutation
locks the campaign row; the last active DM is protected. Inactive membership preserves
characters while RLS denies access. Creator attribution has no permanent privileges.

RYT-003 adds a characters feature with validated adapters, identity/campaign query keys,
20-second resource polling (since RYT-300 only when its changes cannot be followed) and explicit refresh. DM forms call revision-checked SQL RPCs;
Player views never offer writes. Realtime remains RYT-013. Campaign exit only navigates
home and clears scoped queries; leaving membership is a separate confirmed action.
The account home is the default signed-in landing route; deep links remain reloadable.

RYT-024 adds character_sheets (build) and character_vitals (play state) with independent
revisions. The assigned Player and campaign DMs write them only through idempotent,
revision-checked RPCs; derived 5.5e values are pure domain functions. See ADR 013.

RYT-004 adds item_definitions, inventory_items and inventory_events with idempotent,
revision-checked RPCs, compensating undo, equipment-derived AC and a private portrait
bucket authorized by prefix (ADR 014).

RYT-026 exposes the DM catalogue independently of characters through `/items`. A shared
inventory-owned definition editor serves catalogue, inventory and shop selection. Private
item images use a revision-checked attachment RPC and Storage policies based on carried
items or visible shop listings. Signed URLs last five minutes and the client rejects paths
from the other environment (a PRE refresh retains icon fallback for copied PROD images).
Gold edits keep the resource revision captured when editing starts. Equipment displays the
server's effective AC, including manual overrides.

RYT-005 adds shops, listings, per-character access and price modifiers, and a purchase/sale
order ledger. Reads are security definer RPCs that return only what the caller may see;
checkout, sale, approval, counter-offer and revert are campaign-locked, idempotent
transactions that move gold, stock and RYT-004 `source = shop` stacks together (ADR 016).

RYT-034 adds player trades: an invitation, two-sided offers of item stacks and gold, a
revision that clears both confirmations on any change and an atomic swap that writes inventory
ledger rows and audit events for both characters. Realtime `postgres_changes` on `trades`
invalidates the trade query, with polling as the fallback (ADR 022).

RYT-007 adds encounters: characters join by reference (their HP, death saves and conditions stay
in `character_vitals`), NPCs and the lair keep combat state, and timed effects, a log with
compensating undo and a summary live beside them. Players read the role projection
`get_combat_state`; realtime publishes only the secret-free `encounters` row, whose revision
moves on every combat or fighting-character change, with polling as the fallback (ADR 024).

RYT-008 adds the glossary: bundled SRD 5.2.1/5.1 content (English and Spanish, CC-BY-4.0) as
lazy JSON chunks, a `GlossaryLayer` that makes rules terms clickable on every campaign page
through a reference sheet, and `glossary_entries` for campaign homebrew written through
revision-checked RPCs and readable under the DM module switch (ADR 025).

RYT-245 adds table codes (ADR 069): private tables for the live code, the join requests and the code
attempts, RPCs the DM and the joining account call, and one secret-free `join_request_signals` row per
request in the realtime publication, with polling as the fallback. The `/unirse` and `/unirse/:code`
routes carry the link and the QR; a join link survives sign-up. RYT-246 and RYT-247 (ADR 070 and 071)
add `campaign_starts` and `starting_kits`, which the client reads through RPCs only.

RYT-254 adds the `news` feature (ADR 072): what reached a Player, as a bell with a count in the header of
every campaign screen, a tray (sheet on phones, side panel on tablets), a short notice that folds
several arrivals, a one-time loot card, dots on the bar entries and a mark on the hub. Its domain
(`src/features/news/domain`) holds the row schema, grouping, folding, routes, text and the card choice
as pure code; the data layer reads `list_my_news` and `news_summary` (one call for every campaign of the
hub) and marks through three RPCs. Rows are written only by observer triggers on the tables existing
operations fill; the client never writes them. Signals: `news_signals` joins the secret-free signal tables of the
realtime publication (such as `encounter_signals`, `quest_signals` and `join_request_signals`), with one
append-only row per recipient and no kind or count, which makes the client fetch the counts again; a poll every 20 seconds covers a channel that is
down.

RYT-255 rebuilds the DM landing (ADR 073). `campaigns/domain/dm-now.ts` is the one pure function that
decides the main card, its lines and the filled action; `dm-home.ts` parses `get_dm_home` and drives the
held decisions of "Te esperan"; `table-prep.ts` works out the preparation list for every campaign. The
landing makes one DM-only read, `get_dm_home`, for what has no cheaper source (pending orders, capped
counts, preparation facts) and reuses the queries the panels already keep (encounters, live session,
party, rest, join requests). Its cost was measured over 60 seconds: 26.3 requests per minute before,
18.3 after. `open_chronicle_session` opens a session explicitly.

RYT-257 adds the `search` feature (ADR 074): one search for Players and the DM in the header of every
campaign screen, without a backend of its own. `search/data` has one hook per kind over the query that
kind's page already uses, applies the module switch and projects the DM's caches in Player view;
`search/domain` turns the answers into documents, ranks them (`rankSearch`, on
`shared/lib/text-search.ts`, which the glossary page shares) and decides the best answer and what shows
before typing, all pure. The header and the router load only the trigger, a small store and
`SearchLayer`, a route layer inside the glossary's; the search itself is a chunk asked for on first
touch, through `shared/lib/failed-parts.ts`. It replaces the DM's quick switcher.

RYT-258 gives Crónicas a cover (ADR 075). `chronicles/domain/shelf.ts` decides which places, steps and
selector show and `cover.ts` every state of the cover; the shelf travels in `get_chronicles`. The
summary of a session lives in its episode's chapter: `write_chronicle_summary` writes it without the
body, `close_chronicle_session` writes it at the close and `get_last_summary` is what Grupo and
the Player's `/session` page read. Half-written summaries and closes stay on the device until saved.

RYT-043 gives combatants tokens: `get_combat_state` carries each visible combatant's image path
(the character portrait or the image of the bestiary template an NPC came from, linked by
`encounter_combatants.template_id`) and a five-value `hp_band`. Creature images live in the private
`creature-images` bucket, attached by the DM with a revision-checked, idempotent RPC; storage
routers authorize by object prefix like item images, and teammates read the current portrait of a
character fighting visibly (ADR 027).

RYT-044 lets Players create up to four characters per campaign and play one of them.
`characters.is_active` with a partial unique index and a deferred roster trigger keeps exactly
one active character per Player; `create_own_character` (idempotent) and `set_active_character`
(transactional, refused during an open trade or running combat) are the only Player writes.
`charactersQuery` returns characters in play, so Party, combat, shops and inventory lists skip
the reserve; `characterRosterQuery` feeds the `party/roster` manager (ADR 026). Archived
characters (`archived_at`, archive/restore RPCs) free a slot and leave every campaign list.

ADR 028 (RYT-046–049) adds a `bestiary` feature without backend: the SRD 5.2.1 monster catalogue
(`content/index.json` plus one stat block file per language, lazy chunks generated by
`scripts/bestiary/`), the `StatBlock` model, its view, search, CR maths, trackers, archetype drafts
and a pasted-text parser. `combat` keeps the data: `combatant_templates` gains `stat_block`, `srd_id`,
`hp_formula`, `challenge` and `creature_type`; `encounter_combatants` gains `public_name`, `srd_id`
and `trackers` (`set_combatant_tracker`, server recharge rolls in `combat_tick`). The combat feature
exposes `BestiaryPanel`, which the DM Command Center page composes like the item storeroom.

ADR 030 (RYT-053) paints every SRD creature as WebP files (`art/paintings/bestiary/{art,thumbs}`,
served from `media.rytta.app/paintings/` since RYT-198) with credits in the lazy `bestiary/content/art.json`, built by
`scripts/bestiary/build_images.py` from a curated selection. `combat` stores the DM's own image of an
SRD creature per campaign (`campaign_creature_images`, `set_creature_srd_image`); the bestiary token
opens a menu to view (credited viewer), change, restore or remove the image.

ADR 031 (RYT-054) adds the encounter builder without backend: `combat/domain/difficulty.ts` holds the
SRD 5.2.1 XP budget, bands, notes and suggestions; the DM console of a draft measures the combatants
the server already holds against the party levels of `get_party_overview` and adds suggested groups
through `add_combatants`.

ADR 032 (RYT-055–062) adds the `tabletop` feature: `tabletop_scenes` (map, grid, fog operations, rooms,
generator recipe), `tabletop_items` (tokens, props, doors, notes, events and areas in squares, with public
`data`, DM-only `secret`, `hidden` and optional links to combatants or characters), `tabletop_cards`,
`tabletop_tracks` and one secret-free `tabletop_live` row per campaign in the realtime publication.
`get_tabletop` returns the DM's full scene or the table projection (the scene on the table only, without
notes, events, hidden items, secret doors, secrets or draft/hidden combatants); every write is a DM-only,
campaign-locked, idempotent RPC. Media lives in the private `tabletop-media` bucket behind a prefix router.
The board is a CSS-transformed world (map image or ground, SVG layers, DOM tokens, SVG fog mask) without a
rendering dependency; the generator and Web Audio engine are original code in the feature. The table screen
(`/tabletop-table`) renders outside the app layout at the calibrated square size.

ADR 043 (RYT-103–106) makes gold gp with two decimals (`numeric(12,2)`, parsed by
`shared/lib/money.ts`) and weight `weight_lb` with three decimals, shown in lb or kg by
`shared/lib/weight.ts` with a per-account device preference; `shared/lib/translations.ts` picks
an item's optional second-language text. The bilingual basic catalogue is bundled data of the
`inventory` feature (`content/basic-items*.json`, built by `scripts/items`) imported as campaign
definitions by `import_basic_items`; it replaces the static templates. Players search with
`search_campaign_items` and propose through `item_proposals`, resolved by the DM; merges,
supplies from food and drink, and carried containers in the encumbrance are server or pure
domain rules. The database ships in two migrations: an additive part 1 and a part 2 that flips
two private switches (money scale, Player authoring) together with the frontend release.

ADR 044 (RYT-107) adds shop types (`shops/domain/shop-types.ts`) that pre-stock a shop through
`save_shop`, `import_basic_items` and `add_listings` with per-step request ids, and a shop image
in the private `shop-images` bucket shown as a banner. ADR 045 (RYT-102) adds species, feat and
subclass trackers, once-per-turn marks and options paid from a parent resource to
`characters/domain/resources.ts`, with species and feat glossary entries from
`scripts/glossary/origin_features.py`; no backend change.

Future domains: quests, media, maps/routes, strongholds and relationships.
Owned records carry campaign_id; cross-record FKs include campaign_id.
Economic operations use server prices, transactional locking/revision checks, idempotency
keys, audit history and compensating undo. Never mutate whole-campaign JSON snapshots.
Prefer SQL RPC for transactions; Edge Functions are for secrets/external services.

## Quality and operations

Strict TypeScript, Oxlint, Prettier, Vitest, PGlite policy tests and Playwright/axe.
Git hooks provide feedback; CI repeats gates. Deployment is explicit. No service worker:
offline support first needs update, privacy and conflict policies.

## Development and production schemas

Local development and loopback previews route all SDK table/RPC traffic to pre; hosted
production routes to public. PRE mirrors the application contract, while pre_private mirrors
private helpers/audit/idempotency targets. Auth remains shared in this project. pre_admin
is an owner-only maintenance schema, absent from exposed Data API schemas. Its one-way
ETL clones live application structure and data in a stable transaction and retains full
PRE schema backups on explicit replacement. See ADR 007 and docs/pre-environment.md.

ADR 064 (RYT-208) adds the `economy` feature: a DM-only server snapshot (`get_economy_snapshot`, one
round trip, bounded, with the charter and the acknowledgements) feeds a pure rules engine in the
browser (`economy/domain`: wealth curve, rarity bands, rules M1-M3, C1-C5, D1-D6, H1, fingerprints on a
1.25x log scale). The Treasury panel, the command centre home row and the charter and acknowledgement
writes (`save_economy_charter`, `acknowledge_finding`, `revoke_acknowledgement`, request ids, revision
check) live in the feature; formulas shared with shops sit in `shared/lib/pricing.ts`, so `economy` never
imports `shops`.
The rest of the Treasury (RYT-209 to RYT-212) reaches other features through shared contexts, never
imports:

- `shared/ui/treasury-context.ts` carries the price marks and fixes into shops, the storeroom and the Forge.
  The fixes apply in one batch through `apply_economy_fix`, which returns its own undo.
- `shared/ui/reward-context.ts` carries the reward sheet (`app/reward-host.tsx`).
- `shared/ui/promise-context.ts` carries Give gold, Charge gold, the gold journal and promised rewards
  (`app/gold-host.tsx`, backed by the `gold_movements` journal).
- Living market events (`start_market_event`, `end_market_event`) rewrite listing prices and restore
  them when an event ends. The engine reads a listing still at its event price at its base price,
  and the storefront reads the Players' notes through `get_shop_market_notes`, owned by shops.
