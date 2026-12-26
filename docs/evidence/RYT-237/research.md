# RYT-237 research: connecting an AI app, by app and plan (2026-12-17)

Checked on the vendors' own help pages on 17 December 2026; to be checked again on the day the guide
ships, since both apps change these menus often.

## Claude

- Remote MCP custom connectors are available on Free, Pro, Max, Team and Enterprise plans; Free is
  limited to one custom connector.
- Path: Settings (newer builds: Customize) › Connectors › Add custom connector, then paste the server
  URL. No client id or secret is needed: Rytta's server uses dynamic registration.
- OAuth callback: `https://claude.ai/api/mcp/auth_callback`; Anthropic says it may move to
  `https://claude.com/api/mcp/auth_callback`. Both are allowed in `private.mcp_allowed_redirects`.
- Sources: [Get started with custom connectors using remote MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp),
  [Remote MCP connectors](https://claude.com/docs/connectors/custom/remote-mcp).

## ChatGPT

- Custom MCP connectors live in Developer mode: Settings › Apps › Advanced settings › Developer mode,
  then "Create app" with the server URL.
- Plans: individual Plus and Pro accounts appear limited to read-only connectors, while write
  actions roll out to Business, Enterprise and Edu (workspace admins enable it). The official pages
  disagree on details, so the guide states what was confirmed on delivery day.
- OAuth callback: `https://chatgpt.com/connector_platform_oauth_redirect` when the authorization
  server supports issuer identification (RFC 9207), otherwise
  `https://chatgpt.com/connector/oauth/{callback_id}`. Both forms are allowed.
- Sources: [Developer mode and MCP connectors](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-connectors),
  [ChatGPT Developer mode](https://developers.openai.com/api/docs/guides/developer-mode),
  [Plugin authentication](https://developers.openai.com/plugins/build/auth).

## Desktop and other MCP clients

- Clients that run on the member's device and use a loopback redirect (`http://127.0.0.1:<port>`
  or `http://localhost:<port>`) are allowed. Clients with custom-scheme redirects (for example
  `cursor://`) are not allowed until reviewed and added.

## Re-checked on delivery day (17 December 2026, afternoon)

- Claude: plans are Free, Pro, Max, Ultra, Team and Enterprise; Free is limited to one custom
  connector. Individual plans add it at claude.ai/customize/connectors ("+ Add" › "Add custom
  connector"); on Team and Enterprise only Owners and Primary Owners (Enterprise: also a custom role
  with "Manage access to Libraries") add it under Organization settings › Connectors, then members
  click "Connect". The server must be public HTTPS on port 443.
- ChatGPT: the help page now documents the Plugins flow (chatgpt.com/plugins › "+" › "Add custom
  MCP server", OAuth, "Create as a plugin") and says developer mode is not needed first. Custom MCP
  servers with full support, write actions included, are stated for Business and Enterprise/Edu on
  the web; on Business only admins and owners create them. Plus and Pro are not mentioned, so the
  guide says they are not listed rather than claiming either way.

## Checked in the apps themselves (17 December 2026, evening)

The owner asked for the guide to be redone from what the apps show today, with captures. Checked
signed in to the owner's own accounts in Chrome; captures are cropped so no name, e-mail or
conversation shows.

- ChatGPT (Plus account): Settings › Integrations is now called Plugins. chatgpt.com/plugins ›
  "Add" › "Add custom MCP server" opens a form with icon, name, description, Connection (Server URL
  or Tunnel), Authentication (OAuth by default, advanced OAuth settings), a risk notice and the box
  "I understand and want to continue", then "Create as a plugin". Developer mode is not needed and
  the option is offered on Plus, so the guide lists Plus, Pro, Business, Enterprise and Edu, and
  tells members without the option that their plan or workspace does not have it. In a chat the
  "+" menu lists connected plugins, Rytta among them.
- Claude: the browser automation used for the captures may not open claude.ai Settings or
  Customize, so the add dialog was not captured; the steps follow the help page above (Customize › Connectors › "+ Add" › "Add
  custom connector"; organizations under Organization settings › Connectors). In a chat, "+" ›
  Plugins › Connectors lists the connectors with a switch each (captured).
- Gemini (Pro account in Spain): gemini.google.com/customize has Discover, Connectors and Skills;
  Connectors lists Google's and partners' connectors with no "+ Custom". Google's help page
  ([Connect & manage custom apps](https://support.google.com/gemini/answer/17209137)) limits custom
  apps to people 18 or over in the US, personal accounts, English, with history on; they are added
  on the web with the MCP server URL (client ID and secret only when the server lacks dynamic
  registration) and used in a chat with @. Google's
  [OAuth guide for Connected Apps](https://developers.google.com/connected-apps/mcp/oauth) asks
  servers to allow six redirect URIs (`oauth-redirect`, `-sandbox` and `-test` hosts on
  googleusercontent.com, paths `/r/*` and `/a/*`), registered together by dynamic registration.
  None was allowed, so Gemini would have been refused at consent:
  `20270208120000_mcp_gemini_redirects.sql` adds one anchored pattern for the six (label Gemini).
  Not tried end to end: the owner's account is outside the US.
