import type { FailureReport } from './report'

/**
 * RYT-276: what has not reached the server yet, kept on the device so that a reload or a night
 * without signal does not lose it. Signing out forgets it (`device-data.ts`, same key).
 */
export const queueKey = 'rytta.failures'
const longest = 20
const week = 7 * 86_400_000
/** What a full or blocked storage did not take lasts as long as the page. */
let unkept: FailureReport[] | null = null

const isReport = (value: unknown): value is FailureReport => {
  const report = value as Partial<FailureReport> | null
  return (
    typeof report === 'object' &&
    report !== null &&
    typeof report.id === 'string' &&
    typeof report.at === 'number' &&
    typeof report.kind === 'string' &&
    (report.by === null || typeof report.by === 'string')
  )
}

export function pendingFailures(now = Date.now()): FailureReport[] {
  if (unkept) return unkept
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(queueKey) ?? '[]')
    return Array.isArray(kept)
      ? kept.filter(isReport).filter(({ at }) => now - at < week && at - now < week)
      : []
  } catch {
    return []
  }
}

function write(reports: FailureReport[]) {
  const kept = reports.slice(-longest)
  try {
    if (kept.length > 0) localStorage.setItem(queueKey, JSON.stringify(kept))
    else localStorage.removeItem(queueKey)
    unkept = null
  } catch {
    unkept = kept
  }
}

/** Adds one, or puts it in the place of the same one with fewer words. */
export const keepFailure = (report: FailureReport) =>
  write([...pendingFailures().filter(({ id }) => id !== report.id), report])

export const dropFailure = (id: string) => {
  const reports = pendingFailures()
  if (reports.some((report) => report.id === id))
    write(reports.filter((report) => report.id !== id))
}
