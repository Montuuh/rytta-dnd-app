import type { FactKey, GlossaryCategory } from '@/features/glossary'
import type { QuestStatus } from '@/features/quests'
import type { searchEn } from '@/shared/i18n/search-en'
import type { SearchResult } from './rank'
import type { SearchDoc, SearchKind, SearchMark, StoreRarity } from './types'

type Singular<K> = K extends `${infer Base}_${'one' | 'other'}` ? Base : K
/** A catalogue key as `t` takes it: plural keys without their `_one`/`_other` suffix. */
export type SearchTextKey =
  | Singular<keyof typeof searchEn>
  | `glossary.cat.${GlossaryCategory}`
  | `glossary.fact.${FactKey}`
  | `quests.statusOne.${QuestStatus}`
  | `inventory.rarity.${StoreRarity}`
/** Text of the campaign as written, or a catalogue key with its parameters. */
export type SearchText = string | { key: SearchTextKey; params: Record<string, string | number> }

export const line = (
  key: SearchTextKey,
  params: Record<string, string | number> = {},
): SearchText => ({ key, params })

export const kindLabel = (kind: SearchKind) => line(`search.kind.${kind}`)
export const markLabel = (mark: SearchMark) => line(`search.mark.${mark}`)

/** What the polite region says once the reader stops typing; null while there is nothing to say. */
export function announcement(
  result: Pick<SearchResult<SearchDoc>, 'state' | 'found'>,
  query: string,
): SearchText | null {
  if (result.state === 'found') return line('search.found', { count: result.found })
  if (result.state === 'none') return line('search.none', { query: query.trim() })
  if (result.state === 'waiting') return line('search.waiting')
  return null
}
