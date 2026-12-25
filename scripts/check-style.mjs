import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { styleFailures } from './lib/style-rules.mts'

/** Where literal values live. */
const tokenFiles = new Set([
  'src/app/tokens.css',
  'src/app/materials.css',
  'src/app/class-themes.css',
  'src/shared/theme/class-themes.ts',
])

/** Features that still draw with their old colours and shadows (RYT-270). Each leaves the list when it is
 * converted; a feature that is not here is held to every rule, as src/app, src/shared and src/pages are. */
const pending = new Set([
  'admin',
  'ai-connections',
  'ai-import',
  'ai-oracle',
  'bestiary',
  'campaigns',
  'characters',
  'cheat-sheet',
  'chronicles',
  'combat',
  'content-library',
  'dice',
  'economy',
  'glossary',
  'inventory',
  'news',
  'next-session',
  'push',
  'quests',
  'rest',
  'search',
  'shops',
  'showing',
  'stash',
  'tabletop',
  'trades',
])

const failures = []
for (const entry of await readdir('src', { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue
  const file = path.join(entry.parentPath, entry.name).replaceAll('\\', '/')
  if (tokenFiles.has(file) || !/\.(css|tsx?)$/.test(file) || /\.test\.tsx?$/.test(file)) continue
  const feature = /^src\/features\/([^/]+)\//.exec(file)?.[1]
  const strict = !feature || !pending.has(feature)
  const text = await readFile(file, 'utf8')
  if (file.endsWith('.css'))
    failures.push(...styleFailures(text, strict).map((failure) => `${file}:${failure}`))
  else if (strict)
    text.split('\n').forEach((line, at) => {
      if (/var\(--app-accent\)/.test(line))
        failures.push(`${file}:${at + 1}: ink is --app-text, a mark is --mark`)
    })
}
if (failures.length) {
  console.error(failures.join('\n'))
  process.exitCode = 1
} else console.log('Style tokens passed.')
