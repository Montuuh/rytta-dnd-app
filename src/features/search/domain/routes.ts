import { dmPlaceHref } from '@/features/campaigns'
import type { SearchSource } from './types'

/**
 * Where a result leads, or null for a rule: it opens in the reference sheet, over the results.
 * `listing` and the storeroom's `item` are read once by the page they name.
 */
export function searchRoute(campaignId: string, source: SearchSource): string | null {
  const base = `/campaign/${campaignId}`
  const at = (path: string, params: Record<string, string>) =>
    `${base}/${path}?${new URLSearchParams(params).toString()}`
  const panel = (place: 'bestiary' | 'items', param: string, id: string) =>
    `${dmPlaceHref(campaignId, place)}&${new URLSearchParams({ [param]: id }).toString()}`
  switch (source.kind) {
    case 'rule':
    case 'house':
      return null
    case 'item':
      return at('inventory', { character: source.characterId, item: source.itemId })
    case 'creature':
      return panel('bestiary', 'creature', source.key)
    case 'store':
      return panel('items', 'item', source.definitionId)
    case 'quest':
      return at('quests', { quest: source.questId })
    case 'person':
      return at('chronicles/cast', { person: source.personId })
    case 'shop':
      return at('shops', {
        shop: source.shopId,
        ...(source.sold ? { listing: source.sold.listingId } : {}),
      })
    case 'character':
      return source.sheet ? `${base}/party/${source.characterId}` : `${base}/party`
    case 'go':
      return source.to
  }
}

/** "Explorar todas las reglas" with what was typed, or null when the reader has no glossary page. */
export function exploreRoute(pagePath: string | null, query: string): string | null {
  const typed = query.trim()
  if (!pagePath || !typed) return pagePath
  return `${pagePath}?${new URLSearchParams({ q: typed }).toString()}`
}
