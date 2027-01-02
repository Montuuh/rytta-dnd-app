import { GlossaryText } from '@/features/glossary'
import { ActionIcon, Anchor, Button, Stack, Text } from '@mantine/core'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { Link } from 'react-router'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { isSealed, ItemNote, ItemThing, Stepper, useWeightFormat } from '@/features/inventory'
import { localizedDescription, localizedName } from '@/shared/lib/translations'
import { RarityMark } from '@/shared/ui/rarity-mark'
import { itemPounds, maxPurchasable, type Listing } from '../domain/shops'
import { useGp } from './use-gp'
import { GoldAmount } from './visuals'
import './listing.css'

type Ownership = { owned: number; equipped: number }

/** "Tienes 4", the way to it in the satchel; whoever listens hears the whole sentence. */
function Owned({ ownership, href }: { ownership: Ownership; href: string }) {
  const { t } = useTranslation()
  const equipped = ownership.equipped > 0
  const values = { count: ownership.owned }
  return (
    <Link
      to={href}
      className="quiet-word listing-owned"
      aria-label={t(equipped ? 'shop.ownedEquipped' : 'shop.owned', values)}
    >
      {t(equipped ? 'shop.ownedEquippedShort' : 'shop.ownedShort', values)}
    </Link>
  )
}

/**
 * A product as one ruled line: its painting, its name over what it is, the price, one quiet line of
 * what the Player has and how many are left, and the key that adds it. The whole line opens the item.
 */
export function ListingCard({
  listing,
  ownership,
  inCart,
  canBuy,
  inventoryHref,
  onOpen,
  onAdd,
  onSet,
}: {
  listing: Listing
  ownership: Ownership
  inCart: number
  canBuy: boolean
  inventoryHref: string
  onOpen: (target: HTMLElement) => void
  onAdd: () => void
  /** Sets the quantity in the cart; 0 takes the line out. */
  onSet: (quantity: number) => void
}) {
  const { t, i18n } = useTranslation()
  const gp = useGp()
  const { format: weight } = useWeightFormat()
  const name = localizedName(listing.item, i18n.language)
  const pounds = itemPounds(listing.item)
  const soldOut = listing.stock === 0
  const discounted = listing.unit_price !== listing.price
  const remaining = maxPurchasable(listing) - inCart
  return (
    <li className="listing-card" data-sold-out={soldOut || undefined}>
      <ItemThing item={listing.item} size={56} viewable={name} className="listing-art" />
      <button
        type="button"
        className="listing-main"
        onClick={(event) => onOpen(event.currentTarget)}
      >
        <span className="listing-name user-copy">{name}</span>
        <ItemNote
          rarity={listing.item.rarity}
          sealed={isSealed(listing.item)}
          parts={[pounds > 0 && weight(pounds)]}
        />
      </button>
      <p className="listing-price">
        <span className="visually-hidden">
          {t('shop.priceLabel', { value: gp(listing.unit_price) })}
          {discounted && `. ${t('shop.listPrice', { value: gp(listing.price) })}`}
        </span>
        <span aria-hidden="true">
          <GoldAmount value={listing.unit_price} />
        </span>
        {discounted && <del aria-hidden="true">{gp(listing.price)}</del>}
      </p>
      <div className="listing-flags">
        {listing.exclusive && <strong>{t('shop.onlyForYou')}</strong>}
        {ownership.owned > 0 && (
          <span>
            <Owned ownership={ownership} href={inventoryHref} />
          </span>
        )}
        <span className="stock-text">
          {listing.stock === null
            ? t('shop.stockUnlimited')
            : soldOut
              ? t('shop.soldOut')
              : t('shop.stockLeft', { count: listing.stock })}
        </span>
      </div>
      {canBuy && inCart > 0 && (
        <Stepper
          className="listing-stepper"
          hideLabel
          label={t('shop.quantityNamed', { name })}
          min={0}
          max={maxPurchasable(listing)}
          required
          longPress
          value={inCart}
          maxMessage={
            listing.stock === null ? undefined : t('shop.onlyLeft', { count: listing.stock })
          }
          onChange={(value) => onSet(value ?? 0)}
        />
      )}
      {canBuy && inCart === 0 && (
        <ActionIcon
          variant="filled"
          size={44}
          disabled={soldOut || remaining <= 0}
          onClick={onAdd}
          aria-label={t('shop.addNamed', { name })}
          className="listing-add"
        >
          <Plus size={20} aria-hidden="true" />
        </ActionIcon>
      )}
    </li>
  )
}

