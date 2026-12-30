/**
 * RYT-075: the table frame a DM prepared for a scene before putting it on the table, kept for this
 * browser tab so leaving the editor or using the library's "Put on the table" keeps it. Storage can
 * be refused (private windows): then the frame is simply not remembered.
 */
const key = (sceneId: string) => `rytta.tabletop.frame.${sceneId}`

export function preparedView(sceneId: string): [number, number] | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key(sceneId)) ?? 'null')
    return Array.isArray(value) &&
      value.length === 2 &&
      value.every((n) => typeof n === 'number' && Number.isFinite(n))
      ? [value[0] as number, value[1] as number]
      : null
  } catch {
    return null
  }
}

export function savePreparedView(sceneId: string, center: readonly [number, number]) {
  try {
    sessionStorage.setItem(key(sceneId), JSON.stringify(center))
  } catch {
    // Not remembered: the frame still applies while the editor stays open.
  }
}

// RYT-281: the zoom and the place where the DM left each map, for the way back from Combat.
const place = (sceneId: string) => `rytta.tabletop.view.${sceneId}`

export function savedBoardView(sceneId: string): { x: number; y: number; z: number } | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(place(sceneId)) ?? 'null') as Record<
      string,
      unknown
    > | null
    const at = [value?.x, value?.y, value?.z]
    // The same window only: another size would open on an empty corner.
    if (value?.w !== window.innerWidth || value.h !== window.innerHeight) return null
    return at.every((n) => typeof n === 'number' && Number.isFinite(n))
      ? { x: at[0] as number, y: at[1] as number, z: at[2] as number }
      : null
  } catch {
    return null
  }
}

export function saveBoardView(sceneId: string, view: { x: number; y: number; z: number }) {
  try {
    sessionStorage.setItem(
      place(sceneId),
      JSON.stringify({ ...view, w: window.innerWidth, h: window.innerHeight }),
    )
  } catch {
    // Not remembered: the map fits the window next time.
  }
}
