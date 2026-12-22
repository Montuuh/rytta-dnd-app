const key = (campaignId: string) => `rytta.last-time.${campaignId}`

/** Whether this device saw "La última vez" in a campaign, to keep its room before the answer. */
export function hadLastTime(campaignId: string) {
  try {
    return localStorage.getItem(key(campaignId)) === 'card'
  } catch {
    return false
  }
}

export function rememberLastTime(campaignId: string, shown: boolean) {
  try {
    if (shown) localStorage.setItem(key(campaignId), 'card')
    else localStorage.removeItem(key(campaignId))
  } catch {
    // Without storage no room is kept.
  }
}
