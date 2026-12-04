import { z } from 'zod'
import {
  challengeRatings,
  crValue,
  estimateCr,
  type Baseline,
  type StatBlock,
} from '@/features/bestiary'
import type { TableProposal } from '@/shared/ui/ai-tools-context'

/**
 * RYT-192 to RYT-195 (ADR 062): what the Forge asks for and how Rytta checks what comes back. The
 * model chooses and writes; CR, XP and difficulty are computed here and in the places that use the
 * drafts (decision 2).
 */
export type ForgeLanguage = 'es' | 'en'
export type ContentKind = 'creature' | 'spell' | 'feature' | 'feat' | 'item'
export type TableKind = TableProposal['kind']

export const roles = [
  'brute',
  'skirmisher',
  'artillery',
  'spellcaster',
  'leader',
  'minion',
] as const
export const schools = [
  'abjuration',
  'conjuration',
  'divination',
  'enchantment',
  'evocation',
  'illusion',
  'necromancy',
  'transmutation',
] as const

/** The CR a creature for this party should start from: the average level, within the CR list. */
export function crForParty(levels: readonly (number | null)[]): string {
  const known = levels.filter((level): level is number => typeof level === 'number' && level > 0)
  if (!known.length) return '1'
  const average = Math.round(known.reduce((sum, level) => sum + level, 0) / known.length)
  const value = String(Math.min(30, Math.max(1, average)))
  return (challengeRatings as readonly string[]).includes(value) ? value : '1'
}

const firstInt = (text: string) => {
  const match = /-?\d+/.exec(text)
  return match ? Number(match[0]) : null
}

/** The numbers Rytta's CR estimate reads from a stat block: hit points, AC, attack bonus and DC. */
export function blockNumbers(block: StatBlock) {
  const actions = block.sections
    .filter((section) => section.kind === 'actions')
    .flatMap((section) => section.entries)
    .map((entry) => entry.text.join(' '))
    .join(' ')
    .replace(/[−–]/g, '-')
  const attack = actions.match(/(?:attack roll|tirada de ataque)[^+\-\d]{0,40}([+-]\d+)/i)
  const dc = actions.match(/\b(?:DC|CD)\s*(\d+)/)
  return {
    hp: firstInt(block.hp) ?? 1,
    ac: firstInt(block.ac) ?? 10,
    attack: attack ? Number(attack[1]) : null,
    dc: dc ? Number(dc[1]) : null,
  }
}

export type CrCheck = {
  requested: string
  /** The band Rytta computes, or null without baselines. */
  low: string | null
  high: string | null
  /** More than one CR away from the request (the ticket's threshold). */
  off: boolean
}

/** Compares the CR Rytta computes for a drafted creature with the one the DM asked for (P4 A). */
export function checkCr(
  block: StatBlock,
  requested: string,
  baselines: readonly Baseline[],
): CrCheck {
  const estimate = estimateCr(blockNumbers(block), [...baselines])
  if (!estimate) return { requested, low: null, high: null, off: false }
  const want = crValue(requested)
  const low = crValue(estimate.low)
  const high = crValue(estimate.high)
  const distance = want < low ? low - want : want > high ? want - high : 0
  return { requested, low: estimate.low, high: estimate.high, off: distance > 1 }
}

/** What Rytta sends back once when the CR misses (P4 A): its numbers and the medians to aim at. */
export function crCorrection(
  check: CrCheck,
  block: StatBlock,
  baselines: readonly Baseline[],
): string {
  const numbers = blockNumbers(block)
  const target = baselines.find((baseline) => baseline.cr === check.requested)
  const found = [
    `hit points ${numbers.hp}`,
    `armor class ${numbers.ac}`,
    numbers.attack !== null ? `attack bonus +${numbers.attack}` : '',
    numbers.dc !== null ? `save DC ${numbers.dc}` : '',
  ]
    .filter(Boolean)
    .join(', ')
  const aim = target
    ? ` The SRD medians for CR ${check.requested} are about ${target.hp} hit points, armor class ${target.ac}, attack bonus +${target.attack} and save DC ${target.dc}.`
    : ''
  return `Rytta computes CR ${check.low === check.high ? check.low : `${check.low}–${check.high}`} from ${found}, but the DM asked for CR ${check.requested}. Adjust hit points, armor class, attack bonus, save DC and damage so the creature fits CR ${check.requested}, and set its CR line to it.${aim} Keep its name, concept and abilities.`
}

