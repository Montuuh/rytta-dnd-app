import { PGlite } from '@electric-sql/pglite'
import { createHash, randomUUID } from 'node:crypto'
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { constants, zstdCompressSync, zstdDecompressSync } from 'node:zlib'

// RYT-286: starting PostgreSQL and applying every migration took most of the time of the check, once per
// suite. What a sequence of SQL leaves is kept under the hash of that whole sequence, so a suite runs only
// what nobody has run yet, and any change to a step or to PGlite gives another hash.

/** Rows that migrations write carry the date they ran, so a kept database is never older than this. */
const maxAgeMs = 7 * 24 * 60 * 60 * 1000
/** Beside the end of each sequence, one state in so many is kept for the sequences that part ways later. */
const every = 48

type Options = {
  folder?: string
  maxBytes?: number
  /** Builds from nothing and keeps nothing. */
  fresh?: boolean
}

const hash = (...parts: string[]) => createHash('sha256').update(parts.join('\0')).digest('hex')
const pglite = hash(readFileSync('node_modules/@electric-sql/pglite/package.json', 'utf8'))

const usable = (path: string) => {
  const found = statSync(path, { throwIfNoEntry: false })
  return found !== undefined && Date.now() - found.mtimeMs < maxAgeMs
}
const discard = (path: string) => {
  try {
    rmSync(path, { force: true })
  } catch {
    // Windows refuses while another suite has it open: the next one that cleans takes it away.
  }
}

async function load(path: string) {
  try {
    // Used now, written when it was: `clean` goes by the first, its age by the second.
    utimesSync(path, new Date(), statSync(path).mtime)
    const db = new PGlite({ loadDataDir: new Blob([zstdDecompressSync(readFileSync(path))]) })
    await db.waitReady
    return db
  } catch {
    // Taken away by another run, or not whole.
    discard(path)
    return null
  }
}

/** Written aside and renamed, so that another suite never reads half a file. */
async function keep(db: PGlite, path: string) {
  if (usable(path)) return
  const data = Buffer.from(await (await db.dumpDataDir('none')).arrayBuffer())
  const aside = `${path}.${randomUUID()}`
  writeFileSync(
    aside,
    zstdCompressSync(data, {
      params: {
        [constants.ZSTD_c_compressionLevel]: 1,
        [constants.ZSTD_c_enableLongDistanceMatching]: 1,
        [constants.ZSTD_c_checksumFlag]: 1,
      },
    }),
  )
  try {
    renameSync(aside, path)
  } catch {
    // Another suite has just written the same one and somebody is reading it.
    discard(aside)
  }
}

/** Takes away what is too old and, beyond the size allowed, what has gone longest without use. */
function clean(folder: string, maxBytes: number) {
  let bytes = 0
  const files = readdirSync(folder).flatMap((name) => {
    const path = join(folder, name)
    const found = statSync(path, { throwIfNoEntry: false })
    return found ? [{ path, ...found }] : []
  })
  for (const file of files.sort((a, b) => b.atimeMs - a.atimeMs)) {
    bytes += file.size
    if (Date.now() - file.mtimeMs >= maxAgeMs || bytes > maxBytes) discard(file.path)
  }
}

/** Runs a sequence of SQL from an empty database, or from the furthest state of it that is kept. */
export async function reach(
  steps: string[],
  {
    folder = 'node_modules/.cache/databases',
    maxBytes = 1.5e9,
    fresh = Boolean(process.env.RYT_FRESH_DATABASES),
  }: Options = {},
) {
  let key = pglite
  const paths = steps.map((sql) => join(folder, `${(key = hash(key, sql))}.zst`))
  let done = fresh ? 0 : steps.length
  let db: PGlite | null = null
  while (done > 0 && !db) {
    if (usable(paths[done - 1]!)) db = await load(paths[done - 1]!)
    if (!db) done--
  }
  db ??= new PGlite()
  if (done === steps.length) return db

  if (!fresh) mkdirSync(folder, { recursive: true })
  for (let i = done; i < steps.length; i++) {
    await db.exec(steps[i]!)
    if (!fresh && (i === steps.length - 1 || i % every === 0)) await keep(db, paths[i]!)
  }
  if (!fresh) clean(folder, maxBytes)
  // A kept database has no session: neither does the one that has just been built.
  await db.exec('discard all')
  return db
}
