import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { localizedDescription, localizedName } from '@/shared/lib/translations'
import type { ItemDefinition } from '../domain/item'
import { ItemIcon } from './item-icon'
import { useItemText } from './item-text'
import './item-sheet.css'

/**
 * An item read-only, as the storeroom's item sheet shows it (RYT-206) and the pack item sheet
 * reuses it: the picture large in its rarity frame, the name in the other language, category and
 * rarity, the description, the properties, the weight and the price. `origin` ends the
 * category line (the pack an item comes from).
 */
export function ItemReadout({
  item,
  size,
  origin,
  lead,
  value = true,
  picture,
}: {
  item: ItemDefinition
  size: number
  origin?: ReactNode
  /** Shown between the names and the description (the pack sheet's changes). */
  lead?: ReactNode
  /** Without it the price has no row: a Player never gets one (RYT-265). */
  value?: boolean
  /** Stands in the picture's place, without the rarity frame. */
  picture?: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const text = useItemText()
  const name = text.nameOf(item)
  const other = i18n.language.startsWith('en') ? 'es' : 'en'
  const second = localizedName(item, other)
  const description = localizedDescription(item, i18n.language)
  const facts = text.facts(item)
  return (
    <>
      <div className={`item-sheet-hero rarity-${item.rarity}`}>
        {picture ?? (
          <ItemIcon
            icon={item.icon}
            imagePath={item.image_path}
            category={item.category}
            basicKey={item.basic_key}
            viewable
            name={name}
            size={size}
            frame="item-sheet-picture"
          />
        )}
      </div>
      <div className="item-sheet-names">
        {second !== name && (
          <p className="item-sheet-second user-copy" lang={other}>
            {second}
          </p>
        )}
        <p className="item-sheet-line">
          {t(`inventory.category.${item.category}`)}
          {' · '}
          <span className={`item-sheet-rarity rarity-${item.rarity}`}>
            {t(`inventory.rarity.${item.rarity}`)}
          </span>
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
      {lead}
      {description && (
        <p className="item-sheet-description user-copy preserve-lines">{description}</p>
      )}
      {facts.length > 0 && (
        <ul className="item-sheet-facts" aria-label={t('store.properties')}>
          {facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      )}
      <dl className="item-sheet-figures">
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
    </>
  )
}
