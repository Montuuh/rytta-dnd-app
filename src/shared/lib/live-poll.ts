/**
 * Polling stays the safety net behind realtime: fast while a channel is down, slow while it is
 * SUBSCRIBED. Callers report each channel's status and the query's refetchInterval reads it back.
 */

/** Safety poll while a realtime channel carries the changes (also the idle campaign poll). */
export const slowPollMs = 60_000
/** Safety poll for state that is actively changing (an open trade, a rest vote) under realtime. */
export const liveStatePollMs = 20_000

export const livePollInterval = (connected: boolean, fastMs: number, slowMs = slowPollMs) =>
  connected ? Math.max(fastMs, slowMs) : fastMs

const subscribed = new Map<string, number>()

export const liveChannelUp = (key: string) => (subscribed.get(key) ?? 0) > 0

/** One subscription's status in the shared registry; release when the subscription ends. */
export function trackLiveChannel(key: string) {
  let up = false
  const set = (next: boolean) => {
    if (next === up) return
    up = next
    const count = Math.max(0, (subscribed.get(key) ?? 0) + (next ? 1 : -1))
    if (count === 0) subscribed.delete(key)
    else subscribed.set(key, count)
  }
  return { set, release: () => set(false) }
}

/** What a followed campaign's readings still ask for by themselves, in case a change was never told. */
export const followedPollMs = 5 * 60_000
/** The campaigns whose changes somebody listens to, and when each one last said what had changed. */
const followed = new Map<string, number>()
const watchers = new Set<() => void>()
/** RYT-300: whoever listens to a campaign has read again what changed; `null` when they stop or cannot. */
export function followCampaign(campaignId: string, checkedAt: number | null) {
  if (checkedAt === null) followed.delete(campaignId)
  else followed.set(campaignId, checkedAt)
  for (const tell of watchers) tell()
}
export const campaignFollowed = (campaignId: string) => followed.has(campaignId)
/** When a followed campaign was last known to be as its screens show it; 0 when nobody follows it. */
export const campaignCheckedAt = (campaignId: string) => followed.get(campaignId) ?? 0
export function watchFollowed(tell: () => void) {
  watchers.add(tell)
  return () => void watchers.delete(tell)
}

/**
 * The interval of a reading that `campaign_changes` covers: its own only while nobody follows them, or after it
 * failed, because what changed was already told and will not be told again.
 */
export const quietInterval =
  (campaignId: string, ownMs: number) =>
  ({ state }: { state: { status: string } }) =>
    campaignFollowed(campaignId) && state.status !== 'error' ? followedPollMs : ownMs
