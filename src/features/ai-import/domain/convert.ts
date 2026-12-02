import type { StatBlock } from '@/features/bestiary'
import type { TemplateInput } from '@/features/combat'
import type { EntryBody } from '@/features/glossary'
import type { HomebrewDraft } from '@/features/glossary'
import { homebrewLimits } from '@/features/glossary'
import { itemPropertiesSchema, type DefinitionDraft, type ItemCategory } from '@/features/inventory'
import type { CampaignKind, ImportEntry, ImportLanguage } from './entries'

/**
 * RYT-191 (ADR 062, P5 A): where each kind lives in a campaign and how an imported entry becomes
 * the record that place already saves. The servers re-check every field.
 */
export type Destination = 'bestiary' | 'glossary' | 'storeroom'
export const destinationOf = (kind: CampaignKind): Destination =>
  kind === 'creature' ? 'bestiary' : kind === 'item' ? 'storeroom' : 'glossary'

const labels = {
  es: {
    source: 'Fuente',
    level: 'Nivel',
    cantrip: 'Truco',
    time: 'Tiempo de lanzamiento',
    range: 'Alcance',
    components: 'Componentes',
    duration: 'Duración',
    material: 'Material',
  },
  en: {
    source: 'Source',
    level: 'Level',
    cantrip: 'Cantrip',
    time: 'Casting time',
    range: 'Range',
    components: 'Components',
    duration: 'Duration',
    material: 'Material',
  },
} as const

const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`

/** A glossary body as homebrew text: paragraphs, lists as dashes and tables as rows. */
export function bodyText(body: EntryBody): string {
  return body.blocks
    .map((block) => {
      if (block.t === 'p') return block.lead ? `**${block.lead}** ${block.x}` : block.x
      if (block.t === 'ul') return block.items.map((item) => `- ${item}`).join('\n')
      return [block.caption, block.head?.join(' | '), ...block.rows.map((row) => row.join(' | '))]
        .filter(Boolean)
        .join('\n')
    })
    .join('\n\n')
}

const nameIn = (entry: ImportEntry, language: ImportLanguage) =>
  (language === 'es' ? entry.name_es : entry.name_en).trim() ||
  (language === 'es' ? entry.name_en : entry.name_es).trim()

const otherName = (entry: ImportEntry, language: ImportLanguage) =>
  (language === 'es' ? entry.name_en : entry.name_es).trim()

const categoryOf = {
  spell: 'spell',
  rule: 'rule',
  condition: 'condition',
  action: 'action',
  feature: 'other',
  feat: 'other',
} as const satisfies Partial<Record<CampaignKind, HomebrewDraft['category']>>

/** A spell, feature, feat or rule as a campaign glossary entry. */
export function toHomebrew(
  entry: ImportEntry,
  language: ImportLanguage,
  source: string,
): HomebrewDraft {
  const body = entry.data[language] as EntryBody
  const words = labels[language]
  const facts: HomebrewDraft['facts'] = []
  const index = entry.data.index as { lv?: number }
  if (entry.kind === 'spell') {
    if (index.lv !== undefined)
      facts.push({ label: words.level, value: index.lv === 0 ? words.cantrip : String(index.lv) })
    const stats = body.spell
    if (stats) {
      facts.push({ label: words.time, value: stats.time })
      facts.push({ label: words.range, value: stats.range })
      facts.push({ label: words.components, value: stats.components.split('').join(', ') })
      facts.push({ label: words.duration, value: stats.duration })
      if (stats.material) facts.push({ label: words.material, value: stats.material })
    }
  }
  const room = homebrewLimits.facts - 1
  const kept = facts.slice(0, room).map((fact) => ({
    label: clip(fact.label, homebrewLimits.factLabel),
    value: clip(fact.value, homebrewLimits.factValue),
  }))
  if (source) kept.push({ label: words.source, value: clip(source, homebrewLimits.factValue) })
  const alias = otherName(entry, language)
  return {
    category: categoryOf[entry.kind as keyof typeof categoryOf] ?? 'other',
    name: clip(nameIn(entry, language), homebrewLimits.name),
    aliases: alias && alias !== nameIn(entry, language) ? [clip(alias, homebrewLimits.alias)] : [],
    summary: clip(body.summary, homebrewLimits.summary),
    body: clip(bodyText(body), homebrewLimits.body),
    facts: kept,
    srd_ref: null,
  }
}

const legendaryCount = (block: StatBlock) => {
  const intro = block.sections.find((section) => section.kind === 'legendaryActions')?.intro ?? ''
  const match = /(\d+)/.exec(intro)
  return match ? Math.min(Number(match[1]), 9) : 0
}

/** A creature as a bestiary template of this campaign. */
export function toTemplate(
  entry: ImportEntry,
  language: ImportLanguage,
  source: string,
): TemplateInput {
  const block = entry.data[language] as StatBlock
  const index = entry.data.index as {
    cr: string
    ac: number
    hp: number
    init: number
    type: string
  }
  return {
    name: block.name || nameIn(entry, language),
    side: 'enemy',
    max_hp: index.hp,
    armor_class: index.ac,
    initiative_bonus: index.init,
    legendary_max: legendaryCount(block),
    notes: source ? `${labels[language].source}: ${source}` : '',
    stat_block: block as unknown as Record<string, unknown>,
    hp_formula: block.hpFormula ?? null,
    challenge: index.cr,
    creature_type: index.type,
  }
}

/** An item as a storeroom definition, with both languages when the entry has them. */
export function toDefinition(
  entry: ImportEntry,
  language: ImportLanguage,
  source: string,
): DefinitionDraft {
  const index = entry.data.index as {
    category: ItemCategory
    icon?: string
    slot_kind?: DefinitionDraft['slot_kind']
    rarity?: DefinitionDraft['rarity']
    weightLb?: number
    costCp?: number
    properties?: unknown
  }
  const text = (lang: ImportLanguage) =>
    (entry.data[lang] as { description: string } | undefined)?.description ?? ''
  const withSource = (description: string, lang: ImportLanguage) =>
    source ? `${description}\n\n${labels[lang].source}: ${source}` : description
  const properties = itemPropertiesSchema.safeParse(index.properties ?? {})
  // Both names keep a second language even when only one description was written: the editor
  // then shows the other name, and the missing description falls back to the written one.
  const both = entry.name_en.trim() && entry.name_es.trim()
  const described = (lang: ImportLanguage) => (text(lang) ? withSource(text(lang), lang) : '')
  return {
    name: nameIn(entry, language),
    category: index.category,
    icon: index.icon ?? 'gift',
    rarity: index.rarity ?? 'common',
    weight_lb: index.weightLb ?? 0,
    value_gp: index.costCp ? index.costCp / 100 : null,
    description: withSource(text(language) || text(language === 'es' ? 'en' : 'es'), language),
    ...(both
      ? {
          translations: {
            en: { name: entry.name_en.trim(), description: described('en') },
            es: { name: entry.name_es.trim(), description: described('es') },
          },
        }
      : {}),
    slot_kind: index.slot_kind ?? 'none',
    properties: properties.success ? properties.data : {},
    origin: 'dm',
  }
}
