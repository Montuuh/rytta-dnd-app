// Writes the Tarot Master import file for the Rytta Homebrew pack (RYT-188).
// Usage: node scripts/packs/tarot-master/build.mjs [out.json]
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { contentFile } from './entries.mjs'

const out = process.argv[2] ?? 'content-private/rytta-homebrew/tarot-master.json'
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, `${JSON.stringify(contentFile, null, 1)}\n`)
console.log(`${out}: ${contentFile.entries.length} entries`)
