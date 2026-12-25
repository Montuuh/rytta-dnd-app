import { useEffect, useRef, useState } from 'react'
import { Alert, Button, Group, Stack, Text, Textarea, Title, UnstyledButton } from '@mantine/core'
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Clock,
  Handshake,
  HandCoins,
  RotateCcw,
  ShoppingBag,
  XCircle,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useCampaign } from '@/features/campaigns'
import { PartyFace } from '@/features/characters'
import {
  formatWhen,
  GpInput,
  HoldSeal,
  ItemIcon,
  ItemThing,
  useCampaignPortraits,
} from '@/features/inventory'
import { roundGp } from '@/shared/lib/money'
import { localizedName } from '@/shared/lib/translations'
import { useGp } from './use-gp'
import { GoldAmount } from './visuals'
import '@/shared/ui/page-card.css'
import '@/shared/ui/rows.css'
import './orders.css'
import {
  askedLinePrice,
  counterDeclined,
  effectiveLinePrice,
  isOpenOrder,
  lineGp,
  orderVariant,
  toCents,
  type Order,
  type OrderLine,
  type OrderStatus,
  type ShopAction,
  type ShopItem,
} from '../domain/shops'
import { newRequestId } from '@/shared/lib/request-id'

const statusIcons: Record<OrderStatus, LucideIcon> = {
  pending: Clock,
  countered: Handshake,
  completed: CheckCircle2,
  rejected: XCircle,
  cancelled: Ban,
  reverted: RotateCcw,
}

type Role = 'dm' | 'player' | 'viewer'
/** What a line's thing looks like, where whoever shows the order knows it. */
type ItemOf = (
  definitionId: string,
) => Pick<ShopItem, 'icon' | 'category' | 'basic_key' | 'image_path' | 'rarity'> | undefined

/** Open statuses read from the viewer's side of the table: whose move it is. */
const statusKey = (status: OrderStatus, role: Role) =>
  status === 'pending' && role === 'dm'
    ? 'order.status.pendingDm'
    : status === 'countered'
      ? role === 'player'
        ? 'order.status.counteredPlayer'
        : 'order.status.counteredDm'
      : (`order.status.${status}` as const)

function OrderStatusBadge({
  status,
  role,
  declined = false,
}: {
  status: OrderStatus
  role: Role
  /** The order is a declined counter-offer: say so instead of "Cancelled". */
  declined?: boolean
}) {
  const { t } = useTranslation()
  const Icon = statusIcons[status]
  return (
    <span
      className={`order-status status-${status}`}
      data-open={isOpenOrder({ status }) || undefined}
    >
      <Icon size={16} aria-hidden="true" />
      {declined ? t('order.status.counterDeclined') : t(statusKey(status, role))}
    </span>
  )
}

/** The line's item name in the interface language (the original when not translated). */
const lineName = (line: OrderLine, language: string) =>
  localizedName({ name: line.item_name, translations: line.translations }, language)

/** The unit price a line moved away from (asked before a counter, list before an offer). */
const wasPrice = (line: OrderLine) => {
  const was = line.countered_price !== null ? askedLinePrice(line) : line.unit_price
  return was === effectiveLinePrice(line) ? null : was
}

const variantIcons = { purchase: ShoppingBag, sale: HandCoins, counter: Handshake } as const

/**
 * The foot of the receipt: which way the gold goes, from the character's side (a purchase leaves their
 * purse, a sale fills it), and how much. A closed order that never moved gold says so. The price change
 * of a counter-offer lives on its lines, shown once.
 */
function GoldFlow({ order, role }: { order: Order; role: Role }) {
  const { t } = useTranslation()
  const moved = order.status !== 'rejected' && order.status !== 'cancelled'
  const tense = isOpenOrder(order) ? 'open' : 'done'
  const voice = role === 'player' ? 'player' : 'dm'
  const Icon = order.kind === 'purchase' ? ArrowUpRight : ArrowDownLeft
  return (
    <p className={`order-flow${moved ? '' : ' is-void'}`}>
      <Icon size={18} aria-hidden="true" />
      <span className="user-copy">
        {!moved
          ? t('order.flow.none')
          : order.pays_stash
            ? t('order.flow.stash')
            : t(`order.flow.${order.kind}.${tense}.${voice}`, { character: order.character.name })}
      </span>
      <GoldAmount value={order.total} size="lg" />
    </p>
  )
}

