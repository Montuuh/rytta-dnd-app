import { z } from 'zod'
import { config } from '@/shared/lib/config'
import {
  accountSchema,
  adminAccessSchema,
  adminCampaignSchema,
  adminErrorCode,
  adminStatusSchema,
  adminSummarySchema,
  auditEntrySchema,
  usageRowSchema,
} from '../domain/admin'
import { aiLogEntrySchema, aiMonthSchema, type AiLimits } from '../domain/ai'
import { failureDetailSchema, failureRowSchema } from '../domain/failures'

/** RYT-153 admin RPCs. The server checks the role on every call; results are validated here. */
async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new Error('unavailable')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}
const uuid = (value: string) => z.uuid().parse(value)
function fail(error: { message: string }): never {
  throw new Error(adminErrorCode(error.message))
}

export async function loadStatus(signal: AbortSignal) {
  const db = await client()
  const result = await db.rpc('admin_status').abortSignal(signal)
  if (result.error) fail(result.error)
  return adminStatusSchema.parse(result.data)
}

export async function loadCampaigns(search: string, signal: AbortSignal) {
  const db = await client()
  const result = await db
    .rpc('admin_list_campaigns', { search: search.trim() || null })
    .abortSignal(signal)
  if (result.error) fail(result.error)
  return z.array(adminCampaignSchema).parse(result.data)
}

export async function loadSummary(campaignId: string, signal: AbortSignal) {
  const db = await client()
  const result = await db
    .rpc('admin_campaign_summary', { target_campaign: uuid(campaignId) })
    .abortSignal(signal)
  if (result.error) fail(result.error)
  return adminSummarySchema.parse(result.data)
}

export async function loadFavourites(signal: AbortSignal) {
  const db = await client()
  const result = await db.rpc('admin_favourite_campaigns').abortSignal(signal)
  if (result.error) fail(result.error)
  return z.array(adminCampaignSchema).parse(result.data)
}

export async function enterCampaign(campaignId: string) {
  const db = await client()
  const result = await db.rpc('admin_enter_campaign', { target_campaign: uuid(campaignId) })
  if (result.error) fail(result.error)
  return adminAccessSchema.parse(result.data)
}

export async function exitCampaign(campaignId: string) {
  const db = await client()
  const result = await db.rpc('admin_exit_campaign', { target_campaign: uuid(campaignId) })
  if (result.error) fail(result.error)
}

export async function setFavourite(campaignId: string, favourite: boolean) {
  const db = await client()
  const result = await db.rpc('admin_set_favourite', {
    target_campaign: uuid(campaignId),
    favourite,
  })
  if (result.error) fail(result.error)
}

export async function loadAudit(signal: AbortSignal) {
  const db = await client()
  const result = await db.rpc('admin_audit_log', { page_size: 100 }).abortSignal(signal)
  if (result.error) fail(result.error)
  return z.array(auditEntrySchema).parse(result.data)
}

export async function loadUsage(signal: AbortSignal) {
  const db = await client()
  const result = await db.rpc('admin_usage').abortSignal(signal)
  if (result.error) fail(result.error)
  return z.array(usageRowSchema).parse(result.data)
}

export async function findAccount(query: string) {
  const db = await client()
  const result = await db.rpc('admin_find_account', { query: query.trim() })
  if (result.error) fail(result.error)
  return result.data === null ? null : accountSchema.parse(result.data)
}

// RYT-196: the IA tab. The month and its log come from the ledger; changes are audited server side.
export async function loadAiMonth(month: string | null, signal: AbortSignal) {
  const db = await client()
  const result = await db.rpc('admin_ai_month', { p_month: month }).abortSignal(signal)
  if (result.error) fail(result.error)
  const { activeSchema } = await import('@/shared/api/supabase')
  // P16 A: the tab says when it reads the test environment.
  return { ...aiMonthSchema.parse(result.data), pre: activeSchema() === 'pre' }
}

export async function loadAiLog(month: string | null, signal: AbortSignal) {
  const db = await client()
  const result = await db.rpc('admin_ai_log', { p_month: month }).abortSignal(signal)
  if (result.error) fail(result.error)
  return z.array(aiLogEntrySchema).parse(result.data)
}

/** No assistants removes the campaign's configuration (P14 A). */
export async function setAiAccess(campaignId: string, assistants: string[], cap: number | null) {
  const db = await client()
  const result = await db.rpc('admin_ai_set_access', {
    p_campaign: uuid(campaignId),
    p_assistants: assistants,
    p_monthly_cap_usd: cap,
  })
  if (result.error) fail(result.error)
}

export async function setAiLimits(limits: AiLimits) {
  const db = await client()
  const result = await db.rpc('admin_ai_set_budget', {
    p_enabled: limits.enabled,
    p_monthly_cap_usd: limits.monthlyCap,
    p_campaign_cap_usd: limits.campaignCap,
    p_player_oracle_cap_usd: limits.playerOracleCap,
    p_requests_per_minute: limits.requestsPerMinute,
  })
  if (result.error) fail(result.error)
}

export async function setAiCredit(credit: number | null) {
  const db = await client()
  const result = await db.rpc('admin_ai_set_credit', { p_credit_usd: credit })
  if (result.error) fail(result.error)
}

/** P11 A: one health request through the server function; the ledger keeps its result. */
export async function checkAiConnection() {
  const { callAi } = await import('@/shared/api/ai')
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 30_000)
  try {
    const done = await callAi({
      assistant: 'health',
      requestId: crypto.randomUUID(),
      campaignId: null,
      input: {},
      signal: controller.signal,
    })
    const ok = typeof done.result === 'object' && done.result !== null && 'ok' in done.result
    return { ok: ok && (done.result as { ok: unknown }).ok === true, code: null as string | null }
  } catch (error) {
    return { ok: false, code: error instanceof Error ? error.message : 'unavailable' }
  } finally {
    window.clearTimeout(timer)
  }
}

// RYT-276: what failed on people's devices.
export async function countFailures(signal: AbortSignal) {
  const db = await client()
  const result = await db.rpc('admin_count_failures').abortSignal(signal)
  if (result.error) fail(result.error)
  return z.number().int().parse(result.data)
}

export async function loadFailures(signal: AbortSignal) {
  const db = await client()
  const result = await db.rpc('admin_list_failures').abortSignal(signal)
  if (result.error) fail(result.error)
  return z.array(failureRowSchema).parse(result.data)
}

export async function loadFailure(id: string, signal: AbortSignal) {
  const db = await client()
  const result = await db.rpc('admin_get_failure', { target: uuid(id) }).abortSignal(signal)
  if (result.error) fail(result.error)
  return failureDetailSchema.parse(result.data)
}

export async function resolveFailure(id: string, resolved: boolean) {
  const db = await client()
  const result = await db.rpc('admin_resolve_failure', { target: uuid(id), resolved })
  if (result.error) fail(result.error)
}
