import type { SearchSourceStatus } from './types'

/** An open search reads what the pages already loaded for a minute, and never polls. */
export const searchReads = {
  staleTime: 60_000,
  refetchInterval: false,
  retry: (count: number, error: Error) => !isRefused(error) && count < 1,
} as const

/** Whether the server said this reader may not have it: every adapter words it its own way. */
export function isRefused(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const { code, message } = error as { code?: unknown; message?: unknown }
  return (
    code === 'forbidden' ||
    code === '42501' ||
    (typeof message === 'string' && /forbidden|permission denied/i.test(message))
  )
}

/** What the search needs to know of a query, whichever hook ran it. */
export type Read<T> = {
  data: T | undefined
  error: unknown
  isPending: boolean
  /** Asked for while there is no network. */
  isPaused: boolean
  refetch: () => unknown
}
export type SettledRead<T> = {
  data: T | undefined
  status: SearchSourceStatus
  retry: () => void
}

/**
 * One read as the search sees it. A query keeps answering its cache while it is disabled and after
 * it was refused, so what the reader may no longer have is dropped here, not only not asked for.
 */
export function settle<T>(read: Read<T>, on: boolean, offline: boolean): SettledRead<T> {
  const retry = () => void read.refetch()
  if (!on) return { data: undefined, status: 'ready', retry }
  if (isRefused(read.error)) return { data: undefined, status: 'refused', retry }
  // Without connection the search says so once; a kind that could not load adds nothing.
  if (offline || read.isPaused) return { data: read.data, status: 'ready', retry }
  if (read.error) return { data: read.data, status: 'error', retry }
  return { data: read.data, status: read.isPending ? 'loading' : 'ready', retry }
}

/** A read that hangs on another one: the first that has something to say speaks for both. */
export function chain<T>(first: SettledRead<unknown>, then: SettledRead<T>): SettledRead<T> {
  if (first.status === 'refused') return { ...then, data: undefined, status: 'refused' }
  return first.status === 'ready' ? then : { ...then, status: first.status, retry: first.retry }
}