/** The thing of a line; without anything known of it, the icon the order keeps. */
function LineArt({ line, itemOf }: { line: OrderLine; itemOf?: ItemOf }) {
  const item = itemOf?.(line.definition_id)
  return (
    <span className="order-line-art">
      {item ? <ItemThing item={item} size={40} /> : <ItemIcon icon={line.icon} size={24} />}
    </span>
  )
}

type Panel = 'counter' | 'revert' | null

/** Price chips for a counter-offer line: the Player's offer, the list price and the middle. */
function CounterLine({
  line,
  itemOf,
  value,
  onChange,
}: {
  line: OrderLine
  itemOf?: ItemOf
  value: number
  onChange: (value: number) => void
}) {
  const { t, i18n } = useTranslation()
  const gp = useGp()
  const name = lineName(line, i18n.language)
  const offer = line.offered_price ?? line.unit_price
  const middle = roundGp((offer + line.unit_price) / 2)
  const options = [
    { key: 'offer', label: t('order.chip.offer', { value: gp(offer) }), price: offer },
    { key: 'middle', label: t('order.chip.middle', { value: gp(middle) }), price: middle },
    {
      key: 'list',
      label: t('order.chip.list', { value: gp(line.unit_price) }),
      price: line.unit_price,
    },
  ].filter((o, i, all) => all.findIndex((x) => x.price === o.price) === i)
  return (
    <div className="counter-line">
      <Group gap="sm" wrap="nowrap">
        <LineArt line={line} itemOf={itemOf} />
        <Text fw={600} className="user-copy">
          {t('order.lineItem', { name, count: line.quantity })}
        </Text>
      </Group>
      <Group gap="xs" mt={6} role="group" aria-label={t('order.chip.group', { name })}>
        {options.map((o) => (
          <UnstyledButton
            key={o.key}
            className="btn btn-leather"
            aria-pressed={value === o.price}
            onClick={() => onChange(o.price)}
          >
            {o.label}
          </UnstyledButton>
        ))}
        <GpInput
          aria-label={t('order.unitPriceFor', { name, count: line.quantity })}
          value={value}
          suffix={` ${t('gold.short')}`}
          onChange={(next) => onChange(next ?? 0)}
          w={120}
        />
      </Group>
    </div>
  )
}

/**
 * A one-way action that asks again in place: the button becomes "Yes, …" and "No", with focus on
 * the safe choice, and goes back to the button when declined or on Escape.
 */
function TwoStep({
  label,
  question,
  yes,
  no,
  busy,
  onConfirm,
}: {
  label: string
  question: string
  yes: string
  no: string
  busy: boolean
  onConfirm: () => void
}) {
  const [asking, setAsking] = useState(false)
  const openRef = useRef<HTMLButtonElement>(null)
  const noRef = useRef<HTMLButtonElement>(null)
  const ask = (next: boolean) => {
    setAsking(next)
    requestAnimationFrame(() => (next ? noRef.current : openRef.current)?.focus())
  }
  return asking ? (
    <Group
      gap={4}
      role="group"
      aria-label={question}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation()
          ask(false)
        }
      }}
    >
      <Text size="sm" fw={600} px={4}>
        {question}
      </Text>
      <Button variant="light" color="red" loading={busy} onClick={onConfirm}>
        {yes}
      </Button>
      <Button ref={noRef} variant="subtle" onClick={() => ask(false)}>
        {no}
      </Button>
    </Group>
  ) : (
    <Button ref={openRef} variant="subtle" color="red" loading={busy} onClick={() => ask(true)}>
      {label}
    </Button>
  )
}

/** A refusal shown inside the order it belongs to, and focused so it is read where it happened. */
function OrderError({ message }: { message: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus()
  }, [message])
  return (
    <Alert color="red" role="alert" ref={ref} tabIndex={-1} className="order-error">
      {message}
    </Alert>
  )
}

