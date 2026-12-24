import type { ShowWhat } from '@/shared/api/show-functions'
import type { DmShows, LiveShow, ShowReason } from './shows'

/**
 * RYT-266: what is known of something sent. A request that left and had no answer (`lost`) may have
 * been shown: until the server speaks, that same request is the only one that can be sent.
 */

/** Whether PostgreSQL itself refused, which undid it. No network, a gateway or a lost connection of
 * the database leave it unknown. */
export const isRefusal = (code: unknown) =>
  typeof code === 'string' && /^(PGRST[1-9]\d\d|(?!08|57P)[0-9A-Z]{5})$/.test(code)

/** After trying again what had no answer. One that never left says nothing about the time it did. */
export const knownAfter = (doubt: boolean, reason: ShowReason): ShowReason =>
  doubt && (reason === 'offline' || reason === 'forbidden') ? 'lost' : reason

const sameWords = (words: Record<string, unknown>, { content }: LiveShow) => {
  const { kind: _kind, ...shown } = content
  const keys = Object.keys(shown)
  return keys.every((key) => (words[key] ?? '') === (shown as Record<string, unknown>)[key])
}

/**
 * The one that was sent, found among what is shown now: it did arrive. `before` is what was there when
 * it left, null when that was not known. A new file has an address of its own; words alone are told by
 * themselves.
 */
export function arrivedShow(
  { what, people }: { what: ShowWhat; people: readonly string[] | null },
  before: ReadonlySet<string> | null,
  now: DmShows,
): LiveShow | null {
  if (!before) return null
  return (
    now.live.find((show) => {
      if (before.has(show.id) || show.for_all !== (people === null)) return false
      if (people && !show.people.every(({ user_id }) => people.includes(user_id))) return false
      if ('again' in what) return true
      if (what.full_path !== null) return show.picture?.full_path === what.full_path
      return (
        what.kind === show.content.kind &&
        sameWords(what.content as Record<string, unknown>, show) &&
        show.picture === null
      )
    }) ?? null
  )
}

/** No request goes on in the server for longer than this. */
const settledMs = 20_000
/**
 * Whether it is still not known what became of it: until the list, read once nothing can still be on
 * its way, has it or not. After that, asking for the same is asking for it once more.
 */
export const inDoubt = (leftAt: number, readAt: number) => readAt < leftAt + settledMs
