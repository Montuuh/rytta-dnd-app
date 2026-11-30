/**
 * RYT-194 (ADR 062, P6 A and P15 A): the Oracle's questions stay on this device, the last 20 per
 * account and campaign, until the member clears them.
 */
export type OracleTurn = {
  q: string
  a: string
  cites: { id: string; name: string }[]
  at: number
}

export const historyLimit = 20
/** Turns sent back with a follow-up question. */
export const contextTurns = 3
/** About what one question costs on the standard tier, to show the quota as questions (P16 A). */
export const questionUsd = 0.03

const key = (userId: string, campaignId: string) => `rytta.oracle.${userId}.${campaignId}`
const noticeKey = 'rytta.oracle.notice'

const isTurn = (value: unknown): value is OracleTurn => {
  if (!value || typeof value !== 'object') return false
  const turn = value as Record<string, unknown>
  return (
    typeof turn.q === 'string' &&
    typeof turn.a === 'string' &&
    typeof turn.at === 'number' &&
    Array.isArray(turn.cites)
  )
}

export function readHistory(userId: string, campaignId: string): OracleTurn[] {
  try {
    const value = JSON.parse(localStorage.getItem(key(userId, campaignId)) ?? '[]') as unknown
    return Array.isArray(value) ? value.filter(isTurn).slice(0, historyLimit) : []
  } catch {
    return []
  }
}

export function saveHistory(userId: string, campaignId: string, turns: OracleTurn[]) {
  try {
    localStorage.setItem(key(userId, campaignId), JSON.stringify(turns.slice(0, historyLimit)))
  } catch {
    // A full or blocked storage keeps the answers on screen only.
  }
}

export function clearHistory(userId: string, campaignId: string) {
  try {
    localStorage.removeItem(key(userId, campaignId))
  } catch {
    // Nothing to clear.
  }
}

/** The first opening says the text goes to the model provider (ADR 062, Budget and data). */
export const noticeSeen = () => {
  try {
    return localStorage.getItem(noticeKey) === '1'
  } catch {
    return false
  }
}
export const markNoticeSeen = () => {
  try {
    localStorage.setItem(noticeKey, '1')
  } catch {
    // Shown again next time.
  }
}

/** The remaining quota as an approximate number of questions, or null without a quota. */
export const questionsLeft = (remainingUsd: number | null | undefined) =>
  remainingUsd === null || remainingUsd === undefined
    ? null
    : Math.max(0, Math.floor(remainingUsd / questionUsd))
