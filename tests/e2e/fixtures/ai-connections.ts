import type { Page } from '@playwright/test'
import { campaignId, characterId, dmId, otherCampaignId, playerId } from './identity.ts'

// RYT-233 to RYT-237 SDK contract fixture: the member's AI connections, the DM's switches, pending
// changes and Auth's OAuth consent endpoints, in memory. The rules themselves (who may decide, what
// the preview shows, guards) are verified against PostgreSQL in tests/database/mcp-*.test.ts.

export const authorizationId = 'auth-req-1234567890'
export const callback = 'https://claude.ai/api/mcp/auth_callback'
const clientId = '90000000-0000-4000-8000-000000000001'
const connectionId = '91000000-0000-4000-8000-000000000001'
const pendingIds = [
  '92000000-0000-4000-8000-000000000001',
  '92000000-0000-4000-8000-000000000002',
  '92000000-0000-4000-8000-000000000003',
] as const

type Options = {
  /** The app's return host is not a known one. */
  refused?: boolean
  /** The authorization is no longer pending. */
  expired?: boolean
  /** Waiting changes for the signed-in member. */
  pending?: boolean
  /** Whether the DM has switched the AI on for DMs and Players. */
  switches?: { dm: boolean; players: boolean }
  /** RYT-242: a waiting picture change for an item Players carry. */
  picture?: boolean
  /** RYT-242: the picture's signature fails until the member retries (the query's own retry too). */
  pictureFailsOnce?: boolean
}

/** RYT-242: the stored picture a waiting change shows (test data, a small painted square). */
export const pictureItemId = '93000000-0000-4000-8000-000000000001'
export const picturePath = `public/${campaignId}/${pictureItemId}/94000000-0000-4000-8000-000000000001.webp`
const pictureSvg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#6b8f71"/><circle cx="32" cy="32" r="18" fill="#e9d8a6"/></svg>'

