import type { Json } from './database.generated'
// Reviewed SQL contract for the RYT-032 item lifecycle and the RYT-104/105 item migrations
// (20261120120000, 20261121120000). Results are JSON validated by the feature adapters;
// regenerate from local Supabase when the stack is available. Money is gp with two decimals.
type Campaign = { target_campaign: string }
type Keyed = { request_id: string }
type Call<A> = { Args: Campaign & A; Returns: Json }
export type ItemFunctions = {
  delete_loot_batch: Call<Keyed & { target_batch: string }>
  // RYT-265 (20270302130000): without with_stash, batches with a line for the stash are left out.
  list_loot_batches: Call<{ after_name: string | null; with_stash?: boolean }>
  // RYT-211 (20270108120000): gold is {lines:[{character_id, amount}], reason?}; allocations may be empty with it.
  // RYT-265: an allocation carries either character_id or stash: true; gold may carry stash: amount
  // instead of lines.
  // RYT-273 (20270305120000): an allocation may be {character_id, lot_id, quantity} out of the stash; gold
  // may carry lines and stash at once, from_stash (lines out of the stash's purse), award, quest_id,
  // encounter_id and promise_id. The answer's gold adds from_stash and promise.
  distribute_loot: Call<
    Keyed & { allocations: Json; batch_name: string | null; gold?: Json | null }
  >
  item_definition_impact: Call<{ target_definition: string }>
  archive_item_definition: Call<Keyed & { target_definition: string; expected_revision: number }>
  sync_listing_prices: Call<
    Keyed & { target_definition: string; listing_ids: string[]; new_price: number }
  >
  set_item_template: Call<
    Keyed & { target_definition: string; make_template: boolean; expected_revision: number }
  >
  import_basic_items: Call<Keyed & { items: Json; update_existing?: boolean }>
  search_campaign_items: Call<{ search_query: string; max_results?: number }>
  // RYT-156 (20261214120000): definition id to value_gp for the campaign DM, {} for other members.
  get_item_values: Call<Record<never, never>>
  // RYT-293: what only the DM knows of the storeroom (values, layers, faces), null for anyone else.
  get_storeroom_notes: Call<Record<never, never>>
  disguise_item: Call<Keyed & { target_definition: string; face: Json }>
  save_item_face: Call<{ target_definition: string; face: Json | null }>
  hide_item: Call<Keyed & { target_item: string; expected_revision: number; face: Json }>
  get_item_reveals: Call<Record<never, never>>
  see_item_reveals: Call<{ seen: string[] }>
  propose_item: Call<Keyed & { target_character: string; draft: Json; quantity: number }>
  // include_closed defaults to false: pending first, then the 50 latest closed ones.
  list_item_proposals: Call<{ target_character?: string | null; include_closed?: boolean }>
  cancel_item_proposal: Call<Keyed & { target_proposal: string; expected_revision: number }>
  resolve_item_proposal: Call<
    Keyed & {
      target_proposal: string
      resolution: 'accept' | 'merge' | 'reject'
      draft: Json | null
      target_definition: string | null
      // Required (1..1000) for accept and merge; ignored for reject.
      quantity: number | null
      note: string
      expected_revision: number
    }
  >
  merge_item_definitions: Call<
    Keyed & {
      source_definition: string
      target_definition: string
      source_revision: number
      target_revision: number
    }
  >
  // RYT-220/224 (20270113120000): proposal pictures, change proposals and own copies.
  propose_item_change: Call<Keyed & { target_item: string; draft: Json }>
  set_proposal_image: Call<
    Keyed & { target_proposal: string; expected_revision: number; new_path: string | null }
  >
  resolve_item_change: Call<
    Keyed & {
      target_proposal: string
      resolution: 'accept' | 'reject'
      apply_to: 'copy' | 'campaign' | null
      draft: Json | null
      note: string
      expected_revision: number
    }
  >
  set_item_copy: Call<
    Keyed & {
      target_item: string
      expected_revision: number
      custom_name: string | null
      notes: string
      image_path: string | null
    }
  >
  // RYT-222 (20270114120000): Players take common pack items when the DM allows it.
  set_players_take_pack_items: Call<{ enabled: boolean }>
  list_takeable_pack_items: Call<{ search_query: string; max_results?: number }>
  take_pack_item: Call<
    Keyed & { target_character: string; target_pack: string; entry_key: string; amount: number }
  >
  // RYT-228 (20270127120000): take storeroom items out and bring them back in bulk.
  storeroom_removal_impact: Call<{ definition_ids: string[] }>
  set_items_archived: Call<Keyed & { definition_ids: string[]; archived: boolean }>
}
