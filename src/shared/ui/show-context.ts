import { createContext, useContext, useSyncExternalStore } from 'react'
import { paintingPath } from '@/shared/lib/paintings'

/** Where the picture is now. The media Worker copies it: its address never reaches a Player. */
export type ShowSource =
  | {
      bucket:
        | 'chronicle-pictures'
        | 'item-images'
        | 'creature-images'
        | 'character-portraits'
        | 'tabletop-media'
        | 'pack-images'
      full: string
      thumb?: string
    }
  /** `full`: the path under `paintings/`, with its extension. */
  | { bucket: 'paintings'; full: string }

/** The source of a painting by the address it is on screen with; null for any other. */
export function paintingSource(url: string | null | undefined): ShowSource | null {
  const full = paintingPath(url)
  return full === null ? null : { bucket: 'paintings', full }
}

/** A picture the DM has in front. What goes in `title` and `alt` is what a Player gets. */
export type Showable = {
  source: ShowSource
  /** The address it is on screen with, for the thumbnail. */
  src: string | null
  title: string
  alt: string
  /** The DM's own name for it: a creature's, an item's. It never leaves for a Player. */
  label: string
  width?: number
  height?: number
}

export type ShowCard = { title: string; body: string; image_path: string | null }

/** RYT-266: what the app offers the screens that hold something to show, whoever they belong to. */
export type ShowTools = {
  show(what: Showable): void
  showCard(card: ShowCard): void
  /** For the events of the map: to everybody, without choosing. `retry`: the same one that has just
   * failed, which is never shown twice; without it, the event is another one. */
  showCardToAll(card: ShowCard, retry?: boolean): Promise<void>
  again(show: { id: string; label: string }): void
  /** The sheet that starts from nothing. */
  choose(): void
  /** One of its sheets is open: a viewer under it leaves Escape alone. */
  open: boolean
}

/** Absent unless the reader is the DM of the campaign: then nothing offers to show. */
export const ShowContext = createContext<ShowTools | null>(null)
export const useShow = () => useContext(ShowContext)

let onScreen = false
const listeners = new Set<() => void>()
/** Something the DM shows covers this screen: what opens by itself waits. */
export const showOnScreen = {
  get: () => onScreen,
  set(next: boolean) {
    if (next === onScreen) return
    onScreen = next
    for (const listener of listeners) listener()
  },
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
}
export const useShowOnScreen = () => useSyncExternalStore(showOnScreen.subscribe, showOnScreen.get)
