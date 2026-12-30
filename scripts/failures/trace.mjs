// RYT-276: reads the trace of a failure ("Copiar el informe" in Administración) with the source maps of
// the published build, and prints each frame as a place in this repository.
//   node scripts/failures/trace.mjs report.txt        (or the report on standard input)
//   node scripts/failures/trace.mjs report.txt dist   (the maps of a build made here)
// Only the last published version has its maps on the site: for an older one, build its commit (the
// first half of "Build") and point to that dist.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { originalPositionFor, TraceMap } from '@jridgewell/trace-mapping'

const [file, dist] = process.argv.slice(2)
const site = 'https://rytta.app'
const report = readFileSync(file && file !== '-' ? file : 0, 'utf8')
const maps = new Map()

async function mapOf(name) {
  if (dist) {
    const path = join(dist, 'assets', `${name}.map`)
    return existsSync(path) ? new TraceMap(readFileSync(path, 'utf8')) : null
  }
  const answer = await fetch(`${site}/assets/${name}.map`)
  return answer.ok ? new TraceMap(await answer.text()) : null
}

for (const line of report.split('\n')) {
  const frame = /([\w.-]+\.js):(\d+):(\d+)/.exec(line)
  if (!frame) {
    console.log(line)
    continue
  }
  const [, name, row, column] = frame
  if (!maps.has(name)) maps.set(name, await mapOf(name))
  const map = maps.get(name)
  const place = map && originalPositionFor(map, { line: Number(row), column: Number(column) - 1 })
  console.log(
    place?.source
      ? `${place.name ?? '(anonymous)'}  ${place.source.replace(/^(?:\.\.\/)+/, '')}:${place.line}:${place.column + 1}`
      : `${line}  (no map)`,
  )
}
