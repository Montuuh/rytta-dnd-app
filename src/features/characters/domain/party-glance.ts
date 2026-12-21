import type { TFunction } from 'i18next'
import { hpTone, type HpTone, type PartyMember } from './party'
import type { Condition } from './srd'

/** RYT-255 (M5): condition icons a face shows before "+n". */
export const glanceConditionCap = 2

export type GlanceFace = {
  id: string
  name: string
  classKey: string | null
  /** Null for a draft sheet or a sheet whose hit points are not known. */
  life: { current: number; max: number; ratio: number; tempRatio: number; tone: HpTone } | null
  draft: boolean
  /** The first conditions, drawn as icons. */
  conditions: Condition[]
  /** Conditions left out of the icons ("+n"); every one is still in `label`. */
  moreConditions: number
  concentration: string | null
  /** Whose turn it is in the running fight (`aria-current`). */
  turn: boolean
  /** The link's accessible name: "Sael, 9 de 27 puntos de golpe, envenenado". */
  label: string
}

function lifeOf(current: number, max: number, temp: number) {
  const { ratio, tone } = hpTone(current, max)
  const tempRatio = Math.min(100 - ratio, Math.round((temp / Math.max(1, max)) * 100))
  return { current, max, ratio, tempRatio, tone }
}

/**
 * The party as the DM's landing shows it: every character with an owner, in the order the party
 * overview answers. The DM reads every live field, so sharing does not hide anything here.
 */
export function glanceFaces(
  members: readonly PartyMember[],
  options: { activeCharacterId?: string | null; t: TFunction },
): GlanceFace[] {
  const { t } = options
  return members
    .filter((member) => member.is_assigned)
    .map((member) => {
      const draft = member.sheet_status === 'draft'
      const temp = member.temp_hp ?? 0
      const { current_hp: current, max_hp: max } = member
      const life =
        member.sheet_status === 'complete' && current !== null && max !== null
          ? lifeOf(current, max, temp)
          : null
      const conditions = member.conditions ?? []
      const concentration = member.concentration?.trim() ? member.concentration.trim() : null
      const turn = options.activeCharacterId === member.id
      const label = [
        member.name,
        turn ? t('centre.party.turn') : null,
        draft ? t('centre.party.draft') : null,
        life ? t('sheet.hpValue', { current: life.current, max: life.max }) : null,
        life && temp > 0 ? t('party.liveTemp', { value: temp }) : null,
        ...conditions.map((condition) => t(`srd.condition.${condition}`).toLocaleLowerCase()),
        concentration ? t('centre.party.concentrating', { spell: concentration }) : null,
      ]
        .filter(Boolean)
        .join(', ')
      return {
        id: member.id,
        name: member.name,
        classKey: member.class_key,
        life,
        draft,
        conditions: conditions.slice(0, glanceConditionCap),
        moreConditions: Math.max(0, conditions.length - glanceConditionCap),
        concentration,
        turn,
        label,
      }
    })
}
