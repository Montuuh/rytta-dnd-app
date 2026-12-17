import { afterEach, describe, expect, it, vi } from 'vitest'
import worker, {
  purge,
  sweep,
  sweepHoldAbove,
  type Env,
} from '../../workers/media-api/src/index.ts'
import { signToken } from '../../workers/media-api/src/lib.ts'

// RYT-198: the media Worker end to end against fake R2 buckets and a fake Supabase.
const id = '0f5e3f0e-4a57-4b0a-9a4e-0d7b8f0e1c21'
const file = `public/${id}/${id}/${id}.webp`

function bucket() {
  const objects = new Map<string, { etag: string; size: number }>()
  return {
    objects,
    put: vi.fn(async (key: string) => {
      const object = { etag: 'e', size: 3 }
      objects.set(key, object)
      return object
    }),
    head: vi.fn(async (key: string) => objects.get(key) ?? null),
    get: vi.fn(async (key: string) => {
      const object = objects.get(key)
      return object
        ? {
            ...object,
            body: new Blob(['abc']).stream(),
            httpEtag: `"${object.etag}"`,
            httpMetadata: { contentType: 'image/webp' },
          }
        : null
    }),
    delete: vi.fn(async (keys: string | string[]) => {
      for (const key of [keys].flat()) objects.delete(key)
    }),
  }
}

function setup(answers: Record<string, unknown> = {}) {
  const env = {
    MEDIA: bucket(),
    MEDIA_PRE: bucket(),
    PRIVATE: bucket(),
    PRIVATE_PRE: bucket(),
    SUPABASE_URL: 'https://db.example',
    SUPABASE_KEY: 'sb_publishable_x',
    SIGNING_KEY: 's'.repeat(40),
    WORKER_KEY: 'w'.repeat(40),
    ORIGINS: 'https://rytta.app',
  }
  const calls: { url: string; headers: Record<string, string>; body: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({
        url,
        headers: init.headers as Record<string, string>,
        body: init.body ? JSON.parse(String(init.body)) : null,
      })
      const name = url.split('/rpc/')[1] ?? ''
      return new Response(JSON.stringify(answers[name] ?? null), { status: 200 })
    }),
  )
  return { env, calls }
}
const upload = (path = file, headers: Record<string, string> = {}) =>
  new Request(`https://files.example/storage/v1/object/character-portraits/${path}`, {
    method: 'POST',
    body: 'abc',
    headers: {
      Authorization: 'Bearer user',
      'Content-Type': 'image/webp',
      'Content-Length': '3',
      ...headers,
    },
  })
const run = (request: Request, env: unknown) => worker.fetch(request, env as Env)

afterEach(() => vi.unstubAllGlobals())

