import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { base64urlDecode } from '../../supabase/functions/_shared/push/encrypt.ts'
import {
  CONCURRENCY,
  MAX_ROWS_PER_RUN,
  RUN_LIMIT_MS,
  SEND_TIMEOUT_MS,
  allowedEndpoint,
  classify,
  retryAfterSeconds,
  runSender,
  startSender,
} from '../../supabase/functions/_shared/push/core.ts'
import type {
  Claimed,
  PushMessage,
  SenderDeps,
  Settlement,
  VapidKeys,
} from '../../supabase/functions/_shared/push/types.ts'
import { generateVapidKeys } from '../../supabase/functions/_shared/push/vapid.ts'
import { browser, decrypt } from './push-support.ts'

// RYT-264 (ADR 079, plan 7.4): the sender against a false database and a false push service. Every
// answer has its outcome; an address outside the four services is never called; nothing it knows about
// a person reaches a log; one slow address does not hold back the others.
const campaignId = '0b6a3c1e-8f4d-4a8e-9a51-1c2d3e4f5a6b'
const SECRET_PATH = 'SECRET-ENDPOINT-TOKEN'
const NOW = Date.UTC(2026, 11, 22, 12, 0, 0)

type Browser = Awaited<ReturnType<typeof browser>>
let ua: Browser
let vapid: VapidKeys

beforeEach(async () => {
  ua = await browser()
  vapid = await generateVapidKeys()
})

function row(n: number, patch: Partial<Claimed> = {}): Claimed {
  return {
    id: `row-${n}`,
    endpoint: `https://fcm.googleapis.com/fcm/send/${SECRET_PATH}-${n}`,
    p256dh: ua.subscription.p256dh,
    auth: ua.subscription.auth,
    language: 'es',
    kind: 'turn',
    campaign: { id: campaignId, name: 'La Puerta de Sal', several: false },
    facts: { kind: 'turn', character: 'Bruna', module: 'combat' },
    ttl: 300,
    ...patch,
  }
}

type Call = { url: string; init: RequestInit }
type Reply = Response | Promise<Response>

function harness(
  options: {
    batches?: (Claimed[] | null)[]
    keys?: VapidKeys | null
    answer?: (call: Call) => Reply
    now?: () => number
  } = {},
) {
  const batches = options.batches ?? [[]]
  const calls: Call[] = []
  const settled: Settlement[][] = []
  const logged: Parameters<SenderDeps['log']>[0][] = []
  const stored: VapidKeys[] = []
  const state = { keys: options.keys === undefined ? vapid : options.keys, claims: 0, settles: 0 }
  const deps: SenderDeps = {
    async claim() {
      state.claims++
      return batches.length > 0 ? batches.shift()! : []
    },
    async settle(results) {
      state.settles++
      settled.push(results)
    },
    async keys() {
      return state.keys
    },
    async store(keys) {
      stored.push(keys)
      state.keys ??= keys
      return state.keys
    },
    fetch: (async (url: string, init: RequestInit) => {
      const call = { url, init }
      calls.push(call)
      return options.answer ? options.answer(call) : new Response(null, { status: 201 })
    }) as unknown as typeof fetch,
    now: options.now ?? (() => NOW),
    log: (line) => logged.push(line),
  }
  return { deps, calls, settled, logged, stored, state }
}

const outcomes = (settled: Settlement[][]) => settled.flat().map((entry) => entry.outcome)

