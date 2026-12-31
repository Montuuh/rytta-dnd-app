/**
 * RYT-288: the files each opening of the app needs, for the boot script to ask for them all at once
 * (src/shared/lib/boot-shape.ts chooses the sets). The build writes their names into index.html.
 */
import type { BootFiles } from '../../src/shared/lib/boot-shape.ts'

/** What the frame of the live application reads first. */
const liveParts = [
  'src/features/auth/live-auth-provider.tsx',
  'src/features/auth/data/username-repository.ts',
  'src/features/campaigns/data/supabase-repository.ts',
  'src/features/campaigns/data/join-repository.ts',
  'src/features/news/data/repository.ts',
  'src/features/showing/data/repository.ts',
]

/** The parts behind each set, by source file. A set with the name of a section is its page. */
export const bootSources: Record<string, string[]> = {
  es: ['src/shared/i18n/es.ts'],
  en: ['src/shared/i18n/en.ts'],
  app: ['src/app/router.tsx', ...liveParts],
  campaign: [
    'src/features/ai-connections/ui/pending-layer.tsx',
    'src/features/trades/ui/trade-layer.tsx',
    'src/features/ai-forge/ui/ai-layer.tsx',
    'src/features/glossary/ui/glossary-layer.tsx',
    'src/features/chronicles/ui/live-layer.tsx',
  ],
  home: ['src/pages/campaign-landing.tsx'],
  party: ['src/features/characters/ui/party.tsx', 'src/features/chronicles/ui/last-time-card.tsx'],
  sheet: ['src/features/characters/ui/sheet/character-sheet.tsx'],
  inventory: ['src/features/inventory/ui/inventory-page.tsx'],
  shops: ['src/features/shops/ui/shops-page.tsx'],
  quests: ['src/features/quests/ui/quests-page.tsx'],
  chronicles: ['src/features/chronicles/ui/chronicles-page.tsx'],
  combat: ['src/features/combat/ui/combat-page.tsx'],
  tabletop: ['src/features/tabletop/ui/pages.tsx'],
  glossary: ['src/features/glossary/ui/glossary-page.tsx'],
  members: ['src/pages/dm-center-page.tsx'],
  session: ['src/pages/session-page.tsx'],
}

/**
 * The demo has no session and no backend. It never asks for `live`, which is named for the check of
 * weight (scripts/check-weight.mjs): that one runs on whichever build there is.
 */
export const demoBootSources: Record<string, string[]> = {
  ...bootSources,
  app: ['src/app/router.tsx'],
  live: liveParts,
}

/** What this needs of a chunk of the build. */
export type BuiltChunk = {
  type: 'chunk'
  fileName: string
  imports: string[]
  moduleIds: string[]
  viteMetadata?: { importedCss: Set<string> }
}
export type Built = Record<string, BuiltChunk | { type: 'asset' }>

/** A chunk with everything it brings: scripts and, after them, styles. */
function closure(bundle: Built, from: string[]) {
  const scripts = new Set<string>()
  const styles = new Set<string>()
  const add = (name: string) => {
    const chunk = bundle[name]
    if (scripts.has(name) || chunk?.type !== 'chunk') return
    scripts.add(name)
    chunk.imports.forEach(add)
    chunk.viteMetadata?.importedCss.forEach((file) => styles.add(file))
  }
  from.forEach(add)
  return [...scripts, ...styles]
}

/**
 * The sets of a finished build, without what index.html already loads. A source that is in no file
 * stops the build: its screen would open slowly again and nothing would say so.
 */
export function bootFiles(bundle: Built, entry: string, sources = bootSources): BootFiles {
  const chunks = Object.values(bundle).filter((file) => file.type === 'chunk')
  const holding = (source: string) => {
    const chunk = chunks.find(({ moduleIds }) =>
      moduleIds.some((id) => id.replaceAll('\\', '/').replace(/\?.*$/, '').endsWith(`/${source}`)),
    )
    if (!chunk)
      throw new Error(`[rytta] No built file holds ${source} (scripts/lib/boot-files.mts)`)
    return chunk.fileName
  }
  const known = new Set(closure(bundle, [entry]))
  const files: string[] = []
  const sets: Record<string, number[]> = {}
  for (const [name, parts] of Object.entries(sources)) {
    sets[name] = closure(bundle, parts.map(holding))
      .filter((file) => !known.has(file))
      .map((file) => {
        const short = file.replace(/^assets\//, '')
        const at = files.indexOf(short)
        return at === -1 ? files.push(short) - 1 : at
      })
    // Always asked for with the sets that follow, which need not name them again.
    if (name === 'app' || name === 'campaign')
      for (const at of sets[name]) known.add(`assets/${files[at]}`)
  }
  return { files, sets }
}

/** The names a build wrote into its index.html. */
export function writtenFiles(html: string): BootFiles {
  const written = /const files = (\{"files":.*\})/.exec(html)?.[1]
  if (!written) throw new Error('[rytta] index.html has no names of boot files.')
  return JSON.parse(written) as BootFiles
}
