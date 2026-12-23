// RYT-233 (ADR 067, decision 2): the MCP server's tools. Each tool names its toolset, says whether
// it writes, and runs with the caller's database client, so RLS and the role-aware functions decide
// what it returns. The core set reuses the Oracle's read tools (ADR 062, RYT-199).
import * as z from 'zod'
import { toolData, type Db } from '../ai/tools.ts'
import { characterInPlay, storefront } from './reads.ts'
import type { GrantedCampaign, Toolset } from './core.ts'
import { liveTools } from './dm-live-tools.ts'
import { creationTools } from './dm-tools.ts'
import { pictureTools } from './picture-tools.ts'
import type { Media } from './pictures.ts'
import { playerTools } from './player-tools.ts'

export interface ToolContext {
  db: Db
  /** The campaigns of the connection, from the gate. */
  campaigns: GrantedCampaign[]
  /** The call the gate opened: the request id of a write, and the key of a pending change. */
  action: string
  /** RYT-242: the media Worker as the member, inside this call; absent where pictures are off. */
  media?: Media
}

export interface ToolDefinition {
  name: string
  title: string
  toolset: Toolset
  /** True for a tool that changes something; it counts against the write rate. */
  write: boolean
  /** True for a tool that needs the member's approval in Rytta before anything changes. */
  sensitive?: boolean
  description: string
  input: z.ZodObject<z.ZodRawShape>
  /** RYT-242: top-level inputs that are ChatGPT files (`_meta["openai/fileParams"]`). */
  fileParams?: string[]
  /** A short reference to what the call touched, for the action log (never content). */
  target?: (args: Record<string, unknown>) => string | null
  run: (context: ToolContext, args: Record<string, unknown>) => Promise<unknown>
}

const campaignId = z.string().uuid().describe('A campaign id from my_campaigns.')
const language = z
  .enum(['en', 'es'])
  .default('en')
  .describe("Language of names and texts: 'es' for Spanish.")

const scope = (context: ToolContext, args: Record<string, unknown>) => ({
  db: context.db,
  campaignId: String(args.campaign_id),
  language: (args.language === 'es' ? 'es' : 'en') as 'es' | 'en',
})

/** Runs one of the Oracle's read tools for the MCP server. */
const read =
  (name: string, input: (args: Record<string, unknown>) => Record<string, unknown> = () => ({})) =>
  (context: ToolContext, args: Record<string, unknown>) =>
    toolData(scope(context, args), name, input(args))

