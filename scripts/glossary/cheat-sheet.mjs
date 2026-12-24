// Writes the whole rules the cheat sheet carries (RYT-268) from the test copy of the SRD:
//   node scripts/glossary/cheat-sheet.mjs
// Run it after changing the test copy or the list in content/whole-entries.ts. Never edit its output.
import { readFile, writeFile } from 'node:fs/promises'
import prettier from 'prettier'
import { wholeBodies, wholeRows } from '../../src/features/cheat-sheet/content/whole-entries.ts'

const source = new URL('../../tests/fixtures/srd/glossary/', import.meta.url)
const target = new URL('../../src/features/cheat-sheet/content/', import.meta.url)
const read = async (name) => JSON.parse(await readFile(new URL(name, source), 'utf8'))
const options = JSON.parse(
  await readFile(new URL('../../.prettierrc.json', import.meta.url), 'utf8'),
)
const write = async (name, value) =>
  writeFile(
    new URL(name, target),
    await prettier.format(JSON.stringify(value), { ...options, parser: 'json' }),
  )

for (const language of ['es', 'en'])
  await write(`whole-${language}.json`, wholeBodies(await read(`${language}.json`)))
await write('whole-index.json', wholeRows(await read('index.json')))
console.log('Whole rules of the cheat sheet written.')