describe('media Worker', () => {
  it('fails closed without its keys and refuses uploads without a session', async () => {
    const { env } = setup()
    expect((await run(upload(), { ...env, WORKER_KEY: '' })).status).toBe(503)
    const response = await run(upload(file, { Authorization: '' }), env)
    expect(response.status).toBe(401)
    expect(env.PRIVATE.put).not.toHaveBeenCalled()
  })

  it('passes on the MCP server key and call to the database, only well formed (RYT-242)', async () => {
    const action = '5c1d9a3e-2b7f-4c1a-9e3d-7a6b5c4d3e2f'
    const key = 'k'.repeat(48)
    const allowed = setup({ media_record: true })
    const mcp = { 'x-rytta-mcp': key, 'x-rytta-mcp-action': action }
    expect((await run(upload(file, mcp), allowed.env)).status).toBe(200)
    const record = allowed.calls.find((call) => call.url.endsWith('/rpc/media_record'))!
    expect(record.headers).toMatchObject({ ...mcp, Authorization: 'Bearer user' })
    // The confirmation goes as the Worker alone, never with the member's headers.
    const settle = allowed.calls.find((call) => call.url.endsWith('/rpc/media_settle'))!
    expect(settle.headers['x-rytta-mcp']).toBeUndefined()
    const malformed: Record<string, string>[] = [
      { 'x-rytta-mcp': 'short', 'x-rytta-mcp-action': action },
      { 'x-rytta-mcp': key, 'x-rytta-mcp-action': 'not-a-uuid' },
      { 'x-rytta-mcp': key },
    ]
    for (const bad of malformed) {
      const { env, calls } = setup({ media_record: true })
      await run(upload(file, bad), env)
      const sent = calls.find((call) => call.url.endsWith('/rpc/media_record'))!
      expect(sent.headers['x-rytta-mcp']).toBeUndefined()
      expect(sent.headers['x-rytta-mcp-action']).toBeUndefined()
    }
  })

  it('reserves the record as the Worker before writing, and writes nothing when refused', async () => {
    const refused = setup({ media_record: false })
    expect((await run(upload(), refused.env)).status).toBe(403)
    expect(refused.env.PRIVATE.put).not.toHaveBeenCalled()
    const allowed = setup({ media_record: true })
    expect((await run(upload(), allowed.env)).status).toBe(200)
    expect(allowed.env.PRIVATE.put).toHaveBeenCalledWith(
      `character-portraits/${file}`,
      expect.anything(),
      { httpMetadata: { contentType: 'image/webp' } },
    )
    const record = allowed.calls.find((call) => call.url.endsWith('/rpc/media_record'))!
    expect(record.headers['X-Media-Worker']).toBe('w'.repeat(40))
    expect(record.headers.Authorization).toBe('Bearer user')
  })

  it('forgets the reservation when R2 refuses the bytes', async () => {
    const { env, calls } = setup({ media_record: true })
    env.PRIVATE.put.mockRejectedValueOnce(new Error('length mismatch'))
    expect((await run(upload(), env)).status).toBe(500)
    expect(calls.some((call) => call.url.endsWith('/rpc/media_forget'))).toBe(true)
  })

  it('keeps PRE paths in the PRE buckets and refuses bad shapes, types and sizes', async () => {
    const { env } = setup({ media_record: true })
    await run(upload(file.replace('public/', 'pre/')), env)
    expect(env.PRIVATE_PRE.put).toHaveBeenCalled()
    expect(env.PRIVATE.put).not.toHaveBeenCalled()
    expect((await run(upload(file, { 'Content-Type': 'image/gif' }), env)).status).toBe(415)
    expect((await run(upload(file, { 'Content-Length': '2000000' }), env)).status).toBe(413)
    const bad = new Request(
      'https://files.example/storage/v1/object/character-portraits/%E0%A4%A',
      {
        method: 'POST',
        headers: { Authorization: 'Bearer user' },
      },
    )
    expect((await run(bad, env)).status).toBe(404)
  })

  it('answers CORS only for allowed origins', async () => {
    const { env } = setup()
    const preflight = (origin: string) =>
      run(
        new Request('https://files.example/x', { method: 'OPTIONS', headers: { Origin: origin } }),
        env,
      )
    expect((await preflight('https://rytta.app')).headers.get('Access-Control-Allow-Origin')).toBe(
      'https://rytta.app',
    )
    expect(
      (await preflight('https://evil.example')).headers.get('Access-Control-Allow-Origin'),
    ).toBeNull()
  })
})

// RYT-202: the routes the first round left untested, the upload confirmation and the sweep.
const pre = file.replace('public/', 'pre/')
const other = `public/${id}/${id}/11111111-${id.slice(9)}.webp`
const rpcCall = <T extends { url: string }>(calls: T[], name: string) =>
  calls.filter((call) => call.url.endsWith(`/rpc/${name}`))
const remove = (bucket: string, body: unknown, authorization = 'Bearer user') =>
  new Request(`https://files.example/storage/v1/object/${bucket}`, {
    method: 'DELETE',
    body: JSON.stringify(body),
    headers: { Authorization: authorization, 'Content-Type': 'application/json' },
  })
const sign = (bucket: string, path: string | null, body: unknown) =>
  new Request(`https://files.example/storage/v1/object/sign/${bucket}${path ? `/${path}` : ''}`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { Authorization: 'Bearer user', 'Content-Type': 'application/json' },
  })
const read = (bucket: string, path: string, token: string) =>
  new Request(`https://files.example/storage/v1/object/sign/${bucket}/${path}?token=${token}`)
const now = () => Math.floor(Date.now() / 1000)
const expiryOf = (signedURL: string) => Number(signedURL.split('token=')[1]!.split('.')[0])

