import { z } from 'zod'
import { createBatchSigner } from '@/shared/api/batch-sign'
import { config } from '@/shared/lib/config'
import { testProject } from '@/shared/lib/database-environment'
import {
  authorizationSchema,
  campaignAiSettingsSchema,
  connectionError,
  connectionSchema,
  mcpCampaignSchema,
} from '../domain/connection'
import { decideError, pendingSchema } from '../domain/pending'
import { usageSchema } from '../domain/usage'

async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new Error('Demo is read-only')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}

const authorizationId = z.string().min(8).max(200)

/**
 * Where Auth sends the member back: the app's own registered return address. Only an https
 * address, or http on the member's own device, is followed.
 */
export function safeRedirect(value: unknown): string {
  const url = new URL(z.string().url().parse(value))
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (url.protocol === 'https:' || (url.protocol === 'http:' && loopback)) return url.href
  throw new Error('unavailable')
}

/** Auth's own view of a pending authorization: either details to consent to, or a redirect. */
export async function authDetails(id: string) {
  const { data, error } = await (
    await client()
  ).auth.oauth.getAuthorizationDetails(authorizationId.parse(id))
  if (error) throw new Error(connectionError(error.message))
  return data
}

/** Rytta's view of the same authorization: the real client, origin and the member's campaigns. */
export async function readAuthorization(id: string) {
  const { data, error } = await (
    await client()
  ).rpc('mcp_authorization', { target_authorization: authorizationId.parse(id) })
  if (error) throw new Error(connectionError(error.message))
  return authorizationSchema.parse(data)
}

/** Records the chosen campaigns and toolsets, then approves in Auth (which redirects). */
export async function approve(id: string, campaignIds: string[], toolsets: string[]) {
  const supabase = await client()
  const { error } = await supabase.rpc('mcp_save_connection', {
    target_authorization: authorizationId.parse(id),
    campaign_ids: z.array(z.uuid()).parse(campaignIds),
    chosen_toolsets: toolsets,
  })
  if (error) throw new Error(connectionError(error.message))
  const { data, error: authError } = await supabase.auth.oauth.approveAuthorization(id, {
    skipBrowserRedirect: true,
  })
  if (authError || !data) throw new Error('unavailable')
  return safeRedirect(data.redirect_url)
}

export async function deny(id: string) {
  const { data, error } = await (
    await client()
  ).auth.oauth.denyAuthorization(authorizationId.parse(id), { skipBrowserRedirect: true })
  if (error || !data) throw new Error('unavailable')
  return safeRedirect(data.redirect_url)
}

export async function myConnections(signal: AbortSignal) {
  const { data, error } = await (await client()).rpc('mcp_my_connections').abortSignal(signal)
  if (error) throw new Error(connectionError(error.message))
  return z.array(connectionSchema).parse(data)
}

export async function updateConnection(id: string, campaignIds: string[], toolsets: string[]) {
  const { data, error } = await (
    await client()
  ).rpc('mcp_update_connection', {
    target_connection: z.uuid().parse(id),
    campaign_ids: z.array(z.uuid()).parse(campaignIds),
    chosen_toolsets: toolsets,
  })
  if (error) throw new Error(connectionError(error.message))
  return connectionSchema.parse(data)
}

/** Revokes in Rytta at once, then ends the app's sessions and refresh tokens in Auth. */
export async function revokeConnection(id: string) {
  const supabase = await client()
  const { data, error } = await supabase.rpc('mcp_revoke_connection', {
    target_connection: z.uuid().parse(id),
  })
  if (error) throw new Error(connectionError(error.message))
  const { error: authError } = await supabase.auth.oauth.revokeGrant({
    clientId: z.uuid().parse(data),
  })
  // Rytta already refuses the connection; a failed Auth revocation only leaves tokens that
  // every call refuses. Report it so the member can try again.
  if (authError) throw new Error('unavailable')
}

export async function campaignAiSettings(campaignId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('mcp_campaign_settings', { target_campaign: z.uuid().parse(campaignId) })
    .abortSignal(signal)
  if (error) throw new Error(connectionError(error.message))
  return campaignAiSettingsSchema.parse(data)
}

