import { z } from 'zod'

/**
 * RYT-247: a class's or background's starting equipment, its cantrips by level and the spells
 * the SRD recommends, as index fields of the pack entry (ADR 051). Every field is optional, so a
 * pack class without them still parses: it brings no kit and no suggestions.
 *
 * A kit has options A, B and C, each with gold and item lines. A line names a storeroom item by
 * its reference (`chainMail`, or `<ref>--<key>` for a pack item) or offers a choice of them with a
 * default. `equip` puts the armour, the shield and the main weapon of an option on at once.
 */
export const kitOptionIds = ['A', 'B', 'C'] as const
export type KitOptionId = (typeof kitOptionIds)[number]
export const kitEquipSlots = ['body', 'main_hand', 'off_hand'] as const
export type KitEquipSlot = (typeof kitEquipSlots)[number]

/** The most gold, lines and quantity one option may carry (the server checks the same caps). */
export const kitLimits = { gold: 1000, lines: 40, qty: 100, choices: 40 } as const

const itemRef = z
  .string()
  .max(100)
  .regex(/^(?:[0-9a-f]{8}--)?[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*$/)
const lineId = z
  .string()
  .max(40)
  .regex(/^[a-zA-Z][a-zA-Z0-9-]*$/)
const qty = z.number().int().min(1).max(kitLimits.qty)
const spellRef = z
  .string()
  .regex(/^[a-z]+\.[a-z0-9-]+$/)
  .max(80)

const itemLine = z.strictObject({
  id: lineId,
  ref: itemRef,
  qty,
  equip: z.enum(kitEquipSlots).optional(),
})
const choiceLine = z
  .strictObject({
    id: lineId,
    choose: z.array(itemRef).min(2).max(kitLimits.choices),
    default: itemRef,
    qty,
  })
  .refine((line) => line.choose.includes(line.default), { path: ['default'] })
  .refine((line) => new Set(line.choose).size === line.choose.length, { path: ['choose'] })
const kitLine = z.union([itemLine, choiceLine])

const kitOption = z
  .strictObject({
    id: z.enum(kitOptionIds),
    gold: z.number().min(0).max(kitLimits.gold),
    items: z.array(kitLine).max(kitLimits.lines),
  })
  .refine((option) => new Set(option.items.map((line) => line.id)).size === option.items.length, {
    path: ['items'],
  })

export const kitStartSchema = z
  .strictObject({ options: z.array(kitOption).min(1).max(kitOptionIds.length) })
  .refine(
    (start) => new Set(start.options.map((option) => option.id)).size === start.options.length,
    {
      path: ['options'],
    },
  )

/** Cantrips known at each level (index 0 = level 1). */
export const cantripCountsSchema = z.array(z.number().int().min(0).max(20)).length(20)

/** Glossary spell ids (`spell.light`) the class recommends; `spellbook` is the Wizard's book. */
export const suggestedSpellsSchema = z.strictObject({
  cantrips: z.array(spellRef).max(10).default([]),
  spells: z.array(spellRef).max(10).default([]),
  spellbook: z.array(spellRef).max(10).optional(),
})

/** The kit fields of a class index. */
export const classKitFields = {
  start: kitStartSchema.optional(),
  cantripCounts: cantripCountsSchema.nullable().optional(),
  suggested: suggestedSpellsSchema.optional(),
}
/** The kit field of a background index. */
export const backgroundKitFields = { start: kitStartSchema.optional() }

export type KitStart = z.output<typeof kitStartSchema>
export type KitOption = KitStart['options'][number]
export type KitLine = KitOption['items'][number]
export type SuggestedSpells = z.output<typeof suggestedSpellsSchema>

/** What the Player picks: an option and, for choice lines, the item of each (else its default). */
export type KitChoice = { option: KitOptionId; picks?: Readonly<Record<string, string>> }
export type KitItem = { line: string; ref: string; qty: number; equip?: KitEquipSlot }
export type ResolvedKit = { option: KitOptionId; gold: number; items: KitItem[] }

const isChoice = (line: KitLine): line is Extract<KitLine, { choose: string[] }> => 'choose' in line

/** The options a kit offers; none without a kit. */
export const kitOptions = (start: KitStart | null | undefined): readonly KitOption[] =>
  start?.options ?? []

/** The items and gold of the chosen option, or null for an unknown option or a pick outside its
 * line's list. A pick for a line the option lacks is refused too. */
export function resolveKit(
  start: KitStart | null | undefined,
  choice: KitChoice,
): ResolvedKit | null {
  const option = kitOptions(start).find((item) => item.id === choice.option)
  if (!option) return null
  const picks = choice.picks ?? {}
  for (const id of Object.keys(picks)) {
    const line = option.items.find((item) => item.id === id)
    if (!line || !isChoice(line)) return null
  }
  const items: KitItem[] = []
  for (const line of option.items) {
    if (isChoice(line)) {
      const pick = Object.hasOwn(picks, line.id) ? picks[line.id] : line.default
      if (pick === undefined || !line.choose.includes(pick)) return null
      items.push({ line: line.id, ref: pick, qty: line.qty })
    } else {
      items.push({
        line: line.id,
        ref: line.ref,
        qty: line.qty,
        ...(line.equip ? { equip: line.equip } : {}),
      })
    }
  }
  return { option: option.id, gold: option.gold, items }
}

/** The gold of a kit option; 0 without a kit or that option. */
export const kitGold = (start: KitStart | null | undefined, option: KitOptionId) =>
  kitOptions(start).find((item) => item.id === option)?.gold ?? 0

/** Spells in a Wizard's book at level 1, and the ones copied in with every later level (the same
 * number as `spellbookPerLevel` in level-up, which this module cannot import without a cycle). */
export const spellbookAtFirstLevel = 6
const spellbookGain = 2

type SpellClass = {
  key: string
  prepared: readonly number[] | null
  cantrips: boolean
  cantripCounts?: readonly number[] | null
}
/** How many cantrips and prepared spells a class has at a level, and the size of a Wizard's
 * book. `cantrips` is null for a class that learns cantrips without a table of how many. */
export function spellTargets(def: SpellClass, level: number) {
  const at = Math.min(20, Math.max(1, Math.trunc(level))) - 1
  const cantrips = def.cantripCounts ? (def.cantripCounts[at] ?? 0) : def.cantrips ? null : 0
  return {
    cantrips,
    prepared: def.prepared?.[at] ?? 0,
    spellbook: def.key === 'wizard' ? spellbookAtFirstLevel + spellbookGain * at : 0,
  }
}

/** The class's recommended spells: none without suggestions. */
export const suggestedSpells = (def: { suggested?: SuggestedSpells }): SuggestedSpells => ({
  cantrips: def.suggested?.cantrips ?? [],
  spells: def.suggested?.spells ?? [],
  ...(def.suggested?.spellbook ? { spellbook: def.suggested.spellbook } : {}),
})