describe('media Worker removal', () => {
  it('deletes from R2 exactly what the database forgot, per environment', async () => {
    const { env, calls } = setup({ media_forget: [file, pre] })
    env.PRIVATE.objects.set(`item-images/${file}`, { etag: 'e', size: 3 })
    env.PRIVATE_PRE.objects.set(`item-images/${pre}`, { etag: 'e', size: 3 })
    const response = await run(remove('item-images', { prefixes: [file, pre] }), env)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual([
      { name: file, bucket_id: 'item-images' },
      { name: pre, bucket_id: 'item-images' },
    ])
    expect(env.PRIVATE.delete).toHaveBeenCalledWith([`item-images/${file}`])
    expect(env.PRIVATE_PRE.delete).toHaveBeenCalledWith([`item-images/${pre}`])
    const [forget] = rpcCall(calls, 'media_forget')
    expect(forget).toMatchObject({
      headers: { Authorization: 'Bearer user', 'X-Media-Worker': 'w'.repeat(40) },
      body: { target_bucket: 'item-images', object_names: [file, pre] },
    })
  })

  it('removes pack pictures at their own path in the public bucket', async () => {
    const { env } = setup({ media_forget: [file] })
    await run(remove('pack-images', { prefixes: [file] }), env)
    expect(env.MEDIA.delete).toHaveBeenCalledWith([file])
    expect(env.PRIVATE.delete).not.toHaveBeenCalled()
  })

  it('answers only what R2 held, without calling Storage', async () => {
    const { env, calls } = setup({ media_forget: [file] })
    const response = await run(remove('shop-images', { prefixes: [file, other] }), env)
    expect(await response.json()).toEqual([{ name: file, bucket_id: 'shop-images' }])
    expect(calls.some((call) => call.url.includes('/storage/v1/'))).toBe(false)
  })

  it('removes nothing when the database forgets nothing or the request is malformed', async () => {
    const { env, calls } = setup({ media_forget: [] })
    const response = await run(remove('item-images', { prefixes: [file] }), env)
    expect(await response.json()).toEqual([])
    expect(env.PRIVATE.delete).not.toHaveBeenCalled()
    for (const body of [
      {},
      { prefixes: [] },
      { prefixes: ['../etc/passwd', 7] },
      { prefixes: Array.from({ length: 201 }, () => file) },
    ])
      expect((await run(remove('item-images', body), env)).status).toBe(400)
    expect(rpcCall(calls, 'media_forget')).toHaveLength(1)
    expect((await run(remove('item-images', { prefixes: [file] }, ''), env)).status).toBe(401)
    expect(
      (await run(remove('item-images', { prefixes: [file] }), { ...env, WORKER_KEY: 'x' })).status,
    ).toBe(503)
  })
})

describe('media Worker signing', () => {
  it('signs one path the database allows to read, asking as the person', async () => {
    const { env, calls } = setup({ media_authorize: [true] })
    const response = await run(sign('tabletop-media', file, { expiresIn: 600 }), env)
    expect(response.status).toBe(200)
    const { signedURL } = (await response.json()) as { signedURL: string }
    expect(signedURL.startsWith(`/object/sign/tabletop-media/${file}?token=`)).toBe(true)
    expect(expiryOf(signedURL) - now()).toBeGreaterThan(590)
    expect(expiryOf(signedURL) - now()).toBeLessThanOrEqual(600)
    const [authorize] = rpcCall(calls, 'media_authorize')
    expect(authorize).toMatchObject({
      headers: { Authorization: 'Bearer user' },
      body: { target_bucket: 'tabletop-media', object_names: [file], action: 'read' },
    })
    expect(authorize!.headers['X-Media-Worker']).toBeUndefined()
  })

  it('refuses one path the database refuses or cannot answer for, or that is malformed', async () => {
    const refused = setup({ media_authorize: [false] })
    expect((await run(sign('item-images', file, {}), refused.env)).status).toBe(400)
    expect((await run(sign('item-images', file, {}), setup().env)).status).toBe(403)
    const malformed = setup({ media_authorize: [true] })
    expect((await run(sign('item-images', 'staging/x/y.webp', {}), malformed.env)).status).toBe(400)
    expect((await run(sign('avatars', file, {}), malformed.env)).status).toBe(404)
  })

  it('signs a batch path by path and never a malformed or refused one', async () => {
    const { env } = setup({ media_authorize: [true, false, true] })
    const response = await run(
      sign('shop-images', null, { paths: [file, pre, 'public/../x.webp', 9], expiresIn: 5 }),
      env,
    )
    expect(response.status).toBe(200)
    const signed = (await response.json()) as { path: string; signedURL: string | null }[]
    expect(signed.map((entry) => [entry.path, entry.signedURL !== null])).toEqual([
      [file, true],
      [pre, false],
      ['public/../x.webp', false],
    ])
    // A lifetime below a minute is raised to one.
    expect(expiryOf(signed[0]!.signedURL!) - now()).toBeGreaterThanOrEqual(59)
  })

  it('refuses empty, malformed and oversized batches before asking the database', async () => {
    const { env, calls } = setup({ media_authorize: [] })
    for (const body of [{}, { paths: [] }, { paths: 'x' }, { paths: Array(201).fill(file) }])
      expect((await run(sign('item-images', null, body), env)).status).toBe(400)
    expect(rpcCall(calls, 'media_authorize')).toHaveLength(0)
    const full = await run(sign('item-images', null, { paths: Array(200).fill(file) }), env)
    expect(full.status).toBe(200)
    const refused = setup()
    expect((await run(sign('item-images', null, { paths: [file] }), refused.env)).status).toBe(403)
  })
})

