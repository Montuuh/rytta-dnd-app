// Writes the effects of data/magic-effects.mjs into tests/fixtures/srd/items/magic-items.json (RYT-290).
// Usage: node scripts/items/apply-magic-effects.mjs [--check], and then prettier on that file.
import { readFileSync, writeFileSync } from 'node:fs'
import { magicEffects, withEffects } from './data/magic-effects.mjs'

const folder = new URL('../../tests/fixtures/srd/items/', import.meta.url)
const file = new URL('magic-items.json', folder)
const before = readFileSync(file, 'utf8')
const pack = JSON.parse(before)
const mundane = JSON.parse(readFileSync(new URL('basic-items.json', folder), 'utf8')).items
const unknown = Object.keys(magicEffects).filter((key) => !pack.entries.some((e) => e.key === key))
if (unknown.length > 0) throw new Error(`No such items: ${unknown.join(', ')}`)
for (const entry of pack.entries) {
  const subtitle = entry.data.en.description.split('\n')[0]
  entry.data.index = withEffects(entry.key, entry.data.index, subtitle, mundane)
}
const after = `${JSON.stringify(pack, null, 2)}\n`
if (process.argv.includes('--check')) {
  // What it says, not how it is laid out: the file is formatted after it is written.
  if (JSON.stringify(JSON.parse(after)) !== JSON.stringify(JSON.parse(before)))
    throw new Error('magic-items.json is not what magic-effects.mjs says')
} else writeFileSync(file, after)
const has = (pick) => pack.entries.filter((e) => pick(e.data.index)).length
console.log(
  `${pack.entries.length} items: ${has((i) => i.properties.attunement)} ask for attunement, ${has((i) => i.properties.effects)} have effects, ${has((i) => i.properties.bases)} need a base, ${has((i) => i.properties.curse)} are cursed.`,
)
