import type { EntryOrigin } from '@/shared/api/pack-origins'
import type { GlossaryEntry } from '../domain/catalog'
import type { GlossaryLanguage } from '../domain/types'
import type { PackMark } from './glossary-source'

/** The `<ref>` of an entry id of a pack other than the base one (`spell.<ref>--<key>`). */
export const packRefOf = (id: string) => /^[^.]+\.([0-9a-f]{8})--/.exec(id)?.[1] ?? null

/**
 * The short pack name for a list row, or null for homebrew and for a pack that is not loaded.
 * `baseLabel` names the base pack, whose entries carry no `<ref>--` prefix.
 */
export function packNameOf(
  entry: Pick<GlossaryEntry, 'id' | 'source'>,
  packs: readonly PackMark[],
  language: GlossaryLanguage,
  baseLabel: string,
) {
  if (entry.source === 'homebrew') return null
  const ref = packRefOf(entry.id)
  if (!ref) return baseLabel
  const pack = packs.find((p) => p.ref === ref)
  if (!pack) return null
  return (
    (language === 'en' ? pack.title_en || pack.title_es : pack.title_es || pack.title_en) || null
  )
}

/**
 * Where an entry's text comes from, for its source line:
 * - `pack`: another pack (a book, Rytta Homebrew), named by its title. Page 1 stands for "no
 *   page" (packs without a book store 1), so it is left out.
 * - `srd`, `srd2014`: a base pack entry as uploaded from the SRD 5.2.1 or the SRD 5.1.
 * - `changed`: a base pack entry the pack changed (RYT-174).
 * - `base`: an entry of the base pack's own, not from the SRD.
 */
export type EntrySource =
  | { kind: 'pack'; pack: string; page: number | null }
  | { kind: 'srd'; page: number }
  | { kind: 'srd2014'; page: number }
  | { kind: 'changed'; page: number; pack: string }
  | { kind: 'base'; pack: string }

/**
 * RYT-197: the source of a pack entry. Null for homebrew and for an entry of a pack that is not
 * loaded: no line is better than citing the wrong book.
 */
export function entrySourceOf(
  entry: Pick<GlossaryEntry, 'id' | 'source' | 'edition'>,
  page: number,
  context: {
    packs: readonly PackMark[]
    language: GlossaryLanguage
    /** The entry's origin in the base pack; null without a base pack baseline. */
    origin: EntryOrigin | null
    /** The base pack's title in the reader's language, or '' when unknown. */
    basePack: string
  },
): EntrySource | null {
  if (entry.source === 'homebrew') return null
  if (packRefOf(entry.id)) {
    const pack = packNameOf(entry, context.packs, context.language, '')
    return pack ? { kind: 'pack', pack, page: page > 1 ? page : null } : null
  }
  if (entry.edition === '2014') return { kind: 'srd2014', page }
  if (context.origin === 'own')
    return context.basePack ? { kind: 'base', pack: context.basePack } : null
  if (context.origin === 'changed') return { kind: 'changed', page, pack: context.basePack }
  return { kind: 'srd', page }
}

/** Whether a source is SRD material, which carries the SRD licence notice. */
export const citesSrd = (source: EntrySource | null) =>
  source !== null && source.kind !== 'pack' && source.kind !== 'base'
