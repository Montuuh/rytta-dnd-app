# Security and data model

## Trust

The browser is untrusted: roles, prices, balances, identifiers and hidden fields.
Auth supplies identity; RLS constrains every database operation. Only public publishable
keys reach Vite. Private helpers are not exposed by PostgREST; security-definer functions
have empty search_path and use auth.uid(), never caller-supplied identity.

## Current policy contract

- Anonymous: no application reads or campaign bootstrap; its one write is a failure report (RYT-276).
- Outsider: no rows from another campaign.
- Player: campaign metadata, own membership, own characters/resources; no direct writes.
- DM: own campaign's membership and characters/resources; may edit name/description and
  manage characters/resources, but cannot change campaign owner.
- Membership mutation: direct table writes are unavailable to clients. RPCs serialize on the
  campaign row. Bootstrap creates the campaign and first DM atomically. Active DMs may invite,
  revoke, promote, demote and remove; members may leave. At least one active DM must remain.
- Revocation sets membership inactive without deleting characters/resources, and unlinks any
  characters owned by that member in the campaign. Membership and role helpers check active
  status. Creator attribution (`owner_id`) remains immutable but gives no privileges after
  stepping down or leaving.
- Invitations use the recipient's confirmed `auth.users.email`, not caller-controlled metadata.
  Acceptance is atomic. Membership-only invites activate Player membership; character-targeted
  invites also link the character. Neither path can replay expired, declined or cancelled
  invitations. Inviting an address does not send an email. A table code is the other way in:
  it creates a request the DM accepts, and nobody becomes a member before that (see "Table codes
  and join requests").
- Google registration is open. Creating an account never grants access to existing campaigns.

Characters contain no DM notes. Other players' private resources are hidden.
Shared HP/initiative uses a deliberate projection (RYT-007, ADR 024): `get_combat_state`
returns the own character in full, teammates per `shares_live`, enemy HP only as a descriptive
status unless the DM reveals it, and never hidden combatants, NPC AC, DM notes, secret effects or
private log entries. Roster changes during a fight (`add_combatants` with an initiative total,
`remove_combatant`, RYT-041) stay DM-only, campaign-locked and idempotent; SQL tests deny anon,
outsiders, Players and DMs of another campaign. Members read only the secret-free `encounters` row directly (the realtime
signal); combatants, effects, events and templates are DM-only tables. The table display uses
the Player projection without own data, even for the DM. Players see only the table view
(RYT-042), fed by their own Player projection (the only extra is their own character). Their
combat writes there are all for a character whose `user_id` is theirs: `set_initiative` while
initiative is collected, or later only while its total is missing (`Initiative closed`
otherwise); and on that character's own turn (RYT-045) `advance_turn` forward with the expected
active combatant, and `record_death_save` at 0 hit points once per round (`Not your turn`,
`Already rolled`; a stable character rolls no more). The DM still records death saves at any time
and undoes a mistaken roll. SQL tests deny anon, outsiders, other Players' characters and
creatures, hidden combatants and DMs of another campaign. Death save outcomes (`death_state`:
stable, revived) reach every projection, also for teammates who do not share live vitals; the
success and failure counts keep the `shares_live` rule.

Combat images (RYT-043, ADR 027): the private `creature-images` bucket is readable, writable and
deletable by the campaign DM under the campaign prefix; an active member reads only the image of a
template that a visible combatant of a non-draft encounter was added from, so hidden combatants'
images never reach Players (their rows are absent from the projection and the object is refused).
`set_combatant_template_image` is DM-only, campaign-locked, idempotent and revision-checked, accepts
only a path of its own environment, campaign and template, and requires the object to exist.
`character-portraits` reads additionally allow an active member the current portrait of a character
fighting visibly in a non-draft encounter; uploads and deletes stay owner or DM. SQL tests deny anon,
outsiders, other Players' writes, Players before the fight starts and DMs of another campaign, and
run the guarded PRE mirror; storage routers dispatch `pre/` objects to `pre_private` helpers.

Bestiary (ADR 028, RYT-046–049): template stat blocks, SRD origin, hit dice, CR and type live on the
DM-only `combatant_templates` (shape-checked on the server; Players raise Forbidden on list and save).
Creature aliases (`public_name`) replace the name for Players and the table in rows, log and summary
and suppress the creature image in the projection; `srd_id`, `template_id` and trackers are DM only.
Rolled hit points are rolled on the server and never logged in a visible event. `set_combatant_tracker`
is DM-only, campaign-locked and idempotent; recharge rolls at turn start are DM-only events. SQL tests
deny anon, outsiders, Players and DMs of another campaign and run the guarded PRE mirror. The bundled
SRD catalogue is public CC-BY content and is only loaded on DM screens; what the DM prepares is not.
Limitation: a creature image path stays readable by members while its combatant is visible, but the
projection no longer exposes the path while an alias is set.

Bestiary art (ADR 030, RYT-053): the bundled SRD art is public static content with its credits. The
DM's image of an SRD creature lives in `campaign_creature_images` (DM-only reads under RLS, no direct
writes) and in the private `creature-images` bucket under `{env}/{campaign}/srd-{id}/`; the storage
router lets only that campaign's DM read, upload or delete there. `set_creature_srd_image` is DM-only,
campaign-locked, idempotent and checks the path's environment, campaign and creature and that the
object exists. SQL tests deny anon, outsiders, Players and DMs of another campaign and run the PRE
mirror. Players and the table never receive `srd_id`, so SRD art never reveals which creature an NPC
is.

Campaign bestiary (ADR 039, RYT-089): `campaign_srd_bestiary` and `campaign_srd_removed` are DM-only
reads under RLS with no direct writes; `set_srd_bestiary` (download, remove one, remove all) is
DM-only, campaign-locked, idempotent, validates the action and the creature id and keeps at most 1000
removed creatures. Removing deletes only that campaign's versions (`srd_override`) of the removed
creatures, never "based on" or homebrew templates, and refreshes running fights that use them.
`save_combatant_template` creates a version only for a creature in the campaign's bestiary, once
(partial unique index). The state helper runs with its caller's rights and is not executable by
`authenticated`. SQL tests deny anon, outsiders, former members, Players and DMs of another campaign
and scan the PRE copy for production references. Known limit: a deleted version's image stays in the
private bucket (the storage router needs the template to delete it), as for deleted templates.

Content library (ADR 040, RYT-092): `content_packs` and `content_entries` have RLS on and no grants;
every read and write goes through security definer RPCs. Writers are super admins only (RYT-173,
ADR 054): `private.is_content_editor()` answers for `private.super_admins`, and the rows of
`private.content_editors` (RLS on, no grants) are retired and grant nothing. Signed-in users read published public packs and their own published private
packs, one kind at a time in pages of 500 (`get_content_entries`); unknown and unreadable packs
both raise `Forbidden`, and readers never receive drafts, revisions, owners or editors. Editor RPCs
check revisions or versions, serialise each pack on its row lock and each request id on an advisory
lock, and store SHA-256 digests of large payloads as idempotency keys. A pack update must send
every field; `save_content_pack` refuses to change the slug or visibility of a published pack, and
`set_content_pack_visibility` is the only (immediate) way to change who reads it. Limits: pack
payload 16 KB with known keys, entry data 128 KB, index 4 KB, 500 entries per import call, 5000 per
pack and kind. A retried request id replays the caller's earlier result before the editor check (ids
and counts only), as in RYT-089. Known limits: a PRE refresh copies the super admins, the packs
(private ones too) and the replies from production; published
packs cannot be deleted through the API, so a takedown is an owner SQL operation (delete the pack
row, which cascades to its entries).

Loot distribution (RYT-144, migration `20261205120000`): `distribute_loot` locks the campaign
and checks active DM membership before replay. It checks the current item revision and campaign
for each active recipient, then records a DM grant and inventory event for each distinct
item/recipient pair. All grants and the optional named batch commit together. At most 100 pairs,
1000 units per pair and 32 KB of allocations are accepted. The request digest and receipt use
the inventory request ledger and its 30-day pruning window. A saved batch belongs to the
campaign and is readable by its DMs, 20 per page through `list_loot_batches`. It keeps item IDs,
character IDs and quantities, so removed items or recipients must be replaced before reuse.

Treasury fixes (RYT-209, migration `20270107120000`): `apply_economy_fix` is a DM-only security
definer function. It takes the campaign lock, replays by request id and checks the revision of every
row it touches. It applies a batch of listing, shop, item and modifier changes atomically and returns
the undo batch. A stale revision rolls the whole batch back. Merging look-alike items has no undo and
asks for a second confirmation in the interface.

Living market (RYT-212, migration `20270109120000`): `market_events` and `market_listing_state`
have RLS enabled and no client grants. `start_market_event` and `end_market_event` are DM-only, with
the shop lock, request-id replay and a quota of 20 active and 200 total events per campaign. Ending an
event restores only the listings still at the event price (`event_price`); a price edited by hand stays.
Players read the market only through `get_shop_market_notes`, which returns the DM's optional line
for shops they can see, never the percent, the categories or the events themselves.

Gold journal (RYT-211, migration `20270108120000`): every gold change writes one
`gold_movements` row in the same transaction, and a deferred constraint trigger refuses at
commit any gold change without a newer revision and its journal row. `award_gold`,
`charge_gold`, `undo_gold`, `list_gold_movements` and the reward promise RPCs are DM-only
security definer functions with the campaign lock and request-id replay; both tables have no
client grants. `undo_gold` reverses award, charge and loot batches once. Undoing a loot batch
reverses its gold only, never its items, and skips characters deleted since. Since RYT-273 it also takes
back what the stash got of the batch, and refuses one that took gold out of the stash. Account deletion
clears the actor and author columns; the export lists the account's movements without balances.
Each receipt entry identifies its inventory event. The per-campaign batch quota defaults to 100.
A campaign DM can free a slot through the idempotent `delete_loot_batch` RPC without changing stock.
The private batch table has RLS enabled and no client grants. Campaign deletion removes its batches.

Items economy (ADR 043 and ADR 044, RYT-104–107, migrations `20261120120000` and
`20261121120000`): money is gp with two decimals (`numeric(12,2)`), validated on the server.
RPCs refuse negative amounts, values over the column limit and more decimals than the private
switch `private.money_scale()` allows (0 while only part 1 is applied, 2 after part 2); nothing
is rounded silently. Derived prices use the same scale: the per-character modifier rounds half
up and resale rounds down. The second switch, `private.items_player_authoring()`, closes Player
creation and editing of definitions in part 2. Neither switch is executable by clients.

- `item_proposals` has RLS on, no policies and no grants by design; it is read through
  `list_item_proposals` (DM: the campaign; Player: own characters; every pending one first, then
  at most 50 closed) and written by `propose_item` (assigned Player or DM; never a price, origin,
  template flag or catalogue key; 20 pending and 100 per 24 hours per character),
  `cancel_item_proposal` (proposer, own pending only) and `resolve_item_proposal` (DM; accept and
  merge need an explicit quantity 1..1000). An accepted item is created by the DM and granted
  as a `dm` stack, so the Player owns neither its price nor its edits.
- A Player's own definition is frozen for them once it has a price, a `dm`/`shop` stack or a
  live listing. A Player may grant only basic catalogue items (`basic_key` set) to their own
  character, as `source = player` stacks that never sell or mint supplies.
- `use_item` adds rations or water only from `dm` or `shop` stacks; `undo_inventory_event`
  removes exactly what was added or raises `Undo conflict` once it was spent.
- DM only: `import_basic_items` (500 per call; the idempotency payload stores the SHA-256 of the
  items), `set_item_template`, `merge_item_definitions` (refused while open orders or live trades
  reference the duplicate), `add_listings` (200 per call, atomic) and `set_shop_image`.
  `search_campaign_items` gives Players live basic items, their own creations and what their
  characters carry, with `value_gp` only for basic items.
- Every write locks the campaign row, authorizes with `auth.uid()`, checks revisions where a row
  is edited and records actor, payload and result in `private.inventory_requests`; a different
  payload under the same request id is refused. Anon executes none of the functions; outsiders,
  inactive members and DMs of another campaign get `Forbidden` or nothing.
