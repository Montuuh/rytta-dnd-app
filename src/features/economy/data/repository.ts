import { z } from 'zod'
import { config } from '@/shared/lib/config'
import {
  acknowledgementSchema,
  charterSchema,
  snapshotSchema,
  type CharterDraft,
} from '../domain/snapshot'
import { fixResultSchema, type FixAction } from '../domain/fixes'

async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new Error('Demo is read-only')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}

export type EconomyErrorCode = 'forbidden' | 'stale' | 'quota' | 'invalid' | 'unavailable'

/** The server's refusal as a code the interface words; the message itself is never shown. */
export function economyError(message: string): EconomyErrorCode {
  if (/Forbidden|permission denied/i.test(message)) return 'forbidden'
  if (/Stale revision/i.test(message)) return 'stale'
  if (/Quota/i.test(message)) return 'quota'
  if (/Invalid|Request mismatch/i.test(message)) return 'invalid'
  return 'unavailable'
}

/** RYT-208: everything the rules read, in one DM-only round trip. */
export async function getEconomySnapshot(campaignId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('get_economy_snapshot', { target_campaign: z.uuid().parse(campaignId) })
    .abortSignal(signal)
  if (error) throw new Error(economyError(error.message))
  return snapshotSchema.parse(data)
}

export async function saveEconomyCharter(
  campaignId: string,
  revision: number,
  draft: CharterDraft,
  requestId: string,
) {
  const { data, error } = await (
    await client()
  ).rpc('save_economy_charter', {
    target_campaign: z.uuid().parse(campaignId),
    expected_revision: revision,
    payload: draft,
    request_id: z.uuid().parse(requestId),
  })
  if (error) throw new Error(economyError(error.message))
  return charterSchema.parse(data)
}

export type AcknowledgementInput = {
  rule: string
  subject: string
  fingerprint: string
  rules_version: number
  note: string
}

export async function acknowledgeFinding(
  campaignId: string,
  acknowledgementId: string,
  input: AcknowledgementInput,
  requestId: string,
) {
  const { data, error } = await (
    await client()
  ).rpc('acknowledge_finding', {
    target_campaign: z.uuid().parse(campaignId),
    target_acknowledgement: z.uuid().parse(acknowledgementId),
    payload: input,
    request_id: z.uuid().parse(requestId),
  })
  if (error) throw new Error(economyError(error.message))
  const parsed = acknowledgementSchema.safeParse(data)
  return parsed.success ? parsed.data : null
}

export async function revokeAcknowledgement(
  campaignId: string,
  acknowledgementId: string,
  requestId: string,
) {
  const { error } = await (
    await client()
  ).rpc('revoke_acknowledgement', {
    target_campaign: z.uuid().parse(campaignId),
    target_acknowledgement: z.uuid().parse(acknowledgementId),
    request_id: z.uuid().parse(requestId),
  })
  if (error)
    throw new Error(
      /Open (orders|trades)/.test(error.message) ? 'open' : economyError(error.message),
    )
}

/** RYT-209: 1..50 typed fixes, each with the revision the DM saw; one atomic batch with its inverse. */
export async function applyEconomyFix(campaignId: string, actions: FixAction[], requestId: string) {
  const { data, error } = await (
    await client()
  ).rpc('apply_economy_fix', {
    target_campaign: z.uuid().parse(campaignId),
    request_id: z.uuid().parse(requestId),
    actions,
  })
  if (error) throw new Error(economyError(error.message))
  return fixResultSchema.parse(data)
}

/** RYT-209: merges look-alike items (the one fix with no Undo); refused while orders or trades use it. */
export async function mergeLookAlikes(
  campaignId: string,
  source: { id: string; revision: number },
  target: { id: string; revision: number },
  requestId: string,
) {
  const { error } = await (
    await client()
  ).rpc('merge_item_definitions', {
    target_campaign: z.uuid().parse(campaignId),
    source_definition: z.uuid().parse(source.id),
    target_definition: z.uuid().parse(target.id),
    source_revision: source.revision,
    target_revision: target.revision,
    request_id: z.uuid().parse(requestId),
  })
  if (error)
    throw new Error(
      /Open (orders|trades)/.test(error.message) ? 'open' : economyError(error.message),
    )
}