export function OrderCard({
  order,
  itemOf,
  role,
  busy,
  onAction,
  gold = null,
  error = null,
}: {
  order: Order
  itemOf?: ItemOf
  role: Role
  busy: boolean
  onAction: (action: ShopAction) => void
  /** The acting character's purse: a counter-offer above it cannot be accepted. */
  gold?: number | null
  /** The message of this order's last failed action. */
  error?: string | null
}) {
  const { t, i18n } = useTranslation()
  const gp = useGp()
  const campaign = useCampaign()
  const portraits = useCampaignPortraits(campaign.id)
  const [panel, setPanelState] = useState<Panel>(null)
  const [prices, setPrices] = useState<Record<string, number>>({})
  const [note, setNote] = useState('')
  // Rejecting closes the request for good, so it takes a second, explicit tap.
  const [confirmReject, setConfirmRejectState] = useState(false)
  const rejectRef = useRef<HTMLButtonElement>(null)
  const noRef = useRef<HTMLButtonElement>(null)
  // The confirmation replaces the button that opened it: move focus to "No" (the safe
  // choice) and back to "Rechazar" when it is cancelled, so focus never drops to the body.
  const setConfirmReject = (next: boolean) => {
    setConfirmRejectState(next)
    requestAnimationFrame(() => (next ? noRef.current : rejectRef.current)?.focus())
  }
  const card = useRef<HTMLElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const last = useRef<Panel>(null)
  // Opening moves focus into the panel (its trigger is replaced by it); closing returns it
  // to the trigger again, or to the card when the order moved on and the trigger is gone.
  const setPanel = (next: Panel, toCard = false) => {
    if (next) last.current = next
    setPanelState(next)
    requestAnimationFrame(() => {
      if (next) panelRef.current?.focus()
      else
        (toCard
          ? card.current
          : (document.getElementById(`${last.current}-${order.id}`) ?? card.current)
        )?.focus()
    })
  }
  // When the order changes status its action buttons are replaced; if focus was on one of
  // them it would drop to the body, so the card takes it instead.
  const acted = useRef(false)
  useEffect(() => {
    if (acted.current && (document.activeElement === document.body || !document.activeElement))
      card.current?.focus()
    acted.current = false
  }, [order.status])
  const act = (next: ShopAction) => {
    acted.current = true
    onAction(next)
  }
  const escape = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      setPanel(null)
    }
  }
  const key = () => newRequestId()
  const settled = order.status === 'completed' || order.status === 'reverted'
  const titleKey =
    order.kind === 'purchase'
      ? settled
        ? 'order.purchaseTitle'
        : 'order.purchaseRequestTitle'
      : settled
        ? 'order.saleTitle'
        : 'order.saleRequestTitle'
  const counterPrice = (line: OrderLine) => prices[line.id] ?? line.offered_price ?? line.unit_price
  const counterTotal =
    order.lines.reduce((sum, l) => sum + toCents(counterPrice(l)) * l.quantity, 0) / 100
  const respond = (decision: 'approve' | 'reject') =>
    act({
      kind: 'respond',
      orderId: order.id,
      decision,
      prices: [],
      note: '',
      requestId: key(),
    })
  const declined = counterDeclined(order)
  const short = role === 'player' && gold !== null ? Math.max(0, roundGp(order.total - gold)) : 0
  const variant = orderVariant(order)
  const VariantIcon = variantIcons[variant]
  const variantLabel =
    variant === 'counter'
      ? t(order.kind === 'purchase' ? 'order.kind.counterPurchase' : 'order.kind.counterSale')
      : t(`order.kind.${variant}`)
  return (
    <article
      className={`page-card order-card order-${variant}`}
      ref={card}
      tabIndex={-1}
      aria-labelledby={`order-kind-${order.id} order-${order.id}`}
    >
      <Stack gap="sm">
        <div className="order-head">
          <span className="order-kind" id={`order-kind-${order.id}`}>
            <VariantIcon size={16} aria-hidden="true" />
            {variantLabel}
          </span>
          <OrderStatusBadge status={order.status} role={role} declined={declined} />
        </div>
        <div className="order-heading">
          {/* RYT-074: who placed the order, at a glance. The Player's own are of one character and
              named after the shop, whose picture a face there would seem. Somebody who has left the
              party keeps the initial: their class is not read here. */}
          {role !== 'player' && (
            <PartyFace
              campaignId={campaign.id}
              characterId={order.character.id}
              name={order.character.name}
              path={portraits.get(order.character.id)}
              size={40}
              viewable
            />
          )}
          <div>
            <Title order={3} size="h4" className="user-copy" id={`order-${order.id}`}>
              {role === 'player'
                ? order.shop.name
                : t(titleKey, { character: order.character.name, shop: order.shop.name })}
            </Title>
            <Text size="xs" c="dimmed">
              {formatWhen(order.created_at, i18n.language)}
            </Text>
          </div>
        </div>
        <ul className="rows order-lines">
          {order.lines.map((line) => (
            <li key={line.id} className="rows-line">
              <LineArt line={line} itemOf={itemOf} />
              <span className="rows-words user-copy">
                {t('order.lineItem', { name: lineName(line, i18n.language), count: line.quantity })}
              </span>
              <span className="order-line-price">
                {line.final_price === null && wasPrice(line) !== null && (
                  <>
                    {/* The struck price is visual; the sentence carries it for screen readers. */}
                    <span className="visually-hidden">
                      {line.countered_price !== null
                        ? t('order.counterHint', {
                            asked: gp(askedLinePrice(line)),
                            value: gp(line.countered_price),
                          })
                        : t('order.offerHint', {
                            list: gp(line.unit_price),
                            value: gp(askedLinePrice(line)),
                          })}
                    </span>
                    <del aria-hidden="true">
                      {t('gold.amount', { value: gp(lineGp(wasPrice(line) ?? 0, line.quantity)) })}
                    </del>
                  </>
                )}
                <GoldAmount value={lineGp(effectiveLinePrice(line), line.quantity)} />
              </span>
              {line.reverted_quantity > 0 && (
                <Text size="xs" c="dimmed" className="order-line-note">
                  {t('order.revertedUnits', { count: line.reverted_quantity })}
                </Text>
              )}
            </li>
          ))}
        </ul>
        <GoldFlow order={order} role={role} />
        {order.status === 'reverted' && (
          <Text size="sm">
            {t(
              order.kind === 'purchase'
                ? 'order.refunded'
                : order.pays_stash
                  ? 'order.recoveredStash'
                  : 'order.recovered',
              { value: gp(order.refunded) },
            )}
          </Text>
        )}
        {order.player_note && (
          <Text size="sm" className="user-copy order-note">
            <strong>{t('order.playerNote')}</strong> {order.player_note}
          </Text>
        )}
        {order.dm_note && (
          <Text size="sm" className="user-copy order-note">
            <strong>{t('order.dmNote')}</strong> {order.dm_note}
          </Text>
        )}

        {role === 'dm' && order.status === 'pending' && panel !== 'counter' && (
          <div className="order-actions">
            <Button
              loading={busy}
              leftSection={<CheckCircle2 size={16} aria-hidden="true" />}
              onClick={() => respond('approve')}
            >
              {t('order.approveFor', { value: gp(order.total) })}
            </Button>
            <Button
              id={`counter-${order.id}`}
              variant="light"
              leftSection={<Handshake size={16} aria-hidden="true" />}
              onClick={() => setPanel('counter')}
            >
              {t('order.counter')}
            </Button>
            {confirmReject ? (
              <Group
                gap={4}
                role="group"
                aria-label={t('order.rejectConfirm')}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.stopPropagation()
                    setConfirmReject(false)
                  }
                }}
              >
                <Button
                  variant="light"
                  color="red"
                  loading={busy}
                  onClick={() => {
                    acted.current = true
                    respond('reject')
                  }}
                >
                  {t('order.rejectYes')}
                </Button>
                <Button ref={noRef} variant="subtle" onClick={() => setConfirmReject(false)}>
                  {t('order.rejectNo')}
                </Button>
              </Group>
            ) : (
              <Button
                ref={rejectRef}
                variant="subtle"
                color="red"
                onClick={() => setConfirmReject(true)}
              >
                {t('order.reject')}
              </Button>
            )}
          </div>
        )}
        {panel === 'counter' && (
          <Stack
            gap="sm"
            className="page-card-part"
            ref={panelRef}
            tabIndex={-1}
            role="group"
            aria-label={t('order.counterTitle')}
            onKeyDown={escape}
          >
            <Text size="sm" c="dimmed">
              {t('order.counterHelp')}
            </Text>
            {order.lines.map((line) => (
              <CounterLine
                key={line.id}
                line={line}
                itemOf={itemOf}
                value={counterPrice(line)}
                onChange={(value) => setPrices((prior) => ({ ...prior, [line.id]: value }))}
              />
            ))}
            <Textarea
              label={t('order.noteToPlayer')}
              maxLength={500}
              autosize
              minRows={1}
              value={note}
              onChange={(e) => setNote(e.currentTarget.value)}
            />
            <p className="order-flow" aria-live="polite">
              <span>{t('order.newTotal')}</span>
              <GoldAmount value={counterTotal} size="lg" />
            </p>
            <Group justify="end" gap="xs">
              <Button variant="subtle" onClick={() => setPanel(null)}>
                {t('common.cancel')}
              </Button>
              <Button
                loading={busy}
                onClick={() => {
                  act({
                    kind: 'respond',
                    orderId: order.id,
                    decision: 'counter',
                    prices: order.lines.map((line) => ({
                      lineId: line.id,
                      price: counterPrice(line),
                    })),
                    note,
                    requestId: key(),
                  })
                  setPanel(null, true)
                }}
              >
                {t('order.sendCounterFor', { value: gp(counterTotal) })}
              </Button>
            </Group>
          </Stack>
        )}

        {role === 'dm' && order.status === 'countered' && (
          <Group gap="xs">
            <Button variant="subtle" color="red" loading={busy} onClick={() => respond('reject')}>
              {t('order.withdraw')}
            </Button>
          </Group>
        )}

        {role === 'dm' && order.status === 'completed' && panel !== 'revert' && (
          <Group>
            <Button
              id={`revert-${order.id}`}
              variant="light"
              color="red"
              leftSection={<RotateCcw size={16} aria-hidden="true" />}
              onClick={() => setPanel('revert')}
            >
              {t('order.revert')}
            </Button>
          </Group>
        )}
        {panel === 'revert' && (
          <Stack
            gap="sm"
            className="page-card-part"
            ref={panelRef}
            tabIndex={-1}
            role="group"
            aria-label={t('order.revertTitle')}
            onKeyDown={escape}
          >
            <Text size="sm">
              {t(
                order.kind === 'purchase'
                  ? 'order.revertPurchaseHelp'
                  : order.pays_stash
                    ? 'order.revertStashSaleHelp'
                    : 'order.revertSaleHelp',
                { character: order.character.name, value: gp(order.total) },
              )}
            </Text>
            <Textarea
              label={t('order.noteToPlayer')}
              maxLength={500}
              autosize
              minRows={1}
              value={note}
              onChange={(e) => setNote(e.currentTarget.value)}
            />
            <Group justify="space-between" align="center" wrap="wrap">
              <Button variant="subtle" onClick={() => setPanel(null)}>
                {t('common.cancel')}
              </Button>
              <HoldSeal
                label={t('order.revertSeal', { value: gp(order.total) })}
                hint={t('order.revertHint')}
                confirmLabel={t('order.revertNow')}
                disabled={busy}
                onConfirm={() => {
                  act({ kind: 'revert', orderId: order.id, note, requestId: key() })
                  setPanel(null)
                }}
              >
                <RotateCcw size={22} aria-hidden="true" />
              </HoldSeal>
            </Group>
          </Stack>
        )}

        {declined && role === 'player' && (
          <Text size="sm" className="order-note">
            {t('order.declinedNote')}
          </Text>
        )}
        {error && <OrderError message={error} />}
        {role === 'player' && order.status === 'pending' && (
          <Group gap="xs">
            <TwoStep
              label={t('order.cancel')}
              question={t('order.cancelAsk')}
              yes={t('order.cancelYes')}
              no={t('order.cancelNo')}
              busy={busy}
              onConfirm={() => act({ kind: 'cancel', orderId: order.id })}
            />
          </Group>
        )}
        {role === 'player' && order.status === 'countered' && (
          <Stack gap={6}>
            <Group gap="xs">
              <Button
                loading={busy}
                disabled={short > 0}
                aria-describedby={short > 0 ? `short-${order.id}` : undefined}
                onClick={() =>
                  act({ kind: 'answer', orderId: order.id, accept: true, requestId: key() })
                }
              >
                {t('order.acceptFor', { value: gp(order.total) })}
              </Button>
              <TwoStep
                label={t('order.decline')}
                question={t('order.declineAsk')}
                yes={t('order.declineYes')}
                no={t('order.declineNo')}
                busy={busy}
                onConfirm={() =>
                  act({ kind: 'answer', orderId: order.id, accept: false, requestId: key() })
                }
              />
            </Group>
            {short > 0 && (
              <Text size="sm" className="order-short" id={`short-${order.id}`}>
                {t('order.shortBy', { value: gp(short) })}
              </Text>
            )}
          </Stack>
        )}
      </Stack>
    </article>
  )
}
