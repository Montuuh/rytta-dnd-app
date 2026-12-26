// Applies es-corrections.json to the Spanish test copy: words the PDF extraction split and table
// rows it broke. Run it after every rebuild of the copy. A correction already applied is skipped;
// one that finds neither its text before nor after stops the script, because the source changed.
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const folder = path.resolve(process.argv[2] ?? 'tests/fixtures/srd/glossary')
const file = path.join(folder, 'es.json')
const bodies = JSON.parse(readFileSync(file, 'utf8'))
const corrections = JSON.parse(
  readFileSync(new URL('es-corrections.json', import.meta.url), 'utf8'),
)

const sequenceAt = (list, part) =>
  list.findIndex((_, start) =>
    part.every((item, k) => JSON.stringify(list[start + k]) === JSON.stringify(item)),
  )

/** The text or the list with the correction, or null when neither side of it is there. */
const corrected = (value, { before, after }) => {
  if (typeof value === 'string') {
    if (value.includes(before)) return value.replaceAll(before, after)
    return value.includes(after) ? value : null
  }
  const at = sequenceAt(value, before)
  if (at >= 0) return value.toSpliced(at, before.length, ...after)
  return sequenceAt(value, after) >= 0 ? value : null
}

let changed = 0
for (const correction of corrections) {
  const keys = correction.field.split('.')
  const last = keys.pop()
  const holder = keys.reduce((node, key) => node?.[key], bodies[correction.id])
  const next = holder?.[last] === undefined ? null : corrected(holder[last], correction)
  if (next === null)
    throw new Error(`Nothing to correct in ${correction.id} ${correction.field}: check the list.`)
  if (next !== holder[last]) changed += 1
  holder[last] = next
}

writeFileSync(file, `${JSON.stringify(bodies)}\n`)
console.log(`${changed} of ${corrections.length} corrections applied to ${file}`)
