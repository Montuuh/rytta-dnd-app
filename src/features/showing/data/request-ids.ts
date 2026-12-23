import { newRequestId } from '@/shared/lib/request-id'

/**
 * One request id for the same content and people, so a second tap and a retry after a lost answer
 * never show it twice. `done` ends it: showing the same again is a new request.
 */
export function createRequestIds(create: () => string = newRequestId) {
  let last: { key: string; id: string } | null = null
  return {
    idFor(intent: unknown) {
      const key = JSON.stringify(intent)
      if (last?.key !== key) last = { key, id: create() }
      return last.id
    },
    done(id: string) {
      if (last?.id === id) last = null
    },
  }
}
