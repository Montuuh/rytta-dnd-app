import { z } from 'zod'
import {
  buildSchema,
  skillBonus,
  spellcasting,
  wornBuild,
  type PartyMember,
  type Worn,
} from '@/features/characters'

/** What says who notices without asking for a roll. */
export const passiveKeys = ['perception', 'insight', 'investigation'] as const
export type PassiveKey = (typeof passiveKeys)[number]

const { baseAbilities, bonuses, skills, casterKind, spellAbility } = buildSchema.shape
const rowSchema = z.object({ character_id: z.uuid(), portrait_path: z.string().nullable() })
const numbersSchema = z.object({
  status: z.literal('complete'),
  level: z.number().int().min(1).max(20),
  base: baseAbilities,
  bonuses,
  skills,
  caster: casterKind,
  ability: spellAbility,
})

export type Numbers = {
  passive: Record<PassiveKey, number>
  /** Null for whoever casts nothing. */
  spellDc: number | null
}
/** A sheet that is not finished, or that cannot be read, has no numbers. */
type SheetGist = { portrait: string | null; numbers: Numbers | null }
export type PartySheets = ReadonlyMap<string, SheetGist>

function numbersOf(row: unknown, worn?: Worn): Numbers | null {
  const read = numbersSchema.safeParse(row)
  if (!read.success) return null
  const { level, base, bonuses, skills, caster, ability } = read.data
  const own = { baseAbilities: base, bonuses, skills, casterKind: caster, spellAbility: ability }
  const build = worn ? wornBuild(own, worn) : own
  const passive = (skill: PassiveKey) => 10 + skillBonus(build, level, skill)
  return {
    passive: {
      perception: passive('perception'),
      insight: passive('insight'),
      investigation: passive('investigation'),
    },
    spellDc: spellcasting(build, level)?.saveDc ?? null,
  }
}

/** `worn`: what each character has on, which counts as it does on their sheet (RYT-290). */
export const readSheets = (rows: unknown, worn?: ReadonlyMap<string, Worn>): PartySheets =>
  new Map(
    z
      .array(z.unknown())
      .parse(rows)
      .flatMap((row) => {
        const read = rowSchema.safeParse(row)
        if (!read.success) return []
        const { character_id, portrait_path } = read.data
        return [
          [
            character_id,
            { portrait: portrait_path, numbers: numbersOf(row, worn?.get(character_id)) },
          ] as const,
        ]
      }),
  )

export type Companion = {
  id: string
  name: string
  armorClass: number | null
  /** Whose emblem they wear without a portrait. */
  classKey: string | null
} & SheetGist

/**
 * Whoever is at the table, in the party's order. The party already leaves out who has not come:
 * an absent character is never an active one.
 */
export const companions = (members: readonly PartyMember[], sheets: PartySheets): Companion[] =>
  members
    .filter((member) => member.is_assigned)
    .map(({ id, name, armor_class, class_key }) => ({
      id,
      name,
      armorClass: armor_class,
      classKey: class_key,
      ...(sheets.get(id) ?? { portrait: null, numbers: null }),
    }))
