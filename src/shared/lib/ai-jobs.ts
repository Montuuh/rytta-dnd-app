/**
 * RYT-195 (ADR 062): the server keeps a batch job's kind, state and cost, never its text. The
 * title the DM gave it (a premise, a file name) stays on this device, keyed by request id.
 */
export type JobMeta = { title: string; kind: 'adventure' | 'import'; campaignId: string | null }

const key = 'rytta.ai.jobs'
const limit = 40

function read(): Record<string, JobMeta & { at: number }> {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '{}') as unknown
    return value && typeof value === 'object'
      ? (value as Record<string, JobMeta & { at: number }>)
      : {}
  } catch {
    return {}
  }
}

export function rememberJob(id: string, meta: JobMeta) {
  const all = read()
  all[id] = { ...meta, title: meta.title.slice(0, 120), at: Date.now() }
  const kept = Object.entries(all)
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, limit)
  try {
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(kept)))
  } catch {
    // A full or blocked storage only loses the title; the job itself is on the server.
  }
}

export const jobMeta = (id: string): JobMeta | null => read()[id] ?? null
