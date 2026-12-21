import type { Json } from './database.generated'

// Reviewed SQL contract for RYT-254 (20270216120000_player_news): what arrived for a Player. Every
// RPC answers about the caller only. Errors: 'Forbidden' (not an active member, admin access, an
// OAuth token), 'Invalid request' (max_rows outside 1..100, null shown_until, unknown module, 0 or
// more than 20 ids). A DM of the campaign gets no rows, zeros, and marks that change nothing.

/** Modules a row belongs to; also the values of mark_news_module_seen. */
export type NewsModule = 'inventory' | 'shops' | 'quests' | 'chronicles' | 'party'

export type NewsKind =
  | 'kit_undone'
  | 'order_decided'
  | 'proposal_decided'
  | 'trade_ended'
  | 'trade_invited'
  | 'item_received'
  | 'item_removed'
  | 'gold_changed'
  | 'quest_revealed'
  | 'quest_changed'
  | 'shop_opened'
  | 'chronicle_revealed'
  | 'level_available'
  | 'rest_resolved'

/**
 * One row of list_my_news. subject_id is what touching the row opens: the quest, shop, first
 * visible chronicle person or chapter, item stack (null once the stack is gone), order, proposal
 * or trade; the character for gold, kit, level and rest rows. Payload keys per kind are fixed by
 * private.news_payload_ok; chronicle payloads list only subjects the Player can still read.
 */
export type NewsRow = {
  id: string
  kind: NewsKind
  module: NewsModule
  subject_id: string | null
  character_id: string | null
  character_name: string | null
  /** Rytta username of who did it, never a full name or email; null without one. */
  actor_name: string | null
  actor_role: 'dm' | 'player' | null
  payload: Json
  /** title and, for shops and items, picture_path; chronicles add entries [{type, id, title}]. */
  subject: Json | null
  created_at: string
  updated_at: string
  session: { id: string; episode: number; opened_at: string } | null
  seen: boolean
  card_pending: boolean
  undone: boolean
}

export type NewsFunctions = {
  /** { rows: NewsRow[], next_before: string | null }, newest updated_at first, last 30 days. */
  list_my_news: {
    Args: { target_campaign: string; before_at?: string | null; max_rows?: number }
    Returns: Json
  }
  /** One row per campaign where the caller is an active Player (every one with null). */
  news_summary: {
    Args: { target_campaign?: string | null }
    Returns: {
      campaign_id: string
      unseen: number
      modules: NewsModule[]
      cards: number
      latest_at: string | null
    }[]
  }
  /** Marks rows updated up to shown_until; returns how many. */
  mark_news_seen: { Args: { target_campaign: string; shown_until: string }; Returns: number }
  mark_news_module_seen: {
    Args: { target_campaign: string; target_module: NewsModule }
    Returns: undefined
  }
  /** Card shown and seen, for at most 20 of the caller's rows. */
  mark_news_card_shown: {
    Args: { target_campaign: string; news_ids: string[] }
    Returns: undefined
  }
}

/** Realtime row of public.news_signals: something changed for this user in this campaign. */
export type NewsSignalRow = {
  id: string
  user_id: string
  campaign_id: string
  created_at: string
}
