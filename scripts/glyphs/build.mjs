/**
 * RYT-270: writes one module per silhouette of `list.mjs` in `src/shared/ui/glyphs/drawings/`, and
 * the credits: the data the legal page shows and `docs/glyph-credits.md`. Run it by hand after changing the list; its output is committed,
 * so neither the build nor the application fetches anything.
 *
 *   node scripts/glyphs/build.mjs            read the drawings from the pinned commit on GitHub
 *   node scripts/glyphs/build.mjs <folder>   read them from a local copy of that commit
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { format, resolveConfig } from 'prettier'
import { glyphs } from './list.mjs'
import { roundPath } from './round-path.mjs'

const commit = '82d948812bfe3f269ef8f731dcdb07b08160edc4'
const raw = `https://raw.githubusercontent.com/game-icons/icons/${commit}`
const root = resolve(import.meta.dirname, '../..')
const out = join(root, 'src/shared/ui/glyphs/drawings')
const local = process.argv[2]

/** The people behind the folders, as the repository's license.txt names them. */
const authors = {
  'carl-olsen': { name: 'Carl Olsen', link: 'https://twitter.com/unstoppableCarl' },
  delapouite: { name: 'Delapouite', link: 'https://delapouite.com' },
  lorc: { name: 'Lorc', link: 'https://lorcblog.blogspot.com' },
  lucasms: { name: 'Lucas', link: null },
  sbed: { name: 'Sbed', link: 'https://opengameart.org/content/95-game-icons' },
  skoll: { name: 'Skoll', link: null },
}

async function read(source) {
  if (local) return readFile(join(local, `${source}.svg`), 'utf8')
  const answer = await fetch(`${raw}/${source}.svg`)
  if (!answer.ok) throw new Error(`${source}: ${answer.status}`)
  return answer.text()
}

/** Every drawing of the set is a black square under one white shape: only the shape is kept. */
function shapeOf(source, svg) {
  const found =
    /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 512 512"><path d="M0 0h512v512H0z"\/><path fill="#fff" d="([^"]+)"\/><\/svg>\s*$/.exec(
      svg,
    )
  if (!found) throw new Error(`${source} is not one shape on a square`)
  return found[1]
}

const pascal = (name) => name.replace(/(^|-)(\w)/g, (_, _dash, letter) => letter.toUpperCase())
const options = await resolveConfig(join(out, 'any.ts'))
const write = async (path, text) =>
  writeFile(path, await format(text, { ...options, filepath: path }))
const banner = '// Written by scripts/glyphs/build.mjs. Do not edit.\n'

// Everything is read before anything is replaced: a failed download leaves the old set whole.
const drawings = await Promise.all(
  Object.entries(glyphs).map(async ([name, source]) => ({
    name,
    source,
    path: roundPath(shapeOf(source, await read(source))),
  })),
)

await rm(out, { recursive: true, force: true })
await mkdir(out, { recursive: true })
for (const { name, source, path } of drawings) {
  const folder = source.split('/')[0]
  if (!authors[folder]) throw new Error(`Who is ${folder}? See license.txt in the repository.`)
  await write(
    join(out, `${name}.ts`),
    `${banner}// "${source.split('/')[1]}" by ${authors[folder].name}, game-icons.net, CC BY 3.0; simplified.
import { createGlyph } from '../create-glyph'

export const ${pascal(name)}Glyph = /* @__PURE__ */ createGlyph('${name}', '${path}')
`,
  )
}

const used = new Set(drawings.map(({ source }) => source.split('/')[0]))
const people = Object.entries(authors).filter(([folder]) => used.has(folder))
await write(
  join(root, 'src/shared/ui/glyphs/credits.ts'),
  `${banner}export type GlyphAuthor = ${people.map(([folder]) => `'${folder}'`).join(' | ')}

export const glyphAuthors: Record<GlyphAuthor, { name: string; link: string | null }> = ${JSON.stringify(Object.fromEntries(people))}

/** Each drawing by the name Rytta gives it: the original's name, its author and its page. */
export const glyphCredits: Record<string, { icon: string; author: GlyphAuthor; link: string }> = ${JSON.stringify(
    Object.fromEntries(
      drawings.map(({ name, source }) => {
        const [author, icon] = source.split('/')
        return [name, { icon, author, link: `https://game-icons.net/1x1/${author}/${icon}.html` }]
      }),
    ),
  )}
`,
)
const cell = ({ name, link }) => (link ? `[${name}](${link})` : name)
await write(
  join(root, 'docs/glyph-credits.md'),
  `# Glyph credits

The silhouettes of the interface (RYT-270). Written by \`scripts/glyphs/build.mjs\`; do not edit by hand.

Icons made by ${new Intl.ListFormat('en').format(people.map(([, { name }]) => name))} for
[game-icons.net](https://game-icons.net), under the
[Creative Commons Attribution 3.0](https://creativecommons.org/licenses/by/3.0/) licence (CC BY 3.0), from commit
\`${commit}\` of https://github.com/game-icons/icons. Changes: the square behind each drawing was removed, its
points were rounded to whole numbers, and it takes the colour of the text around it.

| Glyph | Original | Author |
| --- | --- | --- |
${drawings
  .map(({ name, source }) => {
    const [author, icon] = source.split('/')
    return `| ${name} | [${icon}](https://game-icons.net/1x1/${author}/${icon}.html) | ${cell(authors[author])} |`
  })
  .join('\n')}
`,
)
console.log(
  `${drawings.length} glyphs, ${drawings.reduce((sum, { path }) => sum + path.length, 0)} characters of path.`,
)
