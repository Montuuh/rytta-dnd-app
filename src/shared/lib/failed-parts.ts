import { createElement, lazy, type FunctionComponent, type ReactNode } from 'react'

/**
 * WebKit remembers a failed `modulepreload` (the build adds one for each part it loads on demand)
 * and answers every later import of that file from the failure, without asking the server again and
 * even after the page is reloaded. Reading the file past the cache replaces what it remembers.
 */
const failed = new Set<string>()
/** What a part that could not be loaded was rejected with, to tell it from a crash of the part. */
const loadErrors = new WeakSet<object>()
const noteLoadError = (error: unknown) => {
  if (typeof error === 'object' && error !== null) loadErrors.add(error)
}
/** React keeps a failed part failed for good: each one that failed waits here to start again. */
const spent = new Set<() => void>()

if (typeof document !== 'undefined')
  document.addEventListener(
    'error',
    ({ target }) => {
      if (target instanceof HTMLLinkElement && target.rel === 'modulepreload')
        failed.add(target.href)
    },
    true,
  )
// The build reports every import that failed here, also the ones that do not go through `loadPart`.
if (typeof window !== 'undefined')
  window.addEventListener('vite:preloadError', ({ payload }) => noteLoadError(payload))

/** The files that failed and have not come since. */
export const failedFiles = (): string[] => [...failed]

/** Asks again for the files that failed; true when none is missing any more. */
export async function askForFailedParts(): Promise<boolean> {
  const came = await Promise.all(
    [...failed].map((href) =>
      fetch(href, { cache: 'reload' }).then(
        ({ ok }) => {
          if (ok) failed.delete(href)
          return ok
        },
        () => false,
      ),
    ),
  )
  return came.every(Boolean)
}

/** Loads a part of the app, once more when what failed before can be had now. */
export const loadPart = <T>(load: () => Promise<T>): Promise<T> =>
  load().catch(async (error: unknown) => {
    noteLoadError(error)
    if (failed.size > 0 && (await askForFailedParts()))
      return load().catch((again: unknown) => {
        noteLoadError(again)
        throw again
      })
    throw error
  })

/**
 * `React.lazy` for a part of the app, with one difference: after a failure it can load again
 * (`PartBoundary` shows the failure and its Retry). Use it for every page and layer.
 */
export function lazyPart<Part extends (props: never) => ReactNode>(
  load: () => Promise<{ default: Part }>,
): Part {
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
  const LazyPart = (props: object) => createElement(current, props)
  return LazyPart as unknown as Part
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