describe('the allow-list of addresses', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc:def_ghi-1',
    'https://updates.push.services.mozilla.com/wpush/v2/abc',
    'https://web.push.apple.com/Qabc-def',
    'https://api.sandbox.push.apple.com/3/device/abc',
    'https://wns2-par02p.notify.windows.com/w/?token=abc%3D',
  ])('accepts %s', (endpoint) => {
    expect(allowedEndpoint(endpoint)?.origin).toBe(new URL(endpoint).origin)
  })

  it.each([
    // the host is somebody else's
    'https://fcm.googleapis.com@evil.test/',
    'https://fcm.googleapis.com@evil.test/x',
    'https://fcm.googleapis.com.evil.test/x',
    'https://evil.test/https://fcm.googleapis.com/x',
    'https://evil-fcm.googleapis.com/x',
    'https://xpush.apple.com/x',
    'https://push.apple.com/x',
    'https://web.push.apple.com.evil.test/x',
    'https://evil.com/?fcm.googleapis.com',
    'https://fcm.googleapis.com\\@evil.test/x',
    // a port, a user, another scheme, a fragment
    'https://fcm.googleapis.com:8443/x',
    'https://fcm.googleapis.com:443/x',
    'https://user@fcm.googleapis.com/x',
    'https://user:secret@fcm.googleapis.com/x',
    'http://fcm.googleapis.com/x',
    'ftp://fcm.googleapis.com/x',
    '//fcm.googleapis.com/x',
    'https://fcm.googleapis.com/x#frag',
    // spelled another way
    'https://FCM.googleapis.com/x',
    'https://fcm.googleapis.com./x',
    'https://fcm.googleapis.com/x\n',
    ' https://fcm.googleapis.com/x',
    'https://fcm.googleapis.com',
    'https://fcm.googleapis.com/',
    // addresses inside a private network, in every spelling
    'https://127.0.0.1/x',
    'https://10.0.0.5/x',
    'https://192.168.1.10/x',
    'https://172.16.0.1/x',
    'https://169.254.169.254/latest/meta-data/',
    'https://[::1]/x',
    'https://[::ffff:127.0.0.1]/x',
    'https://localhost/x',
    'https://0x7f000001/x',
    'https://2130706433/x',
    'https://printer.local/x',
    'https://intranet.notify.windows.com.localhost/x',
  ])('refuses %j', (endpoint) => {
    expect(allowedEndpoint(endpoint)).toBeNull()
  })

  it('refuses what is not a string or is too long', () => {
    for (const value of [undefined, null, 42, {}, ['https://fcm.googleapis.com/x'], ''])
      expect(allowedEndpoint(value)).toBeNull()
    expect(allowedEndpoint(`https://fcm.googleapis.com/${'a'.repeat(1000)}`)).toBeNull()
    expect(allowedEndpoint(`https://fcm.googleapis.com/${'a'.repeat(900)}`)).not.toBeNull()
  })

  it('is looked at again before every request: a row with a bad address is never fetched', async () => {
    const rows = [
      row(1, { endpoint: 'https://fcm.googleapis.com@evil.test/x' }),
      row(2, { endpoint: 'https://127.0.0.1/x' }),
      row(3),
    ]
    const h = harness({ batches: [rows] })
    await runSender(h.deps)
    expect(h.calls.map((call) => call.url)).toEqual([rows[2]!.endpoint])
    expect(h.settled.flat()).toEqual([
      { id: 'row-1', outcome: 'bad' },
      { id: 'row-2', outcome: 'bad' },
      { id: 'row-3', outcome: 'sent' },
    ])
  })
})

