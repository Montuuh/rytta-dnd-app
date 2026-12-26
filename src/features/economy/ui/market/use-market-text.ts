import { useTranslation } from 'react-i18next'
import { MINUS } from '@/shared/lib/signed'
import { eventShopNames, marketCategories, type MarketCategory } from '../../domain/market'
import type { MarketEvent } from '../../domain/market-schema'
import type { Snapshot } from '../../domain/snapshot'
import { formatNumber } from '../format'

const NBSP = ' '
const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1)

/** Wording of the market in the reader's language: percents, category lists and an event's effect. */
export function useMarketText() {
  const { t, i18n } = useTranslation()
  const list = (items: string[]) =>
    new Intl.ListFormat(i18n.language, { style: 'long', type: 'conjunction' }).format(items)
  const spanish = i18n.language.startsWith('es')

  /** "+50 %" in Spanish (no-break space), "+50%" in English; the sign is always written. */
  const percent = (value: number) =>
    `${value > 0 ? '+' : value < 0 ? MINUS : ''}${formatNumber(Math.abs(value), i18n.language, 0)}${spanish ? NBSP : ''}%`

  const category = (key: MarketCategory) => t(`market.cat.${key}` as 'market.cat.weapon')
  const categories = (keys: MarketCategory[]) =>
    keys.length >= marketCategories.length
      ? t('market.cat.everything')
      : list(marketCategories.filter((key) => keys.includes(key)).map(category))

  const where = (names: string[]) =>
    names.length === 0
      ? t('market.where.none')
      : names.length <= 3
        ? list(names)
        : t('market.where.many', { count: names.length })

  /** "Armas y consumibles +50 % en El Yunque y Puerto". */
  const effect = (event: MarketEvent, snapshot: Pick<Snapshot, 'shops'>) =>
    capitalize(
      t('market.effect', {
        what: categories(event.categories),
        percent: percent(event.percent),
        where: where(eventShopNames(event, snapshot)),
      }),
    )

  /** "Armas y consumibles en El Yunque y Puerto": what an event covers, without the percent. */
  const scope = (event: MarketEvent, snapshot: Pick<Snapshot, 'shops'>) =>
    capitalize(
      t('market.scope', {
        what: categories(event.categories),
        where: where(eventShopNames(event, snapshot)),
      }),
    )

  const date = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { day: 'numeric', month: 'short' }).format(new Date(iso))

  return { list, percent, category, categories, where, effect, scope, date, capitalize }
}
