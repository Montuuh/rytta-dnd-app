import { ActionIcon, Alert, Title, Button, Stack, Text, Textarea } from '@mantine/core'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { ArrowRight, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useDistanceFormat } from '@/shared/lib/use-distance'
import { encumbrance, ItemThing, Stepper, useWeightFormat } from '@/features/inventory'
import { localizedName } from '@/shared/lib/translations'
import {
  cartPounds,
  cartTotal,
  lineGp,
  maxPurchasable,
  sumGp,
  type CartLine,
  type StorefrontShop,
} from '../domain/shops'
import { useGp } from './use-gp'
import { GoldAmount } from './visuals'
import '@/shared/ui/rows.css'
import './cart.css'

/** An offer is a price per unit; this is only a sanity bound for the field. */
const MAX_OFFER = 100_000_000

type Props = {
  opened: boolean
  groups: { shop: StorefrontShop; lines: CartLine[]; note: string }[]
  error: string
  receipt?: string
  gold: number
  tenths: number
  strength: number | null
  busy: boolean
  /** What is in it left and got no answer: it can only be sent again. */
  waiting: boolean
  onClose: () => void
  onChange: (shopId: string, lines: CartLine[]) => void
  onNote: (shopId: string, note: string) => void
  onSubmit: () => void
}

