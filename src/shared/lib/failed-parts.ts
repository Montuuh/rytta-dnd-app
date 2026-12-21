/**
 * WebKit remembers a failed `modulepreload` (the build adds one for each part it loads on demand)
 * and answers every later import of that file from the failure, without asking the server again and
 * even after the page is reloaded. Reading the file past the cache replaces what it remembers.
 */
const failed = new Set<string>()

if (typeof document !== 'undefined')
  document.addEventListener(
    'error',
    ({ target }) => {
      if (target instanceof HTMLLinkElement && target.rel === 'modulepreload')
        failed.add(target.href)
    },
    true,
  )

/** Asks again for the parts that failed; whether all of them came, so the import can be repeated. */
async function askAgain(): Promise<boolean> {
  const parts = [...failed]
  const came = await Promise.all(
    parts.map((href) =>
      fetch(href, { cache: 'reload' }).then(
        ({ ok }) => ok && failed.delete(href),
        () => false,
      ),
    ),
  )
  return came.length > 0 && came.every(Boolean)
}

/** Loads a part of the app, once more when what failed before can be had now. */
export const loadPart = <T>(load: () => Promise<T>): Promise<T> =>
  load().catch(async (error: unknown) => {
    if (await askAgain()) return load()
    throw error
  })
