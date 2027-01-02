import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { catalogueSearchQuery, type CatalogueItem, type ItemCategory } from '@/features/inventory'
import type { TradeItem } from '../domain/trade'

/**
 * RYT-104/106: description and picture of the items this viewer may see (their own carried
 * items), keyed by definition. Trade rows carry neither, so what only the partner has shows its
 * category's painting.
 */
export function useItemDetails(campaignId: string) {
  const { state } = useAuth()
  const query = useQuery({
    ...catalogueSearchQuery(state.user?.id ?? 'anon', campaignId, '', 200),
    enabled: Boolean(state.user),
    staleTime: 60_000,
  })
  return new Map<string, CatalogueItem>((query.data ?? []).map((item) => [item.id, item]))
}

/** How a thing on the table looks: its own picture, else the one the reader's storeroom gives it. */
export function lookOf(item: TradeItem, details?: Map<string, CatalogueItem>) {
  const known = details?.get(item.definition_id)
  return {
    icon: item.icon,
    category: item.category as ItemCategory,
    rarity: item.rarity,
    slot_kind: item.slot_kind,
    basic_key: known?.basic_key ?? null,
    image_path: item.image_path ?? known?.image_path ?? null,
    properties: { unidentified: item.unidentified, looks: item.looks ?? undefined },
  }
}
