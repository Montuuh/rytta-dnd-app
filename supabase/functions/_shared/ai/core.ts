// Runtime-free core of the AI server function (ADR 062): request parsing, the assistant table,
// the reservation estimate, error mapping and server-sent events. The Deno entry points import it;
// unit tests import it from Node.

import {
  IMPORT_BODY_BYTES,
  completedEntries,
  importPlan,
  importResult,
  importSystem,
  parseImportInput,
  type SchemaBundle,
} from './importer.ts'
import { forgePlan, forgeSystem, parseForgeInput, tableResult, tableSystem } from './forge.ts'
import { oraclePlan, oracleResult, oracleSystem, parseOracleInput } from './oracle.ts'
import {
  isProseRequest,
  parseProseInput,
  prosePlan,
  proseResult,
  proseSystem,
} from './chronicle.ts'
import { isToolName } from './tools.ts'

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
  /** The language the caller reads, for tools that return names and text. */
  language?: 'es' | 'en'
  /** Library imports and Library Forge drafts run without a campaign; the rest need one. */
  target?: 'campaign' | 'library'
  /** A short slug the ledger keeps for a batch job (no prompt text). */
  kind?: string
  /** Only as a batch job (an adventure): the app polls it. */
  batchOnly?: boolean
  /** RYT-218: the chapter a prose proposal reads (with the caller's session) before it runs. */
  chapter?: { id: string; revision: number }
}

/** Whether the plan's tools are Rytta's own, run by the function with the caller's session. */
export const hasLocalTools = (plan: Plan) =>
  plan.tools.some(
    (tool) => typeof tool.name === 'string' && isToolName(tool.name) && !('type' in tool),
  )

export interface Assistant {
  maxBodyBytes: number
  /** What to send for this input; throws on bad input. */
  plan: (input: unknown) => Plan
  /** The validated result kept for a replay; throws when the model output does not fit. */
  result: (text: string, plan?: Plan) => unknown
}

const healthSystem = 'You are a connectivity check. Reply with the single word: ready'

/** Assistants this deployment serves. */
export function makeAssistants(bundle: SchemaBundle): Partial<Record<AssistantName, Assistant>> {
  const system = importSystem(bundle)
  const forgeContent = forgeSystem(bundle)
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
        const parsed = parseImportInput(raw)
        const plan = importPlan(parsed)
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
          language: parsed.language,
          target: parsed.target,
          kind: 'import',
        }
      },
      result: (text) => importResult(text),
    },
    forge: {
      maxBodyBytes: MAX_BODY_BYTES,
      plan: (raw) => {
        // RYT-218: a chapter's prose; the function fills the content once it has read the chapter.
        if (isProseRequest(raw)) {
          const prose = parseProseInput(raw)
          return {
            ...prosePlan(prose, { text: '' }),
            system: proseSystem,
            language: prose.language,
            target: 'campaign',
            kind: 'chapter-prose',
            chapter: { id: prose.chapterId, revision: prose.revision },
          }
        }
        const input = parseForgeInput(raw)
        const plan = forgePlan(input)
        return {
          tier: plan.tier,
          maxOutputTokens: plan.maxOutputTokens,
          system: plan.system === 'content' ? forgeContent : tableSystem,
          content: plan.content,
          tools: plan.tools,
          schema: plan.schema,
          extraInputTokens: plan.extraInputTokens,
          maxTurns: plan.maxTurns,
          streamEntries: plan.streamEntries,
          effort: plan.effort,
          language: input.language,
          target: input.target,
          kind: input.purpose === 'proposal' ? 'proposal' : input.kind,
          batchOnly: input.kind === 'adventure',
        }
      },
      result: (text, plan) => {
        if (plan?.kind === 'chapter-prose') return proseResult(text)
        try {
          return importResult(text)
        } catch {
          // Text around the reply: keep the entries that are whole, else read a table reply.
          const entries = completedEntries(text)
          return entries.length ? { entries } : tableResult(text)
        }
      },
    },
    oracle: {
      maxBodyBytes: MAX_BODY_BYTES,
      plan: (raw) => {
        const input = parseOracleInput(raw)
        return {
          ...oraclePlan(input),
          system: oracleSystem,
          language: input.language,
          target: 'campaign',
        }
      },
      result: (text) => oracleResult(text),
    },
  }
}

export interface AiRequest {
  requestId: string
  assistant: AssistantName
  campaignId: string | null
  input: unknown
  /** A batch job (RYT-195): `submit` starts it, `poll` reads its state and result. */
  job: 'submit' | 'poll' | null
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
  const { requestId, assistant, campaignId, input, job } = body as Record<string, unknown>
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
  if (job !== undefined && job !== null && job !== 'submit' && job !== 'poll')
    throw new AiError('invalid_request', 400)
  return {
    requestId: requestId.toLowerCase(),
    assistant: assistant as AssistantName,
    campaignId: typeof campaignId === 'string' ? campaignId.toLowerCase() : null,
    input,
    job: (job as AiRequest['job']) ?? null,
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

/**
 * RYT-233 (ADR 067): true for an OAuth access token issued to an AI app (it carries `client_id`).
 * Such a token never spends Rytta's own AI budget: the member's AI app reaches Rytta through the
 * MCP server only. The signature was checked by Auth before this runs.
 */
export function isOAuthToken(token: string): boolean {
  const part = token.split('.')[1]
  if (!part) return false
  try {
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
    const text = new TextDecoder().decode(Uint8Array.from(atob(padded), (c) => c.charCodeAt(0)))
    const claims: unknown = JSON.parse(text)
    return !!claims && typeof claims === 'object' && 'client_id' in claims
  } catch {
    return true
  }
}