describe('media Worker signed reads', () => {
  const key = 's'.repeat(40)

  it('serves a valid link from the right bucket with private caching', async () => {
    const { env, calls } = setup()
    env.PRIVATE.objects.set(`item-images/${file}`, { etag: 'e1', size: 3 })
    const token = await signToken(key, 'item-images', file, now() + 300)
    const response = await run(read('item-images', file, token), env)
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('abc')
    expect(response.headers.get('Content-Type')).toBe('image/webp')
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(response.headers.get('Cache-Control')).toMatch(/^private, max-age=(29\d|300)$/)
    expect(calls).toHaveLength(0)
  })

  it('refuses expired, tampered, foreign-key and other-bucket links', async () => {
    const { env } = setup()
    env.PRIVATE.objects.set(`item-images/${file}`, { etag: 'e1', size: 3 })
    const expired = await signToken(key, 'item-images', file, now() - 1)
    const valid = await signToken(key, 'item-images', file, now() + 300)
    const [expires, mac] = valid.split('.') as [string, string]
    const tampered = [
      `${Number(expires) + 60}.${mac}`,
      `${expires}.${mac.slice(0, -1)}${mac.endsWith('A') ? 'B' : 'A'}`,
      await signToken('o'.repeat(40), 'item-images', file, now() + 300),
      '',
    ]
    for (const token of [expired, ...tampered])
      expect((await run(read('item-images', file, token), env)).status).toBe(400)
    expect((await run(read('shop-images', file, valid), env)).status).toBe(400)
    expect(env.PRIVATE.get).not.toHaveBeenCalled()
  })

  it('keeps environments apart: a production link never reads a PRE path', async () => {
    const { env } = setup()
    env.PRIVATE_PRE.objects.set(`item-images/${pre}`, { etag: 'e1', size: 3 })
    const production = await signToken(key, 'item-images', file, now() + 300)
    expect((await run(read('item-images', pre, production), env)).status).toBe(400)
    const prePath = await signToken(key, 'item-images', pre, now() + 300)
    expect((await run(read('item-images', pre, prePath), env)).status).toBe(200)
    expect(env.PRIVATE_PRE.get).toHaveBeenCalledWith(`item-images/${pre}`)
    expect(env.PRIVATE.get).not.toHaveBeenCalled()
    // A path outside both environments is refused before any lookup, even when signed.
    const odd = await signToken(key, 'item-images', 'staging/x/y.webp', now() + 300)
    expect((await run(read('item-images', 'staging/x/y.webp', odd), env)).status).toBe(400)
  })

  it('answers 404 for a signed path R2 does not hold', async () => {
    const { env } = setup()
    const token = await signToken(key, 'item-images', file, now() + 300)
    expect((await run(read('item-images', file, token), env)).status).toBe(404)
  })
})

