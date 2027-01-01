# RYT-237: connector directory listings, prepared for the owner

Prepared on 17 December 2026. Nothing here has been sent: the owner submits each listing from
their own account once the server is deployed at `https://mcp.rytta.app` and the first-time
connection walkthrough on PRE has passed. Both directories review listings by hand and may ask for
changes or a test account.

## Common facts

| Field | Value |
| --- | --- |
| Name | Rytta |
| Server URL | `https://mcp.rytta.app` (streamable HTTP, stateless) |
| Authentication | OAuth 2.1 with PKCE and dynamic client registration (Supabase Auth); no client id or secret to paste |
| Consent | Rytta's own page at `https://rytta.app/oauth/consent`: the member chooses campaigns and toolsets |
| Accepted return addresses | `claude.ai`/`claude.com` `/api/mcp/auth_callback`, `chatgpt.com` connector callbacks, loopback on the member's own device |
| Privacy policy | `https://rytta.app/privacy` |
| Terms | `https://rytta.app/terms` |
| Support | the contact address published on rytta.app (owner) |
| Category | Games / productivity for tabletop role-playing |
| Pricing | free; the member's own AI app plan applies |

## Short description (up to 100 characters)

- ES: Tu campaña de D&D en Rytta: consulta, prepara y lleva la partida desde tu IA.
- EN: Your Rytta D&D campaign: look things up, prepare and run the game from your AI.

## Long description

ES: Rytta es el compañero de mesa de una campaña de D&D presencial. Conecta tu IA a tu cuenta de
Rytta para consultar la campaña, el grupo, los objetos, las criaturas, las reglas y las misiones
que ya ves. Si eres jugador, puede proponer objetos, mejorar el texto de tu ficha, gestionar tu
inventario, comprar en tiendas y pedir un descanso. Si eres DM, puede preparar criaturas,
encuentros con su dificultad calculada por Rytta, objetos, misiones, personas e hilos de la
crónica. Todo lo sensible (oro, vida, condiciones, nivel, revelar algo a los jugadores, borrar)
espera tu aprobación dentro de Rytta, donde ves exactamente qué cambiará. El DM de cada campaña
decide si la IA puede usarse en ella, por separado para DMs y jugadores.

EN: Rytta is the table companion for an in-person D&D campaign. Connect your AI to your Rytta
account to look up the campaign, the party, items, creatures, rules and quests you already see.
As a Player it can propose items, improve your sheet's text, manage your inventory, buy in shops
and ask for a rest. As a DM it can prepare creatures, encounters with difficulty worked out by
Rytta, items, quests, people and threads of the chronicle. Anything sensitive (gold, hit points,
conditions, level, revealing something to Players, deleting) waits for your approval inside
Rytta, where you see exactly what will change. Each campaign's DM decides whether the AI may be
used there, separately for DMs and Players.

## Tools

Read-only core: `my_campaigns`, `campaign_overview`, `party_sheets`, `my_character`, `search_items`,
`search_creatures`, `rules_lookup`, `quests`, `shops`, `combat_state`, `pending_change`.
Player: `my_inventory`, `propose_item`, `propose_item_change`, `update_my_sheet`, `equip_item`,
`unequip_item`, `attune_item` (RYT-290), `use_item`, `buy_from_shop`, `invite_trade`, `request_rest`.
DM creation and live play: the toolsets bestiary, encounters, items, homebrew, story, combat,
characters, economy and reveal (`supabase/functions/_shared/mcp/dm-tools.ts`,
`dm-live-tools.ts`). Every write tool is annotated (`readOnlyHint`, `destructiveHint`); tools that
wait for approval say so in their description.

## Safety statements for the reviewers

- The token an AI app receives works only through Rytta's MCP server; the database refuses it
  anywhere else (ADR 067, "database guard").
- Every call is checked against the member's consent, campaign, role and the DM's switch, rate
  limited, and logged without content.
- Sensitive changes are never executed by the AI: the member approves them in Rytta with a preview
  the database computes from the exact change.
- Content written by other members is returned marked as such, so the AI treats it as data.

## What the owner provides at submission

- Screenshots of the consent page and of a pending change (the captures in
  `docs/evidence/RYT-237/captures/` show the layout; directories usually want production ones).
- A reviewer test account in a test campaign with the AI switched on, created by the owner.
- Logo files (the owner's own art) and the support address.

## Where

- Claude: Anthropic's connector directory submission form (linked from the custom connector
  documentation), reviewed against its directory policy.
- ChatGPT: OpenAI's app submission in the developer platform (apps built with the Apps SDK / MCP),
  reviewed against its app guidelines.
