import type { PartyMember } from '@/features/characters'
import type { CreatureName } from '@/features/combat'
import type { Catalog, EntryBody } from '@/features/glossary'
import { groupKey, stackName, type ItemDefinition, type ItemStack } from '@/features/inventory'
import type { QuestList } from '@/features/quests'
import type { ShopAdmin, Storefront } from '@/features/shops'
import { localizedDescription, localizedName, type Translations } from '@/shared/lib/translations'
import type { SearchEntry, SearchEntryOf, SearchRole } from './types'

/**
 * What each payload gives the search. Two rules hold in every function here: what a Player may not
 * see is left out for `player`, and the text of a private note is read for nobody, not even the DM
 * whose screen a Player may glance at.
 */

const texts = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' ')

type Named = { name: string; translations?: Translations }
/** The original name and both translations, without the one already shown. */
const otherNames = (record: Named, shown: string) => [
  ...new Set(
    [record.name, record.translations?.es?.name, record.translations?.en?.name].filter(
      (name): name is string => Boolean(name?.trim()) && name !== shown,
    ),
  ),
]
const descriptions = (record: Named & { description: string }) =>
  texts(
    record.description,
    record.translations?.es?.description,
    record.translations?.en?.description,
  )

/** What tables call a spell when its book name is another. */
const calledAlso: Readonly<Record<string, readonly string[]>> = {
  'spell.magic-missile': ['Misil mágico'],
  'spell.mage-hand': ['Mano mágica'],
}

/** Rules and house rules, from the listed entries only: `byId` also holds what a campaign hid. */
export function ruleDocs(
  catalog: Pick<Catalog, 'entries'>,
  bodies: Readonly<Record<string, Pick<EntryBody, 'summary'>>> | null,
): (SearchEntryOf<'rule'> | SearchEntryOf<'house'>)[] {
  return catalog.entries.map((entry) => {
    const doc = {
      id: entry.id,
      name: entry.name,
      also: [
        ...entry.aliases,
        ...(entry.otherName ? [entry.otherName] : []),
        ...entry.otherAliases,
        ...(calledAlso[entry.id] ?? []),
      ],
      words: '',
    }
    const sort = entry.spell ? 'spell' : entry.category === 'damage' ? 'damage' : undefined
    const { homebrew } = entry
    if (homebrew)
      return {
        ...doc,
        kind: 'house',
        text: texts(homebrew.summary, homebrew.body),
        source: { kind: 'house', entry, homebrew },
      }
    return {
      ...doc,
      kind: 'rule',
      ...(sort && { sort }),
      text: bodies?.[entry.id]?.summary ?? '',
      source: { kind: 'rule', entry },
    }
  })
}

/**
 * What a character carries. The satchel's definitions also list items the Player proposed or that
 * another of their characters holds, so the stacks decide. Equal units are one result.
 */
export function itemDocs(
  inventory: { stacks: readonly ItemStack[]; definitions: readonly ItemDefinition[] },
  language: string,
): SearchEntryOf<'item'>[] {
  const definitions = new Map(inventory.definitions.map((item) => [item.id, item]))
  const groups = new Map<string, { item: ItemDefinition; stack: ItemStack; stacks: ItemStack[] }>()
  for (const stack of inventory.stacks) {
    const item = definitions.get(stack.definition_id)
    if (stack.quantity < 1 || !item) continue
    const key = `${stack.character_id}:${groupKey(stack)}`
    const group = groups.get(key)
    if (!group) groups.set(key, { item, stack, stacks: [stack] })
    else {
      group.stacks.push(stack)
      // The satchel draws equal units as the largest stack: open the same one.
      if (stack.quantity > group.stack.quantity) group.stack = stack
    }
  }
  return [...groups].map(([id, { item, stack, stacks }]) => {
    const name = stackName(stack, item, language)
    return {
      id,
      kind: 'item',
      name,
      also: otherNames(item, name),
      words: '',
      text: texts(...stacks.map((one) => one.notes), descriptions(item)),
      source: {
        kind: 'item',
        itemId: stack.id,
        characterId: stack.character_id,
        description: localizedDescription(item, language),
        quantity: stacks.reduce((sum, one) => sum + one.quantity, 0),
        equipped: stacks.some((one) => one.equipped_slot !== null),
      },
    }
  })
}

/** DM only. */
export const creatureDocs = (creatures: readonly CreatureName[]): SearchEntryOf<'creature'>[] =>
  creatures.map(({ key, name, altName, srdId, ac, hp, cr }) => ({
    id: key,
    kind: 'creature',
    name,
    also: altName && altName !== name ? [altName] : [],
    words: '',
    text: '',
    source: { kind: 'creature', key, srdId, ac, hp, cr },
  }))

/** DM only: the storeroom without what was archived. */
export const storeDocs = (
  items: readonly ItemDefinition[],
  language: string,
): SearchEntryOf<'store'>[] =>
  items
    .filter((item) => !item.archived)
    .map((item) => {
      const name = localizedName(item, language)
      return {
        id: item.id,
        kind: 'store',
        name,
        also: otherNames(item, name),
        words: '',
        text: descriptions(item),
        source: {
          kind: 'store',
          definitionId: item.id,
          description: localizedDescription(item, language),
          rarity: item.rarity,
        },
      }
    })

