import { useSyncExternalStore } from 'react'
import type { NewsRow } from '../domain/news'
import { closedTray, trayReducer, type TrayState } from '../domain/tray'

/**
 * The tray lives in the campaign's route layer, the bell in the app header above it: a small
 * store connects them across the two trees. The layer registers the campaign it serves (only for
 * a Player); the bell shows only for that campaign, opens the layer's tray and counts from the
 * same state the rows are drawn from (`domain/tray.ts`).
 */
type StoreState = {
  /** The campaign whose layer is mounted for a Player; null otherwise. */
  host: string | null
  /** The control that opened the tray; focus goes back to it, or to the bell. */
  opener: HTMLElement | null
  view: TrayState
}

let state: StoreState = { host: null, opener: null, view: closedTray }
const listeners = new Set<() => void>()
const set = (next: Partial<StoreState>) => {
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
    set({ host: campaignId, opener: null, view: closedTray })
    return () => {
      if (state.host === campaignId) set({ host: null, opener: null, view: closedTray })
    }
  },
  open(opener: HTMLElement | null = null) {
    if (state.host && !state.view.open)
      set({ opener, view: trayReducer(state.view, { type: 'open' }) })
  },
  close() {
    if (state.view.open) set({ view: trayReducer(state.view, { type: 'close' }) })
  },
  /** A mark was sent while the tray stays open (the page was hidden). */
  sent(until: string) {
    const view = trayReducer(state.view, { type: 'sent', until })
    if (view !== state.view) set({ view })
  },
  /** A read made during this opening (every loaded page). */
  read(rows: readonly NewsRow[]) {
    const view = trayReducer(state.view, { type: 'read', rows })
    if (view !== state.view) set({ view })
  },
}

export const useNewsTray = () =>
  useSyncExternalStore(newsTray.subscribe, newsTray.get, newsTray.get)

/** Selector of the bell, where focus lands when the control that opened the tray is gone. */
export const bellSelector = '[data-news-bell]'
