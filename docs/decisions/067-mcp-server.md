# ADR 067: an MCP server so each member's own AI works in their campaign

Date: 2026-12-17. Status: accepted for `RYT-233`–`RYT-237`. Amends decision 1 of
[ADR 062](062-ai-assistants.md) for this server only. Adds tables, a Supabase Auth setting, two Edge
Functions and an `mcp.rytta.app` route.

## Context

The owner asked for Rytta to be reachable from other AIs: a member connects their own AI app to
their account, and that AI reads the campaign and works in it. A DM can create creatures,
encounters, characters, story, economy and items, give gold and change hit points without opening
the app. A Player can consult their sheet, the campaign and its rules, propose items and do what
the app already lets them do. The owner asked for security to come first: nothing reachable through
the server that the member could not already see.

Rytta already fits this well:

- About 350 RPCs carry every operation the app performs. They are transactional, idempotent and
  revision-checked, with undo where the app has it.
- RLS and security-definer projections decide what each role reads. The Oracle's tools (ADR 062,
  RYT-199) already read campaign data with the member's session.
- Supabase Auth can act as an OAuth 2.1 authorization server for MCP clients, with dynamic client
  registration and a consent route hosted by the app. The `@supabase/server` middleware publishes
  the protected-resource metadata and returns a client scoped to the caller's token.

The design was reviewed with the owner on an options page on 2026-12-17. The answers were D1 A, D2 A,
D3 A, D4 A, D5 (every category except creating new content), D6 A, D7 A and D8 B.

## Decision

