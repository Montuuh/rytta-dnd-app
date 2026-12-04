import { z } from 'zod'
import { AiCallError, aiClient, callAi, callAiJob, type AiJob } from '@/shared/api/ai'

/** RYT-192 to RYT-195: the Forge's server calls and the DM's jobs in preparation. */
export { AiCallError as ForgeError }

export type ForgeRequest = {
  kind: string
  target: 'campaign' | 'library'
  language: 'es' | 'en'
  request: string
  fields?: Record<string, string | number | boolean>
  previous?: unknown
  change?: string
  /** RYT-221: a Player's item proposal. */
  purpose?: 'proposal'
}

export type ForgeCall = {
  requestId: string
  campaignId: string | null
  input: ForgeRequest
  signal: AbortSignal
  onEntry?: (entry: unknown) => void
  onStep?: (tool: string) => void
}

/** One streamed Forge request: a content entry as it completes, or a table reply at the end. */
export async function callForge(call: ForgeCall) {
  return callAi({ ...call, assistant: 'forge', input: call.input as Record<string, unknown> })
}

/** Starts an adventure (or a long import) as a batch job, or reads one (P18 A, P20 A). */
export async function forgeJob(
  assistant: 'forge' | 'importer',
  job: 'submit' | 'poll',
  requestId: string,
  campaignId: string | null,
  input: Record<string, unknown>,
  signal: AbortSignal,
): Promise<AiJob> {
  return callAiJob({ assistant, job, requestId, campaignId, input, signal })
}

const jobSchema = z.object({
  id: z.uuid(),
  assistant: z.enum(['forge', 'importer']),
  kind: z.string().nullable(),
  state: z.enum(['reserved', 'settled', 'failed', 'expired']),
  cost_usd: z.coerce.number(),
  created_at: z.string(),
  settled_at: z.string().nullable(),
  has_result: z.boolean(),
})
export type JobRow = z.infer<typeof jobSchema>

/** The campaign's jobs of the last 14 days (DMs only); without a campaign, own Library jobs. */
export async function loadJobs(campaignId: string | null, signal: AbortSignal): Promise<JobRow[]> {
  const { db } = await aiClient()
  const result = await db
    .rpc('ai_my_jobs', { p_campaign: campaignId === null ? null : z.uuid().parse(campaignId) })
    .abortSignal(signal)
  if (result.error) throw new AiCallError('unavailable')
  return z.array(jobSchema).parse(result.data)
}