describe('what the push service answers', () => {
  it.each([
    [200, 'sent'],
    [201, 'sent'],
    [202, 'sent'],
    [404, 'gone'],
    [410, 'gone'],
    [429, 'retry'],
    [500, 'retry'],
    [502, 'retry'],
    [503, 'retry'],
    [401, 'refused'],
    [403, 'refused'],
    [400, 'bad'],
    [413, 'bad'],
    [405, 'bad'],
    [301, 'bad'],
    [302, 'bad'],
    [307, 'bad'],
    [0, 'bad'],
  ] as const)('%i is %s', async (status, outcome) => {
    expect(classify(status)).toBe(outcome)
    const h = harness({
      batches: [[row(1)]],
      answer: () => ({ status, headers: new Headers(), body: null }) as unknown as Response,
    })
    await runSender(h.deps)
    expect(h.settled.flat()).toEqual([{ id: 'row-1', outcome }])
  })

  it('reads Retry-After as seconds or as a date, only for a retry, and never more than a day', async () => {
    const answers: [Response, number | undefined][] = [
      [new Response(null, { status: 429, headers: { 'Retry-After': '120' } }), 120],
      [
        new Response(null, {
          status: 503,
          headers: { 'Retry-After': new Date(NOW + 90_000).toUTCString() },
        }),
        90,
      ],
      [new Response(null, { status: 503, headers: { 'Retry-After': '99999999' } }), 86_400],
      [new Response(null, { status: 503, headers: { 'Retry-After': 'soon' } }), undefined],
      [new Response(null, { status: 503 }), undefined],
      [new Response(null, { status: 410, headers: { 'Retry-After': '5' } }), undefined],
    ]
    for (const [response, seconds] of answers) {
      const h = harness({ batches: [[row(1)]], answer: () => response })
      await runSender(h.deps)
      const [result] = h.settled.flat()
      expect(result?.retryAfter, `${response.status}`).toBe(seconds)
    }
    expect(retryAfterSeconds(new Date(NOW - 5000).toUTCString(), NOW)).toBe(0)
  })

  it('a network error and a timeout are a retry, and the body of an answer is never read', async () => {
    const body = { cancel: vi.fn(async () => {}) }
    const read = vi.fn()
    // sends end in any order, so each answer is chosen by the address and not by the turn
    const h = harness({
      batches: [[row(1), row(2)]],
      answer: ({ url }) =>
        url.endsWith('-1')
          ? Promise.reject(new TypeError(`fetch failed https://fcm.googleapis.com/${SECRET_PATH}`))
          : ({
              status: 201,
              headers: new Headers(),
              body,
              text: read,
              json: read,
              arrayBuffer: read,
            } as unknown as Response),
    })
    await runSender(h.deps)
    expect(outcomes(h.settled)).toEqual(['retry', 'sent'])
    expect(body.cancel).toHaveBeenCalledOnce()
    expect(read).not.toHaveBeenCalled()
  })

  it('follows no redirect: one request, made with redirect "manual", whatever Location says', async () => {
    const h = harness({
      batches: [[row(1)]],
      answer: () =>
        new Response(null, { status: 302, headers: { Location: 'https://evil.test/' } }),
    })
    await runSender(h.deps)
    expect(h.calls).toHaveLength(1)
    expect(h.calls[0]!.init.redirect).toBe('manual')
    expect(h.calls[0]!.init.credentials).toBe('omit')
    expect(outcomes(h.settled)).toEqual(['bad'])
  })
})

