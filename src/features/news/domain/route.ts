import { isTableDisplay } from '@/shared/lib/table-display'
import type { NewsModule, NewsRow } from './news'

/**
 * Where touching a row leads (N8): an app path under the campaign. Inventory rows open the
 * character's satchel and, while the stack exists, that item (`item` is read by the inventory
 * page from RYT-254 on).
 */
export function newsRoute(campaignId: string, row: NewsRow): string {
  const base = `/campaign/${encodeURIComponent(campaignId)}`
  const at = (path: string, params: Record<string, string | null | undefined> = {}) => {
    const search = new URLSearchParams()
    for (const [name, value] of Object.entries(params)) if (value) search.set(name, value)
    const query = search.toString()
    return `${base}/${path}${query ? `?${query}` : ''}`
  }
  const character = row.character_id
  // subject_id is what the row opens while the Player may still see it; null once re-hidden or
  // gone, and then the row opens its module.
  const subject = row.subject_id
  switch (row.kind) {
    case 'item_received':
    case 'item_removed':
    case 'item_revealed':
      return at('inventory', { character, item: subject })
    case 'stash_left':
      return at('inventory', { view: 'stash' })
    case 'gold_changed':
    case 'kit_undone':
    case 'proposal_decided':
      return at('inventory', { character })
    case 'order_decided':
      return at('shops', { tab: 'orders' })
    case 'shop_opened':
      return at('shops', { shop: subject })
    case 'quest_revealed':
    case 'quest_changed':
      return at('quests', { quest: subject })
    case 'chronicle_revealed': {
      if (!subject) return at('chronicles')
      const type = row.payload.subjects.find((entry) => entry.id === subject)?.type
      return type === 'chapter'
        ? at('chronicles/book', { c: subject })
        : at('chronicles/cast', { person: subject })
    }
    case 'trade_invited':
    case 'trade_ended':
    case 'rest_resolved':
      return at('party')
    case 'level_available':
      return character ? at(`party/${encodeURIComponent(character)}`) : at('party')
  }
}

/** The module a campaign screen belongs to, so visiting it clears that module's dot (N7). */
export function moduleOfPath(pathname: string): NewsModule | null {
  const section = pathname.match(/^\/campaign\/[^/]+\/([^/?#]+)/)?.[1]
  switch (section) {
    case 'inventory':
    case 'shops':
    case 'quests':
    case 'chronicles':
    case 'party':
      return section
    default:
      return null
  }
}

/**
 * Whether a campaign screen shows a Player's news (bell, dots, notice, card). The table display
 * of a fight is for everyone at the table: none of it there, bell and dots alike.
 */
export const newsServedOn = (pathname: string) => !isTableDisplay(pathname)
