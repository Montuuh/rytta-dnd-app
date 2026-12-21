const key = (campaignId: string) => `rytta.last-time.${campaignId}`

/** Whether this device saw "La última vez" in a campaign, to keep its room before the answer. */
export function lastTimeSeen(campaignId: string): 'card' | 'none' | 'unknown' {
  try {
    const seen = localStorage.getItem(key(campaignId))
    return seen === 'card' || seen === 'none' ? seen : 'unknown'
  } catch {
    return 'unknown'
  }
}

export function rememberLastTime(campaignId: string, seen: 'card' | 'none') {
  try {
    localStorage.setItem(key(campaignId), seen)
  } catch {
    // Without storage the room is kept on every visit.
  }
}
