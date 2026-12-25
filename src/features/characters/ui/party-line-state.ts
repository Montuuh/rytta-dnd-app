import { hpTone, type HpTone, type PartyMember } from '../domain/party'
import type { SheetSummary } from '../domain/sheet'
import type { Condition } from '../domain/srd'

/** Conditions a closed line names before "+n". */
export const lineConditionCap = 3

export type PartyLineState = {
  /** The class painting that stands in for a portrait, also on a draft sheet; undefined while neither
   * read has told whether there is a class. */
  classKey: string | null | undefined
  /** Who they are; null until the sheet is finished. */
  role: { classKey: string | null; classLabel: string | null; level: number } | null
  /** An unfinished sheet takes the place of the life; `started` once it has a class. */
  draft: { started: boolean } | null
  life: {
    current: number
    max: number
    temp: number
    ratio: number
    tempRatio: number
    tone: HpTone
  } | null
  armorClass: number | null
  conditions: Condition[]
  /** Conditions behind "+n"; empty on an open line, which names them all. */
  moreConditions: Condition[]
  concentration: string | null
  /** Its level while a finished character has any, or null. */
  exhaustion: number | null
  /** The level the character can go up to, or null. */
  levelUp: number | null
  /** Whether the party sees the live state; null until the overview arrives. */
  sharesLive: boolean | null
}

/** The class of a character by whichever of the two reads knows it; null when it has none. */
export const knownClass = (
  summary: Pick<SheetSummary, 'class_key'> | undefined,
  live: Pick<PartyMember, 'class_key'> | undefined,
) => summary?.class_key ?? live?.class_key ?? (summary || live ? null : undefined)

/**
 * RYT-262 (B1): what the DM's line of a character draws. The sheet summary and the party overview
 * load apart and either can fail, so the sheet comes from whichever is there. Conditions and
 * concentration are the DM's to see whatever the character shares.
 */
export function partyLineState({
  summary,
  live,
  exhaustion,
  partyLevel,
  open,
}: {
  summary: SheetSummary | undefined
  live: PartyMember | undefined
  exhaustion: number
  partyLevel: number | null
  open: boolean
}): PartyLineState {
  const sheet = summary ?? live
  const status = summary?.status ?? live?.sheet_status ?? null
  const complete = status === 'complete' && sheet ? sheet : null
  const current = complete?.current_hp ?? null
  const max = complete?.max_hp ?? null
  const temp = complete?.temp_hp ?? 0
  const conditions = live?.conditions ?? []
  const shown = open ? conditions.length : lineConditionCap
  let life: PartyLineState['life'] = null
  if (current !== null && max !== null) {
    const { ratio, tone } = hpTone(current, max)
    const tempRatio = Math.min(100 - ratio, Math.round((temp / Math.max(1, max)) * 100))
    life = { current, max, temp, ratio, tempRatio, tone }
  }
  return {
    classKey: knownClass(summary, live),
    role:
      complete && complete.level !== null
        ? { classKey: complete.class_key, classLabel: complete.class_label, level: complete.level }
        : null,
    draft: status === 'draft' ? { started: Boolean(sheet?.class_label) } : null,
    life,
    armorClass: complete?.armor_class ?? null,
    conditions: conditions.slice(0, shown),
    moreConditions: conditions.slice(shown),
    concentration: live?.concentration?.trim() || null,
    exhaustion: complete && exhaustion > 0 ? exhaustion : null,
    levelUp: live?.below_party_level ? partyLevel : null,
    sharesLive: live?.shares_live ?? null,
  }
}
