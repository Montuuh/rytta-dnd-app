import type { Json } from './database.generated.ts'

// Reviewed SQL contract for RYT-265 (20270302120000_stash): the group's stash, "Alijo". Every member
// of the campaign reads the same stash; a Player acts for their active character, the DM for any.
// Returns are JSON validated by the stash adapter against the types below.
//
// Errors: 'Forbidden' (not a member, a Player on a DM's function, an OAuth token on a write),
// 'Character unavailable' (not theirs, absent, archived, without membership, or null for a Player),
// 'Item unavailable' (the stack or lot is not there), 'Insufficient quantity', 'Item equipped',
// 'Insufficient gold', 'Stale revision' (share_stash_gold with other gold than what was seen),
// 'Stash full' (300 lots), 'Nothing to return', 'Character in play' (stash_all_of),
// 'Invalid request' and 'Request mismatch' (a request id reused with another payload or account).

/** The columns of a definition the inventory reads. A Player gets value_gp null, and created_by only
    when it is their own. */
export type StashItem = {
  id: string
  campaign_id: string
  name: string
  category: string
  icon: string
  rarity: string
  weight_tenths: number
  weight_lb: number
  value_gp: number | null
  description: string
  translations: Json | null
  slot_kind: string
  properties: Json
  origin: string
  basic_key: string | null
  is_template: boolean
  archived: boolean
  created_by: string | null
  revision: number
  image_path: string | null
}

export type StashSource = 'dm' | 'player' | 'shop'

export type StashLot = {
  id: string
  quantity: number
  source: StashSource
  custom_name: string | null
  image_path: string | null
  notes: string
  created_at: string
  definition: StashItem
}

export type StashThingKind = 'left' | 'took' | 'returned' | 'loot' | 'removed'
export type StashGoldKind = 'gold_in' | 'gold_out' | 'gold_loot' | 'shared' | 'sold' | 'sold_back'

/** One row per thing or gold change; rows of one request share group_id and at. */
export type StashMove = {
  group_id: string
  kind: StashThingKind | StashGoldKind
  at: string
  /** Whose satchel or purse; null when nobody's (the DM's own) or the character is gone. */
  who: { character_id: string; name: string; me: boolean } | null
  /** The DM's username, null for a DM without one, false when a Player did it. Always false on 'sold':
      the sale is the seller's, whoever approves it. 'sold_back' is the DM's. */
  by_dm: string | null | false
  /** On 'sold' and 'sold_back', what the order was of: null when it had several items. */
  item: {
    definition_id: string
    name: string
    translations: Json | null
    icon: string
    category: string
    basic_key: string | null
    image_path: string | null
    custom_name: string | null
  } | null
  /** On 'sold' and 'sold_back', all the units of the order. Null on the rest of the gold. */
  quantity: number | null
  /** Signed: what the stash's purse gained or lost. */
  gold: number | null
  /** 'shared': between how many. */
  people: number | null
  /** Units that can still be given back; above 0 only on a 'took' of the caller's own character. */
  returnable: number
}

export type StashPerson = {
  character_id: string
  name: string
  class_key: string | null
  /** false: absent, "No ha venido". Unassigned characters are false too. */
  here: boolean
  me: boolean
  /** For a DM only: null on a character without a Player. */
  user_id?: string | null
}

export type Stash = {
  revision: number
  gold: number
  dm: boolean
  /** The caller's character in play or, with here false, the absent one. Null for a DM. */
  me: { character_id: string; name: string; gold: number; here: boolean } | null
  /** Players' characters; for a DM the unassigned ones too, last. */
  people: StashPerson[]
  /** Newest first, quantity above 0. */
  lots: StashLot[]
  /** Things: the newest 20 groups, whole. */
  moves: StashMove[]
  more_moves: boolean
  /** Gold: the newest 10 groups. */
  gold_moves: StashMove[]
  more_gold: boolean
}

/** What a write answers. quantity: units moved. gold: gold moved, never negative. */
export type StashAnswer = {
  group_id: string
  quantity?: number
  gold?: number
  stash: Stash
}

/** max_rows counts groups; next_before is the before_at of the next page, null at the end. */
export type StashMovesPage = { moves: StashMove[]; next_before: string | null }

/** 1 to 20 lines, none repeated. */
export type StashLeaveLine = { item_id: string; quantity: number }
export type StashTakeLine = { lot_id: string; quantity: number }

type Campaign = { target_campaign: string }
type Keyed = { request_id: string }
type Write<A> = { Args: Campaign & Keyed & A; Returns: Json }

export type StashFunctions = {
  /** → Stash */
  get_stash: { Args: Campaign; Returns: Json }
  /** → StashMovesPage */
  list_stash_moves: {
    Args: Campaign & { of: 'things' | 'gold'; before_at?: string | null; max_rows?: number }
    Returns: Json
  }
  /** The writes → StashAnswer */
  leave_in_stash: Write<{ target_character: string; lines: StashLeaveLine[] }>
  take_from_stash: Write<{ target_character: string; lines: StashTakeLine[] }>
  /** Gives back all that is returnable of the group. */
  return_to_stash: Write<{ target_group: string; target_character: string }>
  /** Above 0 puts in, below 0 takes out. Null character: a DM, from or to nowhere. */
  change_stash_gold: Write<{ target_character: string | null; amount: number }>
  /** Whole gold, in equal parts; the rest stays. seen_gold is the balance on screen. */
  share_stash_gold: Write<{ target_characters: string[]; seen_gold: number }>
  /** The DM: out of the game. */
  remove_from_stash: Write<{ lines: StashTakeLine[] }>
  /** The DM: every thing and the gold of an archived character or one without a Player. */
  stash_all_of: Write<{ target_character: string }>
}
