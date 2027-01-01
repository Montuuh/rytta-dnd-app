import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database as GeneratedDatabase, Json } from './database.generated'
import type { CharacterFunctions } from './character-functions'
import type { ShopFunctions } from './shop-functions'
import type { ItemFunctions } from './item-functions'
import type { TradeFunctions } from './trade-functions'
import type { CombatFunctions } from './combat-functions'
import type { TabletopFunctions } from './tabletop-functions'
import type { ProfileFunctions } from './profile-functions'
import type { AdminFunctions } from './admin-functions'
import type { QuestFunctions } from './quest-functions'
import type { ChronicleFunctions } from './chronicle-functions'
import type { EconomyFunctions } from './economy-functions'
import type { GoldFunctions } from './gold-functions'
import type { MarketFunctions } from './market-functions'
import type { CampaignContentFunctions } from './campaign-content-functions'
import type { GlossaryEntriesTable, GlossaryFunctions } from './glossary-functions'
import type { ContentFunctions } from './content-functions'
import type { AiFunctions } from './ai-functions'
import type { McpFunctions } from './mcp-functions'
import type { JoinFunctions } from './join-functions'
import type { DmHomeFunctions } from './dm-home-functions'
import type { NewsFunctions } from './news-functions'
import type { NextSessionFunctions } from './next-session-functions'
import type { PushFunctions } from './push-functions'
import type { ShowFunctions } from './show-functions'
import type { CheatFunctions } from './cheat-functions'
import type { ChangeFunctions } from './change-functions'
import type { StashFunctions } from './stash-functions'
import type { FailureFunctions } from './failure-functions'
import type {
  CampaignRollSignalsTable,
  CampaignRollsTable,
  CampaignSettingsFunctions,
} from './campaign-functions'

type Functions = GeneratedDatabase['public']['Functions']
type Tables = GeneratedDatabase['public']['Tables']
type ResourceTable = Tables['character_resources']
type GoldFields<T> = Omit<T, 'copper'> & { gold: number }

// PostgreSQL permits explicit NULL arguments, but generated RPC types omit that fact.
// NULL is the intentional membership-deactivation operation in this API.
type PublicDatabase = Omit<GeneratedDatabase, 'public'> & {
  public: Omit<GeneratedDatabase['public'], 'Functions' | 'Tables'> & {
    // Pending migration overlay; database.generated.ts remains the last actual CLI output.
    Tables: Omit<Tables, 'characters' | 'character_resources' | 'campaign_invitations'> & {
      characters: Omit<Tables['characters'], 'Row'> & {
        Row: Omit<Tables['characters']['Row'], 'user_id'> & {
          user_id: string | null
          // RYT-044 roster: the Player's character in play, and archived characters.
          is_active: boolean
          archived_at: string | null
          // RYT-079: the DM marked the character as not coming to the session.
          absent: boolean
        }
      }
      character_resources: Omit<ResourceTable, 'Row' | 'Insert' | 'Update'> & {
        Row: GoldFields<ResourceTable['Row']>
        Insert: Omit<ResourceTable['Insert'], 'copper'> & { gold?: number }
        Update: Omit<ResourceTable['Update'], 'copper'> & { gold?: number }
      }
      campaign_invitations: Omit<Tables['campaign_invitations'], 'Row'> & {
        Row: Tables['campaign_invitations']['Row'] & { character_id: string | null }
      }
      character_sheets: {
        Row: {
          character_id: string
          campaign_id: string
          status: string
          level: number
          max_hp: number
          armor_class: number
          build: Json
          revision: number
          updated_at: string
          portrait_path: string | null
        }
        Insert: never
        Update: never
        Relationships: []
      }
      character_vitals: {
        Row: {
          character_id: string
          campaign_id: string
          current_hp: number
          temp_hp: number
          hit_dice_spent: number
          death_successes: number
          death_failures: number
          heroic_inspiration: boolean
          conditions: string[]
          slots_used: number[]
          tracker_uses: Json
          // RYT-134: the spell the character concentrates on, null when none.
          concentration: string | null
          revision: number
        }
        Insert: never
        Update: never
        Relationships: []
      }
      item_definitions: {
        Row: {
          id: string
          campaign_id: string
          name: string
          category: string
          image_path: string | null
          icon: string
          rarity: string
          weight_tenths: number
          // RYT-104: weight in lb (three decimals, source of truth), translations, catalogue key.
          weight_lb: number
          translations: Json | null
          basic_key: string | null
          is_template: boolean
          value_gp: number | null
          description: string
          slot_kind: string
          properties: Json
          origin: string
          archived: boolean
          created_by: string | null
          revision: number
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      inventory_items: {
        Row: {
          id: string
          campaign_id: string
          character_id: string
          definition_id: string
          quantity: number
          equipped_slot: string | null
          source: string
          notes: string
          custom_name: string | null
          image_path: string | null
          revision: number
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      inventory_events: {
        Row: {
          id: string
          campaign_id: string
          character_id: string
          item_id: string
          actor_id: string | null
          kind: string
          quantity_delta: number
          before_value: Json | null
          after_value: Json
          request_id: string
          undo_of: string | null
          undone_by: string | null
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
      glossary_entries: GlossaryEntriesTable
      // RYT-133 roll log and its realtime signal (20261130120000).
      campaign_rolls: CampaignRollsTable
      campaign_roll_signals: CampaignRollSignalsTable
      character_events: {
        Row: {
          id: string
          campaign_id: string
          character_id: string
          actor_id: string | null
          kind: string
          before_value: Record<string, unknown> | null
          after_value: Record<string, unknown>
          created_at: string
        }
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Functions: Omit<Functions, 'change_campaign_member' | 'list_my_invitations'> &
      CharacterFunctions &
      ShopFunctions &
      ItemFunctions &
      TradeFunctions &
      CombatFunctions &
      TabletopFunctions &
      ProfileFunctions &
      AdminFunctions &
      QuestFunctions &
      ChronicleFunctions &
      EconomyFunctions &
      GoldFunctions &
      MarketFunctions &
      CampaignContentFunctions &
      GlossaryFunctions &
      ContentFunctions &
      AiFunctions &
      McpFunctions &
      JoinFunctions &
      DmHomeFunctions &
      NewsFunctions &
      NextSessionFunctions &
      PushFunctions &
      ShowFunctions &
      CheatFunctions &
      StashFunctions &
      ChangeFunctions &
      FailureFunctions &
      CampaignSettingsFunctions & {
        list_my_invitations: Omit<Functions['list_my_invitations'], 'Returns'> & {
          Returns: (Functions['list_my_invitations']['Returns'][number] & {
            character_id: string
            character_name: string
            /** 20270224120000: Rytta username of the sender while they are a DM of the campaign. */
            inviter_username: string | null
          })[]
        }
        change_campaign_member: Omit<Functions['change_campaign_member'], 'Args'> & {
          Args: Omit<Functions['change_campaign_member']['Args'], 'new_role'> & {
            new_role: string | null
          }
        }
      }
  }
}

// PRE is a verified schema clone of the same application contract.
export type Database = PublicDatabase & { pre: PublicDatabase['public'] }
export type AppSupabaseClient = SupabaseClient<Database, 'public' | 'pre'>
