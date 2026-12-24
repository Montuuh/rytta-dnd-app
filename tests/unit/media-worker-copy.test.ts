import { afterEach, describe, expect, it, vi } from 'vitest'
import worker, { type Env } from '../../workers/media-api/src/index.ts'
import { copyRequest, environmentOf, route } from '../../workers/media-api/src/lib.ts'

// RYT-266: the DM shows a picture that only the DM may read, so the Worker makes a copy of it that
// carries no name and that the database can hand to whoever it is shown to.
const campaign = '0f5e3f0e-4a57-4b0a-9a4e-0d7b8f0e1c21'
const picture = '7b1d9a3e-2b7f-4c1a-9e3d-7a6b5c4d3e2f'
const shown = '5c1d9a3e-2b7f-4c1a-9e3d-7a6b5c4d3e2f'
const album = `public/${campaign}/${picture}/full.webp`
const to = `public/${campaign}/${shown}/full.webp`
const pre = (path: string) => path.replace('public/', 'pre/')

type Stored = { bytes: string; type?: string; size?: number }
function bucket() {
  const objects = new Map<string, Stored>()
  const meta = (object: Stored) => ({
    etag: 'e',
    size: object.size ?? object.bytes.length,
    httpMetadata: object.type ? { contentType: object.type } : undefined,
  })
  return {
    objects,
    put: vi.fn(
      async (
        key: string,
        body: ReadableStream,
        options?: { httpMetadata?: { contentType?: string } },
      ) => {
        const bytes = await new Response(body).text()
        objects.set(key, { bytes, type: options?.httpMetadata?.contentType })
        return { etag: 'e', size: bytes.length }
      },
    ),
    head: vi.fn(async (key: string) => {
      const object = objects.get(key)
      return object ? meta(object) : null
    }),
    get: vi.fn(async (key: string) => {
      const object = objects.get(key)
      return object
        ? { ...meta(object), httpEtag: '"e"', body: new Blob([object.bytes]).stream() }
        : null
    }),
    delete: vi.fn(async (keys: string | string[]) => {
      for (const key of [keys].flat()) objects.delete(key)
    }),
  }
}

const granted = {
  media_authorize: [true],
  media_record: true,
  media_settle: { stored: 1, forgotten: [] },
}
function setup(answers: Record<string, unknown> = granted) {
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
  const calls: { name: string; headers: Record<string, string>; body: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      const name = url.split('/rpc/')[1] ?? ''
      const body = JSON.parse(String(init.body)) as { action?: string }
      calls.push({ name, headers: init.headers as Record<string, string>, body })
      // `media_authorize:write` answers for the destination alone.
      const own = answers[`${name}:${body.action}`]
      const answer = own === undefined ? answers[name] : own
      if (answer instanceof Error) throw answer
      return new Response(JSON.stringify(answer ?? null), { status: 200 })
    }),
  )
  const stores = [env.MEDIA, env.MEDIA_PRE, env.PRIVATE, env.PRIVATE_PRE]
  return {
    env,
    calls,
    /** What the database was asked, in order. */
    names: () =>
      calls.map(({ name, body }) => {
        const { action } = body as { action?: string }
        return action ? `${name}:${action}` : name
      }),
    written: () => stores.flatMap((store) => store.put.mock.calls.map(([key]) => key)),
    copy: (body: unknown, headers: Record<string, string> = {}) =>
      worker.fetch(
        new Request('https://files.example/storage/v1/object/copy', {
          method: 'POST',
          body: typeof body === 'string' ? body : JSON.stringify(body),
          headers: { Authorization: 'Bearer dm', 'Content-Type': 'application/json', ...headers },
        }),
        env as unknown as Env,
      ),
  }
}
const fromAlbum = { from: { bucket: 'chronicle-pictures', path: album }, to }

afterEach(() => vi.unstubAllGlobals())

