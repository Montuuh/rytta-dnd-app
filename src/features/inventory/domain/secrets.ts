import { z } from 'zod'
import { gpAmount } from '@/shared/lib/money'
import { translationsSchema, type Translations } from '@/shared/lib/translations'
import type { BasicItem } from './basic-items'
import { alikeWeapon } from './compose'
import type { ItemDefinition, ItemProperties, ItemStack, SlotKind } from './item'

/**
 * RYT-293: an item with a secret has layers: what it seems, what it is and its curse. What it seems is an item
 * like any other, and the only one that reaches its Player (ADR 091). The rest of this file is the DM's.
 */
export const curseKeeps = ['doff', 'attunement', 'part'] as const
export type CurseKeep = (typeof curseKeeps)[number]

/** What the DM writes of a secret. `private.item_face` checks the same. */
export const faceSchema = z.object({
  hidden: z.boolean(),
  name: z.string().max(100),
  description: z.string().max(2000),
  translations: translationsSchema.catch(null),
  looks: z.string().nullable().catch(null),
  value_gp: z.coerce.number().pipe(gpAmount).nullable().catch(null),
  sealed: z.boolean(),
  by_rest: z.boolean(),
  curse: z.enum(['acts', 'dm', 'told']),
})
export type Face = z.infer<typeof faceSchema>

const layerSchema = z.object({
  next: z.uuid(),
  layer: z.enum(['identity', 'curse']),
  by_rest: z.boolean(),
  acts: z.boolean(),
})
export type Layer = z.infer<typeof layerSchema>
/** What only the DM reads of the storeroom; null for anyone else. */
export const storeroomNotesSchema = z
  .object({
    values: z.record(z.string(), z.coerce.number().pipe(gpAmount)).default({}),
    layers: z.record(z.string(), layerSchema).default({}),
    faces: z.record(z.string(), faceSchema).catch({}),
    sold: z
      .array(z.object({ definition_id: z.uuid(), character_id: z.uuid(), at: z.string() }))
      .catch([]),
  })
  .nullable()
export type StoreroomNotes = NonNullable<z.infer<typeof storeroomNotesSchema>>

export const revealSchema = z.object({
  id: z.uuid(),
  item_id: z.uuid(),
  character_id: z.uuid(),
  layer: z.enum(['identity', 'curse']),
  was: z.object({
    id: z.uuid(),
    name: z.string(),
    translations: translationsSchema.catch(null).optional(),
  }),
  now_id: z.uuid(),
})
export type Reveal = z.infer<typeof revealSchema>

export const isSealed = (item: { properties?: Pick<ItemProperties, 'unidentified'> }) =>
  item.properties?.unidentified === true
/** The plain picture of what is worn there, for an item that has none of its own. */
const plainPictures: Partial<Record<SlotKind, string>> = {
  ring: 'plainRing',
  neck: 'plainAmulet',
  cloak: 'plainCloak',
  head: 'plainHood',
  hands: 'plainGloves',
  wrists: 'plainBracers',
  belt: 'plainBelt',
  feet: 'plainBoots',
}
/** Whose picture an item has: its own, that of the basic item it looks like, or a plain one of its kind. */
export const pictureKey = (item: {
  basic_key?: string | null
  category?: string
  slot_kind?: SlotKind
  properties?: Pick<ItemProperties, 'looks' | 'unidentified'>
}) =>
  item.basic_key ??
  item.properties?.looks ??
  (item.category === 'gear' && item.slot_kind ? plainPictures[item.slot_kind] : undefined) ??
  (item.category === 'gear' && isSealed(item) ? 'plainBundle' : null)
/** The word for how rare an item is, or that nobody knows. */
export const rarityWord = (
  item: Pick<ItemDefinition, 'rarity'> & Partial<Pick<ItemDefinition, 'properties'>>,
) =>
  isSealed(item) ? ('secret.unidentified' as const) : (`inventory.rarity.${item.rarity}` as const)
/** What a sip tells, as the server knows it: it asks nothing that is hidden. */
export const isPotion = (item: Pick<ItemDefinition, 'category' | 'icon'>) =>
  item.category === 'consumable' && item.icon === 'flask-conical'

