import { useSyncExternalStore } from 'react'
import type { GlossaryContextValue } from '@/features/glossary'
import type { PackOrigins } from '@/shared/api/pack-origins'
import { firstLeaf, type LeafKey } from '../domain/leaves'

/** Over the page (a sheet from below on phones), at the side of it, or the whole screen. */
export type SheetShape = 'over' | 'beside' | 'whole'
/** The rule read whole, and the line it was opened from: focus goes back there. */
export type OpenRule = { entry: string; line: string }
/** The campaign's glossary, which lives in a route layer under the sheet. */
export type SheetGlossary = { value: GlossaryContextValue; origins: PackOrigins }

type SheetState = {
  open: boolean
  shape: SheetShape
  leaf: LeafKey
  rule: OpenRule | null
  /** The control the sheet was opened from. */
  opener: HTMLElement | null
  /** Null without a campaign, and after a reload without signal. */
  glossary: SheetGlossary | null
}

/**
 * The sheet is drawn by the app's frame, so it outlives a route and a reconnection; the button, the
 * glossary under the route layers and the search reach it here.
 */
const closed: SheetState = {
  open: false,
  shape: 'over',
  leaf: firstLeaf,
  rule: null,
  opener: null,
  glossary: null,
}
let state = closed
const listeners = new Set<() => void>()
const set = (change: Partial<SheetState>) => {
  state = { ...state, ...change }
  for (const listener of listeners) listener()
}

/** How far down each leaf was read; it outlives the frame that draws the leaves. */
const places = new Map<LeafKey, number>()

export const sheetStore = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  },
  open(at: { leaf: LeafKey; opener: HTMLElement | null }) {
    if (!state.open) set({ ...at, open: true, rule: null })
  },
  /** What is on screen stays while the sheet leaves; `gone` drops it. */
  close() {
    if (state.open) set({ open: false })
  },
  gone() {
    if (!state.open) set({ rule: null, opener: null })
  },
  show(leaf: LeafKey) {
    if (state.leaf !== leaf || state.rule) set({ leaf, rule: null })
  },
  read(rule: OpenRule | null) {
    if (state.rule !== rule) set({ rule })
  },
  link(glossary: SheetGlossary | null) {
    if (state.glossary !== glossary) set({ glossary })
  },
  /** The reader must not have it any more: nothing of it stays for the next one. */
  reset() {
    places.clear()
    set({ ...closed, glossary: state.glossary })
  },
  placeOf: (leaf: LeafKey) => places.get(leaf) ?? 0,
  keepPlace: (leaf: LeafKey, top: number) => void places.set(leaf, top),
}

export const useSheetStore = () =>
  useSyncExternalStore(sheetStore.subscribe, sheetStore.get, sheetStore.get)
