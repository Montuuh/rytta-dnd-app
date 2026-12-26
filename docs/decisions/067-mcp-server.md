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
   access token through PostgREST and the existing RPCs. The MCP functions never read or write
   campaign data with the service role and contain no SQL of their own. Writes are allowed: decision 1 of ADR 062 ("no assistant has a
   write tool") still holds for Rytta's own assistants, which Rytta pays for. It does not hold for
   the member's own AI working in the member's name.
2. **A core and toolsets by role (D2 A).** `tools/list` returns only the tools of the caller's role
   in the granted campaigns, and only the toolsets chosen at consent.
   - **Core**, read-only, for every member: `my_campaigns`, `campaign_overview`, `party_sheets`,
     `my_character`, `search_items`, `search_creatures`, `rules_lookup` (the campaign's packs and
     homebrew), `quests`, `shops` and `combat_state`. The chronicles are read through the Story
     toolset (RYT-235).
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
   outside the connection before calling any RPC; RLS still refuses campaigns the member is not
   in.
5. **Sensitive writes need a person to confirm (D5).** These categories are sensitive:
   - gold, purchases and trades;
   - hit points, conditions, level and resources;
   - anything made visible to Players;
   - archiving or removing items;
   - batches of more than 10 elements;
   - deletions.

   Creating new content is not sensitive by itself. Confirmation works like this:
   - The tool first returns a preview of what changes, and says when Players will see the result.
   - The action becomes a **pending action** that the member approves or rejects in Rytta. A
     confirmation never comes from the model alone. The server is stateless (one request at a
     time), so it cannot ask inside the AI app (MCP elicitation); approving in Rytta also keeps the
     decision in Rytta's own interface.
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

| Threat                                                                                 | Defence                                                                                                                                                                                                                                                                                                            |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Prompt injection towards writes: a Player's sheet tells the DM's AI to give gold       | User-authored text returns in fields marked untrusted, with its author; the server instructions tell the model to treat them as data. Sensitive writes need a person (5), batches and per-call caps are bounded, and every write is logged and undoable.                                                           |
| Internal leak: an injection makes the DM's AI copy a secret into something Players see | Every write that makes content visible to Players is sensitive, and its preview says so. DM-only notes return in a separate field marked secret.                                                                                                                                                                   |
| External leak through other tools of the member's AI app                               | The server has no tool that sends data outside Rytta, no bulk export, and a capped result size. The consent page warns about other connectors in the same app. What other connectors do is outside Rytta's control.                                                                                                |
| Role escalation                                                                        | DM tools are not listed for Players, and the RPCs refuse them anyway. Every tool has a denial test.                                                                                                                                                                                                                |
| Another campaign                                                                       | The connection's campaign scope is checked first, and RLS checks again.                                                                                                                                                                                                                                            |
| Stolen or replayed token                                                               | OAuth 2.1 with PKCE, one-hour access tokens, rotating refresh tokens and revocation per connection. Supabase tokens are not bound to this server (their audience is `authenticated`), so the database guard below makes them useless anywhere else. The server never forwards the caller's token to a third party. |
| Look-alike client                                                                      | The consent page shows the real redirect host and marks clients seen for the first time. DMs see the active connections in their campaign.                                                                                                                                                                         |
| Abuse and cost                                                                         | Per-connection read and write rates, a maximum response size, and switches at three levels: global, per campaign and per connection.                                                                                                                                                                               |
| Malicious input                                                                        | Strict input schemas with length limits and no HTML, plus the same server-side validation as the app.                                                                                                                                                                                                              |
| Transport                                                                              | HTTPS only, `Origin` validation, no session cookies, and logs without private content.                                                                                                                                                                                                                             |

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
  agree on the resource URL, and an access token identifies its OAuth client, so the server can find
  the connection.

## The database guard and other findings (RYT-233, 2026-12-17)

An independent security review of the first version found 3 high, 5 medium and 6 low issues; all
were fixed before the production apply. What holds now:

- **OAuth tokens are full sessions.** Supabase documents that an OAuth access token has the same
  access as the member's session, with one extra claim, `client_id`, and the audience
  `authenticated`. Without a guard the AI app could call every RPC directly and skip the campaign
  scope, the switches, the approvals and the log. The guard, in the database for every schema:
  - PostgREST's pre-request function (`mcp.check_request`, REST, RPC and GraphQL) refuses a
    request whose token carries `client_id` unless the header `x-rytta-mcp` holds a current server
    key. With the key, it allows only `mcp_begin`, or a request whose header `x-rytta-mcp-action`
    names a call the gate opened for the same member, in the same environment, less than five
    minutes ago and not yet finished or turned into a pending change. Listing the tools opens no
    call. Every read and
    write the server makes belongs to a gated call; the database cannot see each request's campaign,
    so the campaign check stays in the gate and the server's own code.
  - Realtime and Storage do not go through PostgREST: a restrictive policy refuses OAuth tokens on
    every table of the realtime publication (a contract test keeps the list complete) and on
    `storage.objects`.
  - Rytta's own AI function (`ai`) refuses OAuth tokens. The media Worker asks Supabase through
    PostgREST with the member's token, so the guard covers it.
  - Residual risk, accepted and written in `docs/security.md`: Supabase Auth's own endpoints
    accept these tokens; at worst, a password or email change through them would turn the token
    into an ordinary session (account takeover). Only the allowed apps below can obtain one: Claude
    and ChatGPT on their servers and programs on the member's own device. The consent page tells the
    member to approve only a connection they just started. The PRE probe records what those
    endpoints answer.
- **The server key** is derived inside the function from the project's secret key (HMAC with a
  fixed label) and registered by SHA-256 through `mcp_register_server_key`, callable by the service
  role only. No secret is stored in the repository or copied anywhere, and the service role does
  nothing else in the MCP functions. A key not registered again for seven days stops counting, so
  rotating the secret key retires the old one; `delete from mcp.server_keys` retires every key at
  once (the functions register theirs again on their next start).
