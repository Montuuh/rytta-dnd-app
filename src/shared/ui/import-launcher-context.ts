import { createContext, useContext } from 'react'

/** RYT-191: what the importer may be asked for from a place in the campaign. */
export type ImportHint = 'creature' | 'spell' | 'feature' | 'rule' | 'item'

/**
 * RYT-191 (ADR 062, P1 A): the campaign's importer, offered by the campaign layer to the bestiary,
 * the glossary and the storeroom without them depending on it. `null` when this campaign has no
 * importer for the reader (not enabled, not the DM, demo or signed out).
 */
export type ImportLauncher = {
  open: (hint: ImportHint) => void
  /** RYT-195: reviews the entries of a long import that ran as a batch job. */
  review?: (entries: unknown[], label: string) => void
} | null

export const ImportLauncherContext = createContext<ImportLauncher>(null)
export const useImportLauncher = () => useContext(ImportLauncherContext)