/** The paragraph that begins a curse and what follows, as `private.without_curse` cuts it. */
const curseStart = /(?:^|\n)[ \t#>*_-]*(?:Cursed?|Maldición|Maldit[oa])[ \t*_]*[.:][\s\S]*$/
export const withoutCurse = (text: string) => text.replace(curseStart, '').replace(/^\n+|\n+$/g, '')
export const curseText = (text: string) =>
  curseStart
    .exec(text)?.[0]
    .trim()
    .replace(/^[ \t#>*_-]*(?:Cursed?|Maldición|Maldit[oa])[ \t*_]*[.:][ \t*_]*/, '') ?? ''
/** What a curse holds. Who cannot part with what they wear cannot take it off, as `private.curse_of` has it. */
export const keepsOf = ({
  properties: { curse, attunement },
}: Pick<ItemDefinition, 'properties'>) =>
  curseKeeps.filter(
    (keep) =>
      curse?.keeps.includes(keep) ||
      (keep === 'doff' && !attunement && curse?.keeps.includes('part')),
  )
/** A description with its curse in a paragraph of its own, in the words that the cut looks for. */
export const withCurse = (text: string, curse: string, language: 'en' | 'es') =>
  curse.trim()
    ? [withoutCurse(text), `${language === 'es' ? 'Maldición' : 'Curse'}. ${curse.trim()}`]
        .filter(Boolean)
        .join('\n\n')
    : withoutCurse(text)

/** An item and, for the DM, what comes after it: the last is what it is in truth. */
export function layersOf(
  definition: ItemDefinition,
  definitions: ReadonlyMap<string, ItemDefinition>,
): ItemDefinition[] {
  const all = [definition]
  while (all.length < 5) {
    const next = all.at(-1)!.hidden && definitions.get(all.at(-1)!.hidden!.next)
    if (!next) break
    all.push(next)
  }
  return all
}
export const truthOf = (
  definition: ItemDefinition,
  definitions: ReadonlyMap<string, ItemDefinition>,
) => layersOf(definition, definitions).at(-1)!
/** The things of a character as they are in truth, for the numbers that only the DM sees. */
export const inTruth = (stacks: ItemStack[], definitions: ReadonlyMap<string, ItemDefinition>) =>
  stacks.map((stack) => {
    const definition = definitions.get(stack.definition_id)
    return definition?.hidden
      ? { ...stack, definition_id: truthOf(definition, definitions).id }
      : stack
  })
/** What the storeroom keeps: not what only makes things seem. */
export const kept = <T extends Pick<ItemDefinition, 'hidden'>>(items: readonly T[]) =>
  items.filter((item) => !item.hidden)

/** An item that has something to hide: magic, or a curse. */
export const mayHide = (item: Pick<ItemDefinition, 'rarity' | 'properties' | 'face'>) =>
  Boolean(
    item.face?.hidden ||
    item.rarity !== 'common' ||
    item.properties.attunement ||
    item.properties.effects ||
    item.properties.curse ||
    item.properties.attackBonus,
  )

const kindNames = {
  ring: { en: 'Ring', es: 'Anillo' },
  neck: { en: 'Amulet', es: 'Amuleto' },
  cloak: { en: 'Cloak', es: 'Capa' },
  head: { en: 'Headpiece', es: 'Tocado' },
  hands: { en: 'Gloves', es: 'Guantes' },
  wrists: { en: 'Bracers', es: 'Brazales' },
  belt: { en: 'Belt', es: 'Cinturón' },
  feet: { en: 'Boots', es: 'Botas' },
  body: { en: 'Armor', es: 'Armadura' },
  shield: { en: 'Shield', es: 'Escudo' },
} as const
const categoryNames = {
  weapon: { en: 'Weapon', es: 'Arma' },
  armor: { en: 'Armor', es: 'Armadura' },
  shield: { en: 'Shield', es: 'Escudo' },
  consumable: { en: 'Potion', es: 'Poción' },
} as const

/** The basic item that an item is made like: the one it is called like, or the one with its dice or armour. */
export function kinOf(item: ItemDefinition, basics: readonly BasicItem[]): BasicItem | null {
  const same = basics.filter(
    (one) => one.category === item.category && one.slot_kind === item.slot_kind && !one.rarity,
  )
  if (item.category === 'weapon') {
    const called = alikeWeapon(item, basics)
    if (called && called.slot_kind === item.slot_kind) return called
    const p = item.properties
    return (
      same.find(
        (one) =>
          one.properties.dice === p.dice &&
          one.properties.damageType === p.damageType &&
          one.properties.versatileDice === p.versatileDice &&
          Boolean(one.properties.ranged) === Boolean(p.ranged),
      ) ?? null
    )
  }
  if (item.category === 'armor')
    return (
      same.find(
        (one) =>
          one.properties.base === item.properties.base &&
          (one.properties.armorType ?? null) === (item.properties.armorType ?? null),
      ) ?? null
    )
  if (item.category === 'shield') return same[0] ?? null
  return null
}

/** What Rytta proposes that an item seems: what the storeroom remembers, or its kind by its own name. */
export function proposedFace(
  item: ItemDefinition,
  basics: readonly BasicItem[],
  language: 'en' | 'es',
): Face {
  if (item.face) return item.face
  const kin = kinOf(item, basics)
  const names = kin?.name ??
    kindNames[item.slot_kind as keyof typeof kindNames] ??
    (isPotion(item) ? categoryNames.consumable : undefined) ??
    (item.category === 'weapon' ? categoryNames.weapon : undefined) ?? {
      en: 'Strange object',
      es: 'Objeto extraño',
    }
  return {
    hidden: false,
    name: names[language],
    description: '',
    translations: named(names),
    looks: kin?.key ?? null,
    value_gp: null,
    sealed: true,
    by_rest: true,
    curse: 'acts',
  }
}
const named = (names: { en: string; es: string }): Translations => ({
  en: { name: names.en, description: '' },
  es: { name: names.es, description: '' },
})
/** A name written by hand is the same in both languages; the one proposed keeps its two. */
export const renamed = (face: Face, name: string): Face => ({
  ...face,
  name,
  translations:
    face.translations && Object.values(face.translations).some((one) => one?.name === name)
      ? face.translations
      : null,
})
