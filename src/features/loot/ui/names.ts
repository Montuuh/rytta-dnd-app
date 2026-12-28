import { useTranslation } from 'react-i18next'
import { thingName, type StashThing } from '@/features/stash'
import type { ItemDefinition, LootPerson } from '@/features/inventory'
import { formatGp } from '@/shared/lib/money'
import { localizedName } from '@/shared/lib/translations'
import { inCart, toStash, type Cart, type CartThing } from '../domain/cart'

/** Everything the cart can name: the storeroom, the stash and the group, as they are now. */
export type Shelf = {
  items: ReadonlyMap<string, ItemDefinition>
  piles: ReadonlyMap<string, StashThing>
  people: readonly LootPerson[]
}

export const useGp = () => {
  const { t, i18n } = useTranslation()
  return (value: number) => t('economy.gp', { value: formatGp(value, i18n.language) })
}

export function useNames(shelf: Shelf) {
  const { t, i18n } = useTranslation()
  const nameOf = (thing: CartThing) => {
    if ('item' in thing) {
      const item = shelf.items.get(thing.item)
      return item ? localizedName(item, i18n.language) : t('loot.missingItem')
    }
    const pile = shelf.piles.get(thing.pile)
    return pile ? thingName(pile, i18n.language) : t('loot.missingItem')
  }
  const whoOf = (to: string) =>
    to === toStash
      ? t('stash.title')
      : (shelf.people.find((person) => person.id === to)?.name ?? t('lootCart.unknown'))
  /** "Bruna 1, Ilse 2": who has it in the cart. */
  const holders = (cart: Cart, thing: CartThing) =>
    inCart(cart, thing) === 0
      ? null
      : [toStash, ...shelf.people.map((person) => person.id)]
          .map((to) => [
            to,
            inCart({ ...cart, lines: cart.lines.filter((l) => l.to === to) }, thing),
          ])
          .filter(([, n]) => Number(n) > 0)
          .map(([to, n]) => t('lootCart.holds', { who: whoOf(String(to)), n }))
          .join(', ')
  return { nameOf, whoOf, holders }
}
