import { z } from 'zod'

/**
 * RYT-233 (ADR 067): the member's own AI app working in their campaigns through the MCP server.
 * The toolsets a connection may hold; `player` serves Player roles, the rest DM roles.
 */
export const dmToolsets = [
  'bestiary',
  'encounters',
  'items',
  'homebrew',
  'story',
  'combat',
  'characters',
  'economy',
  'reveal',
] as const
export const toolsetKeys = ['player', ...dmToolsets] as const
export type ToolsetKey = (typeof toolsetKeys)[number]

/** Toolsets that only prepare content; the rest move the game and always need approval. */
export const creationToolsets: readonly ToolsetKey[] = [
  'bestiary',
  'encounters',
  'items',
  'homebrew',
  'story',
]

const role = z.enum(['dm', 'player'])

export const mcpCampaignSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  role: role.nullable(),
  enabled: z.boolean(),
  character: z.string().nullable().optional(),
})
export type McpCampaign = z.infer<typeof mcpCampaignSchema>

export const connectionSchema = z.object({
  id: z.uuid(),
  client_id: z.uuid(),
  client_name: z.string(),
  redirect_origin: z.string(),
  toolsets: z.array(z.string()),
  created_at: z.string(),
  last_used_at: z.string().nullable(),
  campaigns: z.array(mcpCampaignSchema),
})
export type Connection = z.infer<typeof connectionSchema>

export const authorizationSchema = z.object({
  client_id: z.uuid(),
  client_name: z.string(),
  redirect_origin: z.string().nullable(),
  origin_label: z.string().nullable(),
  allowed: z.boolean(),
  expired: z.boolean(),
  resource: z.string().nullable(),
  first_time: z.boolean(),
  current: connectionSchema.nullable(),
  campaigns: z.array(mcpCampaignSchema),
})
export type Authorization = z.infer<typeof authorizationSchema>

export const campaignAiSettingsSchema = z.object({
  dm_enabled: z.boolean(),
  players_enabled: z.boolean(),
  revision: z.number().int(),
  connections: z.array(
    z.object({
      id: z.uuid(),
      user_id: z.uuid(),
      username: z.string().nullable(),
      role,
      client_name: z.string(),
      last_used_at: z.string().nullable(),
    }),
  ),
})
export type CampaignAiSettings = z.infer<typeof campaignAiSettingsSchema>

export type ConnectionErrorCode =
  | 'forbidden'
  | 'not_allowed'
  | 'expired'
  | 'gone'
  | 'campaign'
  | 'stale'
  | 'invalid'
  | 'unavailable'

export function connectionError(message: string): ConnectionErrorCode {
  if (/Client not allowed/i.test(message)) return 'not_allowed'
  if (/Authorization expired/i.test(message)) return 'expired'
  if (/Authorization unavailable|Connection unavailable/i.test(message)) return 'gone'
  if (/Campaign unavailable/i.test(message)) return 'campaign'
  if (/Revision conflict/i.test(message)) return 'stale'
  if (/Forbidden|permission denied/i.test(message)) return 'forbidden'
  if (/Invalid/i.test(message)) return 'invalid'
  return 'unavailable'
}

/** The toolsets a member may pick for the campaigns they chose, in display order. */
export function offeredToolsets(campaigns: McpCampaign[], chosen: readonly string[]): ToolsetKey[] {
  const picked = campaigns.filter((c) => chosen.includes(c.id) && c.enabled)
  const offers: ToolsetKey[] = []
  if (picked.some((c) => c.role === 'player')) offers.push('player')
  if (picked.some((c) => c.role === 'dm')) offers.push(...dmToolsets)
  return offers
}

/**
 * The toolsets marked when a connection is first set up (P2 of the options page): the Player set,
 * and for a DM the sets that only prepare content.
 */
export function defaultToolsets(campaigns: McpCampaign[], chosen: readonly string[]): ToolsetKey[] {
  return offeredToolsets(campaigns, chosen).filter(
    (key) => key === 'player' || creationToolsets.includes(key),
  )
}

/** The redirect host to show the member, without scheme. */
export const hostOf = (origin: string | null) => (origin ?? '').replace(/^https?:\/\//, '')