describe('the request', () => {
  it('sends what the DM shows with nothing of it but who and where (RYT-266)', async () => {
    const h = harness({
      batches: [[row(1, { kind: 'shown', facts: { kind: 'shown', by: 'Koka' } })]],
    })
    await runSender(h.deps)
    expect(outcomes(h.settled)).toEqual(['sent'])
    const message = JSON.parse(
      new TextDecoder().decode(await decrypt(h.calls[0]!.init.body as Uint8Array, ua)),
    ) as PushMessage
    expect(message).toMatchObject({
      title: 'Koka te enseña algo',
      body: 'La Puerta de Sal',
      path: `/campaign/${campaignId}/party`,
      tag: `shown:${campaignId}`,
    })
    // The table is waiting: a sleeping phone is woken.
    expect(h.calls[0]!.init.headers).toMatchObject({ Urgency: 'high' })
  })

  // A sender of a former release meets the kind like this: that row goes, nothing else does.
  it('drops a kind it does not know without counting it against the device', async () => {
    const unknown = { kind: 'later', facts: { kind: 'later' } } as unknown as Partial<Claimed>
    const h = harness({ batches: [[row(1, unknown), row(2)]] })
    await runSender(h.deps)
    expect(outcomes(h.settled).sort()).toEqual(['refused', 'sent'])
    expect(h.calls).toHaveLength(1)
  })

  it('carries the encrypted message, its lifetime, urgency, topic and a VAPID signature', async () => {
    const h = harness({
      batches: [
        [
          row(1),
          row(2, {
            kind: 'gift',
            facts: { kind: 'gift', character_id: '7d1c2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f' },
            ttl: 21_600,
          }),
        ],
      ],
    })
    await runSender(h.deps)
    expect(h.calls).toHaveLength(2)
    // the sends finish in any order: each call is found by its own address
    const turn = h.calls.find((call) => call.url.endsWith('-1'))
    const gift = h.calls.find((call) => call.url.endsWith('-2'))
    const headers = (call: Call) => call.init.headers as Record<string, string>
    expect(turn!.init.method).toBe('POST')
    expect(headers(turn!)).toMatchObject({
      'Content-Encoding': 'aes128gcm',
      TTL: '300',
      Urgency: 'high',
    })
    expect(headers(gift!)).toMatchObject({ TTL: '21600', Urgency: 'normal' })
    expect(headers(turn!).Topic).toMatch(/^[A-Za-z0-9_-]{32}$/)
    expect(headers(turn!).Topic).not.toBe(headers(gift!).Topic)
    const claims = JSON.parse(
      new TextDecoder().decode(
        base64urlDecode(/t=[\w-]+\.([\w-]+)\./.exec(headers(turn!).Authorization)![1]!),
      ),
    ) as Record<string, unknown>
    expect(claims).toMatchObject({ aud: 'https://fcm.googleapis.com', sub: 'https://rytta.app' })
    expect(headers(turn!).Authorization).toMatch(new RegExp(`, k=${vapid.publicKey}$`))

    const message = JSON.parse(
      new TextDecoder().decode(await decrypt(turn!.init.body as Uint8Array, ua)),
    ) as PushMessage
    expect(message).toMatchObject({
      v: 1,
      title: 'Te toca, Bruna',
      body: 'La Puerta de Sal',
      path: `/campaign/${campaignId}/combat`,
      tag: `turn:${campaignId}`,
      renotify: true,
      always: false,
    })
    expect((turn!.init.body as Uint8Array).length % 128).toBe((86 + 16) % 128)
  })

  it('writes the hour of the moment it sends, not of the moment it was queued', async () => {
    const facts = {
      kind: 'remind_going',
      starts_at: '2027-01-07T18:00:00Z',
      time_zone: 'Europe/Madrid',
    } as const
    const at = (iso: string) => async () => {
      const h = harness({
        batches: [[row(1, { kind: 'remind_going', facts })]],
        now: () => Date.parse(iso),
      })
      await runSender(h.deps)
      const text = new TextDecoder().decode(await decrypt(h.calls[0]!.init.body as Uint8Array, ua))
      return (JSON.parse(text) as PushMessage).title
    }
    expect(await at('2027-01-06T17:00:00Z')()).toBe('Mañana jugamos')
    expect(await at('2027-01-07T08:00:00Z')()).toBe('Hoy jugamos')
  })

  it("a row we cannot write is refused (never the device's fault), a key the browser gave that does not work is bad, and the rest go on", async () => {
    const broken = row(1, {
      kind: 'next',
      facts: {
        kind: 'next',
        change: 'new',
        starts_at: '2027-01-07T18:00:00Z',
        time_zone: 'Mars/Olympus',
        dm: false,
      },
    })
    const h = harness({ batches: [[broken, row(2), row(3, { p256dh: 'AAAA' })]] })
    await runSender(h.deps)
    expect(h.settled.flat()).toEqual([
      { id: 'row-1', outcome: 'refused' },
      { id: 'row-2', outcome: 'sent' },
      { id: 'row-3', outcome: 'bad' },
    ])
    expect(h.calls).toHaveLength(1)
  })
})

describe('the signing key', () => {
  it('makes the pair on the first run, with no rows to send, and stores it', async () => {
    const h = harness({ keys: null, batches: [[]] })
    await runSender(h.deps)
    expect(h.stored).toHaveLength(1)
    expect(h.stored[0]!.publicKey).toMatch(/^[A-Za-z0-9_-]{87}$/)
    expect(h.calls).toHaveLength(0)
  })

  it('does not make another when one is stored', async () => {
    const h = harness({ batches: [[row(1)]] })
    await runSender(h.deps)
    expect(h.stored).toHaveLength(0)
    expect(h.state.keys).toBe(vapid)
  })

  it('the first writer wins: what the database answers is what signs, not what was made here', async () => {
    const winner = await generateVapidKeys()
    const h = harness({ keys: null, batches: [[row(1)]] })
    h.deps.store = async (made) => {
      h.stored.push(made)
      return winner
    }
    await runSender(h.deps)
    expect(h.stored[0]!.publicKey).not.toBe(winner.publicKey)
    const authorization = (h.calls[0]!.init.headers as Record<string, string>).Authorization
    expect(authorization).toMatch(new RegExp(`, k=${winner.publicKey}$`))
  })

  it('keeps every claimed row for later when there is no key to sign with', async () => {
    const h = harness({ keys: null, batches: [[row(1), row(2)]] })
    h.deps.store = async () => {
      throw new Error(`vault down ${SECRET_PATH}`)
    }
    await runSender(h.deps)
    expect(h.calls).toHaveLength(0)
    expect(outcomes(h.settled)).toEqual(['retry', 'retry'])
  })

  it("a stored pair that is damaged is a retry, not the end of anybody's subscription", async () => {
    const other = await generateVapidKeys()
    const h = harness({
      keys: { publicKey: other.publicKey, privateJwk: vapid.privateJwk },
      batches: [[row(1)]],
    })
    await runSender(h.deps)
    expect(h.calls).toHaveLength(0)
    expect(outcomes(h.settled)).toEqual(['retry'])
  })
})

