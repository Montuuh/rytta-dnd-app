import { parseStatBlockText } from '@/features/bestiary'
import {
  checkProposal,
  importKeyPattern,
  type ImportEntry,
  type ImportLanguage,
  type ImportTarget,
  type Proposal,
} from './entries'

/**
 * RYT-191: what happens between the model's output and a review card. Every step here is pure;
 * the sheet's hook runs the requests.
 */

/** A key from a name: lowercase ASCII words joined by hyphens (the Library's rule). */
export function keyOf(name: string): string {
  const key = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '')
  return importKeyPattern.test(key) ? key : 'entry'
}

/**
 * A pasted creature the bestiary's own parser reads completely (no line left over and every
 * combat number found) needs no model call: the importer is asked only when lines are left.
 */
export function parsedCreature(text: string, language: ImportLanguage): ImportEntry | null {
  const parsed = parseStatBlockText(text)
  const { core, block } = parsed
  if (parsed.unplaced.length || !block.name.trim()) return null
  if (core.ac === null || core.hp === null || core.cr === null || !core.type || !core.size)
    return null
  const proposal = checkProposal(
    {
      kind: 'creature',
      key: keyOf(block.name),
      name_en: language === 'en' ? block.name : '',
      name_es: language === 'es' ? block.name : '',
      data: {
        index: {
          cr: core.cr,
          ac: core.ac,
          hp: core.hp,
          init: core.initiative ?? 0,
          size: [core.size],
          type: core.type,
        },
        [language]: block,
      },
    },
    'library',
    language,
  )
  return proposal.ok ? proposal.entry : null
}

/** The languages an entry still needs for its target: the reader's, or both in the Library. */
export function missingLanguages(
  entry: ImportEntry,
  target: ImportTarget,
  language: ImportLanguage,
): ImportLanguage[] {
  const has = (lang: ImportLanguage) =>
    Boolean((lang === 'es' ? entry.name_es : entry.name_en).trim() && entry.data[lang])
  const wanted: ImportLanguage[] = target === 'library' ? ['es', 'en'] : [language]
  return wanted.filter((lang) => !has(lang))
}

/**
 * Checks a proposal; an entry only lacking the reader's language is acceptable before the
 * translation step, which fills it.
 */
export function firstCheck(raw: unknown, target: ImportTarget, language: ImportLanguage): Proposal {
  const direct = checkProposal(raw, target, language)
  if (direct.ok || direct.problem !== 'language') return direct
  const other: ImportLanguage = language === 'es' ? 'en' : 'es'
  return checkProposal(raw, target, other)
}

/** Entries grouped by the language they still need, for one translation request each. */
export function translationGroups(
  entries: { id: string; entry: ImportEntry }[],
  target: ImportTarget,
  language: ImportLanguage,
): { language: ImportLanguage; items: { id: string; entry: ImportEntry }[] }[] {
  const groups = new Map<ImportLanguage, { id: string; entry: ImportEntry }[]>()
  for (const item of entries)
    for (const lang of missingLanguages(item.entry, target, language))
      groups.set(lang, [...(groups.get(lang) ?? []), item])
  return [...groups].map(([lang, items]) => ({ language: lang, items }))
}

/** Keys made unique within one import, so two proposals never claim the same entry. */
export function uniqueKeys<T extends { entry: ImportEntry }>(items: T[]): T[] {
  const seen = new Set<string>()
  return items.map((item) => {
    let key = item.entry.key
    for (let n = 2; seen.has(`${item.entry.kind}:${key}`); n++)
      key = `${item.entry.key.slice(0, 76)}-${n}`
    seen.add(`${item.entry.kind}:${key}`)
    return key === item.entry.key ? item : { ...item, entry: { ...item.entry, key } }
  })
}
