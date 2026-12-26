import { describe, expect, it, vi } from 'vitest'
import { buildDeps, pushHandler, serviceKey } from '../../supabase/functions/_shared/push/serve.ts'
import type { Claimed, VapidKeys } from '../../supabase/functions/_shared/push/types.ts'
import { generateVapidKeys } from '../../supabase/functions/_shared/push/vapid.ts'

// RYT-264 (ADR 079): the Deno entry, tried with a false database. The sender reads and marks rows
// through four RPCs of the schema it serves, with the project's secret key, and a wrong wake token is a 401.
const url = 'https://project.supabase.co'
const key = 'sb_secret_TESTKEY'
const wake = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90'

type Seen = { url: string; headers: Record<string, string>; body: Record<string, unknown> }

function database(answer: (name: string, seen: Seen) => unknown, status = 200) {
  const seen: Seen[] = []
  const fetcher = (async (input: string, init: RequestInit) => {
    const call: Seen = {
      url: input,
      headers: init.headers as Record<string, string>,
      body: JSON.parse(init.body as string) as Record<string, unknown>,
    }
    seen.push(call)
    const name = input.split('/rpc/')[1]!
    return new Response(JSON.stringify(answer(name, call)), { status })
  }) as unknown as typeof fetch
  return { seen, fetcher }
}

describe('the database as the sender sees it', () => {
  it.each(['public', 'pre'] as const)(
    'calls the four RPCs of %s with the secret key and the wake token',
    async (schema) => {
      const pair: VapidKeys = await generateVapidKeys()
      const row = { id: 'r1' } as Claimed
      const db = database((name) =>
        name === 'push_claim'
          ? [row]
          : name === 'push_sender_keys'
            ? null
            : name === 'push_store_sender_keys'
              ? pair
              : null,
      )
      const deps = buildDeps(
        { url: `${url}/`, key, schema, token: wake },
        db.fetcher,
        () => 1,
        () => {},
      )
      expect(await deps.claim()).toEqual([row])
      await deps.settle([{ id: 'r1', outcome: 'retry', retryAfter: 30 }])
      expect(await deps.keys()).toBeNull()
      expect(await deps.store(pair)).toEqual(pair)

      expect(db.seen.map((call) => call.url)).toEqual(
        ['push_claim', 'push_settle', 'push_sender_keys', 'push_store_sender_keys'].map(
          (name) => `${url}/rest/v1/rpc/${name}`,
        ),
      )
      for (const call of db.seen) {
        expect(call.headers).toMatchObject({
          apikey: key,
          Authorization: `Bearer ${key}`,
          'Content-Profile': schema,
          'Accept-Profile': schema,
        })
        expect(call.body.wake_token).toBe(wake)
      }
      expect(db.seen[0]!.body).toEqual({ wake_token: wake, max_rows: 20 })
      expect(db.seen[1]!.body).toEqual({
        wake_token: wake,
        results: [{ id: 'r1', outcome: 'retry', retryAfter: 30 }],
      })
      expect(db.seen[3]!.body).toEqual({ wake_token: wake, keys: pair })
    },
  )

  it('a null answer is a wrong token, and an error never repeats what the database said', async () => {
    const wrong = database(() => null)
    const deps = buildDeps(
      { url, key, schema: 'public', token: wake },
      wrong.fetcher,
      () => 1,
      () => {},
    )
    expect(await deps.claim()).toBeNull()

    const failing = database(() => ({ message: `secret ${key} ${wake}` }), 500)
    const broken = buildDeps(
      { url, key, schema: 'public', token: wake },
      failing.fetcher,
      () => 1,
      () => {},
    )
    const errors = await Promise.all(
      [
        () => broken.claim(),
        () => broken.settle([]),
        () => broken.keys(),
        () => broken.store({} as VapidKeys),
      ].map((call) =>
        call().then(
          () => null,
          (error: Error) => error,
        ),
      ),
    )
    for (const error of errors) {
      expect(error?.message).toBe('rpc_failed')
      expect(JSON.stringify([error?.message, error?.stack])).not.toContain(wake)
    }
  })

  it('reads the secret key as the project injects it', () => {
    const env = (values: Record<string, string>) => ({ get: (name: string) => values[name] })
    expect(serviceKey(env({ SUPABASE_SECRET_KEYS: '{"default":"sb_secret_a"}' }))).toBe(
      'sb_secret_a',
    )
    expect(serviceKey(env({ SUPABASE_SECRET_KEYS: '{"x":"sb_secret_b"}' }))).toBe('sb_secret_b')
    expect(
      serviceKey(env({ SUPABASE_SECRET_KEYS: 'not json', SUPABASE_SERVICE_ROLE_KEY: 'legacy' })),
    ).toBe('legacy')
    expect(serviceKey(env({}))).toBe('')
  })
})

