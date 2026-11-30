import { z } from 'zod'
import { AiCallError, callAi } from '@/shared/api/ai'

/** RYT-194: one Oracle question. The server keeps the spend row, never the text (P6 A). */
export { AiCallError as OracleError }

const answerSchema = z.object({
  answer: z.string().max(4_000),
  cites: z.array(z.object({ id: z.string().max(200), name: z.string().max(200) })).max(8),
})
export type OracleAnswer = z.infer<typeof answerSchema>

export async function askOracle(call: {
  requestId: string
  campaignId: string
  language: 'es' | 'en'
  question: string
  history: { q: string; a: string }[]
  signal: AbortSignal
  onStep?: (tool: string) => void
}): Promise<OracleAnswer> {
  const done = await callAi({
    assistant: 'oracle',
    requestId: call.requestId,
    campaignId: call.campaignId,
    input: { language: call.language, question: call.question, history: call.history },
    signal: call.signal,
    onStep: call.onStep,
  })
  const parsed = answerSchema.safeParse(done.result)
  if (!parsed.success) throw new AiCallError('bad_output')
  return parsed.data
}
