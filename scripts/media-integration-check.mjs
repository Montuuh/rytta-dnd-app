// RYT-202: manual integration check of the media Worker against PRE with a real session.
//
// It uploads a 1x1 PNG as a tabletop map of a PRE campaign the signed-in person runs as DM, then
// checks: no overwrite of the same path, refusal without a session, one and batch signing (a
// path of an unknown campaign is refused), the signed read (bytes equal, tampered link refused),
// removal, and that nothing is left (signed read 404 and a second removal forgets nothing).
// Only `pre/` paths are used, so production buckets are never touched.
//
// Node (owner):   RYTTA_ACCESS_TOKEN=<token> RYTTA_PRE_CAMPAIGN=<uuid> node scripts/media-integration-check.mjs
// Browser:        paste `runMediaCheck` into the console of a signed-in Rytta tab (docs/evidence/RYT-202).
// The token is a Supabase access token of the signed-in person (it expires within an hour). It is
// sent only to the Worker and never printed.

const png = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (char) => char.charCodeAt(0),
)

/**
 * Runs the check and returns one line per step; throws on the first failed step after trying
 * to remove the uploaded file.
 * @param {{ token: string, campaign: string, worker?: string }} options
 */
export async function runMediaCheck({ token, campaign, worker = 'https://files.rytta.app' }) {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
  if (!token || !uuid.test(campaign ?? ''))
    throw new Error('A token and a PRE campaign id are needed')
  const bucket = 'tabletop-media'
  const path = `pre/${campaign}/map/${crypto.randomUUID()}.png`
  const foreign = `pre/${crypto.randomUUID()}/map/${crypto.randomUUID()}.png`
  const object = `${worker}/storage/v1/object`
  const auth = { Authorization: `Bearer ${token}` }
  const steps = []
  const step = (ok, label, detail = '') => {
    steps.push(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ` (${detail})` : ''}`)
    if (!ok) throw new Error(steps.join('\n'))
  }
  const upload = (headers) =>
    fetch(`${object}/${bucket}/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/png', ...headers },
      body: png,
    })
  const remove = () =>
    fetch(`${object}/${bucket}`, {
      method: 'DELETE',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: [path] }),
    })
  // Signed reads carry `Cache-Control: private, max-age`, so a browser would answer a repeated
  // read from its cache: every read here goes to the Worker.
  const get = (url) => fetch(url, { cache: 'no-store' })
  const signOne = () =>
    fetch(`${object}/sign/${bucket}/${path}`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: 120 }),
    })

  let uploaded = false
  try {
    const anonymous = await upload({})
    step(anonymous.status === 401, 'upload without a session is refused', String(anonymous.status))

    const first = await upload(auth)
    uploaded = first.ok
    step(first.status === 200, 'upload as DM', `${first.status} ${path}`)

    const again = await upload(auth)
    step(again.status === 403, 'the same path is never overwritten', String(again.status))

    const one = await signOne()
    const { signedURL } = one.ok ? await one.json() : {}
    step(one.status === 200 && typeof signedURL === 'string', 'sign one path', String(one.status))

    const read = await get(`${worker}/storage/v1${signedURL}`)
    const bytes = new Uint8Array(await read.arrayBuffer())
    step(
      read.status === 200 && bytes.length === png.length && bytes.every((b, i) => b === png[i]),
      'signed read returns the uploaded bytes',
      `${read.status} ${read.headers.get('content-type')} ${bytes.length} B`,
    )

    const [base, mac] = signedURL.split('token=')[1].split('.')
    const forged = `${worker}/storage/v1${signedURL.split('token=')[0]}token=${Number(base) + 60}.${mac}`
    const tampered = await get(forged)
    step(tampered.status === 400, 'a tampered link is refused', String(tampered.status))

    const batch = await fetch(`${object}/sign/${bucket}`, {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ expiresIn: 120, paths: [path, foreign] }),
    })
    const signed = batch.ok ? await batch.json() : []
    step(
      batch.status === 200 && signed[0]?.signedURL && signed[1]?.signedURL === null,
      'batch signing signs the own path and refuses an unknown campaign',
      String(batch.status),
    )

    const removed = await remove()
    const gone = removed.ok ? await removed.json() : []
    uploaded = !(removed.ok && gone.some((entry) => entry.name === path))
    step(!uploaded, 'remove forgets the record and deletes the file', String(removed.status))

    const after = await get(`${worker}/storage/v1${signedURL}`)
    step(after.status === 404, 'nothing is left in R2', String(after.status))

    const twice = await remove()
    const left = twice.ok ? await twice.json() : null
    step(
      Array.isArray(left) && left.length === 0,
      'nothing is left in the records',
      JSON.stringify(left),
    )
    return steps
  } finally {
    if (uploaded) await remove().catch(() => null)
  }
}

const { pathToFileURL } =
  typeof process !== 'undefined' && process.argv?.[1] ? await import('node:url') : {}
if (pathToFileURL && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const token = process.env.RYTTA_ACCESS_TOKEN ?? ''
  const campaign = process.env.RYTTA_PRE_CAMPAIGN ?? ''
  const worker = process.env.RYTTA_MEDIA_URL ?? 'https://files.rytta.app'
  runMediaCheck({ token, campaign, worker })
    .then((steps) => console.log(`${steps.join('\n')}\nAll ${steps.length} steps passed.`))
    .catch((error) => {
      console.error(error instanceof Error ? error.message : error)
      process.exitCode = 1
    })
}