describe('a run', () => {
  it('a wrong token is told to the caller, and nothing else happens', async () => {
    const h = harness({ batches: [null] })
    expect(await startSender(h.deps)).toEqual({ status: 'unauthorized' })
    await runSender(harness({ batches: [null] }).deps)
    expect(h.state.settles).toBe(0)
    expect(h.calls).toHaveLength(0)
  })

  it('answers before the work is done and never rejects afterwards', async () => {
    const h = harness({ batches: [[row(1)]] })
    h.deps.settle = async () => {
      throw new Error(`database said ${SECRET_PATH}`)
    }
    const started = await startSender(h.deps)
    expect(started.status).toBe('accepted')
    if (started.status === 'accepted') await expect(started.done).resolves.toBeUndefined()
  })

  it('a database that cannot be reached says one word of ours', async () => {
    const h = harness()
    h.deps.claim = async () => {
      throw new Error(`password=hunter2 ${SECRET_PATH}`)
    }
    await expect(startSender(h.deps)).rejects.toThrow('sender_unavailable')
  })

  it('claims again until nothing is left, and logs one line of counts', async () => {
    const answers = [201, 410, 503, 403, 400, 201]
    const h = harness({
      batches: [
        [row(1), row(2), row(3)],
        [row(4), row(5), row(6)],
      ],
      answer: () => new Response(null, { status: answers.shift()! }),
    })
    await runSender(h.deps)
    expect(h.state.claims).toBe(3)
    expect(h.settled).toHaveLength(2)
    expect(h.logged).toEqual([{ sent: 2, gone: 1, retry: 1, refused: 1, bad: 1 }])
  })

  it('logs nothing when there was nothing to send', async () => {
    const h = harness()
    await runSender(h.deps)
    expect(h.logged).toEqual([])
  })

  it('a row with no usable lifetime is refused, not blamed on the device', async () => {
    const h = harness({ batches: [[row(1, { ttl: 0 }), row(2, { ttl: Number.NaN })]] })
    await runSender(h.deps)
    expect(outcomes(h.settled)).toEqual(['refused', 'refused'])
    expect(h.calls).toHaveLength(0)
  })

  it('stops after its share of rows, and after its time', async () => {
    const bad = (n: number) => row(n, { endpoint: 'https://127.0.0.1/x' })
    const forever = Array.from({ length: 30 }, (_, batch) =>
      Array.from({ length: 20 }, (_, at) => bad(batch * 20 + at)),
    )
    const many = harness({ batches: forever })
    await runSender(many.deps)
    expect(many.settled.flat()).toHaveLength(MAX_ROWS_PER_RUN)

    let clock = NOW
    const slow = harness({
      batches: [[bad(1)], [bad(2)], [bad(3)]],
      now: () => (clock += RUN_LIMIT_MS / 2),
    })
    await runSender(slow.deps)
    expect(slow.settled.flat().length).toBeLessThan(3)
    expect(slow.state.claims).toBeLessThanOrEqual(3)
  })

  it('sends ten at a time at most', async () => {
    // Each send waits for a gate the test opens, so who is in flight is known, not guessed.
    let open = 0
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => (release = resolve))
    const h = harness({
      batches: [Array.from({ length: 20 }, (_, n) => row(n))],
      answer: async () => {
        open++
        await gate
        open--
        return new Response(null, { status: 201 })
      },
    })
    const run = runSender(h.deps)
    while (h.calls.length < CONCURRENCY) await new Promise((resolve) => setImmediate(resolve))
    // give an eleventh every chance to start; it must not
    for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setImmediate(resolve))
    expect(h.calls).toHaveLength(CONCURRENCY)
    expect(open).toBe(CONCURRENCY)
    release()
    await run
    expect(h.calls).toHaveLength(20)
  })

  describe('with a slow address', () => {
    beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }))
    afterEach(() => vi.useRealTimers())

    it('never holds back the others, and is cut after five seconds', async () => {
      const aborted: string[] = []
      const h = harness({
        batches: [Array.from({ length: 12 }, (_, n) => row(n))],
        answer: ({ url, init }) =>
          url.endsWith('-0')
            ? new Promise<Response>((_, reject) =>
                init.signal!.addEventListener('abort', () => {
                  aborted.push('row-0')
                  reject(new Error(`aborted ${url}`))
                }),
              )
            : new Response(null, { status: 201 }),
      })
      const run = runSender(h.deps)
      // every other address was called while the first was still waiting
      while (h.calls.length < 12) await new Promise((resolve) => setImmediate(resolve))
      expect(h.state.settles).toBe(0)
      await vi.advanceTimersByTimeAsync(SEND_TIMEOUT_MS - 1)
      expect(aborted).toEqual([])
      await vi.advanceTimersByTimeAsync(1)
      await run
      expect(aborted).toEqual(['row-0'])
      expect(h.settled[0]![0]).toEqual({ id: 'row-0', outcome: 'retry' })
      expect(outcomes(h.settled).filter((outcome) => outcome === 'sent')).toHaveLength(11)
    })
  })
})

