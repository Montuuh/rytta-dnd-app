import { cpToGp } from '@/shared/lib/money'
import type { BasicItem } from './basic-items'
import { unitPounds, type DefinitionDraft, type ItemDefinition } from './item'

/** RYT-291 (E5): a magic weapon or armour without a type, made into one. */
const plusOnly = /^(?:arma|armadura|weapon|armor)\s*(\+\d)$/i
/** "Arma +1" and a longsword: "Espada larga +1". "Lengua de fuego": "Lengua de fuego (espada larga)". */
export function composedName(generic: string, base: string) {
  const plus = plusOnly.exec(generic.trim())?.[1]
  return (
    plus ? `${base} ${plus}` : `${generic.trim()} (${base.charAt(0).toLowerCase()}${base.slice(1)})`
  ).slice(0, 100)
}

/** The basic items a generic one may be, in the order of its list. */
export const basesOf = (definition: Pick<ItemDefinition, 'properties'>, items: BasicItem[]) =>
  (definition.properties.bases ?? []).flatMap((key) => items.find((item) => item.key === key) ?? [])

/** The item as it is once its base is chosen: the dice or the armour of the base, and its own magic. */
export function composeItem(
  generic: ItemDefinition,
  base: BasicItem,
  language: 'en' | 'es',
): DefinitionDraft {
  const { bases: _bases, ...magic } = generic.properties
  const names = {
    en: composedName(generic.translations?.en?.name ?? generic.name, base.name.en),
    es: composedName(generic.translations?.es?.name ?? generic.name, base.name.es),
  }
  return {
    name: names[language],
    category: base.category,
    icon: base.icon,
    rarity: generic.rarity,
    weight_lb: base.weightLb || unitPounds(generic),
    value_gp: generic.value_gp === null ? null : generic.value_gp + cpToGp(base.costCp),
    description: generic.description,
    translations: generic.translations
      ? {
          en: {
            name: names.en,
            description: generic.translations.en?.description ?? generic.description,
          },
          es: {
            name: names.es,
            description: generic.translations.es?.description ?? generic.description,
          },
        }
      : null,
    slot_kind: base.slot_kind,
    // It has the picture of its type: the generic one has none.
    properties: { ...base.properties, looks: base.key, ...magic },
  }
}

const plain = (name: string) =>
  name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
/**
 * RYT-291 (E6): the weapon of the rules that a weapon without dice is called like, in either language: its
 * whole name, or the first word of it ("Daga Degolladora de Recuerdos" is a dagger). Null when none is.
 */
export function alikeWeapon(
  definition: Pick<ItemDefinition, 'name' | 'translations'>,
  items: readonly BasicItem[],
): BasicItem | null {
  const names = [
    definition.name,
    definition.translations?.en?.name,
    definition.translations?.es?.name,
  ]
    .filter((name): name is string => Boolean(name))
    .map(plain)
  const weapons = items.filter(
    (item) =>
      item.category === 'weapon' &&
      !item.properties.bases &&
      !item.rarity &&
      !/Focus/.test(item.key) &&
      (item.properties.dice || item.properties.flatDamage),
  )
  const called = (item: BasicItem) => [plain(item.name.en), plain(item.name.es)]
  const whole = weapons.find((item) => called(item).some((name) => names.includes(name)))
  if (whole) return whole
  // The longest that fits: a "greatsword of…" is not a sword.
  return (
    weapons
      .filter((item) =>
        called(item).some((word) => names.some((name) => name.startsWith(`${word} `))),
      )
      .sort((a, b) => b.name.es.length - a.name.es.length)[0] ?? null
  )
}
