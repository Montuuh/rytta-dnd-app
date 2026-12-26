import { z } from 'zod'
import type { CheatPin } from '@/shared/api/cheat-functions'
import { config } from '@/shared/lib/config'
import type { SavedNote } from '../domain/paper'
import { pinsSchema } from '../domain/pins'

/** `lost`: nobody answered, so it may have been done. `failed`: somebody did, and not with a yes. */
export type CheatReason = 'stale' | 'full' | 'forbidden' | 'lost' | 'failed'
export class CheatError extends Error {
  readonly reason: CheatReason
  constructor(reason: CheatReason) {
    super(reason)
    this.reason = reason
  }
}
export const reasonOf = (error: unknown): CheatReason =>
  error instanceof CheatError ? error.reason : 'failed'

type Answer = { data: unknown; error: { message: string } | null; status: number }
/** The client gives 0 when the request never got an answer. */
function read({ data, error, status }: Answer): unknown {
  if (!error) return data
  if (status === 0) throw new CheatError('lost')
  if (/Stale revision/.test(error.message)) throw new CheatError('stale')
  if (/Too many pins/.test(error.message)) throw new CheatError('full')
  throw new CheatError(/Forbidden|permission denied/.test(error.message) ? 'forbidden' : 'failed')
}

async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new CheatError('failed')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}
/** A line that hangs is an answer that never came. */
const patience = () => AbortSignal.timeout(20_000)

/** The DM's own leaf: their paper and what they pinned. */
export type OwnSheet = SavedNote & { pins: CheatPin[] }
const sheetSchema = z
  .object({ note: z.string(), note_revision: z.number().int().min(0), pins: pinsSchema })
  .transform(({ note, note_revision, pins }): OwnSheet => ({ note, revision: note_revision, pins }))
  .nullable()

/** Null with admin access: there is nothing of anybody's to read. */
export async function loadOwnSheet(campaignId: string, signal = patience()) {
  const call = (await client()).rpc('get_cheat_sheet', { target_campaign: campaignId })
  return sheetSchema.parse(read(await call.abortSignal(signal)))
}

export async function saveNote(campaignId: string, note: string, seenRevision: number) {
  const call = (await client()).rpc('save_cheat_note', {
    target_campaign: campaignId,
    note,
    seen_revision: seenRevision,
  })
  try {
    const answer = read(await call.abortSignal(patience()))
    return { revision: z.object({ note_revision: z.number().int() }).parse(answer).note_revision }
  } catch (error) {
    if (reasonOf(error) === 'stale') return 'stale' as const
    throw error
  }
}

export async function setPin(campaignId: string, { kind, ref, name }: CheatPin, pinned: boolean) {
  const send = async () => {
    const call = (await client()).rpc('set_cheat_pin', {
      target_campaign: campaignId,
      kind,
      ref,
      name,
      pinned,
    })
    return z.object({ pins: pinsSchema }).parse(read(await call.abortSignal(patience()))).pins
  }
  return send().catch((error: unknown) => {
    // The empty sheet was being taken away just then: the second time it is made anew.
    if (reasonOf(error) !== 'stale') throw error
    return send()
  })
}