export function aiServer(options: Options = {}) {
  const state = {
    dm: options.switches?.dm ?? true,
    players: options.switches?.players ?? false,
    revision: 3,
    connections: [
      {
        id: connectionId,
        client_id: clientId,
        client_name: 'Claude',
        redirect_origin: 'https://claude.ai',
        toolsets: ['bestiary', 'encounters', 'items', 'homebrew', 'story'],
        created_at: '2026-12-10T10:00:00Z',
        last_used_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
        campaigns: [{ id: campaignId, name: 'Astyr', role: 'dm', enabled: true }],
      },
    ],
    campaignConnections: [
      {
        id: connectionId,
        user_id: dmId,
        username: 'Montu',
        role: 'dm',
        client_name: 'Claude',
        last_used_at: new Date(Date.now() - 2 * 3600_000).toISOString(),
      },
      {
        id: '91000000-0000-4000-8000-000000000002',
        user_id: playerId,
        username: 'Koka',
        role: 'player',
        client_name: 'ChatGPT',
        last_used_at: null,
      },
    ],
    pending: options.pending
      ? [
          pendingRow(pendingIds[0], 'give_gold', 'Dar 50 po a Arin por la recompensa', {
            visible_to_players: true,
            fields: [
              { label: 'Reason', value: 'Recompensa del puente' },
              { label: 'Arin', value: '142.00 + 50 gp' },
            ],
          }),
          pendingRow(pendingIds[1], 'set_vitals', 'Bajar la vida de Arin', {
            visible_to_players: true,
            fields: [
              { label: 'Character', value: 'Arin' },
              { label: 'Hit points', value: '23 → 15' },
              { label: 'Temporary hit points', value: '0 → 0' },
              { label: 'Conditions', value: ' → prone' },
            ],
          }),
          ...(options.picture
            ? [
                pendingRow(
                  '92000000-0000-4000-8000-000000000004',
                  'item_picture',
                  'New picture for Frost Dagger',
                  {
                    visible_to_players: true,
                    fields: [
                      { label: 'Item', value: 'Daga de escarcha' },
                      { label: 'Current picture', value: '' },
                      { label: 'New picture', value: `item-images/${picturePath}` },
                    ],
                  },
                ),
              ]
            : []),
          pendingRow(pendingIds[2], 'reveal_quest', 'Revelar la misión del duque', {
            visible_to_players: true,
            fields: [
              { label: 'Reveal the quest', value: 'El duque es el traidor' },
              { label: 'Summary', value: 'Varo vende armas al enemigo desde el puerto.' },
              { label: 'State', value: 'active' },
              { label: 'Objective', value: 'Seguir al duque hasta el muelle' },
            ],
          }),
        ]
      : [],
    decided: [] as string[],
    pictureFailures: 0,
    saved: null as null | { campaigns: string[]; toolsets: string[] },
    grantsRevoked: [] as (string | null)[],
  }

  function pendingRow(id: string, kind: string, title: string, preview: unknown) {
    return {
      id,
      campaign_id: campaignId,
      campaign_name: 'Astyr',
      client_name: 'Claude',
      kind,
      summary: { title, lines: [] },
      preview,
      status: 'pending' as string,
      error: null as string | null,
      result: null,
      created_at: new Date(Date.now() - 60_000).toISOString(),
      expires_at: new Date(Date.now() + 23 * 3600_000).toISOString(),
      decided_at: null as string | null,
    }
  }

  const campaigns = () => [
    { id: campaignId, name: 'Astyr', role: 'dm', enabled: state.dm, character: null },
    {
      id: otherCampaignId,
      name: 'Las Crónicas de Eryndor',
      role: 'player',
      enabled: state.players,
      character: 'Arin',
    },
  ]

  return {
    state,
    characterId,
    async install(page: Page) {
      // RYT-242: the media Worker signs the preview's pictures with the member's rights.
      await page.route('https://rytta-test.supabase.co/storage/v1/object/**', async (route) => {
        const path = decodeURIComponent(new URL(route.request().url()).pathname)
        if (path.includes('/object/sign/item-images')) {
          if (options.pictureFailsOnce && state.pictureFailures < 2) {
            state.pictureFailures += 1
            return route.fulfill({ status: 500, body: '{"message":"unavailable"}' })
          }
          const paths = (route.request().postDataJSON() as { paths?: string[] } | null)?.paths ?? []
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(
              paths.map((p) => ({
                path: p,
                signedURL: p === picturePath ? '/object/picture-test/new.svg?token=fixture' : null,
                error: p === picturePath ? null : 'not found',
              })),
            ),
          })
        }
        if (path.includes('/object/picture-test/new.svg'))
          return route.fulfill({ status: 200, contentType: 'image/svg+xml', body: pictureSvg })
        return route.fallback()
      })
      await page.route(/\/auth\/v1\/oauth\/authorizations\/[^/]+(\/consent)?$/, async (route) => {
        const consent = route.request().url().endsWith('/consent')
        if (!consent)
          return route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify({
              authorization_id: authorizationId,
              redirect_uri: callback,
              client: { id: clientId, name: 'Claude', uri: '', logo_uri: '' },
              user: { id: dmId, email: 'dm@example.com' },
              scope: 'email',
            }),
          })
        const action = (route.request().postDataJSON() ?? {}).action
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            redirect_url:
              action === 'approve'
                ? `${callback}?code=granted&state=s`
                : `${callback}?error=access_denied`,
          }),
        })
      })
      // Auth ends the app's sessions and refresh tokens when a connection is disconnected.
      await page.route(/\/auth\/v1\/user\/oauth\/grants/, (route) => {
        state.grantsRevoked.push(new URL(route.request().url()).searchParams.get('client_id'))
        return route.fulfill({ status: 204, body: '' })
      })
      await page.route(/\/rest\/v1\/rpc\/mcp_[a-z_]+$/, async (route) => {
        const method = new URL(route.request().url()).pathname.split('/').at(-1)!
        let body: Record<string, unknown> = {}
        try {
          body = route.request().postDataJSON() ?? {}
        } catch {
          /* GET */
        }
        const respond = (data: unknown, status = 200) =>
          route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
        switch (method) {
          case 'mcp_authorization':
            return respond({
              client_id: clientId,
              client_name: 'Claude',
              redirect_origin: options.refused ? 'https://evil.example' : 'https://claude.ai',
              origin_label: options.refused ? null : 'claude.ai',
              allowed: !options.refused,
              expired: options.expired ?? false,
              resource: 'https://mcp.rytta.app',
              first_time: true,
              current: null,
              campaigns: campaigns(),
            })
          case 'mcp_save_connection':
            state.saved = {
              campaigns: body.campaign_ids as string[],
              toolsets: body.chosen_toolsets as string[],
            }
            return respond(connectionId)
          case 'mcp_my_connections':
            return respond(state.connections)
          case 'mcp_campaign_choices':
            return respond(campaigns())
          case 'mcp_update_connection': {
            const connection = state.connections.find((c) => c.id === body.target_connection)!
            connection.toolsets = body.chosen_toolsets as string[]
            return respond(connection)
          }
          case 'mcp_revoke_connection':
            state.connections = state.connections.filter((c) => c.id !== body.target_connection)
            return respond(clientId)
          case 'mcp_campaign_settings':
            return respond({
              dm_enabled: state.dm,
              players_enabled: state.players,
              revision: state.revision,
              connections: state.campaignConnections,
            })
          case 'mcp_set_campaign_access':
            if (body.expected_revision !== state.revision)
              return respond({ message: 'Revision conflict' }, 409)
            state.dm = body.dms as boolean
            state.players = body.players as boolean
            state.revision += 1
            return respond(state.revision)
          case 'mcp_cut_campaign_connection':
            state.campaignConnections = state.campaignConnections.filter(
              (c) => c.id !== body.target_connection,
            )
            return respond(true)
          case 'mcp_my_pending':
            return respond(state.pending)
          case 'mcp_decide': {
            const row = state.pending.find((p) => p.id === body.target_pending)
            if (!row) return respond({ message: 'Pending change unavailable' }, 404)
            row.status = body.approve ? 'approved' : 'rejected'
            row.decided_at = new Date().toISOString()
            state.decided.push(row.id)
            return respond(row)
          }
          case 'mcp_usage': {
            const row = (tool: string, toolset: string, calls: number, extra = {}) => ({
              tool,
              toolset,
              campaign_id: campaignId,
              campaign_name: 'Astyr',
              calls,
              ok: calls,
              pending: 0,
              refused: 0,
              rate_limited: 0,
              errors: 0,
              last_at: '2026-12-17T10:00:00Z',
              ...extra,
            })
            return respond({
              since: '2026-11-17T10:00:00Z',
              members: 2,
              connections: 3,
              rows: [
                row('campaign_overview', 'core', 41),
                row('save_creature', 'bestiary', 12),
                row('give_gold', 'economy', 4, { ok: 0, pending: 3, refused: 1 }),
                {
                  ...row('my_character', 'player', 9),
                  campaign_id: otherCampaignId,
                  campaign_name: 'Las Crónicas de Eryndor',
                },
              ],
            })
          }
          default:
            return respond({ message: 'Unhandled test route' }, 500)
        }
      })
      // A connector's return page, so an approved or denied consent can land somewhere.
      await page.route('https://claude.ai/**', (route) =>
        route.fulfill({ status: 200, contentType: 'text/html', body: '<p>claude callback</p>' }),
      )
    },
  }
}