describe('media Worker copy', () => {
  it('copies what the DM may read, records it as theirs and confirms it', async () => {
    const { env, calls, names, copy } = setup()
    env.PRIVATE.objects.set(`chronicle-pictures/${album}`, { bytes: 'faro', type: 'image/webp' })
    const response = await copy(fromAlbum)
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ Key: `shown-pictures/${to}` })
    expect(env.PRIVATE.objects.get(`shown-pictures/${to}`)).toEqual({
      bytes: 'faro',
      type: 'image/webp',
    })
    expect(names()).toEqual([
      'media_authorize:write',
      'media_authorize:read',
      'media_record',
      'media_settle',
    ])
    expect(calls[0]).toMatchObject({
      headers: { Authorization: 'Bearer dm' },
      body: { target_bucket: 'shown-pictures', object_names: [to], action: 'write' },
    })
    expect(calls[1]).toMatchObject({
      headers: { Authorization: 'Bearer dm' },
      body: { target_bucket: 'chronicle-pictures', object_names: [album], action: 'read' },
    })
    expect(calls[2]).toMatchObject({
      headers: { Authorization: 'Bearer dm', 'X-Media-Worker': 'w'.repeat(40) },
      body: {
        target_bucket: 'shown-pictures',
        object_name: to,
        object_size: 4,
        object_type: 'image/webp',
      },
    })
    expect(calls[3]!.body).toEqual({
      entries: [{ bucket: 'shown-pictures', name: to, stored: true }],
    })
  })

  it('refuses a source the DM may not read, before looking for it', async () => {
    for (const read of [[false], null, []]) {
      const { env, names, copy } = setup({ ...granted, 'media_authorize:read': read })
      env.PRIVATE.objects.set(`chronicle-pictures/${album}`, { bytes: 'faro', type: 'image/webp' })
      expect((await copy(fromAlbum)).status).toBe(403)
      expect(names()).toEqual(['media_authorize:write', 'media_authorize:read'])
      expect(env.PRIVATE.head).not.toHaveBeenCalled()
      expect(env.PRIVATE.put).not.toHaveBeenCalled()
    }
  })

  it('tells nobody but the DM of the campaign whether a file is there, public ones included', async () => {
    const sources = [
      { bucket: 'paintings', path: 'bestiary/art/merrow.webp' },
      { bucket: 'pack-images', path: album },
      fromAlbum.from,
    ]
    // An expired or invented session gets no answer; anybody else, or a full campaign, a no.
    for (const [write, message] of [
      [null, 'Forbidden'],
      [[false], 'new row violates row-level security policy'],
      [[], 'new row violates row-level security policy'],
    ] as const)
      for (const from of sources) {
        const { env, names, copy } = setup({ ...granted, 'media_authorize:write': write })
        const response = await copy({ from, to })
        expect(response.status).toBe(403)
        expect(await response.json()).toMatchObject({ message })
        expect(names()).toEqual(['media_authorize:write'])
        for (const store of [env.MEDIA, env.PRIVATE]) expect(store.head).not.toHaveBeenCalled()
      }
  })

  it('copies a painting and a pack picture without asking to read them: both are public', async () => {
    const { env, names, copy } = setup()
    env.MEDIA.objects.set('paintings/bestiary/art/merrow.webp', {
      bytes: 'merrow',
      type: 'image/webp',
    })
    env.MEDIA.objects.set(album, { bytes: 'pack', type: 'image/png' })
    expect(
      (await copy({ from: { bucket: 'paintings', path: 'bestiary/art/merrow.webp' }, to })).status,
    ).toBe(200)
    expect(env.PRIVATE.objects.get(`shown-pictures/${to}`)?.bytes).toBe('merrow')
    expect((await copy({ from: { bucket: 'pack-images', path: album }, to })).status).toBe(200)
    expect(env.PRIVATE.objects.get(`shown-pictures/${to}`)?.bytes).toBe('pack')
    expect(names()).not.toContain('media_authorize:read')
  })

  it('keeps each environment in its own bucket; paintings are always production ones', async () => {
    const { env, copy } = setup()
    env.PRIVATE_PRE.objects.set(`item-images/${pre(album)}`, { bytes: 'pre', type: 'image/webp' })
    env.MEDIA.objects.set('paintings/items/rope.webp', { bytes: 'rope', type: 'image/webp' })
    const item = { bucket: 'item-images', path: pre(album) }
    expect((await copy({ from: item, to: pre(to) })).status).toBe(200)
    expect(env.PRIVATE_PRE.objects.get(`shown-pictures/${pre(to)}`)?.bytes).toBe('pre')
    const rope = { from: { bucket: 'paintings', path: 'items/rope.webp' }, to: pre(to) }
    expect((await copy(rope)).status).toBe(200)
    expect(env.PRIVATE_PRE.objects.get(`shown-pictures/${pre(to)}`)?.bytes).toBe('rope')
    expect(env.PRIVATE.put).not.toHaveBeenCalled()
    // A PRE campaign copied from production keeps production paths; the other way is never needed.
    env.PRIVATE.objects.set(`chronicle-pictures/${album}`, { bytes: 'faro', type: 'image/webp' })
    expect((await copy({ ...fromAlbum, to: pre(to) })).status).toBe(200)
    expect((await copy({ from: item, to })).status).toBe(400)
    expect(env.PRIVATE.put).not.toHaveBeenCalled()
  })

  it('writes nowhere but a shown picture’s own place', async () => {
    const { written, names, copy } = setup()
    for (const bad of [
      `shown-pictures/${to}`,
      `item-images/${to}`,
      `public/${campaign}/${shown}/ahogado.webp`,
      `public/${campaign}/${shown}/full.gif`,
      `public/${campaign}/full.webp`,
      `public/${campaign}/../${shown}/full.webp`,
      `staging/${campaign}/${shown}/full.webp`,
      `public/la-puerta/${shown}/full.webp`,
      '',
      7,
      undefined,
    ])
      expect((await copy({ from: fromAlbum.from, to: bad })).status).toBe(400)
    expect(names()).toEqual([])
    expect(written()).toEqual([])
  })

  it('refuses a source outside the known buckets, a shown one and a malformed path', async () => {
    const { written, names, copy } = setup()
    for (const from of [
      { bucket: 'avatars', path: album },
      { bucket: 'shown-pictures', path: album },
      { bucket: 'chronicle-pictures', path: `public/../${campaign}/x.webp` },
      { bucket: 'chronicle-pictures', path: 'staging/x/y.webp' },
      { bucket: 'paintings', path: '../rytta-private/x.webp' },
      { bucket: 'paintings', path: 'bestiary/../../x.webp' },
      { bucket: 'paintings', path: 'bestiary/art/merrow.png' },
      { bucket: 'paintings', path: `${'a'.repeat(300)}.webp` },
      { bucket: 'paintings' },
      { path: album },
      null,
    ])
      expect((await copy({ from, to })).status).toBe(400)
    expect((await copy('not json')).status).toBe(400)
    expect((await copy('null')).status).toBe(400)
    expect(names()).toEqual([])
    expect(written()).toEqual([])
  })

  it('refuses what is too large, empty or not a picture', async () => {
    const { env, names, copy } = setup()
    const key = `tabletop-media/${album}`
    const media = { from: { bucket: 'tabletop-media', path: album }, to }
    for (const [object, status] of [
      [{ bytes: 'x', size: 4_194_305, type: 'image/webp' }, 413],
      [{ bytes: '', type: 'image/webp' }, 413],
      [{ bytes: 'x', type: 'audio/mpeg' }, 415],
      [{ bytes: 'x', type: 'image/svg+xml' }, 415],
      [{ bytes: 'x' }, 415],
    ] as const) {
      env.PRIVATE.objects.set(key, object)
      expect((await copy(media)).status).toBe(status)
    }
    env.PRIVATE.objects.set(key, { bytes: 'x', size: 4_194_304, type: 'image/webp' })
    expect((await copy(media)).status).toBe(200)
    expect(names().filter((name) => name === 'media_record')).toHaveLength(1)
  })

  it('answers 404 when the original is gone and 500 when R2 cannot say', async () => {
    const { env, names, copy } = setup()
    expect((await copy(fromAlbum)).status).toBe(404)
    env.PRIVATE.head.mockRejectedValueOnce(new Error('R2 unavailable'))
    expect((await copy(fromAlbum)).status).toBe(500)
    expect(names()).not.toContain('media_record')
  })

  it('reads no byte when the database refuses the copy', async () => {
    const { env, copy } = setup({ ...granted, media_record: false })
    env.PRIVATE.objects.set(`chronicle-pictures/${album}`, { bytes: 'faro', type: 'image/webp' })
    const response = await copy(fromAlbum)
    expect(response.status).toBe(403)
    // The same words as a refused upload: the app reads them as a full campaign.
    expect(await response.json()).toMatchObject({
      message: expect.stringMatching(/row-level security/),
    })
    expect(env.PRIVATE.get).not.toHaveBeenCalled()
    expect(env.PRIVATE.put).not.toHaveBeenCalled()
  })

  it('forgets the reservation when the bytes do not arrive', async () => {
    const { env, calls, copy } = setup()
    env.PRIVATE.objects.set(`chronicle-pictures/${album}`, { bytes: 'faro', type: 'image/webp' })
    const forgotten = () =>
      calls.filter((call) => call.name === 'media_forget').map((call) => call.body)
    env.PRIVATE.put.mockRejectedValueOnce(new Error('R2 unavailable'))
    expect((await copy(fromAlbum)).status).toBe(500)
    // Deleted between the look and the read.
    env.PRIVATE.get.mockResolvedValueOnce(null)
    expect((await copy(fromAlbum)).status).toBe(500)
    expect(forgotten()).toEqual([
      { target_bucket: 'shown-pictures', object_names: [to] },
      { target_bucket: 'shown-pictures', object_names: [to] },
    ])
  })

  it('takes the bytes away when the record went while they were on their way', async () => {
    const { env, copy } = setup({ ...granted, media_settle: { stored: 0, forgotten: [] } })
    env.PRIVATE.objects.set(`chronicle-pictures/${album}`, { bytes: 'faro', type: 'image/webp' })
    expect((await copy(fromAlbum)).status).toBe(500)
    expect([...env.PRIVATE.objects.keys()]).toEqual([`chronicle-pictures/${album}`])
  })

  it('asks once more when the confirmation does not come, and answers only what it confirmed', async () => {
    const { env, names, copy } = setup()
    env.PRIVATE.objects.set(`chronicle-pictures/${album}`, { bytes: 'faro', type: 'image/webp' })
    const answer = vi.mocked(fetch).getMockImplementation()!
    let settles = 0
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const response = await answer(url, init)
      return String(url).endsWith('/media_settle') && ++settles === 1
        ? new Response('', { status: 503 })
        : response
    })
    expect((await copy(fromAlbum)).status).toBe(200)
    expect(names().filter((name) => name === 'media_settle')).toHaveLength(2)
    expect(env.PRIVATE.objects.has(`shown-pictures/${to}`)).toBe(true)
  })

  it('leaves nothing behind when it cannot be confirmed: showing it would say it is gone', async () => {
    for (const media_settle of [null, new Error('network')]) {
      const { env, calls, names, copy } = setup({ ...granted, media_settle, media_forget: [to] })
      env.PRIVATE.objects.set(`chronicle-pictures/${album}`, { bytes: 'faro', type: 'image/webp' })
      expect((await copy(fromAlbum)).status).toBe(500)
      expect(names().slice(-3)).toEqual(['media_settle', 'media_settle', 'media_forget'])
      expect(calls.at(-1)).toMatchObject({
        headers: { Authorization: 'Bearer dm', 'X-Media-Worker': 'w'.repeat(40) },
        body: { target_bucket: 'shown-pictures', object_names: [to] },
      })
      expect([...env.PRIVATE.objects.keys()]).toEqual([`chronicle-pictures/${album}`])
    }
  })

  it('still answers 500 when the bytes cannot be taken away', async () => {
    const { env, copy } = setup({ ...granted, media_settle: null })
    env.PRIVATE.objects.set(`chronicle-pictures/${album}`, { bytes: 'faro', type: 'image/webp' })
    env.PRIVATE.delete.mockRejectedValueOnce(new Error('R2 unavailable'))
    expect((await copy(fromAlbum)).status).toBe(500)
  })

  it('needs a session, and an assistant’s pass is not handed on', async () => {
    const { env, calls, copy } = setup()
    env.PRIVATE.objects.set(`chronicle-pictures/${album}`, { bytes: 'faro', type: 'image/webp' })
    expect((await copy(fromAlbum, { Authorization: '' })).status).toBe(401)
    expect(calls).toHaveLength(0)
    await copy(fromAlbum, { 'x-rytta-mcp': 'k'.repeat(48), 'x-rytta-mcp-action': shown })
    for (const call of calls) expect(call.headers['x-rytta-mcp']).toBeUndefined()
  })
})

