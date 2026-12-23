const key = (campaignId: string) => `rytta.next-session.${campaignId}`

type Size = { height: number; width: number }

const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16

function stored(campaignId: string): Size | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key(campaignId)) ?? 'null')
    if (typeof value !== 'object' || value === null) return null
    const { height, width } = value as Partial<Record<keyof Size, unknown>>
    return typeof height === 'number' && typeof width === 'number' && height > 0 && height < 200
      ? { height, width }
      : null
  } catch {
    return null
  }
}

/**
 * RYT-263: the room of the last card this device drew in a campaign, in rem, for a place as wide as
 * `place`. At another width, or at another text size, the card had another height: no room.
 */
export function rememberedRoom(campaignId: string, place: HTMLElement): number | null {
  const size = stored(campaignId)
  return size && Math.abs(size.width - place.clientWidth / rem()) <= 1 ? size.height : null
}

/** Two measures, and nothing of what the card says. */
export function rememberRoom(campaignId: string, card: HTMLElement, place: HTMLElement) {
  const inRem = (pixels: number) => Math.round((pixels / rem()) * 10_000) / 10_000
  try {
    localStorage.setItem(
      key(campaignId),
      JSON.stringify({
        height: inRem(card.getBoundingClientRect().height),
        width: inRem(place.clientWidth),
      }),
    )
  } catch {
    // Without storage no room is kept.
  }
}

export function forgetRoom(campaignId: string) {
  try {
    localStorage.removeItem(key(campaignId))
  } catch {
    // Nothing was kept.
  }
}
