import type { PackMark } from './glossary-source'
import type { ClassRow } from '../domain/packs'
import { createContext, useContext } from 'react'
import type { Catalog } from '../domain/catalog'
import type { HomebrewEntry } from '../domain/homebrew'
import type { Linker } from '../domain/linker'
import type { SheetOrigin } from '../domain/sheet-stack'
import type { EntryBodies, GlossaryLanguage } from '../domain/types'

/** Homebrew writes, offered to every glossary surface (page, reference sheet, house rules). */
export type HomebrewManage = {
  /**
   * Each action takes the control that opened it: focus returns there when the overlay is
   * dismissed (a menu item would already be unmounted).
   */
  /** Opens the editor for a new entry, optionally a house rule for an SRD entry. */
  create: (srdRef: string | null, trigger?: HTMLElement | null) => void
  edit: (entry: HomebrewEntry, trigger?: HTMLElement | null) => void
  /** Opens the delete confirmation. */
  remove: (entry: HomebrewEntry, trigger?: HTMLElement | null) => void
}

export type GlossaryContextValue = {
  language: GlossaryLanguage
  catalog: Catalog | null
  /** RYT-168: classes and subclasses of the packs, null until they load (none in the demo). */
  classRows: ClassRow[] | null
  /** The enabled packs of the campaign; the list marks each row's pack when there are several. */
  packs: PackMark[]
  /** RYT-197: the campaign's DM, who manages its packs; Players read rows without pack names. */
  isDm: boolean
  linker: Linker | null
  /** Entry bodies of the current language; null until first needed (lazy chunk). */
  bodies: EntryBodies | null
  bodiesError: boolean
  indexError: boolean
  /** RYT-161: why the last refresh of the glossary failed (null when it did not). */
  loadError: unknown
  /** RYT-161: why the campaign's homebrew could not load at all (null when it did). */
  homebrewError: unknown
  requestBodies: () => void
  retry: () => void
  /**
   * Opens the in-place reference sheet for an entry. Over another overlay (the campaign search),
   * `origin` names the way back: Back, Escape and the back row then return to it one step at a
   * time, and the close button closes both.
   */
  open: (id: string, origin?: SheetOrigin) => void
  /** Glossary page base path, or null when the module is hidden for this viewer. */
  pagePath: string | null
  campaignId: string | null
  /** Homebrew can be created/edited (live campaign with access to the module). */
  canEdit: boolean
  /** Homebrew actions, or null when the viewer cannot write (demo, module hidden). */
  manage: HomebrewManage | null
  recent: string[]
  remember: (id: string) => void
}

export const GlossaryContext = createContext<GlossaryContextValue | null>(null)
/** Null outside a glossary layer: terms then render as plain text. */
export const useGlossary = () => useContext(GlossaryContext)

/** The display name of a glossary entry in the current language (spells in stat blocks). */
export function useGlossaryName() {
  const glossary = useGlossary()
  return (id: string) => glossary?.catalog?.byId.get(id)?.name ?? null
}