describe('media Worker upload confirmation and sweep', () => {
  it('confirms a stored upload as the Worker, without the person token', async () => {
    const { env, calls } = setup({ media_record: true, media_settle: { stored: 1, forgotten: [] } })
    expect((await run(upload(), env)).status).toBe(200)
    const [settle] = rpcCall(calls, 'media_settle')
    expect(settle).toMatchObject({
      headers: { Authorization: 'Bearer sb_publishable_x', 'X-Media-Worker': 'w'.repeat(40) },
      body: { entries: [{ bucket: 'character-portraits', name: file, stored: true }] },
    })
    expect(env.PRIVATE.objects.has(`character-portraits/${file}`)).toBe(true)
  })

  it('deletes the bytes when the record was forgotten while they were on their way', async () => {
    const { env } = setup({ media_record: true, media_settle: { stored: 0, forgotten: [] } })
    expect((await run(upload(), env)).status).toBe(500)
    expect(env.PRIVATE.objects.has(`character-portraits/${file}`)).toBe(false)
  })

  it('keeps the file when the confirmation cannot be sent; the sweep confirms it later', async () => {
    const { env } = setup({ media_record: true })
    expect((await run(upload(), env)).status).toBe(200)
    expect(env.PRIVATE.objects.has(`character-portraits/${file}`)).toBe(true)
  })

  it('confirms the old reservations R2 holds and forgets only those it lacks', async () => {
    const { env, calls } = setup({
      media_unsettled: [
        { bucket: 'item-images', name: file },
        { bucket: 'pack-images', name: pre },
        { bucket: 'item-images', name: other },
        { bucket: 'avatars', name: file },
        { bucket: 'item-images', name: '../x' },
      ],
      media_settle: { stored: 2, forgotten: [{ bucket: 'item-images', name: other }] },
    })
    env.PRIVATE.objects.set(`item-images/${file}`, { etag: 'e', size: 3 })
    env.MEDIA_PRE.objects.set(pre, { etag: 'e', size: 3 })
    expect(await sweep(env as unknown as Env)).toEqual({
      checked: 3,
      stored: 2,
      forgotten: 1,
      held: 0,
    })
    const [list] = rpcCall(calls, 'media_unsettled')
    expect(list).toMatchObject({
      headers: { Authorization: 'Bearer sb_publishable_x', 'X-Media-Worker': 'w'.repeat(40) },
      body: { max_rows: 100 },
    })
    expect(rpcCall(calls, 'media_settle')[0]!.body).toEqual({
      entries: [
        { bucket: 'item-images', name: file, stored: true },
        { bucket: 'pack-images', name: pre, stored: true },
        { bucket: 'item-images', name: other, stored: false },
      ],
    })
    // The sweep never deletes from R2: it only forgets records whose file is not there.
    for (const store of [env.MEDIA, env.MEDIA_PRE, env.PRIVATE, env.PRIVATE_PRE])
      expect(store.delete).not.toHaveBeenCalled()
  })

  it('forgets nothing when most of a large batch looks missing (a wrong binding)', async () => {
    const names = Array.from(
      { length: sweepHoldAbove + 2 },
      (_, index) => `public/${id}/${id}/${String(index).padStart(8, '0')}-${id.slice(9)}.webp`,
    )
    const { env, calls } = setup({
      media_unsettled: names.map((name) => ({ bucket: 'item-images', name })),
      media_settle: { stored: 1, forgotten: [] },
    })
    env.PRIVATE.objects.set(`item-images/${names[0]}`, { etag: 'e', size: 3 })
    expect(await sweep(env as unknown as Env)).toMatchObject({
      checked: names.length,
      held: names.length - 1,
      forgotten: 0,
    })
    expect(rpcCall(calls, 'media_settle')[0]!.body).toEqual({
      entries: [{ bucket: 'item-images', name: names[0], stored: true }],
    })
  })

  it('skips malformed entries from the database', async () => {
    const { env, calls } = setup({
      media_unsettled: [null, 7, { bucket: 'item-images' }, { bucket: 'item-images', name: file }],
      media_settle: { stored: 0, forgotten: [{ bucket: 'item-images', name: file }] },
    })
    expect(await sweep(env as unknown as Env)).toMatchObject({ checked: 1, forgotten: 1 })
    expect(rpcCall(calls, 'media_settle')[0]!.body).toEqual({
      entries: [{ bucket: 'item-images', name: file, stored: false }],
    })
  })

  it('answers 500 when the record is gone even if deleting the bytes fails', async () => {
    const { env } = setup({ media_record: true, media_settle: { stored: 0, forgotten: [] } })
    env.PRIVATE.delete.mockRejectedValueOnce(new Error('R2 unavailable'))
    const response = await run(upload(), env)
    expect(response.status).toBe(500)
    expect(env.PRIVATE.delete).toHaveBeenCalledWith(`character-portraits/${file}`)
  })

  it('leaves a record alone when R2 cannot answer for it', async () => {
    const { env, calls } = setup({ media_unsettled: [{ bucket: 'item-images', name: file }] })
    env.PRIVATE.head.mockRejectedValueOnce(new Error('R2 unavailable'))
    expect(await sweep(env as unknown as Env)).toEqual({
      checked: 0,
      stored: 0,
      forgotten: 0,
      held: 0,
    })
    expect(rpcCall(calls, 'media_settle')).toHaveLength(0)
  })

  it('does nothing without its key or when the database does not answer', async () => {
    const keyless = setup({ media_unsettled: [{ bucket: 'item-images', name: file }] })
    await sweep({ ...keyless.env, WORKER_KEY: '' } as unknown as Env)
    expect(keyless.calls).toHaveLength(0)
    const silent = setup()
    expect(await sweep(silent.env as unknown as Env)).toEqual({
      checked: 0,
      stored: 0,
      forgotten: 0,
      held: 0,
    })
    expect(rpcCall(silent.calls, 'media_settle')).toHaveLength(0)
  })

  it('runs the sweep from the cron trigger', async () => {
    const { env, calls } = setup({ media_unsettled: [] })
    const pending: Promise<unknown>[] = []
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    await worker.scheduled({}, env as unknown as Env, {
      waitUntil: (promise) => pending.push(promise),
    })
    await Promise.all(pending)
    expect(rpcCall(calls, 'media_unsettled')).toHaveLength(1)
    expect(rpcCall(calls, 'media_expired')).toHaveLength(1)
    expect(log).toHaveBeenCalledWith(
      JSON.stringify({
        sweep: { checked: 0, stored: 0, forgotten: 0, held: 0 },
        purge: { expired: 0, deleted: 0, failed: 0 },
      }),
    )
    log.mockRestore()
  })
})

