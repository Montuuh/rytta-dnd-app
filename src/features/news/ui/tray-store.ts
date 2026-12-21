import { useSyncExternalStore } from 'react'

/**
 * The tray lives in the campaign's route layer, the bell in the app header above it: a small
 * store connects them across the two trees. The layer registers the campaign it serves (only for
 * a Player); the bell shows only for that campaign and opens the layer's tray.
 */
type TrayState = {
  /** The campaign whose layer is mounted for a Player; null otherwise. */
  host: string | null
  open: boolean
  /** The control that opened the tray; focus goes back to it, or to the bell. */
  opener: HTMLElement | null
}

let state: TrayState = { host: null, open: false, opener: null }
const listeners = new Set<() => void>()
const set = (next: Partial<TrayState>) => {
  state = { ...state, ...next }
  for (const listener of listeners) listener()
}

export const newsTray = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  /** The layer of `campaignId` is mounted for a Player; returns the unregister. */
  host(campaignId: string) {
    set({ host: campaignId, open: false, opener: null })
    return () => {
      if (state.host === campaignId) set({ host: null, open: false, opener: null })
    }
  },
  open(opener: HTMLElement | null = null) {
    if (state.host) set({ open: true, opener })
  },
  close() {
    if (state.open) set({ open: false })
  },
}

export const useNewsTray = () =>
  useSyncExternalStore(newsTray.subscribe, newsTray.get, newsTray.get)

/** Selector of the bell, where focus lands when the control that opened the tray is gone. */
export const bellSelector = '[data-news-bell]'
