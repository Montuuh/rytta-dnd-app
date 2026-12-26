import {
  packTitle,
  srdItems,
  type BestiaryLanguage,
  type CreatureListItem,
  type CreaturePack,
  type MonsterRow,
} from '@/features/bestiary'
import { campaignBestiary } from './campaign-bestiary'
import type { CombatantTemplate } from './combat'

/** A creature by name, with the three numbers a DM asks for. Never the DM's notes on it. */
export type CreatureName = Pick<
  CreatureListItem,
  'key' | 'name' | 'altName' | 'cr' | 'ac' | 'hp'
> & {
  /** The official creature it stands for, when it is the campaign's version of one. */
  srdId?: string
}

/** RYT-257: the campaign's bestiary as names, without stat blocks or pictures. */
export function creatureNames(
  templates: readonly CombatantTemplate[],
  packs: readonly { pack: CreaturePack; rows: MonsterRow[] }[],
  language: BestiaryLanguage,
): CreatureName[] {
  const listed = packs.map(({ pack, rows }) => {
    const title = packTitle(pack, language)
    return { pack, title, items: srdItems(rows, language, { id: pack.id, title }) }
  })
  const official = new Map(listed.flatMap(({ items }) => items.map((item) => [item.id, item])))
  const own = templates.map((template): CreatureListItem => ({
    key: `hb:${template.id}`,
    source: 'homebrew',
    id: template.id,
    name: template.name,
    // A campaign version keeps its official creature's name in the other language.
    altName: template.srd_override ? official.get(template.srd_id ?? '')?.altName : undefined,
    cr: template.challenge ?? null,
    type: null,
    size: [],
    ac: template.armor_class,
    hp: template.max_hp,
    initiative: template.initiative_bonus,
    legendary: template.legendary_max,
    srdId: template.srd_id ?? null,
    version: template.srd_override === true || undefined,
  }))
  return campaignBestiary(own, listed).map(
    ({ key, name, altName, cr, ac, hp, srdId, version }) => ({
      key,
      name,
      altName,
      ...(version && srdId ? { srdId } : {}),
      cr,
      ac,
      hp,
    }),
  )
}
