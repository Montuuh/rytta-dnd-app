/** What the screen shows while the app opens. */
export type BootShape = 'compass' | 'header' | 'hub' | 'campaign'

/** The files the app is asked for before it runs: their names, and by set which of them. */
export type BootFiles = { files: readonly string[]; sets: Readonly<Record<string, number[]>> }

export type BootFacts = {
  /** The app has opened before on this device. */
  opened: boolean
  /** The names of what the device keeps; never their values. */
  keys: readonly string[]
  /** The route, as `bootPath` divides it. */
  path: readonly string[]
}

/** Holds "1" once the app has opened here. Signing out keeps it: it says nothing about anybody. */
export const openedKey = 'rytta-opened'

/*
 * The build copies the next four functions into the boot script of index.html (vite.config.ts), so
 * each uses nothing from outside its own body.
 */

/** The parts of the route this page opens; an old `#/` address opens the same one (app-path.ts). */
export function bootPath(place: { pathname: string; hash: string }, base: string): string[] {
  const root = base.replace(/\/+$/, '')
  const path = place.hash.startsWith('#/')
    ? place.hash.slice(1)
    : place.pathname.startsWith(root)
      ? place.pathname.slice(root.length)
      : place.pathname
  return path
    .replace(/[?#].*$/, '')
    .split('/')
    .filter(Boolean)
}

/** The one decision, taken before the first paint. */
export function bootShape({ opened, keys, path }: BootFacts): BootShape {
  if (!opened) return 'compass'
  const [first = '', , section = ''] = path
  // The table screens have no header.
  if (first === 'campaign' && /^(?:tabletop|invite)-table$/.test(section)) return 'compass'
  // The name Supabase Auth gives a stored session.
  if (!keys.some((key) => /^sb-.+-auth-token$/.test(key))) return 'header'
  if (first === 'campaign') return 'campaign'
  // Old `/settings` links open over My campaigns.
  return first === '' || first === 'index.html' || first === 'settings' ? 'hub' : 'header'
}

/**
 * RYT-288: the sets of files this opening will need (scripts/lib/boot-files.mts names them). Without
 * this each file is known only when the one that uses it has come and run: on a phone with a poor
 * connection, five waits in a row.
 */
export function bootSets({ keys, path }: BootFacts, language: string): string[] {
  const [first, , section = '', item = ''] = path
  const sets = [language, 'app']
  if (first !== 'campaign' || !keys.some((key) => /^sb-.+-auth-token$/.test(key))) return sets
  if (/^(?:tabletop|invite)-table$/.test(section)) return sets
  if (section === 'party' && item && item !== 'roster') return [...sets, 'campaign', 'sheet']
  return [...sets, 'campaign', section || 'home']
}

/** Asks for the files of those sets, all at once. Settles when each has come or failed. */
export function askForSets(
  { files, sets }: BootFiles,
  wanted: readonly string[],
  base: string,
  fetchPriority: 'auto' | 'low',
) {
  const names = [...new Set(wanted.flatMap((name) => sets[name] ?? []))].map((at) => files[at]!)
  return Promise.all(
    names.map(
      (file) =>
        new Promise<void>((settle) => {
          const link = document.createElement('link')
          // A style is fetched and not applied: the app puts each in its place, and their order counts.
          const style = file.endsWith('.css')
          link.rel = style ? 'preload' : 'modulepreload'
          if (style) link.as = 'style'
          link.onload = () => settle()
          link.onerror = () => {
            // failed-parts.ts listens for this once the app runs, and reads the mark of what failed before.
            if (!style) link.setAttribute('data-failed', '')
            settle()
          }
          link.crossOrigin = ''
          link.fetchPriority = fetchPriority
          link.href = `${base}assets/${file}`
          document.head.append(link)
        }),
    ),
  )
}

/** Where the build writes the names of the files (scripts/lib/boot-files.mts). */
export const bootFilesMark = '/* boot-files */ null'

/** The statements the boot script runs; Vite fills in %BASE_URL%. */
export const bootScript = () => `const bootPath = ${bootPath.toString()}
        const bootShape = ${bootShape.toString()}
        const bootSets = ${bootSets.toString()}
        const askForSets = ${askForSets.toString()}
        const facts = {
          opened: localStorage.getItem('${openedKey}') === '1',
          keys: Object.keys(localStorage),
          path: bootPath(location, '%BASE_URL%'),
        }
        document.documentElement.dataset.boot = bootShape(facts)
        const files = ${bootFilesMark}
        // The first frame waits for the styles, and nothing competes with them. Then the texts, which
        // say that the app is loading, and once they are here and it runs, all the rest.
        const [language, ...rest] = bootSets(facts, document.documentElement.lang)
        const runs = new Promise((yes) => document.addEventListener('DOMContentLoaded', yes))
        if (files)
          requestAnimationFrame(() =>
            Promise.all([runs, askForSets(files, [language], '%BASE_URL%', 'auto')]).then(() =>
              askForSets(files, rest, '%BASE_URL%', 'low'),
            ),
          )`

/** What the boot script decided for this opening; the compass when it could not. */
export function openingShape(): BootShape {
  const shape = document.documentElement.dataset.boot
  return shape === 'header' || shape === 'hub' || shape === 'campaign' ? shape : 'compass'
}

/** The page has only just been asked for and the app has not shown itself yet. */
let opening = true
export const isOpening = () => opening

export function rememberOpened() {
  opening = false
  try {
    localStorage.setItem(openedKey, '1')
  } catch {
    // A blocked storage: every visit is the first.
  }
}
