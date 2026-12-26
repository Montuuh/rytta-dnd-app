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

/** What is shown to the table is paper, with its own ink and shade in every theme (RYT-266). */
const papers = new Set([
  'src/features/showing/ui/paper.css',
  'src/features/showing/ui/paper-edges.css',
])

const failures = []
for (const entry of await readdir('src', { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue
  const file = path.join(entry.parentPath, entry.name).replaceAll('\\', '/')
  if (tokenFiles.has(file) || !/\.(css|tsx?)$/.test(file) || /\.test\.tsx?$/.test(file)) continue
  const strict = !papers.has(file)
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