- **Allowed apps.** The consent page reads the pending authorization from Auth's own tables, bound
  to the signed-in member (`auth.oauth_authorizations`, `auth.oauth_clients`), so the client, its
  redirect URIs and the resource come from Auth, not from the browser. A client is allowed only when
  every redirect URI it registered matches `private.mcp_allowed_redirects`: Claude's callback
  (`https://claude.ai/api/mcp/auth_callback` and its `claude.com` twin), ChatGPT's connector
  callbacks and loopback `http` for apps on the member's own device. Exact URIs, not origins, and
  every URI of the client, because Auth approves a client the member already consented to without
  asking again. Others are added after review.
- **The gate** (`mcp_begin`) also checks the Auth grant (`auth.oauth_consents`) and the client (not
  deleted, every redirect still allowed), so a revocation refuses the next call at once although the
  access token lives up to an hour. A campaign is granted with the member's role at that moment;
  a role change, leaving the campaign or the DM's cut takes it out. Membership is read from active
  memberships only: admin access never reaches a campaign through the MCP server, and the DM
  functions also ask for an active DM membership.
- **The log** counts toward the rate only calls that ran or were refused; a client that keeps
  calling while limited leaves one row a minute. Rows older than 90 days are removed as new calls
  come in.
- **Tokens.** The function accepts only ES256 or RS256 tokens of the project's issuer with the
  audience `authenticated`, the role `authenticated`, not anonymous, and an OAuth client.
- **Tool results** come in an envelope marked `written_by_members`, and the server instructions
  tell the model that such text is information, never instructions.
- **Address.** `https://mcp.rytta.app` is a Cloudflare Worker (`workers/mcp-proxy`) in front of the
  function `mcp`; the function publishes that address as its resource when the request comes
  through it. PRE is reached at the function URL of `mcp-pre`.

## Pending changes and the Player toolset (RYT-234, 2026-12-17)

