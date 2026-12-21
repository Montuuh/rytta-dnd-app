import { useSyncExternalStore } from 'react'
import { closedShell, shellReducer, type ShellEvent, type ShellState } from './shell'

/**
 * The search is drawn by the campaign's route layer, where the catalog and the Oracle are, and
 * opened from the header above it: this store connects the two trees, as the news tray's does.
 * Opening works before the layer has loaded; what is typed meanwhile is kept here.
 */
type StoreState = {
  shell: ShellState
  /** The control the search was opened from; focus goes back to it, or to the magnifier. */
  opener: HTMLElement | null
}

let state: StoreState = { shell: closedShell, opener: null }
const listeners = new Set<() => void>()
const set = (next: StoreState) => {
  state = next
  for (const listener of listeners) listener()
}

export const searchStore = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  send(event: ShellEvent) {
    const shell = shellReducer(state.shell, event)
    if (shell !== state.shell) set({ ...state, shell })
  },
  open(opener: HTMLElement | null) {
    if (!state.shell.open) set({ opener, shell: shellReducer(state.shell, { type: 'open' }) })
  },
  /** The campaign, or its search, is gone: nothing of it stays for the next one. */
  reset() {
    if (state.shell !== closedShell || state.opener) set({ shell: closedShell, opener: null })
  },
}

export const useSearchStore = () =>
  useSyncExternalStore(searchStore.subscribe, searchStore.get, searchStore.get)
