import { createElement, lazy, type FunctionComponent, type ReactNode } from 'react'

/**
 * WebKit remembers a failed `modulepreload` (the build adds one for each part it loads on demand)
 * and answers every later import of that file from the failure, without asking the server again and
 * even after the page is reloaded. Reading the file past the cache replaces what it remembers.
 */
const failed = new Set<string>()
/**
 * RYT-288: the links of the styles that failed. The build puts the link of a style once and never asks
 * for it again: without this, Retry opened the part with no styles.
 */
const failedStyles = new Set<HTMLLinkElement>()
/** What a part that could not be loaded was rejected with, to tell it from a crash of the part. */
const loadErrors = new WeakSet<object>()
const noteLoadError = (error: unknown) => {
  if (typeof error === 'object' && error !== null) loadErrors.add(error)
}
/** React keeps a failed part failed for good: each one that failed waits here to start again. */
const spent = new Set<() => void>()

if (typeof document !== 'undefined') {
  // RYT-288: the boot script asked for these before the app could listen (boot-shape.ts).
  for (const { href } of document.querySelectorAll<HTMLLinkElement>('link[data-failed]'))
    failed.add(href)
  document.addEventListener(
    'error',
    ({ target }) => {
      if (!(target instanceof HTMLLinkElement)) return
      if (target.rel === 'modulepreload') failed.add(target.href)
      if (target.rel === 'stylesheet') failedStyles.add(target)
    },
    true,
  )
}
// The build reports every import that failed here, also the ones that do not go through `loadPart`.
if (typeof window !== 'undefined')
  window.addEventListener('vite:preloadError', ({ payload }) => noteLoadError(payload))

/** The files that failed and have not come since. */
export const failedFiles = (): string[] => [...failed]

/** RYT-289: a line that answers nothing would keep the reader waiting for ever. As in boot-shape.ts. */
const answerWithinMs = 10_000

/** Reads a file past the cache; false while it cannot be had, or when nobody answers. */
const readAgain = (href: string) => {
  const late = new AbortController()
  // Until the answer begins, never while the file is coming: a slow line still gets it.
  const clock = setTimeout(() => late.abort(), answerWithinMs)
  return fetch(href, { cache: 'reload', signal: late.signal })
    .then(
      ({ ok }) => ok,
      () => false,
    )
    .finally(() => clearTimeout(clock))
}

/** Puts a new link in the place of the one that failed, once the style can be had: their order counts. */
async function replaceStyle(link: HTMLLinkElement) {
  // WebKit answers a new link from the failure it remembers, as it does with the scripts.
  if (!(await readAgain(link.href))) return false
  return new Promise<boolean>((resolve) => {
    const again = link.cloneNode() as HTMLLinkElement
    const settle = (came: boolean) => {
      // One that fails again is kept by the listener above, under its new link.
      failedStyles.delete(link)
      resolve(came)
    }
    again.onload = () => settle(true)
    again.onerror = () => settle(false)
    link.replaceWith(again)
  })
}

const askingStyles = new Map<HTMLLinkElement, Promise<boolean>>()
/** Two parts that lose their styles together ask at once: whoever comes second waits for the same link. */
function askForStyle(link: HTMLLinkElement) {
  const asking =
    askingStyles.get(link) ?? replaceStyle(link).finally(() => askingStyles.delete(link))
  askingStyles.set(link, asking)
  return asking
}

/** Asks again for the files that failed; true when none is missing any more. */
export async function askForFailedParts(): Promise<boolean> {
  const came = await Promise.all([
    ...[...failedStyles].map(askForStyle),
    ...[...failed].map(async (href) => {
      const ok = await readAgain(href)
      if (ok) failed.delete(href)
      return ok
    }),
  ])
  return came.every(Boolean)
}

const known = () => failed.size + failedStyles.size > 0
/** An import may be refused a moment before the browser says which file it was that did not come. */
const saidAfterMs = 50
/**
 * RYT-289: the errors already waited for. WebKit answers a second import with the same error, and
 * `PartBoundary` knows by it that only the page is left: a wait would draw the part in between, and
 * the reader would be asked twice.
 */
const waitedFor = new WeakSet<object>()
const firstSeen = (error: unknown) => {
  if (typeof error !== 'object' || error === null || waitedFor.has(error)) return false
  waitedFor.add(error)
  return true
}

/** Loads a part of the app, once more when what failed before can be had now. */
export const loadPart = <T>(load: () => Promise<T>): Promise<T> =>
  load().catch(async (error: unknown) => {
    noteLoadError(error)
    if (firstSeen(error) && !known()) await new Promise((later) => setTimeout(later, saidAfterMs))
    if (known() && (await askForFailedParts()))
      return load().catch((again: unknown) => {
        noteLoadError(again)
        throw again
      })
    throw error
  })

/** A part loaded on demand; `warm` asks for its file before the part is shown. */
export type LazyPart<Part> = Part & { warm: () => void }

/**
 * `React.lazy` for a part of the app, with one difference: after a failure it can load again
 * (`PartBoundary` shows the failure and its Retry). Use it for every page and layer.
 */
export function lazyPart<Part extends (props: never) => ReactNode>(
  load: () => Promise<{ default: Part }>,
): LazyPart<Part> {
  const file = load as unknown as () => Promise<{ default: FunctionComponent<object> }>
  const ask = () =>
    lazy(() =>
      loadPart(file).catch((error: unknown) => {
        spent.add(() => {
          current = ask()
        })
        throw error
      }),
    )
  let current = ask()
  const Shown = (props: object) => createElement(current, props)
  // What fails here says nothing: the part is asked for again when it is shown.
  Shown.warm = () => void load().catch(() => {})
  return Shown as unknown as LazyPart<Part>
}

/**
 * Lets the parts that failed load at their next render. Call it once the failure is on screen:
 * earlier, React's own second attempt would ask for the part again and never settle.
 */
export function renewFailedParts() {
  for (const renew of spent) renew()
  spent.clear()
}

export const isLoadError = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && loadErrors.has(error)
