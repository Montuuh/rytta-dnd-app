import type { ReactNode } from 'react'
import { Button, UnstyledButton } from '@mantine/core'
import { Plus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import {
  CharacterPortrait,
  ItemThing,
  Sack,
  Stepper,
  truthOf,
  type LootPerson,
} from '@/features/inventory'
import { localizedName } from '@/shared/lib/translations'
import { PursePicture } from '@/features/stash'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import { ChestGlyph } from '@/shared/ui/glyphs/drawings/chest'
import { useClassEmblemsFor } from '@/shared/ui/use-class-emblems'
import {
  byPerson,
  inCart,
  mostUnits,
  sameThing,
  setUnits,
  toStash,
  type Cart,
  type CartLine,
  type GoldSource,
} from '../domain/cart'
import { useGp, useNames, type Shelf } from './names'

/** A character's face, or the group's sack. The name beside it says who. */
export function Bearer({
  campaignId,
  person,
  sack = false,
  size,
}: {
  campaignId: string
  person: LootPerson | null
  sack?: boolean
  size: number
}) {
  const { ofFace } = useClassEmblemsFor(useAuth().state.user?.id)
  return (
    <span className="cart-face" style={{ width: size, height: size }} aria-hidden="true">
      {sack ? (
        <Sack />
      ) : (
        person && (
          <CharacterPortrait
            campaignId={campaignId}
            characterId={person.id}
            name={person.name}
            path={person.portraitPath}
            size={size}
            emblem={ofFace(person.classKey)}
          />
        )
      )}
    </span>
  )
}

/** RYT-273 (R2): the cart by person, the stash first, as it is said at the table. */
export function CartList({
  campaignId,
  cart,
  possible,
  shelf,
  locked,
  onChange,
  onGold,
  onTaken,
  children,
}: {
  campaignId: string
  cart: Cart
  /** What can still be handed out of it: each line that differs says so. */
  possible: Cart
  shelf: Shelf
  /** On its way, or without an answer: what was sent is what there is. */
  locked: boolean
  onChange: (change: (cart: Cart) => Cart) => void
  onGold: (source: GoldSource) => void
  /** A line was taken out, and the key that did it with it. */
  onTaken: () => void
  children?: ReactNode
}) {
  const { t, i18n } = useTranslation()
  const gp = useGp()
  const { nameOf, whoOf } = useNames(shelf)
  const line = ({ to, quantity, thing }: CartLine) => {
    const name = nameOf(thing)
    const who = whoOf(to)
    const pile = 'pile' in thing ? shelf.piles.get(thing.pile) : undefined
    const left = possible.lines.find((kept) => kept.to === to && sameThing(kept.thing, thing))
    const change = !left
      ? t('lootCart.gone')
      : left.quantity < quantity
        ? t('lootCart.left', { count: left.quantity })
        : null
    const item = 'item' in thing ? shelf.items.get(thing.item) : pile?.definition
    // What the others are taking of the same pile is not there for this one.
    const most =
      'pile' in thing
        ? Math.max(quantity, (pile?.quantity ?? 0) - inCart(cart, thing) + quantity)
        : mostUnits
    return (
      <li key={'item' in thing ? thing.item : thing.pile} className="cart-line">
        <span className="cart-line-face" aria-hidden="true">
          {item ? (
            <ItemThing item={item} image={pile?.image_path} size={40} />
          ) : (
            <ChestGlyph size={26} />
          )}
        </span>
        <span className="cart-line-words">
          <span className="cart-line-name user-copy">{name}</span>
          {'pile' in thing && <span className="cart-line-note">{t('lootCart.fromStash')}</span>}
          {item?.hidden && (
            <span className="cart-line-note">
              {t('secret.party.is', {
                name: localizedName(truthOf(item, shelf.items), i18n.language),
              })}
            </span>
          )}
          {change && <span className="cart-line-gone">{change}</span>}
        </span>
        <Stepper
          className="cart-line-units"
          label={t('lootCart.quantityOf', { name, who })}
          hideLabel
          longPress
          required
          min={0}
          max={most}
          value={quantity}
          disabled={locked}
          lessIcon={quantity === 1 ? <Trash2 size={18} aria-hidden="true" /> : undefined}
          lessLabel={quantity === 1 ? t('lootCart.takeOut', { name, who }) : undefined}
          onChange={(next) => {
            onChange((now) => setUnits(now, thing, to, next ?? quantity))
            if (next === 0) onTaken()
          }}
        />
      </li>
    )
  }
  return (
    <div className="cart-list">
      {byPerson(cart, shelf.people).map((own) => {
        const who = whoOf(own.to)
        const id = `cart-of-${own.to}`
        return (
          <section key={own.to} className="cart-owner" aria-labelledby={id}>
            <div className="cart-owner-head">
              <Bearer
                campaignId={campaignId}
                person={own.person}
                sack={own.to === toStash}
                size={44}
              />
              <span className="cart-owner-words">
                <h3 id={id} className="cart-owner-name user-copy">
                  {who}
                </h3>
                {own.person?.away && <span className="cart-line-note">{t('loot.away')}</span>}
              </span>
              <UnstyledButton
                className="cart-owner-gold"
                data-none={own.gold === 0 || undefined}
                aria-label={
                  own.gold > 0
                    ? `${t('lootCart.goldOf', { name: who })}: ${gp(own.gold)}`
                    : t('lootCart.goldOf', { name: who })
                }
                disabled={locked}
                onClick={() => onGold('gold')}
              >
                {own.gold > 0 ? (
                  <CoinsGlyph size={18} aria-hidden="true" />
                ) : (
                  <Plus size={16} aria-hidden="true" />
                )}
                {own.gold > 0 ? gp(own.gold) : t('lootCart.gold.title')}
              </UnstyledButton>
            </div>
            <ul className="cart-lines">
              {own.purse > 0 && (
                <li className="cart-line">
                  <span className="cart-line-face cart-purse" aria-hidden="true">
                    <PursePicture />
                  </span>
                  <span className="cart-line-words">
                    <span className="cart-line-name">{t('lootCart.purseGold')}</span>
                    {!possible.purse[own.to] && (
                      <span className="cart-line-gone">{t('lootCart.gone')}</span>
                    )}
                  </span>
                  <UnstyledButton
                    className="cart-owner-gold"
                    aria-label={`${t('lootCart.purseOf', { name: who })}: ${gp(own.purse)}`}
                    disabled={locked}
                    onClick={() => onGold('purse')}
                  >
                    {gp(own.purse)}
                  </UnstyledButton>
                </li>
              )}
              {own.lines.map(line)}
            </ul>
          </section>
        )
      })}
      {children}
    </div>
  )
}

/** Nothing to hand out yet. What was just emptied can come back. */
export function EmptyCart({ onRestore }: { onRestore?: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="cart-none">
      <span className="cart-face" style={{ width: 64, height: 64 }} aria-hidden="true">
        <Sack />
      </span>
      <p role="status" tabIndex={-1}>
        {t('lootCart.nothing')}
      </p>
      {onRestore && (
        <Button variant="default" onClick={onRestore}>
          {t('lootCart.restore')}
        </Button>
      )}
    </div>
  )
}
