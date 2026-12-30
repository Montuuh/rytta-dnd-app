import { createContext, useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { formatGp } from '@/shared/lib/money'
import type { GivePrefill } from './promise-context'

/** How the cart is asked for. Without anything it opens on the things of the storeroom. */
export type LootAsk = {
  /** One item of the storeroom, first in the list. */
  item?: string
  /** On what the stash has. */
  from?: 'stash'
  /** On the gold, with what the place knows of it. */
  gold?: GivePrefill
}

/** RYT-273: the one cart the DM hands things and gold out with, over any page of the campaign. */
export type LootTools = {
  /** `from`: where the keyboard goes back to, when what was pressed leaves with its sheet. */
  open: (ask?: LootAsk, from?: HTMLElement | null) => void
  opened: boolean
  /** Deliveries done since the page of the campaign opened. */
  delivered: number
  /** What waits in the cart on this device; null when it is empty. */
  waiting: { units: number; gold: number } | null
}

/** Absent unless the reader is the DM of the campaign. */
export const LootContext = createContext<LootTools | null>(null)
export const useLootTools = () => useContext(LootContext)

/** "3 cosas y 40 po", or null for nothing. */
export function useCartWords() {
  const { t, i18n } = useTranslation()
  return (units: number, gold: number) => {
    const things = units > 0 ? t('lootCart.things', { count: units }) : null
    const coins = gold > 0 ? t('economy.gp', { value: formatGp(gold, i18n.language) }) : null
    return things && coins ? t('lootCart.both', { things, gold: coins }) : (things ?? coins)
  }
}

/** What waits in the cart, in words, for the controls that open it. */
export function useCartWaiting() {
  const waiting = useLootTools()?.waiting
  const words = useCartWords()
  const what = waiting ? words(waiting.units, waiting.gold) : null
  const { t } = useTranslation()
  return what && t('lootCart.waiting', { what })
}