// RYT-009: the album's expired pictures and day-old unrecorded uploads leave R2.
describe('media Worker purge', () => {
  const album = `public/${id}/${id}/full.webp`
  const thumb = `public/${id}/${id}/thumb.webp`
  const preAlbum = `pre/${id}/${id}/full.webp`

  it('deletes the files the database expired, per environment, as the Worker', async () => {
    const { env, calls } = setup({
      media_expired: [
        { bucket: 'chronicle-pictures', name: album },
        { bucket: 'chronicle-pictures', name: thumb },
        { bucket: 'chronicle-pictures', name: preAlbum },
        { bucket: 'avatars', name: album },
        { bucket: 'chronicle-pictures', name: '../x' },
        null,
      ],
    })
    for (const name of [album, thumb])
      env.PRIVATE.objects.set(`chronicle-pictures/${name}`, { etag: 'e', size: 3 })
    env.PRIVATE_PRE.objects.set(`chronicle-pictures/${preAlbum}`, { etag: 'e', size: 3 })
    expect(await purge(env as unknown as Env)).toEqual({ expired: 3, deleted: 3, failed: 0 })
    expect(rpcCall(calls, 'media_expired')[0]).toMatchObject({
      headers: { Authorization: 'Bearer sb_publishable_x', 'X-Media-Worker': 'w'.repeat(40) },
      body: { max_rows: 200 },
    })
    expect(env.PRIVATE.objects.size).toBe(0)
    expect(env.PRIVATE_PRE.objects.size).toBe(0)
    for (const store of [env.MEDIA, env.MEDIA_PRE]) expect(store.delete).not.toHaveBeenCalled()
  })

  it('counts what R2 fails to delete and does nothing without its key or an answer', async () => {
    const { env } = setup({ media_expired: [{ bucket: 'chronicle-pictures', name: album }] })
    env.PRIVATE.delete.mockRejectedValueOnce(new Error('R2 unavailable'))
    expect(await purge(env as unknown as Env)).toEqual({ expired: 1, deleted: 0, failed: 1 })
    const keyless = setup({ media_expired: [{ bucket: 'chronicle-pictures', name: album }] })
    await purge({ ...keyless.env, WORKER_KEY: '' } as unknown as Env)
    expect(keyless.calls).toHaveLength(0)
    const silent = setup()
    expect(await purge(silent.env as unknown as Env)).toEqual({ expired: 0, deleted: 0, failed: 0 })
  })

  it('takes album uploads up to 4 MB', async () => {
    const { env } = setup({ media_record: true, media_settle: { stored: 1, forgotten: [] } })
    const request = (size: number) =>
      new Request(`https://files.example/storage/v1/object/chronicle-pictures/${album}`, {
        method: 'POST',
        body: 'abc',
        headers: {
          Authorization: 'Bearer user',
          'Content-Type': 'image/webp',
          'Content-Length': String(size),
        },
      })
    expect((await run(request(4194305), env)).status).toBe(413)
    expect((await run(request(3), env)).status).toBe(200)
    expect(env.PRIVATE.objects.has(`chronicle-pictures/${album}`)).toBe(true)
  })
})
