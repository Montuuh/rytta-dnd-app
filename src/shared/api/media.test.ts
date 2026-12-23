import { afterEach, describe, expect, it, vi } from 'vitest'

// RYT-198: the app reaches files only through the media Worker; Supabase Storage is never asked.
const configured = {
  VITE_MEDIA_URL: 'https://files.example',
  VITE_MEDIA_PUBLIC_URL: 'https://media.example/',
}
const session = (token: string | null) => ({
  auth: { getSession: async () => ({ data: { session: token ? { access_token: token } : null } }) },
  storage: { from: vi.fn(() => 'supabase-storage') },
})

async function load(config: Record<string, string | undefined>) {
  vi.resetModules()
  vi.doMock('@/shared/lib/config', () => ({ config }))
  return import('./media')
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.doUnmock('@/shared/lib/config')
})

describe('storageOf', () => {
  it('always uses the media Worker, at files.rytta.app unless a test points it elsewhere', async () => {
    const media = await load({})
    const fetch = vi.fn().mockResolvedValue(new Response('[]', { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    const db = session('t')
    await media
      .storageOf(db as never)
      .from('item-images')
      .remove(['public/a/b.webp'])
    expect(fetch.mock.calls[0]![0]).toBe('https://files.rytta.app/storage/v1/object/item-images')
    expect(db.storage.from).not.toHaveBeenCalled()
    expect(media.mediaPublicBase()).toBeUndefined()
  })

  it('uploads raw bytes, signs batches into absolute links and forwards errors', async () => {
    const media = await load(configured)
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ Key: 'k' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              path: 'public/a/b.webp',
              signedURL: '/object/sign/item-images/public/a/b.webp?token=1.x',
              error: null,
            },
            { path: 'public/a/c.webp', signedURL: null, error: 'denied' },
          ]),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'new row violates row-level security policy' }), {
          status: 403,
        }),
      )
    vi.stubGlobal('fetch', fetch)
    const bucket = media.storageOf(session('t') as never).from('item-images')
    const blob = new Blob(['x'], { type: 'image/webp' })
    expect(
      (await bucket.upload('public/a/b.webp', blob, { contentType: 'image/webp' })).error,
    ).toBeNull()
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('https://files.example/storage/v1/object/item-images/public/a/b.webp')
    expect(init.body).toBe(blob)
    expect(init.headers).toMatchObject({ Authorization: 'Bearer t', 'Content-Type': 'image/webp' })
    const signed = await bucket.createSignedUrls(['public/a/b.webp', 'public/a/c.webp'], 60)
    expect(signed.data?.map((row) => row.signedUrl)).toEqual([
      'https://files.example/storage/v1/object/sign/item-images/public/a/b.webp?token=1.x',
      null,
    ])
    const refused = await bucket.upload('public/a/d.webp', blob, { contentType: 'image/webp' })
    expect(refused.error?.message).toMatch(/row-level security/)
    expect(media.mediaPublicBase()).toBe('https://media.example')
  })

  it('asks the Worker for a copy with the person’s session and says why it was refused', async () => {
    const media = await load(configured)
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ Key: 'k' }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Payload too large' }), { status: 413 }),
      )
      .mockRejectedValueOnce(new TypeError('network'))
    vi.stubGlobal('fetch', fetch)
    const storage = media.storageOf(session('t') as never)
    const from = { bucket: 'paintings', path: 'items/basic/rope.webp' }
    expect((await storage.copy(from, 'public/c/f/full.webp')).error).toBeNull()
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('https://files.example/storage/v1/object/copy')
    expect(init).toMatchObject({
      method: 'POST',
      headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
    })
    expect(JSON.parse(init.body)).toEqual({ from, to: 'public/c/f/full.webp' })
    expect((await storage.copy(from, 'x')).error).toEqual({
      message: 'Payload too large',
      statusCode: '413',
    })
    expect((await storage.copy(from, 'x')).error?.message).toBe('unavailable')
  })

  it('refuses without a session before calling the Worker', async () => {
    const media = await load(configured)
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const result = await media
      .storageOf(session(null) as never)
      .from('item-images')
      .remove(['public/a/b.webp'])
    expect(result.error?.statusCode).toBe('401')
    expect(fetch).not.toHaveBeenCalled()
  })
})