1. **The AI acts as the member, never as more (D1 A).** Every tool call runs with the caller's
   access token through PostgREST and the existing RPCs. The MCP functions hold no service-role key
   and contain no SQL of their own. Writes are allowed: decision 1 of ADR 062 ("no assistant has a
   write tool") still holds for Rytta's own assistants, which Rytta pays for. It does not hold for
   the member's own AI working in the member's name.
2. **A core and toolsets by role (D2 A).** `tools/list` returns only the tools of the caller's role
   in the granted campaigns, and only the toolsets chosen at consent.
   - **Core**, read-only, for every member: `my_campaigns`, `campaign_overview`, `search` and `get`
     (paginated over items, creatures, rules, glossary and the chronicles the member can read),
     `rules_lookup` (the campaign's packs and homebrew, citing the pack), `character_sheet`,
     `combat_state` and `shops`.
   - **Player** (D3 A): `propose_item`, `propose_item_change`, `update_my_sheet` (only the fields
     the app lets a Player edit), `my_inventory` (equip, unequip, use), `shop_buy`, `trade` and
     `rest`.
   - **DM toolsets**: Bestiary, Encounters, Live combat, Characters, Items, Economy, Story, Reveal
     and Homebrew. Each tool maps onto the RPC the DM screens call. Rytta's domain code computes
     encounter difficulty, challenge rating checks and prices; the AI does not.
   - **Prompts**: prepare the next session, build a balanced encounter, a session summary for the
     Players, review my sheet, propose an item.
   - Tool names and descriptions are in English. Results are compact, paginated and offer a summary
     mode.
3. **The DM switches it on, per campaign (D4 A).** A campaign has two switches, one for its DMs and
   one for its Players. Both are off by default and only an active DM of the campaign can change
   them. They are separate from `private.ai_access`, which gates the assistants Rytta pays for.
4. **A connection covers the campaigns chosen at consent (D6 A).** The consent page names the
   client, its redirect host, the toolsets and the campaigns. Rytta records each connection (user,
   OAuth client, campaigns, toolsets, created, last used, revoked). The server refuses a campaign
   outside the connection before calling any RPC, and RLS refuses it again.
5. **Sensitive writes need a person to confirm (D5).** These categories are sensitive:
   - gold, purchases and trades;
   - hit points, conditions, level and resources;
   - anything made visible to Players;
   - archiving or removing items;
   - batches of more than 10 elements;
   - deletions.

   Creating new content is not sensitive by itself. Confirmation works like this:
   - The tool first returns a preview of what changes, and says when Players will see the result.
   - When the client supports MCP elicitation, the server asks the member directly.
   - Otherwise the action becomes a **pending action** that the member approves in Rytta. A
     confirmation never comes from the model alone.
   - Sensitive tools carry `destructiveHint`, so clients that ask before such calls do so.

6. **The DM may delete, with confirmation (D8 B).** Deletion is limited to campaign content, through
   the delete RPCs the DM screens already use. The preview states whether the deletion can be undone.
   Accounts, campaigns, memberships, the Library, media housekeeping and data export are never
   exposed.
7. **Everything leaves a trace.** Each call is recorded in an action log with the connection, tool,
   campaign, target, outcome and time, but no content. The actor and the campaign's DMs can read the
   log. Writes show "done through <connection>" wherever the app shows the author, and they undo
   through the existing undo RPCs.
8. **Address (D7 A).** The server is reached at `https://mcp.rytta.app`, routed to the Edge
   Function `mcp` (schema `public`). The function `mcp-pre` (schema `pre`) serves PRE, each with its
   schema fixed at deploy, like `ai` and `ai-pre`.

## Threats and defences

| Threat                                                                                 | Defence                                                                                                                                                                                                                                                  |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prompt injection towards writes: a Player's sheet tells the DM's AI to give gold       | User-authored text returns in fields marked untrusted, with its author; the server instructions tell the model to treat them as data. Sensitive writes need a person (5), batches and per-call caps are bounded, and every write is logged and undoable. |
| Internal leak: an injection makes the DM's AI copy a secret into something Players see | Every write that makes content visible to Players is sensitive, and its preview says so. DM-only notes return in a separate field marked secret.                                                                                                         |
| External leak through other tools of the member's AI app                               | The server has no tool that sends data outside Rytta, no bulk export, and a capped result size. The consent page warns about other connectors in the same app. What other connectors do is outside Rytta's control.                                      |
| Role escalation                                                                        | DM tools are not listed for Players, and the RPCs refuse them anyway. Every tool has a denial test.                                                                                                                                                      |
| Another campaign                                                                       | The connection's campaign scope is checked first, and RLS checks again.                                                                                                                                                                                  |
| Stolen or replayed token                                                               | OAuth 2.1 with PKCE, short-lived audience-bound access tokens, rotating refresh tokens and revocation per connection. The server never forwards the caller's token to a third party.                                                                     |
| Look-alike client                                                                      | The consent page shows the real redirect host and marks clients seen for the first time. DMs see the active connections in their campaign.                                                                                                               |
| Abuse and cost                                                                         | Per-connection read and write rates, a maximum response size, and switches at three levels: global, per campaign and per connection.                                                                                                                     |
| Malicious input                                                                        | Strict input schemas with length limits and no HTML, plus the same server-side validation as the app.                                                                                                                                                    |
| Transport                                                                              | HTTPS only, `Origin` validation, no session cookies, and logs without private content.                                                                                                                                                                   |

## Cost

The member's own AI app pays for the model, within their subscription. Estimates, to be measured in
RYT-233:

- Tool catalogue: about 2,000 tokens for a Player and about 6,000 for a DM with every toolset.
- A short question: about 1,500 tokens.
- An encounter of five creatures: about 12,000 tokens.
- Preparing a whole session: 20,000 to 40,000 tokens.

For Rytta the cost is only Edge Function invocations; no model is called.

## Consequences

- Rytta gains a public machine interface. Every new RPC needs a deliberate choice about whether it
  becomes a tool and in which toolset. Tool definitions and their denial tests change with the
  schema.
- Supabase Auth's OAuth server and dynamic client registration are switched on: PRE first, then
  production. The project must sign JWTs with an asymmetric key; RYT-233 verifies the current key
  before anything else.
- The consent page (`/oauth/consent`) and the connections page are new screens and follow the UI
  design flow.
- Assumptions to verify in RYT-233: the protected-resource metadata and the `mcp.rytta.app` route
  agree on the resource URL; an access token identifies its OAuth client, so the server can find the
  connection; and elicitation support in the common clients decides how often pending actions are
  used.
