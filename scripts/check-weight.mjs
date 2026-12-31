// RYT-288: what a phone downloads to open each screen for the first time, scripts and styles, against
// a limit. It reads the last build, live or demo:
//   npx vite build && node scripts/check-weight.mjs [dist]
// Over the limit, look at what the screen brings: usually an import at the top of a file that every
// screen loads. Raise a limit only for something that the screen shows at once.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliCompressSync, constants } from 'node:zlib'
import { writtenFiles } from './lib/boot-files.mts'

const dist = process.argv[2] ?? 'dist'
/**
 * In kB of 1,000 bytes, compressed as the host sends them. `frame` is what holds back the first paint,
 * `app` what any screen needs, and the rest a screen of a campaign with all of it.
 */
const limits = {
  frame: 60,
  app: 930,
  party: 1060,
  sheet: 1100,
  home: 1060,
  combat: 1075,
  tabletop: 1180,
}

const html = readFileSync(join(dist, 'index.html'), 'utf8')
const { files, sets } = writtenFiles(html)
const page = [...html.matchAll(/(?:src|href)="[^"]*\/assets\/([^"]+\.(?:js|css))"/g)].map(
  (m) => m[1],
)
const weights = new Map()
const weigh = (file) => {
  if (!weights.has(file)) {
    const options = { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }
    const text = readFileSync(join(dist, 'assets', file))
    weights.set(file, brotliCompressSync(text, options).length)
  }
  return weights.get(file)
}

let over = false
for (const [screen, limit] of Object.entries(limits)) {
  const wanted = [
    'es',
    'app',
    ...(sets.live ? ['live'] : []),
    ...(screen === 'app' ? [] : ['campaign', screen]),
  ]
  const all =
    screen === 'frame'
      ? new Set(page.filter((file) => file.endsWith('.css')))
      : new Set([...page, ...wanted.flatMap((name) => sets[name].map((at) => files[at]))])
  const total = Math.round([...all].reduce((sum, file) => sum + weigh(file), 0) / 1000)
  over ||= total > limit
  const line = `${screen}: ${total} kB in ${all.size} files, limit ${limit}`
  if (total > limit) console.error(`Too heavy to open. ${line}`)
  else console.log(line)
}
if (over) process.exitCode = 1
