// RYT-198 (ADR 063): the SRD and Rytta basics paintings live in art/paintings/ and are served from
// the production bucket at https://media.rytta.app/paintings/<path>. This uploads the files whose
// MD5 differs from art/paintings/uploaded.json (the record of what the bucket holds) with Wrangler,
// which is logged in to the owner's account; no R2 key exists.
//
//   node scripts/paintings/sync.mjs           upload new and changed paintings, update the record
//   node scripts/paintings/sync.mjs --check   fail when a painting is not uploaded yet
//   node scripts/paintings/sync.mjs --verify  compare every recorded MD5 with the served ETag
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'

const root = resolve(import.meta.dirname, '../..')
const folder = join(root, 'art/paintings')
const recordPath = join(folder, 'uploaded.json')
const bucket = 'rytta-media'
const publicBase = 'https://media.rytta.app/paintings'
const cacheControl = 'public, max-age=86400'

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return files(path)
    return name.endsWith('.webp') ? [path] : []
  })
}

const md5 = (path) => createHash('md5').update(readFileSync(path)).digest('hex')
const keyOf = (path) => relative(folder, path).split(sep).join('/')
const record = JSON.parse(readFileSync(recordPath, 'utf8'))
const local = new Map(files(folder).map((path) => [keyOf(path), path]))
const pending = [...local].filter(([key, path]) => record[key] !== md5(path))
const mode = process.argv[2]

if (mode === '--check') {
  const stale = Object.keys(record).filter((key) => !local.has(key))
  if (pending.length || stale.length) {
    console.error(
      `Paintings out of sync: ${pending.length} not uploaded, ${stale.length} recorded but missing. ` +
        'Run npm run paintings:sync.',
    )
    process.exit(1)
  }
  console.log(`Paintings uploaded (${local.size}).`)
} else if (mode === '--verify') {
  const wrong = []
  const keys = Object.keys(record)
  for (let at = 0; at < keys.length; at += 25) {
    await Promise.all(
      keys.slice(at, at + 25).map(async (key) => {
        const response = await fetch(`${publicBase}/${key}`, { method: 'HEAD' })
        const etag = response.headers.get('etag')?.replaceAll('"', '')
        if (!response.ok || etag !== record[key]) wrong.push(`${key} ${response.status} ${etag}`)
      }),
    )
  }
  if (wrong.length) {
    console.error(`${wrong.length} paintings differ from the bucket:\n${wrong.join('\n')}`)
    process.exit(1)
  }
  console.log(`All ${keys.length} paintings served with the recorded MD5.`)
} else {
  if (!pending.length) {
    console.log('Nothing to upload.')
    process.exit(0)
  }
  const temp = mkdtempSync(join(tmpdir(), 'paintings-'))
  const list = join(temp, 'bulk.json')
  writeFileSync(
    list,
    JSON.stringify(pending.map(([key, file]) => ({ key: `paintings/${key}`, file }))),
  )
  const wrangler = join(root, 'workers/media-api/node_modules/wrangler/bin/wrangler.js')
  const result = spawnSync(
    process.execPath,
    [
      wrangler,
      'r2',
      'bulk',
      'put',
      bucket,
      '--filename',
      list,
      '--remote',
      '--ct',
      'image/webp',
      '--cc',
      cacheControl,
      '--concurrency',
      '10',
    ],
    { cwd: join(root, 'workers/media-api'), stdio: 'inherit' },
  )
  rmSync(temp, { recursive: true, force: true })
  if (result.status !== 0) process.exit(result.status ?? 1)
  for (const [key, path] of pending) record[key] = md5(path)
  const sorted = Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : 1)))
  writeFileSync(recordPath, `${JSON.stringify(sorted, null, 2)}\n`)
  console.log(`Uploaded ${pending.length} paintings; run --verify to compare with the bucket.`)
}