- Item pictures: members also read the picture of live basic items and of their own creations.
  Shop pictures live in the private `shop-images` bucket at `{env}/{campaign}/{shop}/{uuid}.{ext}`
  (1 MB, WebP/PNG/JPEG, immutable). The campaign DM uploads, deletes and reads (also unattached
  uploads); a member reads only the current image of a shop one of their non-archived characters
  sees. The global router dispatches `pre/` objects to `pre_private` helpers.
- `item_definitions.value_gp` is closed to clients on the table (RYT-156): `authenticated` has
  column-level select on every other column, in `public` and `pre`. The DM reads values through
  `get_item_values` (other members get an empty object) and `get_shop_admin`; Players see
  basic-item prices through `search_campaign_items` and listing prices in the storefront. A new
  `item_definitions` column needs its own column grant in both schemas; the SQL contract test fails
  otherwise. Trade members see the picture and description of every item on the table (RYT-109).
- SQL tests on PGlite deny anon, outsider, Player and cross-campaign DM and run the PRE mirror.
  Not tested: real Storage uploads and signed URLs for shop images, PostgREST numeric
  serialisation and real concurrency.

One roll per fight and per rest (RYT-137, migration `20261204120000`): with dice in the app the
server owns the rule. `log_roll` (same signature) links a server roll of initiative to the live
encounter in which the character is a visible combatant, and a server roll of hit dice to the
open rest; the client sends no context. A second roll of that kind for the character while the
first is in force is refused with `Already rolled`; an initiative roll must be `d20` with a
modifier from -20 to 30 and hit dice N dice of the sheet's die with N up to the dice left
(`Invalid roll`). In `dice_mode = 'app'`, `set_initiative` and `vote_rest` of a non-DM must match
the character's roll in force (`Roll required`); the DM is never restricted.

- `get_roll_context(target_campaign)` returns the live encounter, the open rest, who has used
  their roll (`spent`: the DM every character, a Player their own, no roll content) and the rolls
  in force the caller may read, under exactly the `campaign_rolls_read` rule.
- `reset_initiative_roll(target_campaign, target_character, reroll_expression, request_id)` and
  `reset_hit_dice_roll(target_campaign, target_character, request_id)` are DM only, campaign
  locked and idempotent (`Request mismatch` on another payload); the second removes the vote made
  with the roll. SQL tests deny anon, outsiders, Players and a DM of another campaign.
- RYT-142 (migration `20261210120000`): a Player's app initiative roll may not declare a flat
  modifier above what the sheet allows (`private.initiative_cap`: the Dexterity modifier plus the
  proficiency bonus with the Alert feat, never below +0); a higher one is refused with
  `Initiative bonus` and nothing is written. The DM and recorded rolls are not capped. A DM
  re-roll of a hidden combatant at a campaign that shows rolls to the table is stored as
  `roller_dm`; a narrower setting is kept. No such earlier row existed in production.
