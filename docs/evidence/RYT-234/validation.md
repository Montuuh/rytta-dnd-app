# RYT-234 validation: the Player toolset and pending changes

Status: in progress. The database part is applied in production and PRE; the MCP tools are written
and tested in process; the approval screen in Rytta waits for the options page answers (P6–P8), and
the functions are not deployed yet.

## What was built

- Pending changes (`20270129120000_mcp_pending_actions.sql`): a sensitive change an AI asks for is
  recorded with a summary (what changes, before and after, whether Players see it, the note the DM
  would read) and the exact call. Only the member decides it, in a session of Rytta itself.
  Approving re-checks the connection as the gate does (Auth grant, allowed client, campaign granted
  with the same role, toolset, the DM's switch), then runs the same RPC as the app with the member's
  session and the pending change's id as request id. A failure keeps a short known reason only.
  Changes expire after 24 hours (P10 A); decided ones are kept 90 days.
- Kinds this delivery: `use_item`, `checkout` (with the price the member saw checked under the
  campaign lock) and `invite_trade`. Each kind can be queued only by its own tool and toolset.
- `save_sheet_prose`: the prose of the member's own sheet (appearance, notes, alignment, languages,
  proficiencies) through `save_character_sheet`, with level, hit points and armor class unchanged,
  lengths counted as the app counts them, and a sheet never started refused.
- `public.mcp_pending_signals`: a secret-free revision per member for the realtime notice (P8),
  guarded like every published table.
- Player tools (`supabase/functions/_shared/mcp/player-tools.ts`): `my_inventory`, `propose_item`,
  `propose_item_change`, `update_my_sheet`, `equip_item`, `unequip_item`, `use_item` (pending),
  `buy_from_shop` (pending), `invite_trade` (pending), `request_rest` and `pending_change`. The core
  `shops` read now returns shop and listing ids and the price for the member's character.

## Independent security review

- Round 1: no way for the model to run a sensitive change without the member; one high finding
  (`update_my_sheet` could leave a never-started sheet unreadable), two medium (a price could change
  between the summary and the approval; the purchase note reached the DM unseen) and six low
  (status across campaigns, raw error text, a weaker re-check at approval, kinds not tied to their
  tool, trade invitations not queued, retention). All fixed.
- Round 2: every finding confirmed fixed; four small items (price check before the campaign lock,
  UTF-16 lengths, the order of known reasons, retention of unused connections). The first three were
  fixed; the last is recorded under "Not verified yet".

## Local verification

- `tests/database/mcp-pending.test.ts` (PGlite, public and PRE): 22 tests. Approval runs the RPC once
  with the member's session and replays; rejection, expiry, stale revisions, the DM switching off,
  Auth revocation and a revoked connection change nothing; a purchase charges the approved price and
  a changed price fails; a trade exists only after approval; a call naming another member's item
  fails; statuses stay per connection and campaign; well-formed calls only, from their own tool;
  prose of a started sheet only, never someone else's, never an absent character, lengths in UTF-16;
  anon, OAuth tokens without the key, other members and the DM cannot list, decide or queue.
- Contract tests updated: PRE ETL table count (118) and the cascading foreign keys to accounts.
- Tools type-check under Deno; `tests/functions/mcp-server.test.ts` still passes.

## Production apply (2026-12-17)

- Migration `mcp_pending_actions` applied to production and PRE; hosted version 20261217110738;
  the stored statement matches the file (MD5 `ec93c8773558873941112649f37b5357`, 24,202 bytes).
- After the apply: every table of the realtime publication, the new signal table included, carries
  the `mcp_first_party` policy; `pre.mcp_decide` and `save_sheet_prose` exist; a known message keeps
  its reason and an internal one becomes "Rytta refused the change".

## Not verified yet

- The approval screen and the live notice in Rytta (options page P6–P8), with captures and the UI
  review.
- The tools against hosted PRE through a real MCP client (functions not deployed yet).
- Pending changes of a connection that is never used again are kept until the connection queues
  something new (retention runs then); a scheduled clean-up is not built.
