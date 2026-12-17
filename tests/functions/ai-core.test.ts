import { describe, expect, it } from 'vitest'
import {
  AiError,
  allowedOrigin,
  makeAssistants,
  inputTokenBound,
  isOAuthToken,
  ledgerError,
  parseRequest,
  sse,
  tokens,
} from '../../supabase/functions/_shared/ai/core.ts'

// RYT-190: the runtime-free core of the AI server function.
const id = '0b6a3c1e-8f4d-4a8e-9a51-1c2d3e4f5a6b'

describe('AI function core (RYT-190)', () => {
  it('accepts a well-formed request and normalises ids', () => {
    expect(parseRequest({ requestId: id.toUpperCase(), assistant: 'health' })).toEqual({
      requestId: id,
      assistant: 'health',
      campaignId: null,
      input: undefined,
      job: null,
    })
    expect(
      parseRequest({ requestId: id, assistant: 'oracle', campaignId: id, input: { q: 1 } }),
    ).toMatchObject({
      campaignId: id,
      input: { q: 1 },
    })
  })

  it('refuses malformed requests', () => {
    for (const body of [
      null,
      [],
      'x',
      { assistant: 'health' },
      { requestId: 'nope', assistant: 'health' },
      { requestId: id, assistant: 'scenes' },
      { requestId: id, assistant: 'health', campaignId: 'nope' },
      { requestId: id, assistant: 'health', campaignId: 7 },
    ])
      expect(() => parseRequest(body)).toThrow(AiError)
  })

  it('never estimates fewer input tokens than bytes', () => {
    const text = 'Bola de fuego: 8d6 de daño ígneo'
    expect(inputTokenBound('', text)).toBeGreaterThanOrEqual(new TextEncoder().encode(text).length)
  })

  it('maps ledger refusals to codes the app understands', () => {
    expect(ledgerError({ code: '42501', message: 'Forbidden' })).toMatchObject({
      code: 'forbidden',
      status: 403,
    })
    expect(ledgerError({ code: 'P0001', message: 'ai_budget' })).toMatchObject({
      code: 'ai_budget',
      status: 402,
    })
    expect(ledgerError({ code: 'P0001', message: 'ai_rate' })).toMatchObject({
      code: 'ai_rate',
      status: 429,
    })
    expect(ledgerError({ code: 'P0001', message: 'ai_disabled' })).toMatchObject({ status: 503 })
    expect(ledgerError({ code: '22023', message: 'Invalid request' })).toMatchObject({
      status: 400,
    })
    expect(ledgerError({ message: 'boom' })).toMatchObject({ code: 'ledger_unavailable' })
  })

  it('opens production to rytta.app only and PRE to loopback only', () => {
    expect(allowedOrigin('public', 'https://rytta.app')).toBe('https://rytta.app')
    expect(allowedOrigin('public', 'http://localhost:5173')).toBeNull()
    expect(allowedOrigin('pre', 'http://localhost:5173')).toBe('http://localhost:5173')
    expect(allowedOrigin('pre', 'http://127.0.0.1:5181')).toBe('http://127.0.0.1:5181')
    expect(allowedOrigin('pre', 'https://rytta.app')).toBeNull()
    expect(allowedOrigin('pre', 'http://localhost.evil.test:5173')).toBeNull()
    expect(allowedOrigin('pre', null)).toBeNull()
  })

  it('serves the health check, the importer, the Forge and the Oracle, and judges the health answer', () => {
    const assistants = makeAssistants({ schema: {}, examples: [] })
    expect(Object.keys(assistants)).toEqual(['health', 'importer', 'forge', 'oracle'])
    expect(assistants.health!.result('Ready.')).toEqual({ ok: true })
    expect(assistants.health!.result('no')).toEqual({ ok: false })
  })

  it('encodes server-sent events and reads usage', () => {
    expect(sse('delta', { text: 'a' })).toBe('event: delta\ndata: {"text":"a"}\n\n')
    expect(tokens({ input_tokens: 3, output_tokens: 2, cache_read_input_tokens: null })).toEqual({
      input: 3,
      output: 2,
      cacheRead: 0,
      cacheWrite: 0,
    })
  })
})

describe('OAuth tokens never reach the AI function (RYT-233)', () => {
  const token = (claims: Record<string, unknown>) =>
    `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`
  it('tells an AI app token from a session of Rytta', () => {
    expect(isOAuthToken(token({ sub: 'u', role: 'authenticated' }))).toBe(false)
    expect(isOAuthToken(token({ sub: 'u', client_id: 'c' }))).toBe(true)
    expect(isOAuthToken('x.%%%.y')).toBe(true)
    expect(isOAuthToken('nodots')).toBe(false)
  })
})