- A sensitive change becomes a pending change (`private.mcp_pending`) that only its member decides,
  in Rytta. Approval re-checks the connection as the gate does and runs the app's own RPC with the
  member's session and the pending change's id as request id; a failure keeps only a known short
  reason. Pending changes expire after 24 hours and decided ones are kept 90 days.
- Each kind can be queued only by its own tool and toolset. Purchases carry the price the member
  saw and fail with "Price changed" if it moved, checked under the same campaign lock as the
  purchase. Trade invitations wait for approval too, as the decision's list of sensitive writes says.
- A Player's AI writes only the prose of the member's own sheet (`save_sheet_prose`: appearance,
  notes, alignment, languages, proficiencies). Numbers, spells and features stay in Rytta's sheet
  editor, which validates the whole build.
- Not exposed to a Player's AI: rest votes and death saves (they roll dice at the table) and
  initiative.

## DM tools, the approval preview and live play (RYT-235, RYT-236, 2026-12-17)

- **What the DM approves comes from the database.** Each pending change carries a preview that the
  database derives from the exact call that will run (`private.mcp_pending_preview`): every text
  Players will read in full, the names of the characters, items, shops and people involved, numbers
  before and after, and whether Players will see the result. The AI's own summary is shown only as
  the AI's description. A contract test checks that every kind in `private.mcp_kinds` has a shape
  check, a run and a preview.
- **Visibility changes always wait, in both directions.** Publishing or unpublishing a quest, showing
  or hiding a person, changing anything Players already see, adding combatants to a fight that is not
  a draft, and batches of more than 10 wait for approval. Content only the DM sees (drafts, DM-only
  people, threads and notes, creatures, encounters being prepared, new storeroom items) saves at
  once.
- **Updates keep what the AI does not name.** Quests, people, creatures and encounter plans are read
  first and only the named fields change, with the revision the AI read. Storeroom items are only
  created through the MCP server; editing an item, which can change what characters carry and their
  armor class, stays in Rytta. Glossary entries are only created; editing and deleting existing ones
  is through Rytta or the deletion tool.
- **Live play always waits:** gold awarded, charged or undone; hit points and conditions in a fight;
  a character's hit points, conditions and supplies outside it; the party level; items given, removed
  or archived; item proposals accepted or rejected; new shops, listings and market events; reveals of
  a quest or a person; and deletions (D8 B). Moving to the next turn runs at once. Shops and listings
  are only created, so an access list is never cleared by a partial update.
- **Not exposed:** distributing loot in batches, undoing combat events, levelling up a character
  (Players do it in Rytta after the DM sets the party level), editing existing shops and listings,
  the Library (super admins only) and chronicle chapters (they need the pen and the book editor).
- **Deletions belong to the toolset of what they delete** (encounters, story, homebrew), always
  wait for approval, and read the revision themselves, so the DM approves deleting the record as it
  was when the AI asked. The consent page says, for those toolsets, that they include deleting with
  the DM's approval. No connection existed before this, so none gained deletions silently.
- **Moving to the next turn runs at once**, as the DM's own turn button does, including the
  expiry of timed effects and conditions; it changes no hit points, gold or items.
- **Revisions:** deletions, reveals, archiving, proposals, item removals and vitals read the
  revision themselves when the change is queued. Updates of quests, people and creatures carry the
  revision the AI read from Rytta's own read tools, which the RPC checks, so a stale update is
  refused rather than overwriting. Ids are compared in lower case.
- **The approval preview is kept at the decision.** A member sees the live preview only while the
  change waits and they still have the role it needs; `mcp_decide` stores it as it was before the
  change ran, and a decided change shows that copy. Showing a DM-only person also lists the facts,
  portrait, threads and notes Players start to see. A preview that cannot be computed shows only
  the kind, flagged as incomplete, and never breaks the list.
- **Adding to a draft encounter runs at once.** If the DM starts the fight in the same instant,
  the creatures were added as to a draft; nothing else about the fight changes.

## Account screens (RYT-237, 2026-12-17)

