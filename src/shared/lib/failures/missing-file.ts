import { buildId, fetchPublishedBuild } from '../app-version'
import { failedFiles } from '../failed-parts'
import { noteMissingFile } from './index'

/** `shops.js` of `https://rytta.app/assets/shops-Bx12ab_9.js`: the build changes the rest each time. */
export const fileName = (address: string) =>
  (address.split(/[?#]/)[0]!.split('/').at(-1) ?? '')
    .replace(/-[\w-]{8}(\.\w+)$/, '$1')
    .slice(0, 80)

/**
 * RYT-276: a part that did not load is nearly always the connection, or a tab older than the last
 * version. It is a failure only when the file is asked for again, answers that it is not there, and
 * the version that is published is still this one.
 */
export async function noteIfMissing(error: unknown, base: string, fetcher: typeof fetch = fetch) {
  const said = String((error as { message?: unknown } | null)?.message ?? '')
  const named = /(?:https?:\/\/[^\s/]+)?\/[\w./-]*\.(?:js|css)/.exec(said)?.[0]
  const file = named ?? failedFiles()[0]
  if (!file) return
  try {
    const { status } = await fetcher(file, { method: 'HEAD', cache: 'no-store' })
    if (status !== 404 && status < 500) return
    if ((await fetchPublishedBuild(base, Date.now(), fetcher)) !== buildId) return
    noteMissingFile(fileName(file))
  } catch {
    // No answer: the connection.
  }
}