- Known and accepted: the cap is a consistency guard, not an anti-cheat: a Player edits their own
  sheet's abilities and features. The Constitution modifier of hit dice is still declared by the
  client (the dice are the server's); the DM can read the expression. The frontend only offers
  the resets where `get_roll_context` shows a roll in force.

## Constraints and planned operations

Assigned characters require membership in the same campaign; unassigned characters have null user_id. Resources use a composite
campaign/character FK. Money uses gp with two decimals (whole gold until migration
`20261121120000` switches the scale, ADR 043); water and food use whole rations. Exhaustion is a manual
homebrew counter, without edition effects or a gameplay cap. SQL integers bound rations
and exhaustion to 0..2147483647; gold stays within 0..9999999999.99 and revisions within
JavaScript safe integers.

RYT-044 (ADR 026): a Player owns at most four characters per campaign and exactly one is
active. A partial unique index and a deferred constraint trigger enforce both in PostgreSQL;
unassigned characters are always active. Players still have no table writes:
`create_own_character` (active Player members, idempotent request id) and
`set_active_character` (owner only, under the campaign lock, refused during an open trade or a
running encounter) are security definer RPCs for `authenticated` only. DMs keep creation,
assignment and unlinking below the limit and do not switch a Player's active character.
Other Players never read reserve characters; SQL tests cover anon, outsider, another Player,
the campaign DM, a cross-campaign DM, a removed member and the guarded PRE mirror.
Archiving (`archive_character` / `restore_character`, owner or campaign DM, idempotent, under
the campaign lock) frees a slot without deleting data; archived characters are never active,
do not count towards the limit and can be restored only while a slot is free.

Free characters (RYT-096): only characters the DM created that never had a Player are offered.
`characters.ever_assigned` is set by a trigger the first time `user_id` is set (any path) and is
never cleared; a character whose Player left or was unassigned goes back to the DM, who can still
assign it by hand. The migration backfilled it from assignments and the `character_events`
history, with the audit trigger disabled for that statement only. `private.is_free_character` is
the single rule: unassigned, never assigned, no pending, unexpired character invitation (the DM chose someone;
revoking or declining it frees the character), not archived, present and not a combatant of any
encounter that has not ended, so a live fight is never handed to a Player and the DM's draft or
hidden preparation does not leak. `list_claimable_characters` (id, name, sheet status, class and
level truncated to client limits, portrait path) and `claim_character` are security definer RPCs
for active Players only; anon, outsiders, former members, DMs (they assign instead) and members of
another campaign are refused (`Forbidden`). A claim takes the campaign lock (shared with the combat
and invitation RPCs), then the character, and links it to the caller below the limit (active only
when the caller has none; a benched Player's claim stays in reserve, RYT-079). The existing
`characters:UPDATE` audit trigger records it with the Player as actor. Claiming an own character
again returns it unchanged; any other character that is not free raises `Character unavailable`,
so the later of two concurrent claims fails. Idempotency is state-based (no request id): a claimed
character keeps `ever_assigned`, so a retry that arrives after the DM unassigned it is refused.
Active Players also read the current portrait of free characters; no Player-facing RPC returns
`ever_assigned`. Party overview
(RYT-097): `get_party_overview` returns Players every active, assigned teammate; for one the DM does
not share live, HP, AC, exhaustion and conditions are null on the server (name, class, level and
sheet status remain). Unassigned characters stay DM-only there.
Party sheets (RYT-225, 17 December 2026): `get_party_sheets`, read by the Oracle and by the MCP
server's `party_sheets`, returns a character's full sheet (build without private fields, vitals,
inventory without prices or notes) only to the campaign DM, admin access and its owner. Any other
member gets `basic: true`: name, status, level, class, subclass and species (text only), the six
ability scores (numbers only), maximum hit points and armor class (always, by the owner's
decision), and current hit points, conditions and concentration only with `shares_live`. Never a
teammate's inventory, spells, features, saves, skills, resources or prose.

RYT-003 revokes all client character/resource writes. `create_character`,
`unassign_character`, `invite_character_player` and `set_character_resources` lock the
campaign first, then check active DM membership. Resource edits compare expected revision,
validate constraints, increment revision and append immutable audit history atomically.
Request IDs deduplicate identical resource retries; a different payload/actor is rejected.
Triggers audit character creation/assignment/unlinking and every resource insert/update.
Only active campaign DMs can read audit history; Players cannot read former-owner history.

The RYT-003 migration converts existing copper balances to gold only when exactly divisible
by 100, otherwise aborts without rounding. Existing duplicate assignments also require
explicit resolution. Old pending untargeted invitations are revoked and must be reissued.
These are deployment prerequisites, not permission to modify hosted data.

- checkout (RYT-005, implemented): character authorization, shop and listing visibility,
  server price with the per-character modifier, gold and stock checks under the campaign lock,
  `source = shop` stack update and `purchase` events in one transaction. Approval shops store a
  pending order and re-validate gold and stock when the DM approves or the Player accepts a
  counter-offer. Request ids return the original outcome; a different payload is rejected.
- sell_to_shop (RYT-005, implemented): only loose `dm`/`shop` units, resale rounded down from
  the shop's list price or the DM value, atomic credit and `sale` events.
- revert_order (RYT-005, implemented, DMs only): purchases take back the shop units still held
  (unequipping and recomputing AC) and refund them; sales return items and recover gold or
  fail. Shop events are never undoable from the inventory. Shop tables have no client grants;
  hidden shops/listings and `value_gp` never reach Players.
- use_item (RYT-004, implemented): ownership, consumable/ammo category, quantity and
  revision checks, idempotent request id and a ledger event in one transaction.
- undo_inventory_event (RYT-004, implemented): once-only compensating event linked to its
  original; Players only their own events within 10 minutes, DMs any; rejected when the
  stack revision moved after the event instead of restoring a snapshot.
- Player-created item definitions carry no price set by the Player and land in
  `source = player` stacks so resale cannot mint gold; only the DM prices accepted proposals. Portrait objects are private and authorized per
  character through `private.can_access_portrait`.

Test simultaneous buys, double taps, retries, stale writes and insufficient funds.

## Account deletion

`prepare_account_deletion` and `delete_my_account` (RYT-115) run per environment for the caller
only. The client prepares (blockers, Storage paths, and pending invitations of the campaigns to be
deleted are revoked), removes those Storage objects until none are listed, then deletes; the
server refuses when the prepared campaign set no longer matches.

- Deleted: the profile, memberships, content editor grant, idempotency rows, invitations to the
  user's email, the account's join requests (their signals with them), its campaign creation
  requests, and every campaign where the user is the only active member and a DM. Deleting such
  a campaign also removes the rows former members authored there and its pending invitations.
- De-identified: in campaigns that survive, the user's characters return to the DM pool and
  ownership passes to the longest-standing other DM; authored or acted rows (history, orders,
  trades, combat log, proposals, glossary, content packs, rest requests) stay with the user
  reference set to null. A sole DM of a campaign with other members is blocked until they hand over.
  The account is also cleared as the DM who decided other people's join requests, as the creator of
  a table code, and as the giver or undoer of a starting kit. Join code attempts and the owner of a
  starting kit are not deleted by the function: they follow the Auth user, so in PRE, where that
  user survives, a deletion resets neither the attempt limits nor the cap of four kits.
  The account's Player news, module visits and news signals are deleted, and the account is
  cleared as the actor of other people's news (RYT-254).
  The account's answers to the next session and its campaign request rows are deleted (RYT-263).
- Auth: production then deletes the Auth user. Through the shared Auth foreign keys this also
  removes or nulls that user's rows in the current PRE copy, an accepted exception to environment
  isolation that can leave a PRE campaign without a DM; retained PRE backups are not touched. When
  the Auth row cannot be deleted the app data is still gone and the result reports `deleted: false`
  with `auth_user` `disabled` (banned, sessions removed) or `kept` (needs a server-side follow-up).
- Deletion requests keep an md5 digest of the user id and campaign ids for replay; they are pruned
  after 7 days.

Accepted residual in combat masking: an aliased character shows no name, portrait, class or
vitals, but Players can still infer it by elimination from its kind, side and death state.

## Content, media and sessions

Future uploads use private Storage buckets, campaign-scoped policies, signed URLs and
MIME/size validation.

Media on Cloudflare (RYT-198, ADR 063). Once `VITE_MEDIA_URL` is set, files live in R2 behind the
media Worker (`files.rytta.app`): it forwards the person's token to `media_authorize`, which applies
the same helpers as the Storage policies, signs read links with its own key (at most an hour) and
reserves each file's record (`media_record`) before storing it, so a path is never overwritten.
Only the Worker may record or forget files: those RPCs require its key in the `x-media-worker`
header (SHA-256 in `media.worker_keys`). Recording enforces the per-campaign and per-owner quotas,
the bucket limits and a global cap of 8 GB so R2 stays inside its free tier. Accepted risk: pack
pictures, drafts and private packs included, sit in the public bucket at `media.rytta.app`, readable
by anyone holding their unguessable link; writing them still needs a content editor. The
`r2.dev` development URLs are disabled on every bucket. The one-off copy of the Storage buckets is over; its ticket function and table were dropped
(migration `20270104120000`).
Edge settings of the rytta.app zone (RYT-201): minimum TLS 1.2; a cache rule for `media.rytta.app`;
the free rate-limiting rule blocks an IP for 10 s after 300 requests in 10 s to `files.rytta.app`.
The Worker marks each record stored once R2 holds the bytes, and an hourly cron trigger (RYT-202)
looks up in R2 the records still unmarked after an hour: found ones are marked, missing ones are
forgotten, which frees their quota. Its RPCs (`media_unsettled`, `media_settle`) are granted to anon
only and refuse any call without the Worker key; the key alone, without a person's session, lets
them list unmarked paths of every campaign, mark records and forget unmarked ones older than an hour,
never read or delete bytes. The sweep never deletes from R2, forgets nothing when most of a large
batch looks missing (a likely wrong binding), and an upload whose record was forgotten meanwhile
deletes its own bytes. Game data from outside the app reaches it only through the content library.
Render text safely; rich text needs an explicit sanitizer before HTML support.
Clear private caches on logout. Do not log tokens or private campaign payloads.
Restrict Auth redirects to exact deployed URLs. A static host cannot hold backend secrets.

### Response headers (RYT-116)

The Cloudflare deployment sends security headers from the `_headers` file the build writes
(see [deployment](deployment.md#cloudflare-pages) and ADR 047): a Content
Security Policy whose `script-src` allows only the site's own scripts, the SHA-256 of the inline
boot script and WebAssembly compilation for the 3D dice (never `'unsafe-inline'` or
`'unsafe-eval'` for scripts); `connect-src`, `img-src` and `media-src` limited to the site and
the configured Supabase origin; `frame-ancestors 'none'` against clickjacking; `nosniff`, a
strict referrer policy, a permissions policy that denies camera, microphone, geolocation and
payment, HSTS, and `Cross-Origin-Opener-Policy: same-origin-allow-popups`. The site has its own
origin, so session storage is no longer shared with other projects of the same account (GitHub
Pages serves every project of an account from one origin). The one inline allowance is
`style-src 'unsafe-inline'`, because Mantine injects theme styles at runtime. GitHub Pages cannot
send headers: while it still serves the app, none of this applies there. The e2e spec
`tests/e2e/security-headers.spec.ts` fails on any violation during the main journeys.

Missing build files (RYT-203): `/assets/*` is cached for a year as `immutable`, so an answer under
that prefix must never be the app page. The build writes `assets/404.html`; Pages answers any
missing file under `/assets/` with it as a 404 and `Cache-Control: no-store`, and other unknown
paths keep the single-page fallback. Undo: stop writing the file in `vite.config.ts`; see
[deployment](deployment.md#cloudflare-pages). The offline shell separately refuses to store HTML
for a script or style.

## Verification boundary

PGlite executes real PostgreSQL SQL/grants/RLS with an auth.uid shim. It does not validate
Supabase Auth/JWT issuance, PostgREST, Storage or Realtime. Before real use, run the
migration on local Supabase and a two-account API test, then repeat in staging.
Configure backup/export and restore ownership before storing the only campaign copy.
The scaffold itself applied no remote migrations. The user later authorized direct setup
through MCP; the initially empty Rytta project now has both migrations and has passed hosted
SQL role/RLS checks and anonymous REST denial probes. See the
[connection report](evidence/RYT-001-002/supabase-connection.md) for the remaining boundaries
and reviewed SECURITY DEFINER advisories.

## Shared-project PRE isolation

Local SDK traffic uses pre, production uses public. This is schema/routing isolation within
one Supabase project, not an independent Auth/security/compute boundary. The same logged-in
user can have legitimate access to both copies. All cloned functions, policies, triggers,
constraints and defaults must target pre/pre_private; Auth references remain shared.
Maintenance in pre_admin is owner-only (not an application RPC). Refresh never writes PROD
rows, requires explicit PRE replacement and preserves the prior complete schemas as a
backup with application-role schema usage revoked. Backup restore also retains current PRE.
The API exposes public and pre; pre_private/pre_admin/backups must remain unexposed.

## Glossary homebrew (RYT-008)

`glossary_entries` holds campaign homebrew text only. Reads are RLS-gated by
`private.can_use_glossary`: the active DM, or an active member while the DM has enabled the
glossary module for Players. There are no table write grants; `save_glossary_entry` and
`delete_glossary_entry` (security definer, fixed search path, `authenticated` only) validate
every field, check the revision and never move entries between campaigns. Clients render the
text as plain React text (no HTML). Bundled SRD content is public and carries no private data.
SQL tests cover anon, outsider, inactive member, Player with the module on and off, DM and a
cross-campaign DM, plus the guarded PRE mirror.

## Super admin (RYT-153)

- The role lives in `private.super_admins` and is granted per environment by the project owner
  with SQL; nothing in the repository or the browser grants it. A PRE refresh copies it with the
  rest of `private`, so PRE has the production super admins.
- A super admin reads the campaign directory, summaries (including DM emails), the usage report
  and the admin audit log, and looks up accounts by exact email or username. Auth is shared, so
  the PRE lookup reads the same accounts as production.
- `admin_enter_campaign` opens DM access to one campaign until the super admin leaves it (no expiry
  since 17 December 2026, owner's decision; it was two hours). While open, the access
  helpers treat the caller as that campaign's DM for play and preparation; the super admin is
  never written to `campaign_members` and the table never sees them. `admin_exit_campaign` or
  withdrawing the role ends it; withdrawal closes open rows, so a new grant does not revive them.
- Admin access never manages membership: a trigger refuses inserts, updates and deletes of
  `campaign_members`, and new invitations, from a caller with admin access who is not an active DM
  member. A super admin who already belongs to a campaign cannot open admin access to it.
- Character history shows an admin's change as the DM's without a name; campaign events taken
  through admin access carry no actor. Dice rolls stay members' only. Table members are not
  notified of an admin's visit; the admin audit log is the record.
- Audited: enter (with expiry), exit (with seconds), favourites, account lookups (with the found
  id) and directory searches by a DM's email.
- RYT-196: the IA tab reads the AI ledger through `admin_ai_month` and `admin_ai_log`. The log
  names the account of every request and refusal, Players included, with its email in the row's
  detail (owner decision P8 A), so a super admin sees the emails of every account that used AI
  that month. Reading it is not audited; changes to access, limits, the switch and the declared
  credit are (`ai_access`, `ai_budget`, `ai_credit`). `private.ai_refusals` counts refusals per
  account, campaign, assistant, reason and minute, without cost or text, and is written only by
  the server function (`ai_refused`, service_role).

## Quest journal (RYT-006)

- Quests, objectives, the DM's note (`private.quest_notes`) and read times (`private.quest_reads`)
  have no client grant; `list_quests`, `save_quest`, `delete_quest` and `mark_quest_seen` are
  the only paths. Only the campaign's DM (or admin access) writes.
- A Player reads published quests and visible objectives only while `quests` is in the
  campaign's player modules. The Player payload has no update time and no position.
- Order (RYT-243): everyone reads quests in the DM's order (`quests.position`). `reorder_quests`
  is DM only and permutes the places the listed quests already hold; it bumps the signal only when
  the order of published quests changes, so moving drafts leaves no trace. Publishing a draft moves
  it to the top, so its place does not tell when it was written. A save that only reorders visible
  objectives signals without a new change time; moving a hidden objective does neither.
- `quest_signals` is the only readable table: a revision per campaign that moves on
  Player-visible changes only, followed by realtime.
- `delete_my_account` removes the account's read times and clears it as a quest's author (patched
  by the quest migration; a future redefinition of that function must keep those lines).
- Known limit: a concurrent delete and save of the same quest can deadlock and fail one call; no
  data is lost.

## Campaign content (RYT-162)

- `content_entry_versions`, `campaign_content` and `campaign_content_hidden` have no client grant;
  only the campaign's DM (or admin access) reads and changes them through RPCs. Players get pack
  content only through the modules that read it (RYT-094, RYT-164 to RYT-166).
- Only public, published packs are offered. A pack made private stays listed for a campaign that
  uses it so its DM can turn it off; its newer versions, changes and entries are refused. Module
  readers must apply the same rule.
- Every published version of every entry is kept. Withdrawing content for legal reasons means
  deleting its rows in `content_entry_versions` too.
- The campaign bestiary tables stay the record for the SRD creatures and drive `campaign_content`
  through triggers; changes to the `srd-5-2-1` pack are refused while it is not the published
  public SRD.
- `delete_my_account` clears the account as `campaign_content.updated_by` (patched by the
  migration; a future redefinition of that function must keep the line).

## Pack creatures (RYT-094)

- `get_campaign_creature_packs` and `get_campaign_creature_pack` are read only, for the campaign's
  DM (or admin access). They serve only packs still offered that the campaign has a row for, and
  only at its pinned version; another version is refused as stale.
- A creature from a pack other than the SRD is stored as `<ref>--<key>` in the `srd_id` columns,
  board tokens and image paths. `ref` is the first 8 hex digits of the pack id, unique by index.
  Keys never contain `--`, so an SRD key cannot pass for a pack reference. The checks of the three
  tables, `tabletop_data_ok`, `add_combatants`, `save_combatant_template`, `set_creature_srd_image`
  and the storage rule `creature_image_access` accept both forms. They were patched in place by the
  migration, and a future redefinition of those functions must keep the pattern.
- Creature keys are limited to 70 characters so a reference fits in 80.
- `add_combatants`, `save_combatant_template` and `set_creature_srd_image` also require a
  `<ref>--<key>` reference to name a non-SRD pack the campaign has for creatures
  (`creature_reference_ok`), so the same creature is never stored two ways. Board tokens check the
  form only.
- One pack read is capped at 8 MB (`Too large`). Pack size at publish time is not capped yet.
- Players see a token's `srd_id` when it has no alias, so the pack ref (8 hex digits of its id)
  shows which pack a creature comes from; it gives no access to the pack.
- When private packs reach chosen campaigns (RYT-163), these reads and the browser cache of pack
  versions (kept for the session, not keyed by campaign) must follow the per-campaign offer.

## Pack spells, class features and rules (RYT-164, RYT-165)

- `get_campaign_rule_packs` and `get_campaign_rule_pack` are read only, for every active member of
  the campaign (Players use spells, class features and rules on their sheets). They serve only packs
  still offered that the campaign has a row for, and only at its pinned version.
- `get_campaign_rule_indexes` (RYT-288) answers in one request the index of every pack that
  `get_campaign_rule_packs` lists, under the same check of the member and of the offer. No texts, and
  8 MB in all at most.
- Hidden entries are served with the pack and listed by id, so characters that already have them
  keep their texts (owner choice P2 A); hiding is about what the campaign offers, not secrecy.
  Packs turned off are served too, for the same reason. Players can see which ids the DM hid and
  which packs are turned off.
- `get_srd_rule_pack` serves the published public SRD to any signed-in account (public content) for
  the glossary outside a campaign. Since RYT-167 nothing of the SRD is bundled: the offline
  preview build (no backend) shows that the glossary needs the library.
- Glossary ids are `<kind>.<key>` for the SRD and `<kind>.<ref>--<key>` for other packs. The server
  does not validate the glossary ids stored in character builds (format only, as before).
- One read is capped at 8 MB (`Too large`), checked on the entries' size before the answer is
  built and on the answer itself. Reads are not paginated; pack size at publish time is not capped yet.

## Pack items and private packs (RYT-166, RYT-163)

- `get_campaign_item_packs` and `get_campaign_item_pack` are read only, for the campaign's active
  DM (and admin access): the storeroom import and shop stocking are DM tools. They serve the
  campaign's item packs at its pinned version, with the keys of its hidden items, capped at 8 MB.
- The import still goes through `import_basic_items`: the DM sends the item data, as before, and
  the server does not check it against a pack (a DM can forge any item anyway).
- `public.content_pack_offers` lists the campaigns a private pack is offered to. It has no client
  grant; `get_content_pack_offers` and `set_content_pack_offer` are open to super admins only
  (RYT-173): the owner branch needs the writing role, which only super admins hold, so owning a
  pack manages nothing by itself. A super admin adds any campaign. The list names the offered
  campaigns to whoever manages the pack.
- Every campaign content reader checks `private.content_offered(pack, campaign)`: public and
  published, or private, published and offered to that campaign. The readers that took the pack
  alone were rewritten in place by the migration, which fails if any reader is left without its
  campaign. A campaign removed from the offers keeps its rows (it can turn the pack off and gets
  it back if offered again) but reads nothing from it.
- The library has one writing role, the super admin (RYT-173): any super admin can edit, publish
  or change the visibility of any pack, so a private pack is private from DMs and Players, not
  from other super admins. A content editor grant alone is refused on every write, draft read,
  offer change and picture upload. The packs whose first items reach every campaign are the SRD (whose slug
  is taken once uploaded) and `rytta-basics` only when the SRD's owner or a super admin owns it, so
  another editor cannot claim a default slug.
- A private pack offered to a campaign is read by its members as any other pack: its spells and
  rules reach that campaign's Players. Removing the offer stops server reads at once; copies
  already in a browser stay until it refreshes.
- Super admin offers to campaigns they do not run are not written to the admin audit log.
- A pack owner who is not a super admin cannot manage its offers; super admins can.
  A pack whose owner deleted their account has no owner and only super admins manage it.

## Pack classes (RYT-168)

- Classes and subclasses travel with the class features through `get_campaign_rule_packs` and
  `get_campaign_rule_pack`, already open to every active member: no new RPC or grant. Their index
  is parsed with a schema in the browser; a row that does not read is left out.
- A pack class's table only drives choices on the character's own sheet (hit die, saves, skill
  count, slot progression, prepared spells). The server keeps validating sheets as before: a
  Player can still type any class by hand, so pack data grants nothing the sheet could not hold.
- References inside a pack (`rune-knight` in a feature or spell of that pack) become
  `<ref>--rune-knight` in the browser; bare names of another pack's classes cannot be reached.

## Campaign content choice and the SRD out of the code (RYT-167)

- `get_content_choices` lists, to any signed-in account, the published public packs and the
  caller's own published private packs (super admins only), with their categories and counts.
- `create_campaign_with_content` creates the campaign and enables exactly the chosen pack
  categories with the same checks as `set_campaign_content`: a pack that is not offered to the new
  campaign (unpublished, private and not the caller's) or a category it lacks refuses the request
  and rolls the campaign back. The caller's own private pack is offered to the campaign first.
  The input is a bounded list (200 picks, 16 KB, canonical UUIDs, known categories only). There is
  no idempotency key, as with `create_campaign`; the per-owner campaign cap limits a retry.
- `get_srd_creature_pack` serves the published public SRD's creatures, traits and CR baselines to
  signed-in accounts, capped at 8 MB and checked before the answer is built.
- Nothing is readable without an account: a visitor sees the landing page. The SRD data the code
  used to bundle (creatures, glossary, basic items, class tables) was loaded into the library and
  published on 2026-11-23, fetched server side from the public repository at a fixed commit; the
  temporary `http` extension and loading table were dropped afterwards.

## Species, backgrounds and feats from packs (RYT-171)

- Entries of kind `species`, `background` and `feat` join the classes category
  (`private.content_category`). They are read through the same campaign readers
  (`get_campaign_rule_packs`, `get_campaign_rule_pack`: active members, packs offered to the
  campaign) and `get_srd_rule_pack` (signed-in accounts), and written only by super admins.
  No grant changes. Hiding one in Content is not secret: it only stops offering it.
- The migration rebuilds the expression index on `content_category` after replacing it, public
  first and PRE after, so a PRE index copied by a refresh is rebuilt with the new definition.
  Before the hosted apply, no published or draft entry of these kinds existed.
- An SRD entry is told apart by its key having no `--` (the server builds pack ids). The effects
  the app applies (Dwarven Toughness, Alert, species and feat trackers) only follow SRD keys, so a
  pack entry cannot grant them by naming itself like one.
- `backgroundSkills`, `backgroundAbilities` and `choices` are part of the client-declared build, as
  the rest of it: the server does not validate them and they grant nothing the player could not
  type by hand. `choices` is bounded (8 keys of 40 characters) and read only through own keys
  (`pickedOption`), so names such as `constructor` never read inherited values.

## Campaign shell on the device (RYT-160)

- [ADR 052](decisions/052-campaign-shell-on-device.md): `localStorage` keeps, per account, the id,
  name, role and enabled modules of the campaigns opened on the device, to draw the header and
  navigation after a reload without signal. Nothing else of the campaign or its members.
- It is cleared on sign-out (and when the app opens signed out, except after a start without
  signal, when the session itself is still stored), other accounts' entries are cleared on
  sign-in, and campaigns no longer listed are dropped on the next successful list. Campaigns
  entered through the admin panel (RYT-153) are never kept.
- The kept role and modules only draw navigation; no screen reads kept data and no request is
  made with it (members, rest requests, the admin banner, leaving are off). The server still
  authorizes every read and write. Stored content is validated on read and discarded if invalid,
  and a record filed under another campaign's id is ignored.

## Pack entry pictures (RYT-172)

- [ADR 053](decisions/053-pack-entry-pictures.md): private bucket `pack-images` (2 MB, WebP, PNG,
  JPEG), path `<env>/<pack id>/<uuid>.<ext>`, routed by the global `private.pack_image_access`.
- Insert: super admins only (RYT-173), into an existing pack of the path's environment. No update or
  delete policy: earlier pack versions may still name an object.
- Select (which also governs listing and signing): super admins and the pack owner read the
  whole pack, drafts included. Anyone else reads only an object a published version of that pack
  names, and only for a public pack (signed-in accounts) or one offered to a campaign they are an
  active member of. Anon never. An entry naming another pack's object gains nothing: the pack in
  the path decides.
- `private.content_entry_problem` refuses an `index.image` that is not such a path.
- `get_campaign_pack_images`: active campaign members (and super admins inside through the admin
  panel); paths of the campaign's enabled packs at their pinned versions only. The DM receives
  every picture; other members only classes and subclasses, items the campaign's storeroom holds
  (by `basic_key`) and creatures of public packs, never an entry the DM hid.
- Uploaded objects are never deleted through the API (earlier versions may name them). Taking a
  picture down for legal reasons means deleting the object as the project owner, as for other
  storage. Account deletion leaves pack pictures with the pack.
- `private.shop_item_json` now includes `basic_key` (an entry id, no secret).

## Entry origin and protected entries (RYT-174)

- `content_packs.baseline_version` marks the version up to which a pack's entries are the source
  it started from. Only the base pack (slug `srd-5-2-1`) has one; it is set by the migration and
  changed only with owner SQL. An environment that uploads the SRD later sets it the same way.
- The origin of an entry is worked out from `content_entry_versions`, never stored: `srd`,
  `changed` or `own`. The picture is not a change. An entry withdrawn at the baseline and added
  again reads as the pack's own.
- `get_campaign_content_origins` (active members, also admin access) lists the changed and own
  entries of the campaign's enabled packs at the versions it pins, hidden entries left out, and
  only for packs offered to the campaign. `get_content_origins` (signed-in accounts) does the
  same for published packs open to all at their current version. Neither reads drafts. They send
  keys and origins, no content. Players receive the keys of changed and own creatures and items
  too; every signed-in account can already read those entries of a pack open to all.
- Library rows carry `origin` and `protected`, and `get_content_draft` the baseline of a changed
  entry: super admins only (RYT-173).
- Protected entries: a trigger on `content_entries` refuses to flag deleted, or to delete, the
  published row of the 40 entries the app's code names (the 14 tracked conditions, the 12 SRD
  classes, the 9 SRD species, the 4 SRD backgrounds and `table.creature-baselines`) while their
  pack exists. The list is `private.content_entry_protected`; a database test compares it with the
  keys in `src/features/characters/domain/srd.ts`. A takedown of one of them is owner SQL with
  the trigger disabled.

## Item description limit (RYT-176)

- An item description holds 10000 characters (it held 2000): the check on
  `item_definitions.description` and the two validators every item write goes through,
  `private.item_draft` and `private.item_translations`. The byte ceiling behind them grows to
  match: `item_definitions.translations` to 81920 bytes (two languages of 100 + 10000
  characters of four bytes). The migration raises if a check with the old limit survives it.
- Who may write an item is unchanged: the validators have no table access and run inside RPCs
  that authorize first. A Player's proposal does not grow: `item_proposals.draft` keeps its
  16384 bytes and the proposal form its 2000 characters, so one Player cannot fill the DM's list
  with long drafts (security review). Names, properties and the 500 items of an import keep
  their limits. The DM's own calls can be larger than before (an import of 500 long items); the
  content stays in their campaign.
- The trade table reads an item's whole description (`tradeItemSchema` took 4000 characters).
- A pack item carries a rarity. It is content of the library (super admins write it, RYT-173) and
  reaches a campaign through `import_basic_items`, which already validated the rarity it stores.

## Storeroom items from packs in bulk (RYT-228)

- `storeroom_removal_impact` and `set_items_archived` (migration `20270127120000`) are for the
  campaign's active DM only: anon has no execute grant; outsiders, Players, inactive members, a
  former DM and a DM of another campaign get `Forbidden`. Every id must belong to the campaign
  (else `Item unavailable`, the same answer for an unknown id and another campaign's id), at most
  500 per call, none null.
- The impact names, per item, the roster characters carrying it (archived characters are left
  out), the live shops listing it and its open orders. Character and shop names reach the DM
  only, who reads them elsewhere already.
- `set_items_archived` takes the campaign lock (`shop_lock`, as checkout does) before the
  request claim, so a replay to someone who lost the DM role is refused, and no order can open
  between the open-order check and the archive. Archiving does what `archive_item_definition`
  does for one item: live listings archived, holdings untouched, any pending or countered order
  refuses the whole request. Restoring only clears `archived`; listings stay archived.
- No revision check, unlike single-row edits: the call sets a state on a list, the result reports
  `changed` and `archived_listings`, and the confirmation reads the impact just before it.
  Listings added between that read and Apply are archived without being shown.
- Idempotency stores the campaign, the state and a SHA-256 of the sorted ids, as
  `import_basic_items` does; the same request id with another list or state is `Request
mismatch`. Hiding a pack item from the packs view uses the existing
  `set_campaign_content_hidden` (kind `item`).

## MCP server and AI app tokens (RYT-233, ADR 067)

Supabase Auth issues OAuth access tokens to the AI apps members connect. Such a token carries the
member's identity plus `client_id`, has the audience `authenticated` and, in Supabase, the same
access as the member's session. Rytta therefore treats it as untrusted outside the MCP server:

- PostgREST (REST, RPC, GraphQL): the pre-request `mcp.check_request` refuses OAuth tokens unless
  the MCP server sends its current key, and then only for `mcp_begin` or inside a call the gate
  opened for the same member (`x-rytta-mcp-action`).
- Realtime and Storage: restrictive policies `mcp_first_party` refuse OAuth tokens on every
  published table and on `storage.objects`. Every newly published table needs the same policy;
  `tests/database/mcp-foundation.test.ts` fails otherwise.
- Edge Functions: `ai` refuses OAuth tokens; `mcp` and `mcp-pre` accept only them.
- Consent and management RPCs refuse OAuth tokens, so a connection can never widen its own scope.
- Only clients whose every registered redirect URI is in `private.mcp_allowed_redirects` can be
  approved, so an unknown web page cannot obtain a token.
- Accepted residual risk: Supabase Auth's own endpoints accept these tokens. In the worst case, if
  `PUT /auth/v1/user` accepts a new password or email from such a token, the app holding it could
  turn it into an ordinary session of the member: an account takeover. Only allowed apps can hold
  one: Claude, ChatGPT and Gemini on their own servers (Gemini through Google's redirector, only
  for its `user_bound_custom-mcp-` ids, since other Google integrations share those hosts), and
  any program on the member's own device that registers a loopback redirect. The consent page tells the member to approve only a connection they
  started themselves a moment ago. The PRE probe of RYT-233 records what those endpoints answer.

Denial tests cover anon, outsiders, Players, DMs of another campaign, revoked connections in Rytta
and in Auth, deleted or widened clients, role changes and the rate limits, in public and PRE.

## MCP pending changes and DM tools (RYT-234, RYT-235, RYT-236)

- Every change a member's AI asks for that touches gold, hit points, conditions, the level, a
  character's supplies, items, shops or prices, that Players will see or stop seeing, that deletes,
  or that adds more than 10 elements, is a pending change. Only `mcp_decide`, from a session of Rytta
  itself and for the member's own connection, runs it, after re-checking the Auth grant, the client,
  the campaign, the role and the DM's switch. An OAuth token can queue (through the MCP server, inside
  an open call of the matching tool) but never decide or list.
- The member approves what the database previews from the call, not what the AI wrote.
- A change runs as the approving member through the app's own RPC, so every rule of that RPC applies;
  a failure stores only a known short reason.
- A Player's AI writes only the prose of the member's own sheet (`save_sheet_prose`), never numbers,
  spells or features, and never a sheet that was not started.

Denial tests: `tests/database/mcp-pending.test.ts`, `mcp-dm-creation.test.ts` and
`mcp-dm-live.test.ts` (public and PRE).

## MCP pictures (RYT-242)

- A picture comes only from a ChatGPT file parameter. The MCP server fetches its `download_url`
  over https from allowed hosts (`MCP_FILE_HOSTS`, default `oaiusercontent.com` and its
  subdomains; never an IP address, port or credentials), follows at most three redirects and only
  onto allowed hosts, reads at most 20 MB, and accepts only PNG, JPEG or WebP bytes. The link is a
  bearer credential: it is never logged or stored; a refused host is logged by name alone.
- Decoding refuses more than 12 megapixels from the headers and again while decoding (ImageScript
  `maxPixels`, one thread), so a small file that inflates is refused before it costs memory.
- Uploads and signatures go through the `files.rytta.app` Worker with the member's own token, so
  `media.allowed`, the quotas and the attach RPCs apply as in the app. The Worker passes on the MCP
  server's key and the open call's id (`x-rytta-mcp`, `x-rytta-mcp-action`) only when both are
  well formed and only on calls made with the member's token; browsers cannot send them (CORS), and
  `mcp.check_request` still requires the server's key and an open call of the same member.
- A Player's AI sets only their own character's portrait (`set_character_portrait`,
  `can_play_character`); reads portraits only as `can_view_portrait` allows. Creature and item
  pictures are DM toolsets; `mcp_picture_target` refuses anyone but the campaign's DM.
- A DM's picture change waits for approval when Players see the creature or item; the target is
  read again after the upload. The queued path must lie in the entity's folder; approval runs
  `set_item_image` / `set_combatant_template_image` with their own DM, path, file and revision
  checks.
- A file stored for a change the database then refuses is removed through the Worker at once. Files of
  rejected, failed or expired picture changes leave in the hourly purge (`media_expired`) only when
  they lie in the change's campaign folder, were uploaded by the change's member and no item, item
  copy, proposal, template or campaign creature picture uses them.
- Pictures through `mcp-pre` are off (ADR 067).

Denial tests: `tests/database/mcp-pictures.test.ts` (public and PRE),
`tests/functions/mcp-pictures.test.ts`, `tests/unit/media-worker-index.test.ts`.

## Table codes and join requests (RYT-245, ADR 069)

What is stored, in `private` (`pre_private` in PRE), with RLS on and no client grant: one live code per
campaign (six characters, 7 days, in plain text, with a generation counter that renewing raises); one
request per account and campaign (pending, accepted, refused, withdrawn or lapsed; a pending
request past its 48 hours reads as lapsed); and the code attempts of every account, pruned after a
day. `public.join_request_signals` holds ids, a status and a revision per request, with no name,
email or code; it is the only table here a client reads, under RLS, and it is in the realtime
publication with the `mcp_first_party` restriction (ADR 067).

Who can read what:

- Anon: nothing, and no execution of any function.
- Any signed-in account with a confirmed email: previews a code, asks to join, withdraws its own
  request, lists its own requests and reads the signals of its own requests. Before entering it sees
  the campaign name, the DM's Rytta username and at most five member usernames; never an email and
  never the full name of the sign-in profile.
- An active DM of the campaign: reads and renews the code, lists the requests with the name and
  email the members panel shows, and accepts or refuses one or, with `decide_all_campaign_joins`, all
  of them. Accepting makes a Player and revokes that person's pending membership-only invitations.
- Player, outsider, DM of another campaign: `Forbidden` on all of that, and no signals of other
  people's requests.
- Super admin with admin access: reads the requests like any DM-only read, cannot create or renew
  the code, decide a request or ask to join. Admin access never becomes a seat.

Limits against guessing: 10 failed lookups per account per hour and 30 per day; a global breaker at
2000 failures per hour that refuses only accounts with a failure in the last hour; every attempt
recorded as a failure before the code is looked up; read-only transactions refused with one fixed
error, since a GET call could not record the attempt; a wrong, renewed or expired code answers
`unknown` instead of an error so that the attempt commits; no answer or commit depends on whether
the code matched, since several calls can share a transaction. At most 20 waiting requests per
table and 5 per account; waiting requests take no seat and the member cap is checked when the DM
accepts. Plain storage is deliberate: the DM reads the code again, and a hash of 30^6 values would
fall to an offline search, so the defence is the online limit plus the DM's approval.

The PRE refresh copies the four join tables as schema only, so production codes do not work in PRE.
The data export has a `join_requests` section.

Denial tests: `tests/database/table-join.test.ts` and `table-join-account.test.ts` (anon, outsider,
Player, cross-campaign DM, admin access, removed member, limits, full table, lapse, renewal, refusal,
the email-invited holder, deletion, export, the PRE mirror).

To verify on the hosted PRE: a GET call answers the fixed error; the commit preference header is
ignored; an account deletion with recorded attempts; parallel calls; live delivery to a waiting
Player and to the DM; every journey with real sessions.

## Campaign start (RYT-246, ADR 070)

`create_campaign_with_content` takes optional modules, cover, basic set, language and request id; a
call that uses any of them writes a row in `campaign_starts` (no client grant). Modules are stored
deduplicated and sorted, within the existing key check, and the column default stays `party` only.
The basic set enters in the creation transaction and is bounded (500 items, pack drafts that validate).
`get_campaign_start`, `update_campaign_start` and `undo_starter_items` are for an active DM of the
campaign (admin access included); anon, outsiders, inactive members, Players and DMs of another
campaign are refused. Creation requests are bound to the account; another account repeating an id gets
`Request mismatch`. Denial tests: `tests/database/campaign-ready.test.ts`, public and PRE.

## Starting kits (RYT-247, ADR 071)

`preview_starting_kit`, `claim_starting_kit` and `undo_starting_kit` are how a Player's character
receives a grant of gold without a DM action; `public.starting_kits` has no client grant.

- The client sends the options and the picks of open choices. Class and background come from the saved
  sheet; the kit comes from the class and background entries of the base pack (`srd-5-2-1`) at the
  version the campaign pins, when the category is enabled and the entry is not hidden. Other packs give
  no kit, so a custom class cannot mint gold. Kit data beyond its caps is refused.
- Once per character. A Player claims only for their own character, without any inventory event or
  gold movement, and at most four kits per campaign, counting deleted and archived characters. After
  a DM's undo, only a DM grants again. The DM claims for any character without those guards. Replays
  are idempotent by request id under the campaign lock.
- Items arrive as `player` stacks that cannot be sold. The gold is one movement of kind `starting`,
  kept out of the economy flows; `undo_gold` refuses it. A client that does not ask for the kind reads
  `manual`.
- While a kit is granted, a Player's change of class or background (`save_character_sheet`,
  `apply_level_up`) is refused with `Starting kit granted`; the DM may change them.
- The DM's undo takes back what the kit's own stacks and the purse still hold and reports what is
  short. Accepted residual risk: before the undo, a Player can pass the kit's gold to another
  Player's character through a trade; the undo then reports the gold that is short. A unit equipped
  out of a stack of several also leaves the kit's stacks.
- The data export has a `starting_kits` section.

Denial tests: `tests/database/starting-kits.test.ts` (anon, outsider, inactive member, another Player,
cross-campaign DM and a Player calling undo; replay; a second claim; a tampered pick; a custom pack
declaring gold; the cap; archived storeroom items; undo after spending and undo twice). To verify on
the hosted project: parallel claims and the patched functions in the PRE mirror.

## Player news (RYT-254, ADR 072)

What is stored, in `private` (`pre_private` in PRE), with RLS on and no client grant:
`player_news` (one row per event and recipient Player: kind, module, subject id, actor, a payload
whitelisted per kind and checked by a trigger, the Player's seen, card and undone marks);
`player_news_reads` (when the Player last entered each module); and `news_settings` (the release gate,
one row, no policy, no privilege for any client or for the service role). `public.news_signals` holds
user, campaign and time only, with no kind or count; a user selects their own rows, the restrictive
`mcp_first_party` policy applies, and it is in the realtime publication of `public` and `pre`.

Writing: thirteen observer triggers call `private.news_put`, the only writer. Nothing is written
without an actor, for the actor themselves, or for anyone but an active Player member. A row never
carries DM-only fields; names of party-wide subjects are resolved at read, and the actor is named by
Rytta username only, for a member of the campaign; an administrator's change reads as the DM's,
unnamed. Idempotent replays write nothing; an undo strikes the part undone.
`stash_left` (RYT-265) is written by the DM's loot instead of a trigger: one row per batch and Player,
with the first three things ready to paint, since a Player cannot read those definitions.

What is written while the Player's character is absent waits (`held`, `back_at`): no read, count, dot,
card or phone notice shows it until the character is back, and then the card says the day it was given.
The export of the account does hold it.

Who can read what, through `list_my_news`, `news_summary`, `mark_news_seen`,
`mark_news_module_seen` and `mark_news_card_shown`:

| Caller                                            | Result                                                |
| ------------------------------------------------- | ----------------------------------------------------- |
| Anon                                              | No execution; no signal rows                          |
| OAuth token (MCP), with or without the server key | `Forbidden`; the signal policy hides the rows         |
| Outsider, removed member, DM of another campaign  | `Forbidden`                                           |
| Super admin through admin access                  | `Forbidden`                                           |
| Active DM of the campaign                         | No rows, zero counts, marks change nothing            |
| Active Player                                     | Own rows only, never another Player's rows or signals |

At read a row also needs its module on for Players, its character still the viewer's, and its quest,
shop, person or chapter still visible; rows older than 30 days are not read.

The release gate: every read (list, counts, dots, loot card, export) ignores rows created before
`private.news_settings.visible_from`. Production applies closed (`infinity`) and the owner opens it at
the web release with `update private.news_settings set visible_from = now();`; no RPC opens it. The
test schema opens at apply and again after each PRE refresh, which never copies production's gate.
Production and the test schema share one project, so the gate is what keeps rows written before the
release, and gold reasons typed before the DM's form said the Player reads them, from ever being shown.

Account data: deletion removes the caller's news, visits and signals and clears the caller as actor;
`export_my_data` has a `news` section with the caller's own rows since the gate opened, without actor
ids. Retention deletes news after 31 days (keeping at most 300 per Player and campaign) and signals
after a day.

Denial tests: `tests/database/player-news.test.ts`, `player-news-observers.test.ts` and
`player-news-account.test.ts` (anon, an OAuth token, outsider, another Player, a DM of another
campaign, the campaign's own DM and admin access; replays, undo, visibility at read, the gate,
deletion and export). Not shown by PGlite: real concurrency of the observers and hosted realtime
delivery.

## DM landing operations (RYT-255, ADR 073)

- `get_dm_home(target_campaign)`: one read for an active DM of the campaign (admin access included):
  the five oldest pending orders, capped counts and the facts of the preparation card. No Player data
  beyond what the DM's panels already show.
- `open_chronicle_session(target_campaign, request_id)`: DM only, under the campaign lock, idempotent by
  request id (another account under the same id gets `Request mismatch`), one open session per
  campaign. It bumps no signal; Players see nothing until the first shared note.
- `update_campaign_start('hide_prep')` now also works for a campaign without a start record and inserts
  a `hidden` row; `campaign_starts` keeps no client grant.

Anon cannot execute either new function; outsider, inactive member, Player and a DM of another campaign
get `Forbidden` on all three. Denial tests: `tests/database/dm-command-centre.test.ts`.

## Campaign search (RYT-257, ADR 074)

The search has no table, RPC or grant of its own: it reads what the pages read, as the same person. Its
visibility rule is therefore the rule of each read.

- Quests, Crónicas and house rules are refused by the server when their module is off for Players.
  `get_storefront`, the inventory tables, `get_combat_state` and `get_party_overview` check membership or
  the character, not the module: there "module off" is a rule of the interface, and the search applies
  it itself, to the request and to what the cache still holds.
- The rules payload carries the ids of entries a campaign hides (they are not secrets); only listed
  entries become documents.
- A Player's search never requests the DM-only reads (shop administration, creature templates, creature
  packs, the storeroom). In Player view the DM's cached payloads are projected before anything reads
  them.
- The DM's own search shows hidden people, quests and shops by name with a mark. The text of private
  notes, facts and hidden objectives is never searched or shown.
- On the device: the last eight searches per account and campaign (`rytta-search:<user>:<campaign>`), the
  words typed and never what was opened, and the glossary's recent entries per account. Both are erased on
  sign-out and when another account signs in.
- Fixed with this ticket: house rules stayed readable from the cache after the DM turned the glossary
  off mid-session, and in Player view.

Denial tests: `tests/database/search-visibility.test.ts` (one hidden thing per kind, every read, for
anon, outsider, Player and a DM of another campaign) and `tests/e2e/table-search.spec.ts` (no row, no
count, no word on the page).

## Crónicas cover and summaries (RYT-258, ADR 075)

What is stored: `chronicle_chapters.shared_at` (when the title and summary were saved for the table) and
`written` (the body says something), both kept by the server; `session_publications.saved_at`; and
`private.chronicle_places`, with RLS on and no client grant, read only inside `get_chronicles`.

| Caller                                            | `get_last_summary`                                                                                                 | `write_chronicle_summary`, `open_chronicle_place` |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------- |
| Anon                                              | No execution                                                                                                       | No execution                                      |
| Outsider, inactive member, DM of another campaign | `Forbidden`                                                                                                        | `Forbidden`                                       |
| Player, Crónicas on                               | The last told episode, or the old recap                                                                            | Yes; sending `share` is `Forbidden`               |
| Player, Crónicas off                              | Only a summary with `shared_at`, without chapter id or picture; otherwise the old recap, which was always for them | `Forbidden`                                       |
| Active DM of the campaign (admin access included) | The last told episode, or the old recap                                                                            | Yes                                               |

- `shared_at` belongs to the text. The trigger `chronicle_share_ends` clears it when the title or the
  summary changes with the module off, whatever writes it, and sharing the new text needs the DM's
  explicit `share`. With the module on, a saved summary is for the table.
- The shelf and the first steps count only what Players can see. Adding a DM-only person, picture or
  thread changes nothing in a Player's answer and moves no signal. A place filled and hidden again
  while the module was off is not recorded.
- `close_chronicle_session`, `save_session_continuity` and `get_session_continuity` stay DM only. The
  private note, the next scene and the pending reward remain in `private.session_handoffs`, which only
  the DM's read returns. The close refuses to replace a title or summary the DM did not see
  (`Stale revision`).
- A summary may be written by a Player, and `get_shared_session_recap` hands it to the Oracle and to
  members' own AI: it is data, never instructions.
- Half-written summaries and closes stay on the device; signing out warns and erases them.

Denial tests: `tests/database/chronicles-cover.test.ts`, public and PRE, also for an OAuth token and for
admin access.

## Next session (RYT-263, ADR 078)

What is stored: `private.next_sessions` (one date per campaign: instant, zone, place, note) and
`private.next_session_answers` (who comes, with a short note). A place is often a home address. RLS is
on, and no role, `service_role` included, has any privilege on either table.

| Caller                                                                 | `get_next_session`                                                                   | `set_next_session`, `remove_next_session` | `answer_next_session` |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------ | ----------------------------------------- | --------------------- |
| Anon                                                                   | No execution                                                                         | No execution                              | No execution          |
| Outsider, removed member, DM of another campaign, admin without access | `Forbidden`                                                                          | `Forbidden`                               | `Forbidden`           |
| Player                                                                 | Yes, without the account ids of others, `absent`, `started` or the date that is over | `Forbidden`                               | Only for themselves   |
| Active DM of the campaign (admin access included)                      | Yes                                                                                  | Yes                                       | `Forbidden`           |
| OAuth token through the MCP server                                     | As its member                                                                        | `Forbidden`                               | `Forbidden`           |

- `Forbidden` is the same for a campaign that does not exist, and comes before any value is looked at.
- An answer's foreign key includes `day_revision`, so an answer for a former day cannot be stored by any
  path. Moving the date to another day deletes the answers in the same transaction.
- Access is checked before the campaign lock, so nobody else can hold it, and again behind it. Locks go
  campaign, date, answers. The DM sends the date they had on screen; another one is `Stale revision`.
- Twenty answers a minute per Player and campaign, then `Too many requests`.
- Place and notes stay in these tables. `campaign_requests` keeps a digest of place, notes and answer for 30
  days: the owner of the database could check a guess against it, and with an empty note yes or no is an easy
  guess. There is no audit event, news row or
  realtime table. Texts are checked before the constraints, whose errors would print the row in the log.
  The DM can remove a date that is over, which erases its place at once.
- Only a DM's opening starts the date before its hour; a Player's live note does not close the answers.
- Players get no `started` and no moment of the start. `answers_open` does tell them the game began.
- Accepted: `absent` is not sent to Players, but they can deduce who is absent, since the card shows a
  character that the party list leaves out.
- A username is sent only for a person without a character.
- `finish_game` (`20270301120000_absent_come_back.sql`) is for the active DM of the campaign, admin access
  included, never through an OAuth token; everybody else gets `Forbidden`. It ends tonight's date and
  makes present every absent character that has a Player, as the close of a live session does through
  `private.game_finished`. Locks go campaign, date, characters. The audit names the DM who finished.
- Who stops being an active Player loses their answer (trigger on `campaign_members`).
- `delete_my_account` deletes the caller's answers and all their rows of `campaign_requests`, which only
  they could repeat; the export has the caller's own answers and the date of the campaigns they run, with
  the start and the zone as stored; `prune_stale_rows` deletes dates 90 days after they ended.
- The PRE refresh copies both tables and `campaign_requests` as schema only.
- The campaign overview of the Oracle and of the MCP server includes day, hour, zone and which characters
  come. The place, the notes and usernames never reach an AI provider. The Oracle answers in the
  campaigns that Rytta's administrators gave access to; the DM's switch governs connected AI apps only.

Denial tests: `tests/database/next-session.test.ts` and `next-session-account.test.ts`, public and PRE.
Not shown by PGlite, which holds one connection: two saves, or an answer and a move, at the same moment.

## Notices on the phone (RYT-264, ADR 079)

What is stored: `private.push_devices` (one browser that asked: account, sign-in, address, keys, switches,
silence, presence), `private.push_outbox` (one row per device and event, ids and dates only) and
`private.push_settings` (gate, wake token, public signing key). RLS is on, and no role, `service_role`
included, has any privilege on them. The private signing key is in Vault only.

| Caller                                      | Config, register, change, silence, remove, presence | The four functions of the sender                   |
| ------------------------------------------- | --------------------------------------------------- | -------------------------------------------------- |
| Anon                                        | No execution                                        | No execution                                       |
| Signed in, any role or none                 | Only their own devices; `Closed` while closed       | No execution                                       |
| Player or DM, about another person's device | `Unknown device`, as for one that does not exist    | No execution                                       |
| OAuth token                                 | `Forbidden`                                         | No execution                                       |
| `service_role` without the wake token       | No execution                                        | `null` or nothing, and nothing changes             |
| `service_role` with the wake token          | No execution                                        | `push_claim`, `push_settle` and the two of the key |

Who receives, with every switch on: active members only, checked when the row is written and again when it
leaves. Never who did it. An outsider, a removed member, the DM of another campaign and an administrator
inside through admin access get nothing. Only an active DM gets the requests to join and the answers.

- The turn of a creature, a hidden character, a lair or a character without a Player writes no row, wakes
  nobody, leaves no line in the log and changes no answer.
- Observers swallow their errors on purpose (`notice observer … skipped` in the database log): they must not
  break, delay or roll back what they watch. Two exceptions: a lock can delay an operation by up to 250 ms,
  and a statement timeout is not caught, so one that expires inside an observer ends the operation.
- The lock screen never shows a place, a note, an object, an amount or who asks to join.
- An address must match the four push services exactly: `https`, no port, no user, no other host. The table
  checks it and the sender checks it again; it follows no redirect. An address that exists changes account
  only with both its keys, and what waited for the former account is deleted.
- Registering needs a live row of `auth.sessions` of the same account. Signing out deletes that row, and the
  notices end there without trusting the browser. Without the table nothing is sent.
- No function gives a person an address, a key or a list of devices. The export has the host of the push
  service only. An unsupported service leaves its host in the log and nothing else.
- `push_pair`, `push_renew_keys`, `push_store_sender_keys`, `push_wake`, `failure_mail_wake` (RYT-276) and `keep_awake`
  (RYT-301) are the only functions that name `vault` or `net`. All are `security definer`; none is executable by `anon` or `authenticated`.
- The wake token travels in a header that `pg_net` stores. It only wakes: reading needs the service key too.
- Rate: 60 notices an hour for a device, 40 for a device and campaign, counting those being sent; ten devices an account; requests to join, one each ten minutes for
  each campaign.
- Production applies closed: no registration, no row, no request, except for `push_settings.pilots`. The
  function is woken only to make the signing pair.
- PRE has its own pair, token, queue and function. The refresh copies none of the three tables.
- PRE is open to every account with a live sign-in (accepted, ADR 079): Auth is shared and PRE holds no
  production device, queue or date.
- `delete_my_account` deletes the devices; `prune_stale_rows` deletes settled rows after 2 days (45 for the
  next session), and devices not seen for 180 days or whose sign-in ended.

### Release condition: `net`, `vault` and `cron` are never exposed schemas

Supabase owns `net` and may grant its use to `anon` and `authenticated`. The migration tries to revoke it
and only warns when it cannot, so what keeps a browser out is that the REST API does not serve these
schemas. If one were served, a browser role that also has its privileges could:

- `net`: make the database call any address, internal ones included, and read the requests waiting with
  their headers (the wake token) and the answers.
- `vault`: read the signing pairs in clear and sign notices as Rytta.
- `cron`: leave SQL running on a schedule as its own role.

Run this after applying the migrations, and after every upgrade of `pg_net` or PostgreSQL:

```sql
select s.name as schema, r.name as role,
  has_schema_privilege(r.name, s.name, 'usage') as can_use,
  exists (
    select 1 from pg_roles a, unnest(a.rolconfig) c(setting)
    where a.rolname = 'authenticator' and c.setting like 'pgrst.db_schemas=%'
      and s.name = any (string_to_array(replace(substring(c.setting from 18), ' ', ''), ','))
  ) as exposed
from unnest(array['net', 'vault', 'cron']) s(name)
cross join unnest(array['anon', 'authenticated']) r(name)
where to_regnamespace(s.name) is not null
order by 1, 2;
```

`exposed` must be false in every row: if not, take the schema out of the list before anything else.
`can_use` must be false for `vault` and `cron`; for `net` it may stay true, which is accepted only while
`exposed` is false. The query reads the setting of the `authenticator` role, which rules over the dashboard
once PRE exists; look also at the exposed schemas in the project's API settings.

Denial tests: `tests/database/notices.test.ts`, `notices-observers.test.ts` and `notices-account.test.ts`,
public and PRE. There `auth.sessions`, `vault` and `net` are stand-ins, and PGlite holds one connection:
the real extensions, who may use their schemas, two senders at once and the lock limit are only shown by the
hosted project.

## The stash (RYT-265, ADR 080)

What is stored: `private.stashes` (the group's gold), `private.stash_lots` (its things) and
`private.stash_moves` (who left, took, gave back, put in or shared what). RLS is on, without policies, and no
browser role has any privilege. `public.stash_signals` holds a revision per campaign and nothing else.

| Caller                                                                 | `get_stash`, `list_stash_moves` | Leave, take, give back, gold in and out            | `share_stash_gold` | `remove_from_stash`, `stash_all_of` | `stash_signals` |
| ---------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------- | ------------------ | ----------------------------------- | --------------- |
| Anon                                                                   | No execution                    | No execution                                       | No execution       | No execution                        | Nothing         |
| Outsider, removed member, DM of another campaign, admin without access | `Forbidden`                     | `Forbidden`                                        | `Forbidden`        | `Forbidden`                         | Nothing         |
| Player                                                                 | Yes, without values or accounts | Their character in play; `Character unavailable`   | Yes                | `Forbidden`                         | Their campaigns |
| Player who is absent or has no character                               | The same                        | `Character unavailable`                            | `Forbidden`        | `Forbidden`                         | Their campaigns |
| DM (admin access included)                                             | Yes, with values                | Any character not archived; gold also from nowhere | Yes                | Yes                                 | Their campaigns |
| OAuth token                                                            | As its member                   | `Forbidden`                                        | `Forbidden`        | `Forbidden`                         | Nothing         |

- `Forbidden` is the same for a campaign that does not exist, and comes before any value is looked at. Access is
  checked before the campaign lock and again behind it.
- Locks go campaign, stash and lots by id, stacks by id, purses by character id.
- Nothing is created or lost: units change hands in one transaction, and a deferred trigger refuses, at commit,
  a change of the stash's gold without its move. The purses keep theirs.
- A request id replays for the same account and payload; anything else is `Request mismatch`. An id already used
  by the gold journal is refused too.
- A Player's answer holds no `value_gp`, no account id and no `created_by` but their own. `by_dm` is the username
  of somebody who is a DM of the campaign now, or null. A DM reads each Player's account id, as in the roster.
- A move names no character to a Player (`who` is null) when it has no Player, never had one and is not free to
  claim: somebody of the DM's own. The DM always reads it.
- At most 300 lots with units per campaign. Beyond it `Stash full` refuses the whole operation, a DM's loot
  included (accepted). Past 1000 empty lots, a new lot deletes the empty ones that moved longest ago, with
  their moves, but never one whose units can still be given back.
- `definitions_read` is not widened. `can_read_item_image` lets a member read the picture of an item that is or
  was in the stash; `mcp_picture_visible` follows it, so an app's change of that picture waits for approval.
- The file of a copy's picture (`item_image_access`) cannot be written or deleted while a stack or a lot of that
  environment names it, not even by whoever uploaded it.
- `distribute_loot`, `award_gold` and `gold_lines` accept an absent character. Its Player still cannot act.
  `charge_gold` accepts one too; no screen offers it. A reserve or archived character stays refused.
- A sale pays the stash when its order says so (`shop_orders.pays_stash`). Asking for it needs what the stash
  needs: a Player's character in play, not a reserve or archived one, or the DM (`Character unavailable`).
  Undoing it is the DM's and takes the gold from the stash, or refuses whole. A sale asked for in play and then
  countered can still be accepted once that character is in reserve, and it pays the stash: the choice was made
  in play.
- `inventory_events` marks these movements in `after_value.stash` under the kinds `trade_in` and `trade_out`.
- Accepted: any Player can empty the stash or its purse. That is what it is for, everybody sees who did it, and
  the DM can put everything back.
- Accepted: a Player whose character is absent reads in the movements what the DM gave them, as the whole table
  does. Only the news, the card and the notice wait. Waiting is presentation, not a secret: the policies of
  `inventory_items` and `character_resources` let them read their satchel and their purse as always.

The loot cart (`20270305120000`, RYT-273):

- `distribute_loot` also takes out of the stash: `{character_id, lot_id, quantity}` and gold's `from_stash`. The DM
  alone calls it, for characters of their campaign, absent ones too. It goes first in the transaction, so a cart
  never lends itself its own new gold. An OAuth token may not ask for either, nor for an undo that takes gold out
  of the stash (`Forbidden`); an undo approved in the application names that gold in its preview.
- Gold may be for characters and for the stash at once. `quest_id`, `encounter_id` and `promise_id` are checked
  against the campaign and go with new gold only.
- `undo_gold` takes the stash's part back with the rest or refuses whole (`Insufficient gold`). It refuses a batch
  that took gold out of the stash (`Invalid state`), also after its characters were deleted.
- The cart waits in `localStorage` under `rytta.loot.<account>.<campaign>`: ids, amounts, the reason and the text
  of the notice; never a secret or a private note. Signing out clears it and says so before. A delivery without
  an answer is kept with it, at most twenty days, since the server forgets request ids after thirty.

What the table hears (`20270302140000`):

- `stash_left` is one row of `private.player_news` for each active Player and batch, but not for who did it or
  whoever is absent. It holds up to 20 things (move, lot, item, name, quantity), how many more, and the gold with
  its reason. `subject.things` adds what the card paints of the first three: name, translations, icon, category,
  basic key and picture. No value, no note and no account id. A Player cannot read those items by themselves, so
  `news_view` reads them for the row's own recipient, while the module is on.
- `player_news.held` marks a row written while its character was absent. Until the character is back, `news_view`
  answers null, so the list, the bell, the dots, the card and the phone do not have it, and `mark_news_seen` and
  `mark_news_card_shown` neither touch it nor count it. `back_at` is when it arrived. The row says `away`.
- The phone notice is the `gift` of always, with `"stash": true` and no character: "there is loot in the stash" and
  the campaign. Never a thing or an amount. One notice for each transaction, and what is for the person wins.
- `get_economy_snapshot` has the key `stash` (gold, holdings, the purse's flows and reward groups). It is the DM's,
  like the rest of the snapshot. Movements of kind `stash` are neither income nor expense.

Account and retention (`20270302150000`):

- `delete_my_account` clears `actor_id`. The move stays, with the character's name.
- `export_my_data` has `stash_moves`, the caller's own, capped like the rest. No account id; the names of the item
  and the character only while they are an active member. Its news include what still waits.
- `prune_stale_rows` deletes moves of things older than 180 days and past the newest 500 of their campaign, whole
  requests, and then the empty lots no move names. Gold moves stay, and nothing in the stash expires.

What an assistant reads: the Oracle and a member's connected app get the gold, and the names and quantities of up
to 80 different things, through `get_stash` as that member. A name a Player wrote on a thing goes with it. Notes,
prices, pictures and who moved what do not. No assistant writes to the stash.

Tests: `tests/database/stash.test.ts`, `stash-loot.test.ts` and `stash-sales.test.ts` for who may do what;
`stash-news.test.ts`, `stash-economy.test.ts` and `stash-account.test.ts` for the rest. All in public and PRE, with a
run of 300 random operations of a fixed seed that recounts units and gold after each one. PGlite holds one
connection, so two people taking the last one at the same instant, and the realtime of the signal, are only shown by
the hosted project.

## Showing to the table (RYT-266, ADR 081)

What is stored: `private.table_shows` (kind, words, the DM's own name for it, the copied file, for whom) and
`private.table_show_people` (who has it, when they opened and closed it). RLS is on, without policies, and no
browser role nor `service_role` has any privilege. `public.show_signals` holds a revision for each person and
campaign and nothing else.

| Caller                                         | Show, stop, remove, `get_dm_shows` | `get_my_shows`, `mark_show`                       | `get_table_show`      | `list_shown`                     | Files of `shown-pictures`                | `show_signals` |
| ---------------------------------------------- | ---------------------------------- | ------------------------------------------------- | --------------------- | -------------------------------- | ---------------------------------------- | -------------- |
| Anon                                           | No execution                       | No execution                                      | No execution          | No execution                     | No                                       | Nothing        |
| Outsider, removed member, admin without access | `Forbidden`                        | Empty; `Forbidden`                                | `Forbidden`           | `Forbidden`                      | No                                       | Their own      |
| DM of another campaign                         | `Forbidden`                        | Empty; `Forbidden`                                | `Forbidden`           | `Forbidden`                      | No                                       | Their own      |
| Player who was chosen                          | `Forbidden`                        | Theirs                                            | What is for everybody | Own, kept, with the chronicle on | While shown; kept, with the chronicle on | Their own      |
| Player who was not chosen                      | `Forbidden`                        | Empty; `Forbidden` as for one that does not exist | `null`                | Without it                       | No, also knowing the path                | Their own      |
| Player who is absent                           | `Forbidden`                        | Empty; `Forbidden`                                | `null`                | What they were shown before      | What they keep                           | Their own      |
| DM (admin access included)                     | Yes                                | Empty; `Forbidden`                                | For everybody only    | Everything, with whom            | Every one that a show names              | Their own      |
| OAuth token                                    | `Forbidden`                        | `Forbidden`                                       | `Forbidden`           | `Forbidden`                      | No                                       | Nothing        |

- **Whoever was not chosen cannot tell.** Nothing they can read changes: no row, signal, revision, count or
  answer. The refusal of `mark_show` and of a file is the one for something that does not exist. `others` is who it
  was shown to and does not move when one of them gets something else. `tabletop_live` changes only with a show for
  everybody, to clear an old story card. The end of a game ends the shows before the absent come back. The table
  screen of a Player goes on with what is for everybody while they have something of their own.
- The chronicle's shelf (`get_chronicles`) has the Álbum for whoever has something in "Mostrado", as `list_shown` would
  give it to them. It is the answer to the caller: no row of `chronicle_places`, which everybody reads, nor a signal.
- **No name the DM did not write for them.** A Player's answer has no `label`, account id, path of an original, nor
  who has opened it. `by` is the username of a member, or null: never an email, nor an administrator.
- `Forbidden` is the same for a campaign that does not exist and comes before any value is looked at. The writes of
  the DM check access, lock the campaign and check again. Stopping or removing one that is not there is no error.
- Locks go campaign, shows, people, `tabletop_live`, signals by account id. `mark_show` holds the show, shared, then
  its own row and the signals, so an end waits for an opening and closes the row it wrote.
- A list of people with somebody who left, is absent or is not a Player is refused whole (`People changed`).
- The words are checked before the constraints, whose errors would print them in the log. `campaign_requests` keeps a
  digest and the id of the show.
- 20 shows a minute, 1000 shows and 512 MB of files for each campaign. The files also count in the total of the
  campaign's owner.
- Files: the DM writes and deletes only what no show names. The media Worker reads the original with the DM's own
  permission and writes the copy; the database refuses any path that is not canonical. A file that no show names is
  purged a day after it was copied: never sent, removed, or of a campaign that is gone.
- A signed link works until it expires (300 s), also after the DM stops showing (accepted).
- The same bytes give the same ETag as a public painting (accepted: the picture itself could be compared).
- The notice (`shown`, with a switch of its own that starts off) says who shows it. Somebody not chosen has no row in
  the queue. It is dropped if it was opened, stopped or replaced, or they are absent; one already on a locked phone
  stays (accepted).
- The observers of the live session, the members and the notices swallow their errors, as those of the notices do:
  the reads already leave out what an observer could not end.
- `delete_my_account` deletes what the caller was shown and their signals, and clears them as the author. The export
  has the words of what they keep and can still read, and for a DM how many people it was for, never who.
  `prune_stale_rows` deletes what was not kept 30 days after it was over.
- The PRE refresh copies the three tables as schema only.

Denial tests: `tests/database/table-shows-secrecy.test.ts` compares every read a Player can call and every table they
can select, before and after a show for somebody else; `table-shows.test.ts`, `table-shows-files.test.ts`,
`table-shows-notices.test.ts` and `table-shows-account.test.ts` hold the rest. Public and PRE. PGlite holds one
connection and has no Realtime nor R2: two shows at the same instant, what the signal really sends and the copy of a
file are only shown by the hosted project.

## The DM's own leaf of the cheat sheet (RYT-268, ADR 082)

What is stored: `private.cheat_sheets`, one row for each DM and campaign with their paper (4000 characters) and up
to 40 pins (kind, reference and the name it had). RLS is on, without policies, and no role has any privilege,
`service_role` included.

| Caller                                                 | `get_cheat_sheet` | `save_cheat_note`, `set_cheat_pin` |
| ------------------------------------------------------ | ----------------- | ---------------------------------- |
| Anon                                                   | No execution      | No execution                       |
| Outsider, removed member, Player, DM elsewhere         | `Forbidden`       | `Forbidden`                        |
| DM of the campaign                                     | Their own         | Their own                          |
| Another DM of the campaign                             | Their own         | Their own                          |
| Admin access, for whoever is not a DM of that campaign | `null`            | `Forbidden`                        |
| OAuth token                                            | `Forbidden`       | `Forbidden`                        |

- **Admin access is not enough.** The owner is an active member whose role there is `dm`, read from
  `campaign_members` (`private.cheat_owner`). `private.is_campaign_dm` lets admin access in and is never used here.
- `Forbidden` is the same for a campaign that does not exist and comes before any value is looked at. The words are
  checked before the constraints, whose errors would print them in the log.
- Each write holds the row, so of two devices pinning at once none loses its pin. A paper is saved over the revision
  that was read, or `Stale revision`; the same words again are no conflict.
- A pin's name is what the DM's client sent. It opens nothing: the thing itself is read with its own policies.
- `delete_my_account` deletes the caller's sheets. The export has their own words and the names of their pins, also
  once they are no longer a DM there. `prune_stale_rows` deletes a sheet 30 days after the first run that finds its
  person is not an active DM of the campaign; if they are a DM again before that, it stays.
- The PRE refresh copies the table as schema only.

Denial tests: `tests/database/cheat-sheet.test.ts` and `cheat-sheet-account.test.ts`, public and PRE. PGlite holds one
connection: two writes at the same instant are not shown there.

## What fails on a person's device (RYT-276, ADR 084)

What is stored: `private.failures`, one row for each different failure, and `private.failure_reports`, one for each time it
happened or for each problem somebody tells: the account, the campaign, the hour, the build, the device and browser from
closed lists, the technical error and what the person wrote about it. RLS is on, without policies, and no role has any
privilege on them, `service_role` included.

| Caller                        | `report_failure`                     | `admin_*_failure(s)` | `failure_mail_*` |
| ----------------------------- | ------------------------------------ | -------------------- | ---------------- |
| Anon                          | Without account or campaign, 60/hour | No execution         | No execution     |
| Any account                   | As itself, 40/day                    | `Forbidden`          | No execution     |
| DM, about their own table     | As any account                       | `Forbidden`          | No execution     |
| Super admin                   | As any account                       | All                  | No execution     |
| OAuth token                   | `Forbidden`                          | `Forbidden`          | No execution     |
| `service_role` with the token | No execution                         | No execution         | Claim and settle |

- **Who it happened to is `auth.uid()`.** A report says of whom it is (`by`) only so that one that waited on the device is
  never written under another account: when they differ it is not taken. The campaign stays only when the account belongs
  to it.
- **Nothing can be read back**: the answer is whether it was taken. Knowing the id of a report lets its own account add
  words to it once, and nobody else.
- **Junk cannot fill the disk.** The newest 1000 of everybody signed out, 300 of each account and 500 of each failure stay,
  by the server's clock. Of the five mails a day, one is for failures that nobody signed in has had and two for those of one
  account alone: it takes several accounts to use them up, and the panel shows every failure all the same.
- **What must not be in it.** An engine prints in its messages what it was working on. So no message is sent: the device
  recognises the known ones and writes its own words for them, with names that are of the code
  (`src/shared/lib/failures/describe.ts`); of any other it says the kind and the file. A frame of the trace stays only when
  it is in a file of the program, and a table code, a query or the browser's own line never leave. The server refuses what is
  not of its shape and takes out addresses and ids again (`private.failure_clean`). The details and hint of a database
  error, which print rows, are never read, and its message only for errors of the schema. Free text is only what the
  person writes on purpose. All of it is shown as text.
- **The mail** goes to the super admins through Brevo with the kind, the screen, the device and the hour, all from closed
  lists. No name, campaign or word of anybody. The function logs two counts.
- `delete_my_account` deletes the caller's reports, words included; the export has them; `prune_stale_rows` deletes them
  after 90 days. The PRE refresh copies the tables as schema only.

Denial tests: `tests/database/failure-reports.test.ts`, public and PRE; what leaves the device,
`src/shared/lib/failures/*.test.ts`; the mail, `tests/functions/failure-mail.test.ts`.

## The map and the fight agree (RYT-280, RYT-281)

Migration `20270309120000_map_and_fight_together.sql`. No new function can be called from outside, and the signatures and
grants of `get_tabletop`, `change_tabletop_fog` and `set_tabletop_live` stay as they were.

- **A creature's token under the DM's fog is not sent.** Before, the fog was only drawn over a token whose name and
  place had already reached every phone. `private.tabletop_uncovered_tokens` lets a token out once the middle of one of its
  squares is uncovered. The caller's own character always goes out. Scenes with vision or lighting were already
  filtered. Doors, props and areas under the fog do go out, without DM notes, and a creature that the fight does not
  hide is in the turn order wherever it stands: hiding it is what keeps it secret.
- **One hidden state.** `tabletop_items.hidden` and `encounter_combatants.hidden` follow each other through triggers,
  whoever writes: the map, the fight, an event or a connected assistant. When a token is given a creature the hidden
  side wins, a move that does not touch the switch changes nothing, and an ended fight keeps its summary. Players need
  a creature shown on both sides, so the backfill hides tokens and shows nothing. Hiding the token of a character
  hides the character in the fight, too.
- `restore` in `change_tabletop_fog` goes through the checks of any other fog change: the DM of the campaign only,
  and the same limits on the shapes.
- `sits` of a door says how deep in the wall it stands. The picture of the map already shows it.
- `setting` of a scene (RYT-284, `20270310120000_map_setting.sql`) gives Players and the table the kind and theme of a
  generated map, for its doors. Only the generator's own words go out; the seed, the secrets switch, the rooms and
  anything else in the recipe stay with the DM.

## What changed in a campaign (RYT-300)

ADR 088, migration `20270311130000_campaign_changes.sql`. `public.campaign_changes` holds the campaign, one of eight parts ('people',
'sheets', 'vitals', 'purses', 'things', 'items', 'proposals', 'fights') and the moment. Never which row, who or what. Triggers
write it, one row for each part and operation, and the nightly run deletes those of more than a day.
`get_campaign_stamps(target_campaign)` answers with a stamp and an age for each part.

| Who                                                        | May                                                                |
| ---------------------------------------------------------- | ------------------------------------------------------------------ |
| Anon                                                       | No execution; no rows                                              |
| OAuth token (MCP)                                          | `Forbidden`; the restrictive policy hides the rows                 |
| Outsider, removed member, member or DM of another campaign | `Forbidden`; no rows                                               |
| Active member, Player or DM                                | The stamps of their campaign, and its rows of the last minute      |
| Anybody                                                    | Never writes: no grant, and the trigger function is not executable |

What a Player learns is that a part changed, when, and how many operations have touched it since the last cleanup, also by something they
cannot read: an unassigned character, a thing of the storeroom, the health of somebody who does not share it. A fight
speaks only while it runs and only by its characters, so a draft, and a creature that joins or leaves, hidden or not, say nothing. An
unassigned character that the DM hides in a fight and takes out of it does say 'fights', without saying who. There is no
person in the rows: account deletion and export have nothing to do there.

## What a character wears (RYT-290, ADR 089)

Migration `20270312120000_worn_equipment_rules.sql`. Reads do not change: who could read a satchel or a sheet reads the
new columns with it.

| Caller                                                         | `wear_item`, `unequip_item`, `set_character_training` | `set_attunement`: ask, cancel, end | `set_attunement`: finish |
| -------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------------- | ------------------------ |
| Anon                                                           | No execution                                          | No execution                       | No execution             |
| Outsider, removed member, other Player, DM of another campaign | `Forbidden`                                           | `Forbidden`                        | `Forbidden`              |
| Player                                                         | Their character in play                               | Their character in play            | `Forbidden`              |
| DM (admin access included)                                     | Any character                                         | Any character                      | Any character            |

- The effects of an item are a closed list with ranges, checked by `private.item_effects` whoever writes them: the DM, a
  pack, the importer or a Player's proposal, which the DM accepts before it exists.
- Nobody writes `inventory_items.attunement`, `character_sheets.equipment_hp` or `armor_class` from a browser. They come
  from `private.recompute_worn` and the functions above.
- The limit of three attunements is counted behind the lock of the campaign. An item that stops asking for one ends
  those it had, so that asking again cannot pass the limit. Of two copies, one works.
- No stored number can stop a rest, a roll or a save: item and sheet data are read with `private.rest_int`, and
  `item_properties` refuses what is not whole or is out of range.
- A rest keeps in `rest_requests.outcome` only which row was attuned. `private.rest_told` gives its name, without the
  description, to its Player and the DM. Members lost the right to read the `outcome` column: it also held the hit
  points of who does not share them. They keep the other columns, which realtime needs.
- A connected assistant may put on, take off and end an attunement of its member's own character without approval, and
  that can lower their maximum hit points. It is accepted: putting it on again gives back the same maximum, and the
  ledger says so. Current hit points above the new maximum come down to it.
- The initiative that a Player may send (`private.initiative_cap`) grows with what is worn, and with nothing else.

## What an item hides (RYT-293)

ADR 091, migration `20270313120000_hidden_items.sql`. The satchel of a character points to what an item seems. What it is stays in
`private.item_layers`, `item_faces`, `item_past` and `item_reveals`, which no role of the API reads.

| Caller                                           | `disguise_item`, `save_item_face`, `hide_item` | `unveil_item`: study, cancel, sip, face | `unveil_item`: tell, lift | `get_storeroom_notes` | `get_item_reveals`, `see_item_reveals` |
| ------------------------------------------------ | ---------------------------------------------- | --------------------------------------- | ------------------------- | --------------------- | -------------------------------------- |
| Anon                                             | No execution                                   | No execution                            | No execution              | No execution          | No execution                           |
| Outsider, removed member, DM of another campaign | `Forbidden`                                    | `Forbidden`                             | `Forbidden`               | `Forbidden`           | `Forbidden`                            |
| Player                                           | `Forbidden`                                    | Their character in play                 | `Forbidden`               | Null                  | Their own                              |
| DM (admin access included)                       | Campaign                                       | Any character                           | Any character             | Campaign              | None of their own                      |

- What seems ordinary must not be told from what is. Its columns are those of an item that the DM writes, its errors are the same and
  no list changes when something is hidden. `item_definitions.created_at` is closed to everybody, as `value_gp` is: two faces of one
  thing are made at the same moment. The seal (`properties.unidentified`) is the one mark, and only when the DM leaves it.
- A curse is enforced by the trigger `curse_holds` at the end of each operation, for the Player and for whoever acts for them. Its
  refusal is `Cursed` only for who plays that character; anybody else reads `Insufficient quantity`. What is attuned
  leaves the trading table, cursed or not, and who had accepted looks again.
- The step `face` tells a curse only to who is held by it already, so it is no way to ask about one.
- A name or a text that still names the curse is refused (`Curse in text`) before it is given.
- The assistant of a Player reads the seal and nothing under it. The DM's reads what is hidden, and can neither give nor sell such an
  item: it would arrive as it is.
- On sale it is a listing as any other. `get_shop_admin`, which only the DM reads, says what it is.
- Accepted: after the DM hides something already given, the ledger and the item point to different definitions. It tells that
  something changed, not what. Who was DM and is no longer goes on reading the items they wrote, as before.

## The server kept awake (RYT-301)

ADR 090, migration `20270311140000_first_answer.sql`. `public.awake()` answers true to anybody, also without a session: it reads nothing, and the
page calls it six times as it starts to load, with the publishable key that the web already carries. `private.awake_settings` (the project's
address, that key and how many calls) and `private.keep_awake()` belong to the owner: no role of the API has them. The table takes only
a publishable key. A job calls `keep_awake()` every 25 seconds, and it asks for something only while there is a live subscription or a change
of the last 15 minutes.
