import { z } from 'zod'
import { config } from '@/shared/lib/config'
import {
  authorizationSchema,
  campaignAiSettingsSchema,
  connectionError,
  connectionSchema,
} from '../domain/connection'

async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new Error('Demo is read-only')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}

const authorizationId = z.string().min(8).max(200)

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
  return data.redirect_url
}

export async function deny(id: string) {
  const { data, error } = await (
    await client()
  ).auth.oauth.denyAuthorization(authorizationId.parse(id), { skipBrowserRedirect: true })
  if (error || !data) throw new Error('unavailable')
  return data.redirect_url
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
