import type { ComponentProps, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { localizedDescription, localizedName } from '@/shared/lib/translations'
import { RarityMark } from '@/shared/ui/rarity-mark'
import type { ItemDefinition } from '../domain/item'
import { isSealed, withoutCurse } from '../domain/secrets'
import { ItemThing } from './item-thing'
import { CurseNote } from './seal'
import { useItemText } from './item-text'
import '@/shared/ui/wood.css'
import './item-readout.css'

/** The head of anything that shows one item: its painting large on a piece of wood, words beside it. */
export function ItemPlate({
  item,
  image,
  name,
  children,
}: {
  item: ComponentProps<typeof ItemThing>['item']
  /** The copy's own picture, over the item's. */
  image?: string | null
  /** An uploaded picture opens large under this name. */
  name: string
  children: ReactNode
}) {
  return (
    <div className="item-plate">
      <div className="item-plate-art wood">
        <ItemThing item={item} image={image} viewable={name} glow />
      </div>
      <div className="item-plate-words">{children}</div>
    </div>
  )
}

/**
 * An item read-only, one level deep: the storeroom's sheet (RYT-206), the pack's and the stash's. The
 * painting, the name in the other language, category and rarity, the weight and the price, then the
 * description and the properties as ruled parts. `origin` ends the category line (the pack an item
 * comes from).
 */
export function ItemReadout({
  item,
  image,
  origin,
  head,
  lead,
  value = true,
}: {
  item: ItemDefinition
  image?: string | null
  origin?: ReactNode
  /** Said first, beside the painting (how many the stash has). */
  head?: ReactNode
  /** Shown between the painting and the description (the pack sheet's changes). */
  lead?: ReactNode
  /** Without it the price has no row: a Player never gets one (RYT-265). */
  value?: boolean
}) {
  const { t, i18n } = useTranslation()
  const text = useItemText()
  const name = text.nameOf(item)
  const other = i18n.language.startsWith('en') ? 'es' : 'en'
  const second = localizedName(item, other)
  const whole = localizedDescription(item, i18n.language)
  // RYT-293: a curse is read apart, in its own ink.
  const description = item.properties.curse ? withoutCurse(whole) : whole
  const facts = text.facts(item)
  return (
    <div className="item-readout">
      <ItemPlate item={item} image={image} name={name}>
        {head}
        <div className="item-sheet-names">
          {second !== name && (
            <p className="item-sheet-second user-copy" lang={other}>
              {second}
            </p>
          )}
          <p className="item-sheet-line">
            {t(`inventory.category.${item.category}`)}
            {' · '}
            <RarityMark rarity={item.rarity} sealed={isSealed(item)} />
            {item.slot_kind !== 'none' && ` · ${t(`inventory.slotKind.${item.slot_kind}`)}`}
            {item.is_template ? ` · ${t('items.template.mark')}` : ''}
            {origin && (
              <>
                {' · '}
                <span className="item-sheet-origin user-copy">{origin}</span>
              </>
            )}
          </p>
        </div>
        <dl className="fact-lines item-sheet-figures">
          <div>
            <dt>{t('store.sortWeight')}</dt>
            <dd>{text.weight(item) ?? '—'}</dd>
          </div>
          {value && (
            <div>
              <dt>{t('store.sortValue')}</dt>
              <dd data-empty={item.value_gp === null || undefined}>{text.price(item)}</dd>
            </div>
          )}
        </dl>
      </ItemPlate>
      {lead}
      {description && (
        <p className="item-sheet-description user-copy preserve-lines">{description}</p>
      )}
      <CurseNote item={item} />
      {facts.length > 0 && (
        <ul className="item-sheet-facts" aria-label={t('store.properties')}>
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