const line = z.object({ ref: z.string().max(120), count: z.number().int().min(1).max(30) })
const encounterSchema = z.object({
  groups: z
    .array(
      z.object({
        title: z.string().max(200),
        note: z.string().max(600),
        creatures: z.array(line).min(1).max(8),
      }),
    )
    .max(5),
})
const shopSchema = z.object({
  items: z.array(z.object({ item_id: z.string(), note: z.string() })).max(40),
})
const lootSchema = z.object({
  items: z
    .array(z.object({ item_id: z.string(), quantity: z.number().int().min(1).max(999) }))
    .max(30),
  note: z.string().max(1_000),
})
const hookSchema = z.object({
  title: z.string().max(200),
  summary: z.string().max(1_000),
  body: z.string().max(4_000),
})
const npcSchema = z.object({
  name: z.string().max(120),
  look: z.string().max(1_000),
  wants: z.string().max(1_000),
  knows: z.string().max(1_000),
})

/** A table reply as proposals the place can use; anything malformed becomes no proposal. */
export function tableProposals(kind: TableKind, result: unknown): TableProposal[] {
  switch (kind) {
    case 'encounter': {
      const parsed = encounterSchema.safeParse(result)
      return parsed.success
        ? parsed.data.groups.map((group) => ({ kind: 'encounter' as const, ...group }))
        : []
    }
    case 'shop': {
      const parsed = shopSchema.safeParse(result)
      return parsed.success && parsed.data.items.length
        ? [{ kind: 'shop', itemIds: parsed.data.items.map((item) => item.item_id) }]
        : []
    }
    case 'loot': {
      const parsed = lootSchema.safeParse(result)
      return parsed.success && parsed.data.items.length
        ? [
            {
              kind: 'loot',
              note: parsed.data.note,
              items: parsed.data.items.map((item) => ({
                itemId: item.item_id,
                quantity: item.quantity,
              })),
            },
          ]
        : []
    }
    case 'hook': {
      const parsed = hookSchema.safeParse(result)
      return parsed.success && parsed.data.title.trim() ? [{ kind: 'hook', ...parsed.data }] : []
    }
    case 'npc': {
      const parsed = npcSchema.safeParse(result)
      return parsed.success && parsed.data.name.trim() ? [{ kind: 'npc', ...parsed.data }] : []
    }
  }
}

/** RYT-195: an adventure as the server returns it, checked before the DM reviews it. */
export const adventureSchema = z.object({
  title: z.string().max(200),
  premise: z.string().max(4_000),
  sessions: z
    .array(
      z.object({
        title: z.string().max(200),
        summary: z.string().max(4_000),
        quests: z.array(hookSchema).max(6),
        npcs: z.array(npcSchema).max(8),
        encounters: z
          .array(
            z.object({
              title: z.string().max(200),
              difficulty: z.string().max(40),
              creatures: z.array(line).max(8),
            }),
          )
          .max(4),
        loot: z
          .array(
            z.object({
              item_id: z.string(),
              name: z.string().max(120),
              quantity: z.number().int().min(1).max(999),
            }),
          )
          .max(12),
      }),
    )
    .min(1)
    .max(12),
})
export type Adventure = z.infer<typeof adventureSchema>

/** A bestiary catalog key for a creature reference the Forge gave (`srd:` packs, `hb:` own). */
export const catalogKeyOf = (ref: string) =>
  ref.startsWith('template:') ? `hb:${ref.slice('template:'.length)}` : `srd:${ref}`

/** The storeroom fields a Player's change starts from (an inventory `DefinitionDraft`). */
export type BaseItem = {
  name: string
  category: string
  icon: string
  rarity: string
  slot_kind: string
  weight_lb: number
  description: string
  properties: unknown
  translations?: Partial<Record<'en' | 'es', { name?: string; description?: string }>> | null
}

const entryKey = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 80)
    .replace(/^-+|-+$/g, '') || 'item'

/**
 * RYT-224: the item a Player wants to change, as the entry the Forge revises. Both names travel
 * when the item has them; the body is written in the reader's language.
 */
export function itemEntry(item: BaseItem, language: 'es' | 'en') {
  const other = language === 'es' ? 'en' : 'es'
  const name = (lang: 'es' | 'en') =>
    item.translations?.[lang]?.name?.trim() || (lang === language ? item.name.trim() : '')
  const own = item.translations?.[language]?.description?.trim() || item.description.trim()
  const second = item.translations?.[other]?.description?.trim()
  return {
    kind: 'item' as const,
    key: entryKey(name('en') || item.name),
    name_en: name('en'),
    name_es: name('es'),
    data: {
      index: {
        category: item.category,
        icon: item.icon,
        slot_kind: item.slot_kind,
        rarity: item.rarity,
        weightLb: item.weight_lb,
        properties: item.properties ?? {},
      },
      [language]: { description: own || item.name },
      ...(second ? { [other]: { description: second } } : {}),
    },
  }
}
