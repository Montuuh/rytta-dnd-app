// RYT-198 (ADR 063): one-off copy of the Supabase Storage buckets to R2 through the media Worker.
// The caller sends a copy ticket (its SHA-256 sits in media.copy_tickets for an hour) and the
// objects to copy; the function downloads each with the service role it runs under and hands it to
// the Worker's copy route with the same ticket. Mode "remove" (the cut-over) deletes from Storage
// only objects media.objects records. The report gives the source
// MD5 (Storage's eTag) and the R2 eTag of every object so a check can compare them.
import { createClient } from 'npm:@supabase/supabase-js@2'
import postgres from 'npm:postgres@3'

const buckets = new Set([
  'character-portraits',
  'item-images',
  'creature-images',
  'shop-images',
  'tabletop-media',
  'pack-images',
])
const worker = 'https://files.rytta.app'

type Item = { bucket: string; name: string }

Deno.serve(async (request) => {
  if (request.method !== 'POST') return new Response('Method not allowed', { status: 405 })
  const body = (await request.json().catch(() => null)) as {
    ticket?: unknown
    objects?: unknown
  } | null
  const ticket = typeof body?.ticket === 'string' ? body.ticket : ''
  const objects = Array.isArray(body?.objects)
    ? (body.objects as Item[]).filter(
        (item) =>
          typeof item?.bucket === 'string' &&
          buckets.has(item.bucket) &&
          typeof item.name === 'string' &&
          /^(public|pre)\/[0-9a-z./-]{1,290}$/.test(item.name) &&
          !item.name.includes('..'),
      )
    : []
  const url = Deno.env.get('SUPABASE_URL')!
  const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false },
  })
  if (!objects.length || objects.length > 300)
    return new Response('Invalid request', { status: 400 })

  // The cut-over (owner, 1 December 2026): with the same kind of ticket, remove from Storage only
  // the objects media.objects records (copied to R2 and verified by MD5 beforehand).
  if (body && (body as { mode?: unknown }).mode === 'remove') {
    const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 1, prepare: false })
    try {
      const hash = Array.from(
        new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ticket))),
        (byte) => byte.toString(16).padStart(2, '0'),
      ).join('')
      const [held] = await sql`select 1 from media.copy_tickets
        where hash = ${hash} and expires_at > now()`
      if (ticket.length < 32 || !held) return new Response('Forbidden', { status: 403 })
      const report = []
      for (const bucket of buckets) {
        const names = objects.filter((item) => item.bucket === bucket).map((item) => item.name)
        if (!names.length) continue
        const recorded = await sql`select name from media.objects
          where bucket_id = ${bucket} and name = any(${names})`
        const ready = recorded.map((row) => row.name as string)
        const { data, error } = ready.length
          ? await service.storage.from(bucket).remove(ready)
          : { data: [], error: null }
        report.push({
          bucket,
          asked: names.length,
          recorded: ready.length,
          removed: data?.length ?? 0,
          error: error?.message ?? null,
        })
      }
      return Response.json(report)
    } finally {
      await sql.end()
    }
  }

  // The ticket must hold for the first object before anything is downloaded; the Worker checks it
  // again for every object.
  const first = objects[0]!
  const { data: valid } = await service.rpc('media_copy_ticket_ok', {
    ticket,
    target_bucket: first.bucket,
    object_name: first.name,
  })
  if (valid !== true) return new Response('Forbidden', { status: 403 })

  const report = []
  for (const item of objects) {
    try {
      const { data: file, error } = await service.storage.from(item.bucket).download(item.name)
      if (error || !file) throw new Error('download')
      const bytes = await file.arrayBuffer()
      const response = await fetch(
        `${worker}/admin/copy/${item.bucket}/${item.name.split('/').map(encodeURIComponent).join('/')}`,
        {
          method: 'PUT',
          headers: {
            'X-Copy-Ticket': ticket,
            'Content-Type': file.type || 'application/octet-stream',
          },
          body: bytes,
        },
      )
      const result = (await response.json().catch(() => null)) as { etag?: string } | null
      report.push({
        ...item,
        bytes: bytes.byteLength,
        status: response.status,
        etag: result?.etag ?? null,
      })
    } catch (error) {
      report.push({ ...item, bytes: 0, status: 0, etag: null, error: String(error) })
    }
  }
  return Response.json(report)
})
