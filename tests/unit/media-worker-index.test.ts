import { afterEach, describe, expect, it, vi } from 'vitest'
import worker, { type Env } from '../../workers/media-api/src/index.ts'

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
    get: vi.fn(async () => null),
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
      const name = url.split('/rpc/')[1] ?? 'storage'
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

  it('copies only with a valid ticket and never over an existing object', async () => {
    const copy = (ticket: string) =>
      new Request(`https://files.example/admin/copy/item-images/${file}`, {
        method: 'PUT',
        body: 'abc',
        headers: { 'X-Copy-Ticket': ticket, 'Content-Type': 'image/webp', 'Content-Length': '3' },
      })
    const denied = setup({ media_copy_ticket_ok: false })
    expect((await run(copy('t'.repeat(40)), denied.env)).status).toBe(403)
    expect((await run(copy('short'), denied.env)).status).toBe(403)
    expect(denied.env.PRIVATE.put).not.toHaveBeenCalled()
    const allowed = setup({ media_copy_ticket_ok: true })
    allowed.env.PRIVATE.objects.set(`item-images/${file}`, { etag: 'old', size: 3 })
    const response = await run(copy('t'.repeat(40)), allowed.env)
    expect(await response.json()).toMatchObject({ etag: 'old' })
    expect(allowed.env.PRIVATE.put).not.toHaveBeenCalled()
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