export const coreTools: ToolDefinition[] = [
  {
    name: 'my_campaigns',
    title: 'My campaigns',
    toolset: 'core',
    write: false,
    description:
      "The campaigns this connection may use, with the member's role in each (dm or player) and whether the DM has AI apps switched on for that role. Use these ids as campaign_id.",
    input: z.object({}),
    run: async (context) => ({
      campaigns: context.campaigns.map((c) => ({
        campaign_id: c.id,
        name: c.name,
        role: c.role,
        available: c.enabled,
      })),
    }),
  },
  {
    name: 'campaign_overview',
    title: 'Campaign overview',
    toolset: 'core',
    write: false,
    description:
      'The campaign at a glance: name, description, party level, the recap of the last session the DM shared, the next session (day, hour and which characters come; it is set in Rytta only), the stash (the gold and the things the group keeps together; anyone at the table may take them, in Rytta only), the party (class, level and the health their players share) and the quest journal as the member sees it.',
    input: z.object({ campaign_id: campaignId, language }),
    run: async (context, args) => {
      const s = scope(context, args)
      const [campaign, party, quests] = await Promise.all([
        toolData(s, 'campaign', {}),
        toolData(s, 'party', {}),
        toolData(s, 'quests', {}),
      ])
      return { campaign, party, quests }
    },
  },
  {
    name: 'party_sheets',
    title: 'Party sheets',
    toolset: 'core',
    write: false,
    description:
      "The sheets of the party's characters in play. The member's own characters (every character for a DM) in full: class, subclass, species, level, abilities, saves, skills, spells, features, resources, hit points, armor class and inventory. A teammate's sheet is basic (basic: true): class, subclass, species, level, abilities, maximum hit points and armor class, and current hit points and conditions only when their player shares them. Name one character to read its features and items in full.",
    input: z.object({
      campaign_id: campaignId,
      name: z.string().max(60).optional().describe('Words of one character name.'),
      language,
    }),
    run: read('party_sheets', (args) => ({ name: args.name ?? '' })),
  },
  {
    name: 'my_character',
    title: 'My character',
    toolset: 'core',
    write: false,
    description:
      "The member's own characters in this campaign: full sheet, current hit points, conditions and inventory with what each item is. Never anyone else's.",
    input: z.object({ campaign_id: campaignId, language }),
    run: read('my_character'),
  },
  {
    name: 'search_items',
    title: 'Search items',
    toolset: 'core',
    write: false,
    description:
      'Items of the campaign the member can see: id, name, category, rarity, a short description and, when the member may know it, the value in gold. A DM sees the whole storeroom; a Player the basic catalogue and what they made or carry.',
    input: z.object({
      campaign_id: campaignId,
      query: z.string().max(100).default('').describe('Words of the name; empty lists all.'),
      language,
    }),
    run: read('campaign_items', (args) => ({ query: args.query ?? '' })),
  },
  {
    name: 'search_creatures',
    title: 'Search creatures',
    toolset: 'core',
    write: false,
    description:
      "Creatures this campaign can use: its content packs (the SRD included) and the DM's own creatures. Returns a ref, name, challenge rating and type. Filter by words of the name or type and by a challenge range.",
    input: z.object({
      campaign_id: campaignId,
      query: z.string().max(100).default(''),
      cr_min: z.number().min(0).max(30).optional(),
      cr_max: z.number().min(0).max(30).optional(),
      language,
    }),
    run: read('search_creatures', (args) => ({
      query: args.query ?? '',
      cr_min: args.cr_min,
      cr_max: args.cr_max,
    })),
  },
  {
    name: 'rules_lookup',
    title: 'Rules lookup',
    toolset: 'core',
    write: false,
    description:
      "Spells, class features, feats, rules, conditions and the campaign's homebrew, from the content packs this campaign uses. Returns ids and names; with detail true, the text of the best matches. Prefer these texts to general knowledge: the campaign may change the rules.",
    input: z.object({
      campaign_id: campaignId,
      query: z.string().min(1).max(100).describe('Words of the name, in English or Spanish.'),
      kind: z
        .string()
        .max(30)
        .optional()
        .describe('Optional kind: spell, feature, feat, rule, condition, action and so on.'),
      detail: z.boolean().default(false),
      language,
    }),
    run: read('search_entries', (args) => ({
      query: args.query,
      kind: args.kind ?? '',
      detail: args.detail === true,
    })),
  },
  {
    name: 'quests',
    title: 'Quest journal',
    toolset: 'core',
    write: false,
    description:
      "The campaign's quest journal as the member sees it: title, state, summary and objectives. A DM also gets drafts, hidden objectives and their own note (dm_note), which Players never see.",
    input: z.object({ campaign_id: campaignId, language }),
    run: read('quests'),
  },
  {
    name: 'shops',
    title: 'Shops',
    toolset: 'core',
    write: false,
    description:
      "The shops the member's character can visit: shop_id, name, whether it is open and whether purchases wait for the DM, and what it sells with listing_id, price for this character and stock. Use the ids with buy_from_shop.",
    input: z.object({
      campaign_id: campaignId,
      character_id: z
        .string()
        .uuid()
        .optional()
        .describe("The member's character; empty for their character in play."),
    }),
    run: async (context, args) => {
      const character =
        typeof args.character_id === 'string'
          ? args.character_id
          : await characterInPlay(context.db, String(args.campaign_id))
      if (!character) return { shops: [], note: 'The member has no character in play here.' }
      const front = await context.db.rpc('get_storefront', {
        target_campaign: args.campaign_id,
        target_character: character,
      })
      return storefront(front)
    },
  },
  {
    name: 'combat_state',
    title: 'Combat state',
    toolset: 'core',
    write: false,
    description:
      'The current fight as the member sees it at the table: round, turn order, and each combatant with its side and the health it shows. Hidden creatures never appear for a Player.',
    input: z.object({ campaign_id: campaignId, language }),
    run: read('combat'),
  },
]

/** Every tool the server knows, by name. Later deliveries add their toolsets here. */
export const catalog: ToolDefinition[] = [
  ...coreTools,
  ...playerTools,
  ...creationTools,
  ...liveTools,
  ...pictureTools,
]

/**
 * The tools to list for a connection: core always; a toolset when the connection holds it and the
 * member's role in at least one granted campaign that is switched on allows it.
 */
export function visibleTools(
  tools: ToolDefinition[],
  granted: string[],
  campaigns: GrantedCampaign[],
): ToolDefinition[] {
  const live = campaigns.filter((c) => c.enabled)
  const asDm = live.some((c) => c.role === 'dm')
  const asPlayer = live.some((c) => c.role === 'player')
  return tools.filter((tool) => {
    if (tool.toolset === 'core') return true
    if (!granted.includes(tool.toolset)) return false
    return tool.toolset === 'player' ? asPlayer : asDm
  })
}