/** Hidden objectives stay out for the DM too: the answer would read them out on the screen. */
export const questDocs = (
  list: Pick<QuestList, 'quests'>,
  role: SearchRole,
): SearchEntryOf<'quest'>[] =>
  list.quests
    .filter((quest) => role === 'dm' || quest.published)
    .map((quest) => {
      const objectives = quest.objectives.filter((objective) => objective.visible)
      const over = quest.status === 'completed' || quest.status === 'failed'
      return {
        id: quest.id,
        kind: 'quest',
        name: quest.title,
        also: [],
        words: '',
        text: texts(quest.summary, ...objectives.map((objective) => objective.body)),
        mark: !quest.published ? 'hidden' : over ? 'done' : undefined,
        source: {
          kind: 'quest',
          questId: quest.id,
          status: quest.status,
          next: over ? null : (objectives.find((objective) => !objective.done)?.body ?? null),
        },
      }
    })

/** The fields of a person the search may read: facts and the DM's note are not among them. */
export type SearchPerson = {
  id: string
  name: string
  kind: 'person' | 'faction'
  aliases: readonly string[]
  role: string
  place: string
  faction: string
  dm_only: boolean
  archived: boolean
}
export const personDocs = (
  people: readonly SearchPerson[],
  role: SearchRole,
): SearchEntryOf<'person'>[] =>
  people
    .filter((person) => role === 'dm' || !person.dm_only)
    .map((person) => ({
      id: person.id,
      kind: 'person',
      name: person.name,
      also: person.aliases,
      words: '',
      text: texts(person.role, person.place, person.faction),
      mark: person.dm_only ? 'hidden' : person.archived ? 'archived' : undefined,
      source: {
        kind: 'person',
        personId: person.id,
        faction: person.kind === 'faction',
        role: person.role,
        place: person.place,
      },
    }))

type ShopMark = Extract<SearchEntry['mark'], 'hidden' | 'closed'> | undefined
type ShopName = { id: string; name: string }

const shopDoc = (shop: ShopName, mark: ShopMark): SearchEntryOf<'shop'> => ({
  id: shop.id,
  kind: 'shop',
  name: shop.name,
  also: [],
  words: '',
  text: '',
  mark,
  source: { kind: 'shop', shopId: shop.id, sold: null },
})

function soldDoc(
  shop: ShopName,
  listing: { id: string; price: number; item: Named },
  language: string,
  mark: ShopMark,
): SearchEntryOf<'shop'> {
  const name = localizedName(listing.item, language)
  return {
    id: listing.id,
    kind: 'shop',
    name,
    also: otherNames(listing.item, name),
    words: '',
    text: '',
    mark,
    source: {
      kind: 'shop',
      shopId: shop.id,
      sold: { listingId: listing.id, shop: shop.name, price: listing.price },
    },
  }
}

/** The shops a character can see and what each one sells, at that character's price. */
export const storefrontDocs = (
  storefront: Pick<Storefront, 'shops'>,
  language: string,
): SearchEntryOf<'shop'>[] =>
  storefront.shops.flatMap((shop) => {
    const mark = shop.is_open ? undefined : 'closed'
    return [
      shopDoc(shop, mark),
      ...shop.listings.map(({ id, unit_price, item }) =>
        soldDoc(shop, { id, price: unit_price, item }, language, mark),
      ),
    ]
  })

/** Shown to nobody: hidden, or for chosen characters with none chosen yet. */
const unseen = (one: { visibility: string; access: readonly string[] }) =>
  one.visibility === 'hidden' || (one.visibility === 'selected' && one.access.length === 0)

/** DM only: every shop. What a hidden shop sells is hidden with it. */
export function shopAdminDocs(
  admin: Pick<ShopAdmin, 'items' | 'shops'>,
  language: string,
): SearchEntryOf<'shop'>[] {
  const items = new Map(admin.items.map((item) => [item.id, item]))
  return admin.shops.flatMap((shop) => {
    const mark = unseen(shop) ? 'hidden' : shop.is_open ? undefined : 'closed'
    return [
      shopDoc(shop, mark),
      ...shop.listings.flatMap((listing) => {
        const item = items.get(listing.definition_id)
        if (!item) return []
        const { id, price } = listing
        return [soldDoc(shop, { id, price, item }, language, unseen(listing) ? 'hidden' : mark)]
      }),
    ]
  })
}

type ClassOf = Pick<PartyMember, 'class_key' | 'class_label'>
/** Names and classes only: a teammate's state may not be shared, so it is never read here. */
export const characterDocs = (
  party: readonly (Pick<PartyMember, 'id' | 'name' | 'is_own' | 'is_assigned'> & ClassOf)[],
  role: SearchRole,
  classNameOf: (member: ClassOf) => string,
): SearchEntryOf<'character'>[] =>
  party
    .filter((member) => role === 'dm' || member.is_own || member.is_assigned)
    .map((member) => {
      const className = classNameOf(member)
      return {
        id: member.id,
        kind: 'character',
        name: member.name,
        also: [],
        words: '',
        text: className,
        source: {
          kind: 'character',
          characterId: member.id,
          className,
          sheet: role === 'dm' || member.is_own,
        },
      }
    })