export function ListingDrawer({
  listing,
  ownership,
  inCart,
  canBuy,
  inventoryHref,
  onClose,
  onAdd,
}: {
  listing: Listing | null
  ownership: Ownership
  inCart: number
  canBuy: boolean
  inventoryHref: string
  onClose: () => void
  onAdd: (quantity: number) => void
}) {
  const { t, i18n } = useTranslation()
  const gp = useGp()
  const { format: weight } = useWeightFormat()
  const phone = usePhone()
  const [quantity, setQuantity] = useState(1)
  const name = listing ? localizedName(listing.item, i18n.language) : ''
  const description = listing ? localizedDescription(listing.item, i18n.language) : ''
  const max = listing ? maxPurchasable(listing) - inCart : 0
  return (
    <Drawer
      opened={!!listing}
      onClose={() => {
        setQuantity(1)
        onClose()
      }}
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'auto' : 'md'}
      title={listing ? <span className="user-copy">{name}</span> : ''}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      {listing && (
        <Stack>
          <div className="listing-hero">
            <ItemThing item={listing.item} size={104} glow viewable={name} />
            <div>
              <Text fw={600}>{t(`inventory.category.${listing.item.category}`)}</Text>
              <RarityMark rarity={listing.item.rarity} sealed={isSealed(listing.item)} />
              {listing.exclusive && <Text fw={600}>{t('shop.onlyForYou')}</Text>}
            </div>
          </div>
          {description && (
            <Text className="user-copy item-description preserve-lines">
              <GlossaryText text={description} />
            </Text>
          )}
          <dl className="fact-list">
            <dt>{t('shop.price')}</dt>
            <dd>
              <GoldAmount value={listing.unit_price} />
              {listing.unit_price !== listing.price && (
                <Text size="sm" c="dimmed">
                  {t('shop.listPrice', { value: gp(listing.price) })}
                </Text>
              )}
            </dd>
            {itemPounds(listing.item) > 0 && (
              <>
                <dt>{t('inventory.card.weight')}</dt>
                <dd>
                  {t('shop.weightEach', {
                    weight: weight(itemPounds(listing.item)),
                  })}
                </dd>
              </>
            )}
            <dt>{t('shop.youOwn')}</dt>
            <dd>
              {ownership.owned}{' '}
              {ownership.owned > 0 && (
                <Anchor component={Link} to={inventoryHref} className="listing-owned">
                  {t('shop.seeInInventory')}
                </Anchor>
              )}
            </dd>
          </dl>
          {canBuy && max > 0 && (
            <div className="listing-buy">
              <Stepper
                label={t('shop.quantity')}
                min={1}
                max={max}
                required
                longPress
                value={Math.min(quantity, max)}
                maxMessage={
                  listing.stock === null || listing.stock > 999
                    ? undefined
                    : t('shop.onlyLeft', { count: max })
                }
                onChange={(value) => setQuantity(value ?? 1)}
              />
              <Button
                onClick={() => {
                  onAdd(Math.min(quantity, max))
                  setQuantity(1)
                }}
              >
                {t('shop.addToCart', { count: Math.min(quantity, max) })}
              </Button>
            </div>
          )}
          {canBuy && max <= 0 && (
            <Text size="sm" c="dimmed">
              {listing.stock === 0 ? t('shop.soldOut') : t('shop.allInCart')}
            </Text>
          )}
        </Stack>
      )}
    </Drawer>
  )
}
