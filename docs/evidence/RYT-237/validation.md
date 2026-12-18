# RYT-237 validation: Your AI in Rytta (account screens, approvals, guide, usage)

Status: in progress. The screens of RYT-233, RYT-234, RYT-236 and RYT-237 are built from the options
page answers (P1–P10 all A, 17 December 2026) and tested with fixtures; the independent UI review is
recorded locally; the MCP functions, the mcp.rytta.app proxy and Supabase's OAuth server are not
deployed or switched on yet, so no real AI app has connected.

## What was built

- Consent at `/oauth/consent` (P1, P2): the app's real return host, first-time mark, campaigns with
  the DM's switch for the member's role, what it can do, DM toolsets in two groups (Create ticked,
  Run the game unticked), the warning, Allow and Don't allow. Unknown apps and expired requests get
  their own notice. The return address Auth gives is followed only when it is https or loopback.
- Settings › Your AI (P3): connections with campaigns and last use; a connection's campaigns and
  toolsets change in a dialog (`mcp_campaign_choices`), or it is disconnected (confirmed).
- DM Command Center › External AI (P4, P5): the DMs' and Players' switches, and members' connections
  with Cut off (confirmed); the DM home row shows the switches' state.
- Pending changes (P6–P8, P10): a strip on the DM home and above Party for Players; a drawer with the
  database preview in the member's language, the AI's words only quoted, Approve/Reject per change,
  Approve all/Reject all; focus and announcements after each decision; a live notice with See.
- Guide at `/connect-ai` (P9): address with Copy, "Before you start", a tab per app with steps and
  plans checked on 17 December 2026 (`research.md`).
- Super admins: calls per tool and campaign with outcomes in the admin AI tab (`mcp_usage`).
- Directory listings prepared, not sent (`directory-listing.md`).
- Migration `20270201120000_mcp_account_ui.sql` applied to production and PRE (hosted
  20261217151829, md5 fcca544d…), after an independent security review (no finding above low; the
  four lows fixed before the apply).

## Acceptance

| Criterion | Result |
| --- | --- |
| A member can connect a supported AI app by following the guide alone | The guide covers switching the AI on, the address and each app's steps; the consent page and its states are tested with fixtures. Not yet proven with a real app: needs the deployed server and the PRE walkthrough. |
| The guide states which plans allow it, checked on delivery day | Met: Claude and ChatGPT re-checked on their help pages on 17 December 2026. |
| Super admins see calls per tool and campaign without private content | Met: `mcp_usage` counts only (database tests in public and PRE), the admin panel renders it (e2e). |
| Directory submissions prepared, not sent | Met: `directory-listing.md`. |

## Checks

- `npm run check`: 231 files, 2177 tests, build passed.
- `tests/e2e/ai-connections.spec.ts`: 19 passed at 390 and 820 px (axe wcag2a/2aa/21aa, overflow, 44px
  targets on every screen and both destructive dialogs); account, overlay-back, identity,
  preferences, admin-ai and quick-switcher specs: 226 passed.
- `tests/database/mcp-account-ui.test.ts`: 4 passed (public and PRE).
- Captures: `captures/` (390/820, dark/light, ES/EN for consent).
- A pre-existing defect found and fixed: opening Settings through `/settings` lost its history entry,
  so closing any dialog inside Settings closed Settings too.

## Independent UI review

Two rounds of changes, then PASS on 17 December 2026: blockers (destructive confirmations' contrast;
the guide not saying the AI starts off), highs (light-theme error contrast; focus lost after
disconnecting and after a decision), mediums and lows all fixed. One low left open: at 390 px the
"disconnected" notice covers the Settings title and close button until it fades.

## Deployment, 17 December 2026

- `ai` (v10) and `ai-pre` (v16) redeployed first, so the functions Rytta pays for refuse AI app
  tokens before any can be issued; `mcp-pre` deployed and answering (401 with its resource
  metadata; the metadata names Supabase Auth).
