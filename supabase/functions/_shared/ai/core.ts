// Runtime-free core of the AI server function (ADR 062): request parsing, the assistant table,
// the reservation estimate, error mapping and server-sent events. The Deno entry points import it;
// unit tests import it from Node.

import {
  IMPORT_BODY_BYTES,
  importPlan,
  importResult,
  importSystem,
  parseImportInput,
  type SchemaBundle,
} from './importer.ts'

export type Schema = 'public' | 'pre'
export type Tier = 'fast' | 'standard' | 'deep'
export type AssistantName = 'health' | 'forge' | 'importer' | 'oracle'

export interface Plan {
  tier: Tier
  maxOutputTokens: number
  system: string
  content: Record<string, unknown>[]
  tools: Record<string, unknown>[]
  /** JSON schema for structured outputs; the importer's shape is too large and goes in its prompt. */
  schema?: Record<string, unknown>
  /** Input the provider cannot count in advance (a fetched page), added to its count. */
  extraInputTokens: number
  /** Model turns allowed; each one sends the input again and they share one output budget. */
  maxTurns: number
  /** Stream each completed entry of `{ "entries": [...] }` as it arrives. */
  streamEntries?: boolean
  /** The model's reasoning effort, when the assistant sets one. */
  effort?: 'low' | 'medium' | 'high'
}

export interface Assistant {
  maxBodyBytes: number
  /** What to send for this input; throws on bad input. */
  plan: (input: unknown) => Plan
  /** The validated result kept for a replay; throws when the model output does not fit. */
  result: (text: string) => unknown
}

const healthSystem = 'You are a connectivity check. Reply with the single word: ready'

/** Assistants this deployment serves. Later tickets add forge and oracle. */
export function makeAssistants(bundle: SchemaBundle): Partial<Record<AssistantName, Assistant>> {
  const system = importSystem(bundle)
  return {
    health: {
      maxBodyBytes: MAX_BODY_BYTES,
      plan: () => ({
        tier: 'fast',
        maxOutputTokens: 256,
        system: healthSystem,
        content: [{ type: 'text', text: 'Health check.' }],
        tools: [],
        extraInputTokens: 0,
        maxTurns: 1,
      }),
      result: (text) => ({ ok: /\bready\b/i.test(text) }),
    },
    importer: {
      maxBodyBytes: IMPORT_BODY_BYTES,
      plan: (raw) => {
        const plan = importPlan(parseImportInput(raw))
        return {
          tier: plan.tier,
          maxOutputTokens: plan.maxOutputTokens,
          system,
          content: plan.content,
          tools: plan.tools,
          extraInputTokens: plan.extraInputTokens,
          maxTurns: plan.maxTurns,
          streamEntries: true,
          effort: plan.effort,
        }
      },
      result: (text) => importResult(text),
    },
  }
}

export interface AiRequest {
  requestId: string
  assistant: AssistantName
  campaignId: string | null
  input: unknown
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const names: readonly AssistantName[] = ['health', 'forge', 'importer', 'oracle']
export const MAX_BODY_BYTES = 64 * 1024

export class AiError extends Error {
  readonly code: string
  readonly status: number
  constructor(code: string, status: number) {
    super(code)
    this.code = code
    this.status = status
  }
}

export function parseRequest(body: unknown): AiRequest {
  if (typeof body !== 'object' || body === null || Array.isArray(body))
    throw new AiError('invalid_request', 400)
  const { requestId, assistant, campaignId, input } = body as Record<string, unknown>
  if (typeof requestId !== 'string' || !uuid.test(requestId))
    throw new AiError('invalid_request', 400)
  if (typeof assistant !== 'string' || !names.includes(assistant as AssistantName))
    throw new AiError('invalid_request', 400)
  if (
    campaignId !== undefined &&
    campaignId !== null &&
    (typeof campaignId !== 'string' || !uuid.test(campaignId))
  )
    throw new AiError('invalid_request', 400)
  return {
    requestId: requestId.toLowerCase(),
    assistant: assistant as AssistantName,
    campaignId: typeof campaignId === 'string' ? campaignId.toLowerCase() : null,
    input,
  }
}

/**
 * An upper bound of the input tokens of a request, used for the reservation. A token is never
 * shorter than one byte of UTF-8, so bytes plus a fixed allowance for message framing never
 * undercounts; settlement replaces it with the provider's count.
 */
export function inputTokenBound(system: string, prompt: string): number {
  const bytes = new TextEncoder().encode(system + prompt).length
  return bytes + 64
}

/** Maps a ledger refusal (PostgREST error) to the code and status the app sees. */
export function ledgerError(error: { code?: string; message?: string }): AiError {
  const message = error.message ?? ''
  if (error.code === '42501' || /Forbidden|permission denied/.test(message))
    return new AiError('forbidden', 403)
  if (error.code === '22023') return new AiError('invalid_request', 400)
  for (const [code, status] of [
    ['ai_disabled', 503],
    ['ai_unconfigured', 503],
    ['ai_rate', 429],
    ['ai_budget', 402],
  ] as const)
    if (message.includes(code)) return new AiError(code, status)
  return new AiError('ledger_unavailable', 503)
}

export function sse(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`
}

const productionOrigins = ['https://rytta.app']
const loopback = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]):\d{1,5}$/

/** CORS: production accepts rytta.app; PRE accepts loopback development servers only. */
export function allowedOrigin(schema: Schema, origin: string | null): string | null {
  if (!origin) return null
  if (schema === 'public') return productionOrigins.includes(origin) ? origin : null
  return loopback.test(origin) ? origin : null
}

export interface Usage {
  input_tokens?: number | null
  output_tokens?: number | null
  cache_read_input_tokens?: number | null
  cache_creation_input_tokens?: number | null
}

export const tokens = (usage: Usage | undefined) => ({
  input: usage?.input_tokens ?? 0,
  output: usage?.output_tokens ?? 0,
  cacheRead: usage?.cache_read_input_tokens ?? 0,
  cacheWrite: usage?.cache_creation_input_tokens ?? 0,
})
