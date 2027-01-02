import { z } from 'zod'

/** RYT-300: the parts of a campaign that say when they change (`public.campaign_changes`). */
export const changeParts = [
  'people',
  'sheets',
  'vitals',
  'purses',
  'things',
  'items',
  'proposals',
  'fights',
] as const
export type ChangePart = (typeof changeParts)[number]

/** A part that this version does not know yet changes nothing on its screens. */
export const stampsSchema = z.record(
  z.string(),
  z.object({ stamp: z.string().max(80), age: z.number().nonnegative() }),
)
export type Stamps = z.infer<typeof stampsSchema>

/**
 * The parts to read again. `openMs` is how long the screens have been open: with no stamps from before,
 * what changed since then, and a little earlier, may be missing from what they read.
 */
export function changedParts(
  before: Stamps | undefined,
  now: Stamps,
  openMs: number,
): ChangePart[] {
  // An operation tells its changes at its end: one that began before the screens opened may end after.
  const startedMs = 10_000
  return changeParts.filter((part) =>
    before
      ? // One that is gone counts too: with its rows went perhaps one that nobody had seen.
        before[part]?.stamp !== now[part]?.stamp
      : (now[part]?.age ?? Infinity) * 1000 < openMs + startedMs,
  )
}

/**
 * What each reading of a campaign shows, by its key under `['private', user, 'campaign', id]`. 'people' is not
 * said: whose a character is decides what may be read of it, so all of them are read again with it. One that is not here
 * keeps its own poll. `quietInterval` is for those that are covered whole: what is missing here would be seen only
 * after `followedPollMs`.
 */
const shows: Record<string, readonly ChangePart[]> = {
  // By the Player they are of: names and resources.
  characters: ['purses'],
  'characters/roster': ['sheets'],
  'characters/sheet': ['sheets', 'vitals'],
  'characters/sheet-summaries': ['sheets', 'vitals'],
  'characters/party-overview': ['sheets', 'vitals', 'purses'],
  // What is worn decides the armour class, the speed and the passive scores.
  'characters/party-passives': ['sheets', 'things', 'items'],
  'characters/equipment': ['sheets', 'things', 'items'],
  'characters/lock': ['fights'],
  assignments: [],
  // A satchel, by its character: with the armour class, the level and the strength of who carries it.
  inventory: ['sheets', 'purses', 'things', 'items'],
  'inventory/roster': ['sheets'],
  'inventory/loot-people': ['sheets', 'purses'],
  'starting-kit-status': ['sheets', 'things'],
  // A Player gets of it only what they carry, and a satchel asks for it when something it holds is not there. What
  // they no longer carry they had already read: giving and taking does not bring the whole list again.
  catalogue: ['items'],
  proposals: ['proposals', 'things', 'items'],
  // What was found out of one's things: it is written with them.
  reveals: ['things'],
  // With an interval of their own: a fight that hides somebody, or an invitation, changes them and says nothing.
  'characters/claimable': ['sheets'],
  portraits: ['sheets'],
}
/** Read when it is opened and after one's own changes: it never asked by itself. */
const silent = ['characters/history']

/** Whether a reading shows something of these parts. */
export function reads(parts: readonly ChangePart[], [leaf, what]: readonly unknown[]) {
  const key = `${String(leaf)}/${String(what)}`
  const shown = silent.includes(key) ? undefined : (shows[key] ?? shows[String(leaf)])
  return !!shown && ['people' as const, ...shown].some((part) => parts.includes(part))
}