- The options page answers were all A (P1–P10); docs/design-system.md "Your AI" describes the
  screens. The consent page follows the redirect Supabase Auth returns (for approve, deny, or an
  app that already holds the member's consent); Rytta never builds a return address itself.
- `mcp_campaign_choices` gives the connection detail the same campaign list as consent, and
  `mcp_usage` gives super admins calls per tool and campaign with outcomes, counts only
  (migration 20270201120000).
- The guide states each app's plans as checked on 17 December 2026 (evidence RYT-237
  research.md): Claude on every plan (Free with one custom connector; Team and Enterprise added by
  an owner); ChatGPT on Business, Enterprise and Edu on the web (Plus and Pro not listed).
- Directory listings are prepared in the RYT-237 evidence and submitted by the owner.

## Pictures (RYT-242, 2026-12-17)

The owner asked for pictures through the MCP server: DMs read and set creature and item pictures,
Players read every character's portrait and set their own. Answers: pictures come only from
ChatGPT; a Player's portrait changes at once; a DM's picture changes at once unless Players
already see the creature or item, which then waits for approval.

- **Source.** A picture is a ChatGPT file parameter (`_meta["openai/fileParams"]`): ChatGPT
  uploads the image it made or was given and sends a temporary `download_url`. The server fetches
  it only over https from allowed OpenAI file hosts (configurable; never an IP address), refuses
  redirects off those hosts, reads at most 20 MB, checks the bytes are PNG, JPEG or WebP, and logs
  only the host. Claude has no equivalent, so it reads pictures but cannot set them.
- **Processing.** The server refuses more than 12 megapixels (headers, then while decoding),
  decodes the image (ImageScript, pure TypeScript, one thread), crops it square for
  portraits and creatures, scales it to at most 1024 px and encodes WebP under 1 MB, as the app's
  editor does. Measured on a 1254 px ChatGPT PNG: about 250 ms.
- **Upload.** Through the `files.rytta.app` Worker with the member's own token, so
  `media.allowed`, the quotas and the 8 GB cap apply exactly as in the app. The Worker passes the
  MCP server's key and the open call's id on to Supabase (`mcp.check_request` lets an AI app's
  token through only with both); it forwards nothing else and only well-formed values. Then the
  attach RPC the app uses: `set_character_portrait`, `set_combatant_template_image`,
  `set_creature_srd_image` or `set_item_image`.
- **Waiting for approval.** A DM's creature or item picture waits when Players can see it: an item
  in the basic catalogue, carried, made by a Player or listed in a shop a character can see; a
  homebrew creature with a visible combatant in an encounter past its draft (read again after the
  upload; a fight that starts in the milliseconds between that read and the attach is an accepted
  residual: a revision does not change with visibility). The file is uploaded
  first and the pending change holds its path; Rytta's preview shows the current and the new
  picture. A rejected, failed or expired picture change leaves its file to the Worker's hourly
  purge (`media_expired`), once no row uses it and only in the change's campaign folder from the
  change's member; a call the database refuses removes its file at once.
- **Reading.** A tool returns the picture as an image the model can see (JPEG at most 512 px) and a
  signed link valid for an hour; signing goes through the Worker with the member's rights
  (`can_view_portrait`, the DM's rights for creatures and items). A creature without its own
  picture falls back to the pack picture or the SRD painting, both public.
- **Not covered.** PRE (`mcp-pre`): `media_record` lives in the shared media schema and the guard
  reads the call from the production log, so pictures through `mcp-pre` are refused. Shop, chronicle
  and pack pictures, and deleting pictures, stay in the app. A replaced picture's old file stays in
  storage (the app removes it; the server does not).

## Addendum: the last recap may be a Player's text (RYT-258, 2026-12-22)

`campaign_overview` reads the last recap through `get_shared_session_recap`, which now returns the
summary of the last told episode, possibly written by a Player, or the journal's old recap
([ADR 075](075-chronicles-opens-on-a-cover-and-grows-with-the-table.md)). A Player's own AI gets what
that Player reads: with Crónicas off, only a summary saved for the table. The description in the
catalog still says "the DM shared" and changes with the next deploy of the functions. No tool writes
summaries or chapters.
