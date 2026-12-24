import { useSyncExternalStore } from 'react'

/** Something that has just been stopped, which can be shown again as it was. */
export type Stopped = {
  showId: string
  /** The same people; null when it was for everybody. */
  people: string[] | null
  keep: boolean
}
export type Notice = {
  at: number
  words: string
  /** Read out alone: the screen says the same already. */
  quiet: boolean
  undo: Stopped | null
}

function store<Value>(first: Value) {
  let value = first
  const listeners = new Set<() => void>()
  return {
    get: () => value,
    set(next: Value) {
      value = next
      for (const listener of listeners) listener()
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
  }
}

const notice = store<Notice | null>(null)
let count = 0
/** What the DM is told of what they have just shown or stopped, from wherever they did it. */
export const sayNotice = (words: string, { quiet = false, undo = null as Stopped | null } = {}) =>
  notice.set({ at: ++count, words, quiet, undo })
export const clearNotice = () => notice.set(null)
export const useNotice = () => useSyncExternalStore(notice.subscribe, notice.get)

/**
 * What each picture was last shown as, from this device and while the app is open: a show is a copy
 * under an address of its own, and nothing in it says where it came from.
 */
const from = store<ReadonlyMap<string, string>>(new Map())
type Source = { bucket: string; full: string }
const keyOf = ({ bucket, full }: Source) => `${bucket}|${full}`
export const rememberShown = (source: Source, showId: string) =>
  from.set(new Map(from.get()).set(keyOf(source), showId))
/** Shown again after an undo: the picture it came from is now that one. */
export const movedShown = (formerId: string, newId: string) =>
  from.set(new Map([...from.get()].map(([key, id]) => [key, id === formerId ? newId : id])))
export const useShownAs = (source: Source) =>
  useSyncExternalStore(from.subscribe, from.get).get(keyOf(source)) ?? null