describe('media Worker shown pictures', () => {
  it('confirms an upload of theirs the same way; one of another bucket waits for the sweep', async () => {
    const { env, names } = setup({ ...granted, media_settle: null })
    const upload = (bucket: string) =>
      worker.fetch(
        new Request(`https://files.example/storage/v1/object/${bucket}/${to}`, {
          method: 'POST',
          body: 'abc',
          headers: {
            Authorization: 'Bearer dm',
            'Content-Type': 'image/webp',
            'Content-Length': '3',
          },
        }),
        env as unknown as Env,
      )
    expect((await upload('shown-pictures')).status).toBe(500)
    expect(names()).toEqual(['media_record', 'media_settle', 'media_settle', 'media_forget'])
    expect(env.PRIVATE.objects.size).toBe(0)
    expect((await upload('chronicle-pictures')).status).toBe(200)
    expect(names().slice(4)).toEqual(['media_record', 'media_settle'])
    expect(env.PRIVATE.objects.has(`chronicle-pictures/${to}`)).toBe(true)
  })

  it('uploads, signs and removes them like any private bucket, images up to 4 MB', async () => {
    const { env } = setup()
    const upload = (size: number, type = 'image/webp') =>
      worker.fetch(
        new Request(`https://files.example/storage/v1/object/shown-pictures/${to}`, {
          method: 'POST',
          body: 'abc',
          headers: {
            Authorization: 'Bearer dm',
            'Content-Type': type,
            'Content-Length': String(size),
          },
        }),
        env as unknown as Env,
      )
    expect((await upload(4_194_305)).status).toBe(413)
    expect((await upload(3, 'audio/mpeg')).status).toBe(415)
    expect((await upload(3)).status).toBe(200)
    expect(env.PRIVATE.objects.has(`shown-pictures/${to}`)).toBe(true)
    expect(route('POST', '/storage/v1/object/sign/shown-pictures')).toEqual({
      kind: 'sign-many',
      bucket: 'shown-pictures',
    })
  })

  it('has one address for the copy and none beside it', () => {
    expect(route('POST', '/storage/v1/object/copy')).toEqual({ kind: 'copy' })
    expect(route('GET', '/storage/v1/object/copy')).toBeNull()
    expect(route('DELETE', '/storage/v1/object/copy')).toBeNull()
    expect(route('POST', `/storage/v1/object/copy/${to}`)).toBeNull()
    expect(route('POST', '/storage/v1/object/sign/copy')).toBeNull()
  })

  it('reads a copy request into its two places', () => {
    expect(copyRequest(fromAlbum)).toEqual({ ...fromAlbum, environment: 'public' })
    expect(environmentOf(to)).toBe('public')
    expect(copyRequest({ ...fromAlbum, to: pre(to) })?.environment).toBe('pre')
  })
})
