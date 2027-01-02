import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bootFiles, bootSources, writtenFiles, type Built } from '../../scripts/lib/boot-files.mts'

const chunk = (fileName: string, moduleIds: string[], imports: string[] = [], css: string[] = []) =>
  [
    `assets/${fileName}`,
    {
      type: 'chunk' as const,
      fileName: `assets/${fileName}`,
      moduleIds: moduleIds.map((id) => `C:\\rytta\\${id.replaceAll('/', '\\')}`),
      imports: imports.map((name) => `assets/${name}`),
      viteMetadata: { importedCss: new Set(css.map((name) => `assets/${name}`)) },
    },
  ] as const
const built: Built = Object.fromEntries([
  chunk('index.js', ['src/main.tsx'], ['react.js'], ['index.css']),
  chunk('react.js', ['node_modules/react/index.js']),
  chunk('es.js', ['src/es.ts']),
  chunk('router.js', ['src/router.tsx'], ['react.js', 'shared.js'], ['router.css']),
  chunk('shared.js', ['src/shared.ts'], ['router.js']),
  chunk('layer.js', ['src/layer.tsx?x=1'], ['shared.js']),
  chunk('party.js', ['src/party.tsx'], ['layer.js', 'plates.js']),
  chunk('plates.js', ['src/plates.tsx'], [], ['router.css', 'plates.css']),
  ['assets/index.css', { type: 'asset' as const }],
])
const sources = {
  es: ['src/es.ts'],
  app: ['src/router.tsx'],
  campaign: ['src/layer.tsx'],
  party: ['src/party.tsx'],
}
const named = ({ files, sets }: ReturnType<typeof bootFiles>) =>
  Object.fromEntries(Object.entries(sets).map(([name, at]) => [name, at.map((i) => files[i])]))

describe('RYT-288 the files each opening of the app needs', () => {
  it('names each part with all it brings, and nothing the page already has', () => {
    expect(named(bootFiles(built, 'assets/index.js', sources))).toEqual({
      es: ['es.js'],
      app: ['router.js', 'shared.js', 'router.css'],
      campaign: ['layer.js'],
      party: ['party.js', 'plates.js', 'plates.css'],
    })
  })

  it('stops the build when a part is in no file', () => {
    expect(() =>
      bootFiles(built, 'assets/index.js', { ...sources, party: ['src/moved.tsx'] }),
    ).toThrow('src/moved.tsx')
  })

  it('reads the names back from the page', () => {
    const files = bootFiles(built, 'assets/index.js', sources)
    const html = `<script>\n  const files = ${JSON.stringify(files)}\n  if (files) x()</script>`
    expect(writtenFiles(html)).toEqual(files)
    expect(() => writtenFiles('<html></html>')).toThrow()
  })
})

/**
 * WebKit remembers a failed preload and answers the import that follows from it, even after a reload:
 * the application stayed shut on an iPhone when the request of its texts was lost. `loadPart` reads
 * the file past that memory.
 */
it('RYT-288 every part asked for early is imported with a second attempt', () => {
  const early = new Set(Object.values(bootSources).flat())
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
    .map((file) => `src/${file.replaceAll('\\', '/')}`)
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\./.test(file))
  const seen = new Set<string>()
  const alone: string[] = []
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    for (const match of text.matchAll(/import\(\s*'([^']+)'\s*\)/g)) {
      const name = match[1]!.startsWith('@/')
        ? `src/${match[1]!.slice(2)}`
        : posix.join(posix.dirname(file), match[1]!)
      const source = [`${name}.tsx`, `${name}.ts`].find((path) => existsSync(path))
      if (!source || !early.has(source)) continue
      seen.add(source)
      // The nearest call around it, a line or two above at most.
      if (!/(?:loadPart|lazyPart)\([^;]{0,160}$/.test(text.slice(0, match.index)))
        alone.push(`${file} imports ${source}`)
    }
  }
  expect(alone).toEqual([])
  expect([...early].filter((source) => !seen.has(source))).toEqual([])
})