- Supabase OAuth server switched on with the consent path `/oauth/consent` and dynamic registration
  (the owner accepted Supabase's warning); Auth publishes its authorization-server metadata.
- PRE walkthrough: a test MCP client registered itself and started an authorization, but Supabase
  Auth answers the consent page's requests only from the Site URL's origin (`https://rytta.app`):
  from `localhost` it replies "unauthorized request origin", the authorization stays unbound and
  Rytta reports it unavailable (as designed). A real connection therefore needs the consent page
  live on rytta.app, which records connections in production; `mcp-pre` cannot complete an OAuth
  connection with a production Site URL.
- Production: `mcp` deployed and the `rytta-mcp-proxy` Worker serves `https://mcp.rytta.app` (custom
  domain); a request without a token gets 401 pointing at
  `https://mcp.rytta.app/.well-known/oauth-protected-resource`, whose resource is
  `https://mcp.rytta.app` and whose authorization server is Supabase Auth.
- First real connection (2026-12-17, after release #55): Claude connected through
  `https://mcp.rytta.app` as a DM test account in a test campaign with the DM's AI on and all DM
  toolsets. The server registered its key; `list_tools`, `my_campaigns`, `campaign_overview`,
  `save_creature` and `list_my_creatures` answered; `set_party_level` queued a change that the
  campaign home showed in the strip and the drawer with Rytta's preview ("Nivel del grupo:
  ninguno → 3", visible to Players, expires in 24 h). ChatGPT not tried yet (its connectors need a
  Business, Enterprise or Edu workspace).
- Found in the logs of that walkthrough and fixed:
  - Admin access (RYT-185) got Forbidden from the DM's External AI panel, which showed
    "No se pudo guardar". `20270203120000_mcp_admin_access.sql` lets the panel's three RPCs accept
    `private.is_campaign_dm` (owner: "rytta.dnd debe tener acceso siempre"); the MCP gate keeps
    counting only seats. Security review PASS (three low test gaps, all covered:
    expiry, the gate refusing an admin-accessed campaign, anon). Rehearsed in production inside a
    rolled-back block, then applied (hosted version 20261217183732, stored md5 equal to the file,
    `ea33e169eb86284ade8aa3c144051056`); verified on rytta.app with admin access to a real
    campaign: the switches and connections load.
  - The panel's load failure said "No se pudo guardar"; it now says it could not load.
  - After a tool queued a change, the server tried to finish the call that `mcp_queue` had already
    closed as pending and got 403 ("No open MCP call"). The server no longer finishes queued calls
    (function test). Needs the `mcp` and `mcp-pre` functions redeployed.

## Not verified yet

- A real connection with ChatGPT (including its current Plugins callback address).
- The live notice with a real realtime signal (fixtures have no realtime).

## Guide rework (17 December 2026, evening)

Owner: "Rework guías de mcp, revisar hoy en día como crear y vincular un custom mcp [...] crea
pestañas para ver en claude, chatgpt y gemini como crear custom mcps, añadiendo capturas de pantalla
tambien." Answer: tabs Claude, ChatGPT, Gemini and Others.

- `connect-guide-page.tsx`: each tab opens with who can use it, then numbered steps; captures of
  the app (`public/guides/connect/*.webp`) sit under the step they show and open larger in the
  picture window. Rytta's own permission screen (`rytta-consent-es/en.webp`, from the fixture
  consent page in the member's language) closes the sequence for every app. What was checked in
  each app is in `research.md` ("Checked in the apps themselves").
- Gemini: `20270208120000_mcp_gemini_redirects.sql` allows Google's six redirect URIs. PGlite: the
  six are allowed with the label Gemini (public and pre); a client that adds a lookalike host is
  refused, as are `..`, dots, another first path segment, a query, a port, http, another
  oauth-redirect host and the host inside a path.
- e2e (`ai-connections.spec.ts`, 820 and 390): the ChatGPT tab shows its plans, a capture loads at
  its natural width, opens in the picture window, closes on Escape and gives focus back; the Gemini
  tab says US only; the permission section is present.
- Not verified: a Gemini connection end to end (outside the US); the Claude add dialog capture.
- UI review rounds (`docs/evidence/ui-review/ryt-243/review.md`, shared with RYT-243): the in-chat
  captures blur every connector and plugin but Rytta; the tab row scrolls inside the page at 150%
  text (asserted at 390 and 820); capture frames keep their size and shape when a file fails.
- Production: `mcp_gemini_redirects` applied as hosted version 20261217201632; stored statement md5
  `8bd1ade44eb23c88a2e788ba35cd62fe`, equal to the committed file; the stored pattern's md5 is the
  same in `private` and `pre_private` and equal to the file's (`9a47d8ef…`);
  `mcp_redirect_label` gives Gemini for a sandbox `/a/user_bound_custom-mcp-…` address and nothing
  for `oauth-redirectXgoogleusercontent.com`.
- Claude captures from the owner (18 December 2026): Plugins › Add › Add custom connector and the
  server address window in steps 1 and 2 (the account's plugin rows blurred); step 3 shows Rytta's
  own permission screen in the member's language, once, instead of after the tabs. UI review
  rounds 4 and 5 (`docs/evidence/ui-review/ryt-243/review.md`): CHANGES_REQUIRED for a repeated,
  English permission screen in step 3, fixed, then PASS. Open note: at 390 the Claude window
  capture needs the picture window to be read.
