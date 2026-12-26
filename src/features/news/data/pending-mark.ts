import { z } from 'zod'

/**
 * A mark the tray could not be sure to deliver: the page was hidden (reload, app switched or
 * killed) with the tray open. Kept on this device until the next summary read sends it, so what
 * was on screen is not counted again. Timestamps only, per account; nothing private.
 */
const key = (userId: string) => `rytta:news-pending:${userId}`
const entriesSchema = z.array(
  z.object({ campaignId: z.uuid(), until: z.iso.datetime({ offset: true }) }),
)
export type PendingMark = z.infer<typeof entriesSchema>[number]

function read(userId: string): PendingMark[] {
  try {
    const parsed = entriesSchema.safeParse(JSON.parse(localStorage.getItem(key(userId)) ?? '[]'))
    return parsed.success ? parsed.data : []
  } catch {
    return []
  }
}
function write(userId: string, entries: PendingMark[]) {
  try {
    if (entries.length === 0) localStorage.removeItem(key(userId))
    else localStorage.setItem(key(userId), JSON.stringify(entries))
  } catch {
    // Blocked storage: the tray marks again at its next close.
  }
}

/** Keeps the newest point per campaign. */
export function savePendingMark(userId: string, mark: PendingMark) {
  const others = read(userId).filter((entry) => entry.campaignId !== mark.campaignId)
  const known = read(userId).find((entry) => entry.campaignId === mark.campaignId)
  const newest = known && Date.parse(known.until) > Date.parse(mark.until) ? known : mark
  write(userId, [...others, newest])
}

export const pendingMarks = (userId: string) => read(userId)

/** Forgets a mark once delivered (a newer one for the campaign stays). */
export function dropPendingMark(userId: string, mark: PendingMark) {
  write(
    userId,
    read(userId).filter(
      (entry) =>
        entry.campaignId !== mark.campaignId || Date.parse(entry.until) > Date.parse(mark.until),
    ),
  )
}
