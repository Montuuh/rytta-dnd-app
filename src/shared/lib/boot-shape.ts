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
 * The build copies the next six functions into the boot script of index.html (vite.config.ts), so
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

/**
 * RYT-289: nothing of the app has run when one of the files index.html itself loads is lost, so the
 * page watches over them. WebKit answers even a reload from the failure it remembers: the file is
 * read past the cache first. A style is put again in its place; without a script only the page can
 * start again, and when that does not help either it says so and offers Retry.
 */
export function watchEntry(mark: string) {
  /** The page's own files that did not come: without them nothing starts. */
  const lost = new Set<string>()
  /** Those the boot script asked for early. The app can have them later: they hold nothing back. */
  const early = new Set<string>()
  const wait = (ms: number) => new Promise((later) => setTimeout(later, ms))
  /**
   * Whether the file came; null without any answer in ten seconds. One that is refused is asked for
   * once more: on a poor connection a dozen files seldom come all at the first attempt.
   */
  const readAgain = async (href: string, more = true): Promise<boolean | null> => {
    const late = new AbortController()
    const clock = setTimeout(() => late.abort(), 10_000)
    try {
      const { ok } = await fetch(href, { cache: 'reload', signal: late.signal })
      if (ok) for (const files of [lost, early]) files.delete(href)
      return ok
    } catch {
      if (!more || late.signal.aborted) return null
      await wait(300)
      return readAgain(href, false)
    } finally {
      clearTimeout(clock)
    }
  }
  const tries = new Map<string, number>()
  const styleAgain = async (link: HTMLLinkElement): Promise<void> => {
    const before = tries.get(link.href) ?? 0
    tries.set(link.href, before + 1)
    if (before) await wait(1000 * Math.min(before, 8))
    // The app may have put it there meanwhile (failed-parts.ts).
    if (!link.isConnected) return
    if (await readAgain(link.href)) link.replaceWith(link.cloneNode())
    else await styleAgain(link)
  }
  /** Three times at most until the app runs: a page that starts again for ever could not be left. */
  const mayStartAgain = () => {
    try {
      const times = Number(sessionStorage.getItem(mark))
      sessionStorage.setItem(mark, String(times + 1))
      return times < 3
    } catch {
      return false
    }
  }
  const sayIt = async (script: string) => {
    if (document.readyState === 'loading')
      await new Promise((parsed) => document.addEventListener('DOMContentLoaded', parsed))
    const words = document.querySelector<HTMLTemplateElement>(
      `template[data-for="lost-${document.documentElement.lang}"]`,
    )!
    const root = document.getElementById('root')!
    root.replaceChildren(words.content.cloneNode(true))
    const retry = root.querySelector('button')!
    const label = retry.textContent
    retry.onclick = async () => {
      if (retry.hasAttribute('aria-disabled')) return
      retry.setAttribute('aria-disabled', 'true')
      retry.textContent = retry.dataset.busy!
      const [came] = await Promise.all([
        Promise.all([...lost, script].map((href) => readAgain(href))),
        // Without signal the answer is immediate, and the press would show nothing.
        wait(400),
      ])
      // A file that is no longer there is named by an older page: a new one brings the right names.
      if (!came.includes(null)) {
        // WebKit forgets that these failed once they are read, and the app opens without asking. On a
        // slow line they would take the place of what is needed: after it, and not for long.
        await Promise.race([Promise.all([...early].map((href) => readAgain(href))), wait(2000)])
        return location.reload()
      }
      retry.removeAttribute('aria-disabled')
      retry.textContent = label
    }
  }
  const failed = async ({ target }: Event) => {
    if (target instanceof HTMLLinkElement && /^(?:modulepreload|stylesheet)$/.test(target.rel)) {
      // The boot script waits for its own links; index.html does not.
      ;(target.onerror ? early : lost).add(target.href)
      if (target.rel === 'stylesheet') await styleAgain(target)
    }
    if (!(target instanceof HTMLScriptElement) || target.type !== 'module') return
    // The script may fail a moment before the browser says which file it was that did not come.
    await wait(50)
    const came = await Promise.all([...lost, target.src].map((href) => readAgain(href)))
    if (came.every(Boolean) && mayStartAgain()) location.reload()
    else await sayIt(target.src)
  }
  const ran = ({ target }: Event) => {
    if (!(target instanceof HTMLScriptElement) || target.type !== 'module') return
    // From here on the app looks after its own files (failed-parts.ts).
    document.removeEventListener('error', failed, true)
    document.removeEventListener('load', ran, true)
    try {
      sessionStorage.removeItem(mark)
    } catch {
      // A blocked storage kept nothing.
    }
  }
  document.addEventListener('error', failed, true)
  document.addEventListener('load', ran, true)
}

/** The statement that starts it, before anything else of the page. */
export const watchScript = () => `;(${watchEntry.toString()})('rytta-started-again')`

/**
 * RYT-301: the server lets go of its connections with the database after half a minute without use, and the first
 * readings after a pause waited for new ones: three times as long. Whoever has a session will ask for their data as
 * soon as the app runs, so the connections are asked for now. Plain requests: they need no permission beforehand.
 * A page on this computer asks for nothing: it only ever calls PRE (database-environment.ts).
 */
export function openConnections(awake: string, keys: readonly string[], hostname: string) {
  if (/^(?:localhost|127\.0\.0\.1|\[?::1\]?)$/i.test(hostname)) return
  if (!keys.some((key) => /^sb-.+-auth-token$/.test(key))) return
  // As many as an opening reads at once. Nothing waits for them, and without signal nothing is lost.
  for (let asked = 0; asked < 6; asked++)
    fetch(awake, { cache: 'no-store', credentials: 'omit' }).catch(() => {})
}

/** Where the page asks for a connection: nothing in the demo, which has no server. */
export const awakeUrl = (server: string | undefined, key: string | undefined) =>
  server && key
    ? `${new URL(server).origin}/rest/v1/rpc/awake?apikey=${encodeURIComponent(key)}`
    : null

/** Where the build writes the names of the files (scripts/lib/boot-files.mts). */
export const bootFilesMark = '/* boot-files */ null'

/** The statements the boot script runs; Vite fills in %BASE_URL%. */
export const bootScript = (awake: string | null) => `const bootPath = ${bootPath.toString()}
        const bootShape = ${bootShape.toString()}
        const bootSets = ${bootSets.toString()}
        const askForSets = ${askForSets.toString()}
        const facts = {
          opened: localStorage.getItem('${openedKey}') === '1',
          keys: Object.keys(localStorage),
          path: bootPath(location, '%BASE_URL%'),
        }
        document.documentElement.dataset.boot = bootShape(facts)${
          awake
            ? `\n        ;(${openConnections.toString()})(${JSON.stringify(awake)}, facts.keys, location.hostname)`
            : ''
        }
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