/** Checkout review: gold and load before → after, so nothing about the purchase surprises. */
export function CartDrawer(props: Props) {
  const { opened, groups, gold, tenths, strength, busy, waiting } = props
  const fixed = busy || waiting
  const { t, i18n } = useTranslation()
  const gp = useGp()
  const { format: weight } = useWeightFormat()
  const { format: distance } = useDistanceFormat()
  const phone = usePhone()
  const approval = groups.some(({ shop }) => shop.mode === 'approval')
  const immediate = groups.some(({ shop }) => shop.mode === 'auto')
  const mixed = approval && immediate
  // Totals add up in copper (sumGp), so decimal prices never drift.
  const sumMode = (mode: StorefrontShop['mode']) =>
    sumGp(
      groups
        .filter(({ shop }) => shop.mode === mode)
        .map(({ shop, lines }) => cartTotal(lines, shop.listings, mode)),
    )
  const charge = sumMode('auto')
  const requested = sumMode('approval')
  const total = sumGp([charge, requested])
  // Everything in the cart has to be payable from the purse: an offer above it cannot be accepted.
  const remaining = sumGp([gold, -total])
  const short = Math.max(0, -remaining)
  const shown = immediate ? sumGp([gold, -charge]) : sumGp([gold, -requested])
  const addedPounds = groups.reduce(
    (sum, { shop, lines }) =>
      sum + (shop.mode === 'auto' || !immediate ? cartPounds(lines, shop.listings) : 0),
    0,
  )
  const nowPounds = tenths / 10
  // The same 5e variant thresholds as the inventory Balanza (ADR 014); informative only.
  const load =
    strength === null ? null : encumbrance(Math.round((nowPounds + addedPounds) * 10), strength)
  const offerNote = (offer: number | null, list: number) => {
    const key =
      offer === null
        ? null
        : offer === 0
          ? 'cart.offerZero'
          : list > 0 && offer > list * 1.5
            ? 'cart.offerHigh'
            : null
    return key ? (
      <Text size="sm" className="cart-offer-note" role="status">
        {t(key, { list: gp(list) })}
      </Text>
    ) : null
  }
  const blocked =
    !waiting && (!groups.length || groups.some(({ shop }) => !shop.is_open) || short > 0)
  return (
    <Drawer
      opened={opened}
      onClose={props.onClose}
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'auto' : 'md'}
      title={t('cart.title')}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
    >
      <Stack gap="md">
        {groups.length === 0 && <Text>{t('cart.empty')}</Text>}
        {groups.map(({ shop, lines, note }) => {
          const update = (listingId: string, patch: Partial<CartLine>) =>
            props.onChange(
              shop.id,
              lines.map((line) => (line.listingId === listingId ? { ...line, ...patch } : line)),
            )
          return (
            <Stack key={shop.id} gap="xs" component="section">
              <Title order={3} size="h4" className="user-copy">
                {shop.name}
              </Title>
              {mixed && (
                <Text size="sm" c="dimmed">
                  {t(`shop.mode.${shop.mode}`)}
                </Text>
              )}
              {!shop.is_open && <Text c="dimmed">{t('shop.closedHelp')}</Text>}
              <ul className="rows cart-line-list">
                {lines.map((line) => {
                  const listing = shop.listings.find((l) => l.id === line.listingId)
                  if (!listing) return null
                  const name = localizedName(listing.item, i18n.language)
                  const offers = shop.mode === 'approval'
                  return (
                    <li className="cart-line" key={line.listingId}>
                      {/* RYT-106: the picture the shelf shows. */}
                      <ItemThing item={listing.item} size={52} viewable={name} />
                      <div className="cart-line-what">
                        <span className="rows-name user-copy">{name}</span>
                        <span className="rows-note">
                          {t(offers ? 'cart.listEach' : 'cart.each', {
                            value: gp(listing.unit_price),
                          })}
                        </span>
                      </div>
                      <ActionIcon
                        variant="subtle"
                        color="red"
                        size={44}
                        disabled={fixed}
                        aria-label={t('cart.removeNamed', { name })}
                        onClick={() =>
                          props.onChange(
                            shop.id,
                            lines.filter((l) => l.listingId !== line.listingId),
                          )
                        }
                      >
                        <Trash2 size={18} aria-hidden="true" />
                      </ActionIcon>
                      <div className="cart-line-amounts">
                        <Stepper
                          disabled={fixed}
                          label={t('shop.quantity')}
                          hideLabel={!offers}
                          min={1}
                          max={maxPurchasable(listing)}
                          required
                          longPress
                          value={line.quantity}
                          maxMessage={
                            listing.stock === null || listing.stock > 999
                              ? undefined
                              : t('shop.onlyLeft', { count: listing.stock })
                          }
                          onChange={(value) => update(line.listingId, { quantity: value ?? 1 })}
                        />
                        {offers && (
                          <Stepper
                            disabled={fixed}
                            label={t('cart.offerEach')}
                            placeholder={gp(listing.unit_price)}
                            min={0}
                            max={MAX_OFFER}
                            decimalScale={2}
                            pad
                            step={1}
                            value={line.offeredPrice}
                            onChange={(value) => update(line.listingId, { offeredPrice: value })}
                          />
                        )}
                        <p className="cart-line-sum">
                          <span>{t('cart.lineTotal', { count: line.quantity })}</span>
                          <GoldAmount
                            value={lineGp(
                              offers && line.offeredPrice !== null
                                ? line.offeredPrice
                                : listing.unit_price,
                              line.quantity,
                            )}
                          />
                        </p>
                      </div>
                      {offers && offerNote(line.offeredPrice, listing.unit_price)}
                    </li>
                  )
                })}
              </ul>
              {shop.mode === 'approval' && (
                <Textarea
                  disabled={fixed}
                  label={t('cart.noteLabel')}
                  description={t('cart.noteHelp')}
                  maxLength={500}
                  value={note}
                  onChange={(event) => props.onNote(shop.id, event.currentTarget.value)}
                />
              )}
            </Stack>
          )
        })}
        {groups.length > 0 && (
          <div className="cart-summary" aria-live="polite">
            <dl>
              <div className="cart-total">
                <dt>{t(approval && !mixed ? 'cart.requestTotal' : 'cart.total')}</dt>
                <dd>
                  <GoldAmount value={total} size="lg" />
                </dd>
              </div>
              {mixed && (
                <>
                  <div>
                    <dt>{t('cart.payNow')}</dt>
                    <dd>
                      <GoldAmount value={charge} />
                    </dd>
                  </div>
                  <div>
                    <dt>{t('cart.awaitApproval')}</dt>
                    <dd>
                      <GoldAmount value={requested} />
                    </dd>
                  </div>
                </>
              )}
              <div>
                <dt>{t('cart.goldChange')}</dt>
                <dd className={`balance-change ${short > 0 ? 'is-short' : ''}`}>
                  <GoldAmount value={gold} />
                  <ArrowRight size={16} aria-label={t('cart.becomes')} />
                  <GoldAmount value={shown} />
                </dd>
              </div>
              <div>
                <dt>{t('cart.loadChange')}</dt>
                <dd className={`balance-change load-${load?.status ?? 'light'}`}>
                  <span>{weight(nowPounds, 1)}</span>
                  <ArrowRight size={16} aria-label={t('cart.becomes')} />
                  <span>
                    {load === null
                      ? weight(nowPounds + addedPounds, 1)
                      : t(`cart.load.${load.status}`, {
                          carried: weight(load.pounds, 1),
                          max: weight(load.thresholds.max, 1),
                          penalty: distance(load.speedPenalty),
                        })}
                  </span>
                </dd>
              </div>
            </dl>
            {load?.status === 'over' && (
              <Text size="sm" className="load-over">
                {t('cart.overloadWarning')}
              </Text>
            )}
          </div>
        )}
        {short > 0 && !waiting && (
          <Text role="alert" className="load-over">
            {t(requested > 0 ? 'cart.shortByRequest' : 'cart.shortBy', { value: gp(short) })}
          </Text>
        )}
        {approval && !mixed && (
          <Text size="sm" c="dimmed">
            {t('cart.approvalHelp')}
          </Text>
        )}
        {props.receipt && <Text role="status">{props.receipt}</Text>}
        {props.error && (
          <Alert color="red" role="alert">
            {props.error}
          </Alert>
        )}
        <Button size="lg" disabled={blocked} loading={busy} onClick={props.onSubmit}>
          {waiting
            ? t('common.retry')
            : mixed
              ? t('cart.confirmMixed')
              : approval
                ? t('cart.sendRequest')
                : t('cart.buyFor', { value: gp(total) })}
        </Button>
      </Stack>
    </Drawer>
  )
}