describe('what a log can learn', () => {
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
    vi.spyOn(console, name).mockImplementation(() => {}),
  )
  afterEach(() => spies.forEach((spy) => spy.mockClear()))

  /** Everything that left the sender by a log, a console or an error. */
  function leaked(h: ReturnType<typeof harness>, errors: unknown[]): string {
    return JSON.stringify([h.logged, spies.map((spy) => spy.mock.calls), errors], (_key, value) =>
      value instanceof Error
        ? { name: value.name, message: value.message, stack: value.stack }
        : value,
    )
  }
  const secrets = () => [
    SECRET_PATH,
    'fcm.googleapis.com',
    'Bruna',
    'La Puerta de Sal',
    'Te toca',
    'hunter2',
    vapid.privateJwk.d!,
    ua.subscription.p256dh,
    ua.subscription.auth,
  ]

  it('holds five counts and nothing else, after every kind of failure', async () => {
    const failures: (() => Reply)[] = [
      () =>
        Promise.reject(
          new Error(`getaddrinfo https://fcm.googleapis.com/fcm/send/${SECRET_PATH}-1 Bruna`),
        ),
      () => new Response(null, { status: 500 }),
      () => new Response(null, { status: 403 }),
      () => new Response(null, { status: 410 }),
      () => new Response(null, { status: 201 }),
    ]
    const h = harness({
      batches: [Array.from({ length: 5 }, (_, n) => row(n + 1))],
      answer: () => failures.shift()!(),
    })
    const errors: unknown[] = []
    await runSender(h.deps).catch((error) => errors.push(error))
    expect(h.logged).toEqual([{ sent: 1, gone: 1, retry: 2, refused: 1, bad: 0 }])
    const text = leaked(h, errors)
    for (const secret of secrets()) expect(text, secret).not.toContain(secret)
  })

  it('also when the database throws, in any of its calls', async () => {
    const make = (where: 'claim' | 'settle' | 'keys' | 'store') => {
      const h = harness({ batches: [[row(1), row(2)]], keys: where === 'store' ? null : vapid })
      const boom = async () => {
        throw new Error(`hunter2 ${SECRET_PATH} Bruna La Puerta de Sal ${vapid.privateJwk.d}`)
      }
      if (where === 'claim') {
        let first = true
        const claim = h.deps.claim
        h.deps.claim = () => (first ? ((first = false), claim()) : boom())
      } else h.deps[where] = boom as never
      return h
    }
    for (const where of ['claim', 'settle', 'keys', 'store'] as const) {
      const h = make(where)
      const errors: unknown[] = []
      await runSender(h.deps).catch((error) => errors.push(error))
      const text = leaked(h, errors)
      for (const secret of secrets()) expect(text, `${where}: ${secret}`).not.toContain(secret)
    }
    const first = harness()
    first.deps.claim = async () => {
      throw new Error(`hunter2 ${SECRET_PATH}`)
    }
    const errors: unknown[] = []
    await runSender(first.deps).catch((error) => errors.push(error))
    expect(errors).toHaveLength(1)
    expect(leaked(first, errors)).not.toContain('hunter2')
  })

  it('never writes to the console', async () => {
    const h = harness({ batches: [[row(1), row(2, { endpoint: 'https://127.0.0.1/x' })]] })
    await runSender(h.deps)
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })
})
