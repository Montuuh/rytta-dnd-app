import {
  scoreText,
  searchKey,
  textKey,
  textMentions,
  textQuery,
  textTiers,
  type TextKey,
} from '@/shared/lib/text-search'
import type { Catalog, GlossaryCategory, GlossaryEntry } from './catalog'

export type SearchHit = { entry: GlossaryEntry; score: number; matched: string | null }

export type SearchOptions = {
  category?: GlossaryCategory | 'all'
  summaries?: Record<string, string>
  limit?: number
}

type EntryKeys = { name: TextKey; others: { text: string; key: TextKey; weight: number }[] }
const entryKeys = new WeakMap<GlossaryEntry, EntryKeys>()

function keysOf(entry: GlossaryEntry): EntryKeys {
  const known = entryKeys.get(entry)
  if (known) return known
  const other = (weight: number) => (text: string) => ({ text, key: textKey(text), weight })
  const keys: EntryKeys = {
    name: textKey(entry.name),
    others: [
      ...entry.aliases.map(other(1)),
      ...(entry.otherName ? [other(0.95)(entry.otherName)] : []),
      ...entry.otherAliases.map(other(0.9)),
    ],
  }
  entryKeys.set(entry, keys)
  return keys
}

/**
 * Ranked search over names (both languages), aliases and optionally summaries. Accent- and
 * case-insensitive; "grappled" finds "Agarrado" in a Spanish catalog.
 */
export function searchGlossary(
  catalog: Catalog,
  rawQuery: string,
  options: SearchOptions = {},
): SearchHit[] {
  const query = textQuery(rawQuery)
  if (!query.key) return []
  const hits: SearchHit[] = []
  for (const entry of catalog.entries) {
    if (options.category && options.category !== 'all' && entry.category !== options.category)
      continue
    const { name, others } = keysOf(entry)
    let best = scoreText(query, name, 1.2)
    let matched: string | null = null
    for (const { text, key, weight } of others) {
      const score = scoreText(query, key, weight)
      if (score > best) {
        best = score
        matched = text
      }
    }
    if (!best && options.summaries) {
      const summary = options.summaries[entry.id]
      if (summary && textMentions(query, searchKey(summary))) best = textTiers.body
    }
    if (best > 0) hits.push({ entry, score: best, matched })
  }
  hits.sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name))
  return options.limit ? hits.slice(0, options.limit) : hits
}
