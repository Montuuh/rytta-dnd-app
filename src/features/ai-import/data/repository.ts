import { z } from 'zod'
import { AiCallError, aiClient, callAi, callAiJob } from '@/shared/api/ai'

/** RYT-191: the importer's server calls. The provider key and model never reach the browser. */
async function client() {
  try {
    return await aiClient()
  } catch {
    throw new ImportError('unavailable')
  }
}

/** A refusal or failure the sheet explains: the function's codes plus the browser's own. */
export class ImportError extends Error {
  readonly code: string
  constructor(code: string) {
    super(code)
    this.code = code
  }
}

const statusSchema = z.object({
  assistants: z.array(z.string()),
  campaign_spent_usd: z.number().nullish(),
  campaign_cap_usd: z.number().nullish(),
  oracle_remaining_usd: z.number().nullish(),
})
export type AiStatus = z.infer<typeof statusSchema>

export async function loadStatus(campaignId: string, signal: AbortSignal): Promise<AiStatus> {
  const { db } = await client()
  const result = await db
    .rpc('ai_my_status', { p_campaign: z.uuid().parse(campaignId) })
    .abortSignal(signal)
  if (result.error) throw new ImportError('unavailable')
  return statusSchema.parse(result.data)
}

export type ImportCall = {
  requestId: string
  campaignId: string | null
  input: Record<string, unknown>
  signal: AbortSignal
  onEntry: (entry: unknown) => void
}

const doneSchema = z.object({
  result: z.object({ entries: z.array(z.unknown()), truncated: z.boolean().optional() }),
  costUsd: z.number(),
})
export type ImportDone = { entries: unknown[]; truncated: boolean; costUsd: number }

/** One importer request: streams each finished entry, then resolves with the whole result. */
export async function callImporter(call: ImportCall): Promise<ImportDone> {
  try {
    const done = await callAi({ ...call, assistant: 'importer' })
    const parsed = doneSchema.parse({ result: done.result, costUsd: done.costUsd })
    return {
      entries: parsed.result.entries,
      truncated: parsed.result.truncated ?? false,
      costUsd: parsed.costUsd,
    }
  } catch (error) {
    if (error instanceof AiCallError) throw new ImportError(error.code)
    throw new ImportError('unavailable')
  }
}

/** RYT-195 (P20 A): a long read as a batch job at half price; the jobs list reviews it. */
export async function submitImportJob(call: Omit<ImportCall, 'onEntry'>) {
  try {
    return await callAiJob({ ...call, assistant: 'importer', job: 'submit' })
  } catch (error) {
    if (error instanceof AiCallError) throw new ImportError(error.code)
    throw new ImportError('unavailable')
  }
}
