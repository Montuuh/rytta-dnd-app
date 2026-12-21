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
  /** The search is wanted, or about to be: a hand reached the magnifier. Its part loads then. */
  wanted: boolean
}

const nothing: StoreState = { shell: closedShell, opener: null, wanted: false }
let state = nothing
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
    if (!state.shell.open)
      set({ opener, shell: shellReducer(state.shell, { type: 'open' }), wanted: true })
  },
  want() {
    if (!state.wanted) set({ ...state, wanted: true })
  },
  /** The campaign, or its search, is gone: nothing of it stays for the next one. */
  reset() {
    if (state !== nothing) set(nothing)
  },
}

export const useSearchStore = () =>
  useSyncExternalStore(searchStore.subscribe, searchStore.get, searchStore.get)