describe('the handler', () => {
  function handler(
    answer: (name: string, seen: Seen) => unknown,
    status = 200,
    config: { url?: string; key?: string } = {},
  ) {
    const db = database(answer, status)
    const keepAlive = vi.fn<(work: Promise<unknown>) => void>()
    const log = vi.fn()
    const handle = pushHandler('pre', {
      url: config.url ?? url,
      key: config.key ?? key,
      fetch: db.fetcher,
      now: () => 0,
      log,
      keepAlive,
    })
    return { handle, db, keepAlive, log }
  }
  const wakeUp = (token?: string, method = 'POST', body?: string) =>
    new Request(`${url}/functions/v1/push-pre`, {
      method,
      headers: token === undefined ? {} : { 'x-rytta-push': token },
      body,
    })

  it('answers 202 at once and keeps the rest of the work alive', async () => {
    const t = handler(() => [])
    const response = await t.handle(wakeUp(wake))
    expect(response.status).toBe(202)
    expect(t.keepAlive).toHaveBeenCalledOnce()
    await t.keepAlive.mock.calls[0]![0]
    // the first claim is the check of the token; the rest goes on in the background
    expect(t.db.seen[0]!.url).toBe(`${url}/rest/v1/rpc/push_claim`)
    expect(t.db.seen[0]!.headers['Content-Profile']).toBe('pre')
  })

  it('a wrong or missing token is a 401 and starts nothing', async () => {
    const wrong = handler(() => null)
    expect((await wrong.handle(wakeUp('f'.repeat(64)))).status).toBe(401)
    expect(wrong.keepAlive).not.toHaveBeenCalled()
    expect(wrong.db.seen).toHaveLength(1)

    const none = handler(() => [])
    expect((await none.handle(wakeUp())).status).toBe(401)
    expect(none.db.seen).toHaveLength(0)
  })

  it('refuses a token of any other shape before spending a call on it', async () => {
    const t = handler(() => [])
    const shapes = [
      '',
      'x',
      wake.slice(1),
      `${wake}0`,
      wake.toUpperCase(),
      `${wake.slice(0, 63)}g`,
      `${wake.slice(0, 63)} `,
      `${wake.slice(0, 32)}-${wake.slice(33)}`,
      'x'.repeat(5000),
    ]
    for (const shape of shapes) expect((await t.handle(wakeUp(shape))).status, shape).toBe(401)
    expect(t.db.seen).toHaveLength(0)
    expect(t.keepAlive).not.toHaveBeenCalled()
    expect((await t.handle(wakeUp(wake))).status).toBe(202)
    expect(t.db.seen[0]!.url).toMatch(/push_claim$/)
  })

  it('takes POST only and never reads the body', async () => {
    const t = handler(() => [])
    for (const method of ['GET', 'PUT', 'DELETE']) {
      const request = new Request(`${url}/f`, { method, headers: { 'x-rytta-push': wake } })
      expect((await t.handle(request)).status).toBe(405)
    }
    const request = wakeUp(wake, 'POST', 'x'.repeat(10_000))
    const response = await t.handle(request)
    expect(response.status).toBe(202)
    expect(request.bodyUsed).toBe(false)
  })

  it('without a key or a project address it answers 401, and with the database down 503, in words of its own', async () => {
    expect((await handler(() => [], 200, { key: '' }).handle(wakeUp(wake))).status).toBe(401)
    const down = handler(() => ({ message: `secret ${wake} ${key}` }), 500)
    const response = await down.handle(wakeUp(wake))
    expect(response.status).toBe(503)
    const text = await response.text()
    expect(text).toBe('{"error":"unavailable"}')
    expect(down.keepAlive).not.toHaveBeenCalled()
  })
})