export async function setCampaignAiAccess(
  campaignId: string,
  dms: boolean,
  players: boolean,
  revision: number,
) {
  const { data, error } = await (
    await client()
  ).rpc('mcp_set_campaign_access', {
    target_campaign: z.uuid().parse(campaignId),
    dms,
    players,
    expected_revision: revision,
  })
  if (error) throw new Error(connectionError(error.message))
  return z.number().int().parse(data)
}

export async function cutCampaignConnection(campaignId: string, connectionId: string) {
  const { error } = await (
    await client()
  ).rpc('mcp_cut_campaign_connection', {
    target_campaign: z.uuid().parse(campaignId),
    target_connection: z.uuid().parse(connectionId),
  })
  if (error) throw new Error(connectionError(error.message))
}

/** The member's campaigns as the consent page offers them, to change a connection later. */
export async function campaignChoices(signal: AbortSignal) {
  const { data, error } = await (await client()).rpc('mcp_campaign_choices').abortSignal(signal)
  if (error) throw new Error(connectionError(error.message))
  return z.array(mcpCampaignSchema).parse(data)
}

/** The member's waiting changes and those decided in the last day, for one campaign or all. */
export async function myPending(campaignId: string | null, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('mcp_my_pending', { target_campaign: campaignId && z.uuid().parse(campaignId) })
    .abortSignal(signal)
  if (error) throw new Error(connectionError(error.message))
  return z.array(pendingSchema).parse(data)
}

/**
 * RYT-242: a picture a waiting change shows (the current one and the new one), signed for five
 * minutes through the media Worker with the member's own rights.
 */
const pictureSigners = {
  'item-images': createBatchSigner(client, 'item-images', 300),
  'creature-images': createBatchSigner(client, 'creature-images', 300),
} as const

export function pendingPictureUrl(bucket: keyof typeof pictureSigners, path: string) {
  return pictureSigners[bucket](path)
}

/** Approves (runs) or rejects one of the member's own waiting changes. */
export async function decide(pendingId: string, approve: boolean) {
  const { data, error } = await (
    await client()
  ).rpc('mcp_decide', { target_pending: z.uuid().parse(pendingId), approve })
  if (error) throw new Error(decideError(error.message))
  return pendingSchema.parse(data)
}

/** Super admins: calls of members' AI per tool and campaign. */
export async function usage(days: number, signal: AbortSignal) {
  const { data, error } = await (await client()).rpc('mcp_usage', { days }).abortSignal(signal)
  if (error) throw new Error(connectionError(error.message))
  return usageSchema.parse(data)
}

export const pendingChannelKey = (userId: string) => `ai-pending:${userId}`

/**
 * Calls `onChange` when the member's pending-change signal moves (one appeared or was decided)
 * and when the channel connects or drops. The signal row carries no content.
 */
export function subscribePending(userId: string, onChange: () => void) {
  let stop: (() => void) | undefined
  let cancelled = false
  void (async () => {
    try {
      const db = await client()
      const { activeSchema } = await import('@/shared/api/supabase')
      const user = z.uuid().parse(userId)
      const channel = db
        .channel(pendingChannelKey(user))
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: activeSchema(),
            table: 'mcp_pending_signals',
            filter: `user_id=eq.${user}`,
          },
          () => onChange(),
        )
        .subscribe(() => {
          if (!cancelled) onChange()
        })
      stop = () => void db.removeChannel(channel)
      if (cancelled) stop()
    } catch {
      /* The list still refreshes when it is opened and on focus. */
    }
  })()
  return () => {
    cancelled = true
    stop?.()
  }
}

/** The address members paste in their AI app: mcp.rytta.app in production, the project's own function in tests. */
export async function serverAddress() {
  if (config.VITE_DATA_MODE !== 'supabase') return 'https://mcp.rytta.app'
  const { activeSchema } = await import('@/shared/api/supabase')
  if (activeSchema() === 'pre') return `${config.VITE_SUPABASE_URL}/functions/v1/mcp-pre`
  return config.VITE_SUPABASE_URL === testProject
    ? `${testProject}/functions/v1/mcp`
    : 'https://mcp.rytta.app'
}
