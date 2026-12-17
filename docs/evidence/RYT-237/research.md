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
