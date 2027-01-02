import { formatGp } from '@/shared/lib/money'
import { localizedName } from '@/shared/lib/translations'
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ComponentType,
  type Ref,
} from 'react'
import { Alert, Button, Group, Text, UnstyledButton, VisuallyHidden } from '@mantine/core'
import { Modal } from '@/shared/ui/overlays'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { usePhone } from '@/shared/ui/use-viewport'
import { useReducedMotion } from '@mantine/hooks'
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  Handshake,
  Info,
  Lock,
  LockOpen,
  LoaderCircle,
  Minimize2,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  type CharacterPortrait,
  faceCurse,
  ItemThing,
  Stepper,
  useCampaignPortraits,
  type CatalogueItem,
} from '@/features/inventory'
import { useTradeAction } from '../api'
import {
  formatCountdown,
  offerLines,
  remainingMs,
  sameOffer,
  tradeSlots,
  withLine,
  type OfferLine,
  type Trade,
  type TradeErrorCode,
  type TradeItem,
  type TradeSide,
} from '../domain/trade'
import { lookOf, useItemDetails } from './item-details'
import { ItemPicker } from './item-picker'
import { PartnerItemSheet } from './partner-item-sheet'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import { QuantityTag } from '@/shared/ui/quantity-tag'
import { RarityMark } from '@/shared/ui/rarity-mark'
import '@/shared/ui/wood.css'

/** RYT-269: the partner's face, which the app places here: this feature does not know classes. */
export type PartnerFace = ComponentType<ComponentProps<typeof CharacterPortrait>>

type Draft = { lines: OfferLine[]; gold: number }

/**
 * The barter table: your offer and the partner's, facing each other across two seals.
 * Your edits save immediately (gold is debounced); every saved change reopens both seals.
 */
export function TradeWindow({
  Face,
  campaignId,
  trade,
  items,
  purse,
  now,
  refresh,
  onMinimize,
}: {
  Face: PartnerFace
  campaignId: string
  trade: Trade
  items: TradeItem[]
  purse: number
  now: number
  refresh: () => Promise<Trade | null | undefined>
  onMinimize: () => void
}) {
  const { t, i18n } = useTranslation()
  const phone = usePhone()
  const action = useTradeAction(campaignId)
  const portraits = useCampaignPortraits(campaignId)
  const details = useItemDetails(campaignId)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<TradeErrorCode | null>(null)
  const [picker, setPicker] = useState<{ item: string | null } | null>(null)
  // RYT-109: Mantine closes every open modal on Escape; the window stays while the sheet is up.
  const [itemSheet, setItemSheet] = useState<{ item: TradeItem; quantity: number } | null>(null)
  const reduceMotion = useReducedMotion()
  // State and not refs: the dialog draws its content after its first render.
  const [partnerSide, setPartnerSide] = useState<HTMLElement | null>(null)
  const [foot, setFoot] = useState<HTMLElement | null>(null)
  const slots = useRef<HTMLDivElement>(null)
  // Where focus goes once the picker closes: the slot that opened it, or the slot it filled.
  const focusAfterPicker = useRef<string | null>(null)
  useEffect(() => {
    if (picker || focusAfterPicker.current === null) return
    const target = focusAfterPicker.current
    focusAfterPicker.current = null
    // Wait for the picker's own focus trap to release before moving focus back to the table.
    const id = window.setTimeout(() => {
      const root = slots.current
      const slot =
        root?.querySelector<HTMLElement>(`[data-slot="${CSS.escape(target)}"]`) ??
        root?.querySelector<HTMLElement>('[data-slot="add"]')
      slot?.focus()
    }, 30)
    return () => window.clearTimeout(id)
  }, [picker])
  const openPicker = (item: string | null) => {
    focusAfterPicker.current = item ?? 'add'
    setPicker({ item })
  }
  const [saving, setSaving] = useState(false)
  const revision = useRef(trade.revision)
  useEffect(() => {
    revision.current = trade.revision
  }, [trade.revision])
  const timer = useRef<number | null>(null)
  // A newer revision that cleared every seal means someone changed the offer.
  const anySealed = trade.you.confirmed || trade.partner.confirmed
  const [sealedAt, setSealedAt] = useState<number | null>(anySealed ? trade.revision : null)
  if (anySealed && sealedAt !== trade.revision) setSealedAt(trade.revision)
  const unlocked = !anySealed && sealedAt !== null && trade.revision > sealedAt
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    },
    [],
  )

  const server: Draft = { lines: offerLines(trade.you), gold: trade.you.gold }
  const shown = draft ?? server
  const byId = new Map(items.map((item) => [item.item_id, item]))
  for (const item of trade.you.items) if (!byId.has(item.item_id)) byId.set(item.item_id, item)

  const flush = (next: Draft, attempt = 0) => {
    setSaving(true)
    action.mutate(
      {
        kind: 'offer',
        tradeId: trade.id,
        acting: trade.you.character_id,
        revision: revision.current,
        items: next.lines,
        gold: next.gold,
      },
      {
        onSuccess: () => {
          setSaving(false)
          setDraft(null)
          setError(null)
        },
        onError: async (failure) => {
          // The partner's edit moved the revision: re-apply this side on the fresh revision.
          if (failure.message === 'stale' && attempt < 2) {
            const fresh = await refresh()
            if (fresh) {
              revision.current = fresh.revision
              return flush(next, attempt + 1)
            }
          }
          // RYT-293: a curse that refuses something is told with the refusal.
          if (failure.message === 'cursed')
            for (const line of next.lines)
              await faceCurse(campaignId, line.item_id).catch(() => undefined)
          setSaving(false)
          setDraft(null)
          setError(failure.message as TradeErrorCode)
        },
      },
    )
  }
  const change = (next: Draft, delay = 0) => {
    setDraft(next)
    setError(null)
    if (timer.current !== null) window.clearTimeout(timer.current)
    if (sameOffer(next.lines, server.lines) && next.gold === server.gold) {
      setDraft(null)
      return
    }
    timer.current = window.setTimeout(() => {
      timer.current = null
      flush(next)
    }, delay)
  }
  const pending = saving || draft !== null
  const confirm = () =>
    action.mutate(
      {
        kind: 'confirm',
        tradeId: trade.id,
        acting: trade.you.character_id,
        revision: trade.revision,
      },
      { onError: (failure) => setError(failure.message as TradeErrorCode) },
    )
  const cancel = () =>
    action.mutate(
      { kind: 'cancel', tradeId: trade.id, acting: trade.you.character_id },
      { onError: (failure) => setError(failure.message as TradeErrorCode) },
    )
  // Cancelling ends the trade for both, so it asks again in place; focus rests on the safe choice.
  const [askCancel, setAskCancel] = useState(false)
  const keepRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const ask = (next: boolean) => {
    setAskCancel(next)
    requestAnimationFrame(() => (next ? keepRef.current : cancelRef.current)?.focus())
  }
  // J3-15: "someone no longer has that amount" names who, and which offered stack, when it can.
  const shortStack =
    error === 'quantity'
      ? shown.lines.find((line) => line.quantity > (byId.get(line.item_id)?.quantity ?? 0))
      : undefined
  const shortName = shortStack
    ? localizedName(byId.get(shortStack.item_id) ?? { name: '' }, i18n.language)
    : ''
  const errorText = error
    ? error === 'quantity'
      ? shortStack
        ? t('trade.error.quantityYou', { name: shortName })
        : t('trade.error.quantityPartner', { name: trade.partner.name })
      : t(`trade.error.${error}`)
    : ''
  const left = remainingMs(trade.expires_at, now)
  const partner = trade.partner.name
  const youLabel = t('trade.window.yourOffer')
  const theirLabel = t('trade.window.theirOffer', { name: partner })
  const sealed = trade.you.confirmed && !pending
  const partnerLines = offerLines(trade.partner)
  const partnerUnits = partnerLines.reduce((sum, line) => sum + line.quantity, 0)
  // Phones stack the offers: the peek stands in for the partner's side only until its name is above
  // the foot, so "Bea da" is never read twice.
  const [partnerInView, setPartnerInView] = useState(false)
  useEffect(() => {
    const name = partnerSide?.querySelector('header')
    if (!name || !foot || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      ([entry]) => setPartnerInView(!!entry?.isIntersecting),
      { threshold: 1, rootMargin: `0px 0px -${foot.offsetHeight}px 0px` },
    )
    observer.observe(name)
    return () => observer.disconnect()
  }, [partnerSide, foot])
  // Nothing on either side: there is no deal to accept (the server refuses it too).
  const emptyDeal =
    shown.lines.length === 0 &&
    shown.gold === 0 &&
    partnerLines.length === 0 &&
    trade.partner.gold === 0
  const status: { tone: 'changed' | 'saving' | 'partner' | 'empty'; text: string } = pending
    ? { tone: 'saving', text: t('trade.window.saving') }
    : unlocked
      ? { tone: 'changed', text: t('trade.window.unlocked') }
      : emptyDeal
        ? { tone: 'empty', text: t('trade.window.emptyDeal') }
        : {
            tone: 'partner',
            text: t(
              trade.partner.confirmed
                ? 'trade.window.partnerAccepted'
                : 'trade.window.partnerEditing',
              { name: partner },
            ),
          }
  const StatusIcon =
    status.tone === 'saving'
      ? LoaderCircle
      : status.tone === 'changed'
        ? RefreshCw
        : status.tone === 'empty'
          ? Info
          : null

  return (
    <Modal
      opened
      onClose={onMinimize}
      // Mantine closes every open modal on Escape; while the picker is open only it closes.
      closeOnEscape={!picker && !itemSheet}
      centered
      fullScreen={phone}
      size={1040}
      title={
        <span className="trade-title">
          {/* RYT-074: the partner's face beside the barter table's title. */}
          <Face
            campaignId={campaignId}
            characterId={trade.partner.character_id}
            name={partner}
            path={portraits.get(trade.partner.character_id)}
            size={36}
          />
          <span className="user-copy">{t('trade.window.title', { name: partner })}</span>
        </span>
      }
      closeButtonProps={{
        'aria-label': t('trade.window.minimize'),
        size: 44,
        icon: <Minimize2 size={20} aria-hidden="true" />,
      }}
      classNames={{ content: 'trade-window', body: 'trade-window-body' }}
    >
      <Text size="sm" c="dimmed" className="trade-hint">
        {t('trade.window.hint')}{' '}
        <span className="trade-expiry">
          {t('trade.window.expires', { time: formatCountdown(left) })}
        </span>
      </Text>
      <div className="trade-table" ref={slots}>
        <OfferColumn
          side={trade.you}
          label={youLabel}
          own
          confirmed={sealed}
          byId={byId}
          details={details}
          lines={shown.lines}
          gold={shown.gold}
          purse={purse}
          onSlot={openPicker}
          problemItem={shortStack?.item_id}
          onGold={(gold) => change({ ...shown, gold }, 500)}
        />
        <div className="trade-seam" aria-hidden="true">
          <span className="trade-seal" data-on={sealed || undefined}>
            {sealed ? <Lock size={20} /> : <LockOpen size={20} />}
          </span>
          <ArrowLeftRight size={20} className="trade-seam-arrows" />
          <span className="trade-seal" data-on={trade.partner.confirmed || undefined}>
            {trade.partner.confirmed ? <Lock size={20} /> : <LockOpen size={20} />}
          </span>
        </div>
        <OfferColumn
          ref={setPartnerSide}
          onShowItem={setItemSheet}
          details={details}
          side={trade.partner}
          label={theirLabel}
          confirmed={trade.partner.confirmed}
          byId={new Map(trade.partner.items.map((item) => [item.item_id, item]))}
          lines={partnerLines}
          gold={trade.partner.gold}
        />
      </div>
      <footer className="trade-footer" ref={setFoot}>
        {/* J3-03: the refusal sits right above "Accept", where a phone's sticky footer is. */}
        {error && (
          <Alert color="red" role="alert" className="trade-error">
            {errorText}
          </Alert>
        )}
        {/* Phones stack the offers: keep what the partner gives in view next to "Accept". */}
        <UnstyledButton
          className="btn btn-leather trade-peek"
          data-confirmed={trade.partner.confirmed || undefined}
          data-hidden={partnerInView || undefined}
          aria-label={t('trade.window.peekLabel', { name: partner })}
          onClick={() =>
            partnerSide?.scrollIntoView({
              block: 'start',
              behavior: reduceMotion ? 'auto' : 'smooth',
            })
          }
        >
          <span className="trade-peek-who user-copy">{theirLabel}</span>
          <span className="trade-peek-items">
            {t('trade.window.peekItems', { count: partnerUnits })}
          </span>
          <span className="trade-peek-gold">
            {t('trade.window.gp', { gold: formatGp(trade.partner.gold, i18n.language) })}
          </span>
          <ChevronDown size={18} aria-hidden="true" className="trade-peek-go" />
        </UnstyledButton>
        <div aria-live="polite" className="trade-status" data-tone={status.tone}>
          {StatusIcon && <StatusIcon size={16} aria-hidden="true" className="trade-status-icon" />}
          <span>{status.text}</span>
        </div>
        <div className="trade-footer-actions">
          {askCancel ? (
            <Group
              gap={6}
              role="group"
              aria-label={t('trade.window.cancelAsk')}
              className="trade-cancel-ask"
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.stopPropagation()
                  ask(false)
                }
              }}
            >
              <Text size="sm" fw={600}>
                {t('trade.window.cancelAsk')}
              </Text>
              <Button
                data-mantine-stop-propagation
                variant="light"
                color="red"
                size="md"
                onClick={cancel}
                loading={action.isPending && action.variables?.kind === 'cancel'}
              >
                {t('trade.window.cancelYes')}
              </Button>
              <Button
                ref={keepRef}
                data-mantine-stop-propagation
                variant="subtle"
                size="md"
                onClick={() => ask(false)}
              >
                {t('trade.window.cancelNo')}
              </Button>
            </Group>
          ) : (
            <Button
              ref={cancelRef}
              variant="subtle"
              color="red"
              size="md"
              leftSection={<X size={18} aria-hidden="true" />}
              onClick={() => ask(true)}
            >
              {t('trade.window.cancel')}
            </Button>
          )}
          <Button
            size="lg"
            className="trade-accept"
            data-sealed={sealed || undefined}
            leftSection={
              sealed ? (
                <Check size={20} aria-hidden="true" />
              ) : (
                <Handshake size={20} aria-hidden="true" />
              )
            }
            disabled={pending || trade.you.confirmed || emptyDeal}
            loading={action.isPending && action.variables?.kind === 'confirm'}
            onClick={confirm}
          >
            {trade.you.confirmed
              ? t('trade.window.accepted', { name: partner })
              : t('trade.window.accept')}
          </Button>
        </div>
      </footer>
      {itemSheet && (
        <PartnerItemSheet
          item={itemSheet.item}
          details={details}
          quantity={itemSheet.quantity}
          onClose={() => {
            const id = itemSheet.item.item_id
            setItemSheet(null)
            focusWhenReady(`[data-partner-item="${id}"]`)
          }}
        />
      )}
      {picker && (
        <ItemPicker
          details={details}
          items={items}
          lines={shown.lines}
          initialItem={picker.item}
          onClose={() => setPicker(null)}
          onPick={(itemId, quantity) => {
            setPicker(null)
            change({ ...shown, lines: withLine(shown.lines, itemId, quantity) })
          }}
        />
      )}
    </Modal>
  )
}

function OfferColumn({
  ref,
  side,
  label,
  own,
  confirmed,
  byId,
  details,
  lines,
  gold,
  purse,
  onSlot,
  problemItem,
  onGold,
  onShowItem,
}: {
  ref?: Ref<HTMLElement>
  side: TradeSide
  label: string
  own?: boolean
  confirmed: boolean
  byId: Map<string, TradeItem>
  details?: Map<string, CatalogueItem>
  lines: OfferLine[]
  gold: number
  purse?: number
  onSlot?: (itemId: string | null) => void
  /** An offered stack the server refused for its amount. */
  problemItem?: string
  onGold?: (gold: number) => void
  /** RYT-109: opens the read-only sheet of a partner's item. */
  onShowItem?: (shown: { item: TradeItem; quantity: number }) => void
}) {
  const { t, i18n } = useTranslation()
  const headingId = `trade-side-${own ? 'you' : 'partner'}`
  const state = t(confirmed ? 'trade.window.ready' : 'trade.window.editing')
  return (
    <section
      ref={ref}
      className="trade-side wood"
      data-own={own || undefined}
      data-confirmed={confirmed || undefined}
      aria-labelledby={headingId}
    >
      <header className="trade-side-head">
        <h3 id={headingId} className="trade-side-title user-copy">
          {label}
        </h3>
        <span className="trade-side-state" data-confirmed={confirmed || undefined}>
          {state}
        </span>
      </header>
      <ul
        className="trade-slots"
        aria-label={t('trade.window.slots', { side: label, used: lines.length, total: tradeSlots })}
      >
        {lines.map((line) => {
          const item = byId.get(line.item_id)
          if (!item) return null
          const name = localizedName(item, i18n.language)
          // RYT-109: the partner's item opens a read-only sheet with its picture and text.
          const press = own
            ? {
                'data-slot': line.item_id,
                'data-problem': line.item_id === problemItem || undefined,
                'aria-label': t('trade.window.slotItem', { name, quantity: line.quantity }),
                onClick: () => onSlot?.(line.item_id),
              }
            : {
                'data-partner-item': line.item_id,
                'aria-haspopup': 'dialog' as const,
                'aria-label': t('trade.window.slotPartner', { name, quantity: line.quantity }),
                onClick: () => onShowItem?.({ item, quantity: line.quantity }),
              }
          return (
            <li key={line.item_id}>
              <UnstyledButton className="trade-slot" {...press}>
                <span className="trade-slot-art">
                  <ItemThing item={lookOf(item, details)} size={72} glow />
                  <QuantityTag value={line.quantity} className="trade-slot-quantity" />
                </span>
                <span className="trade-slot-name user-copy">{name}</span>
                <RarityMark rarity={item.rarity} sealed={item.unidentified} iconOnly />
              </UnstyledButton>
            </li>
          )
        })}
        {own && lines.length < tradeSlots && (
          <li>
            <UnstyledButton data-slot="add" className="trade-slot" onClick={() => onSlot?.(null)}>
              <span className="trade-slot-place">
                <Plus size={24} aria-hidden="true" />
              </span>
              <span className="trade-slot-name">{t('trade.window.addItem')}</span>
            </UnstyledButton>
          </li>
        )}
      </ul>
      {!own && lines.length === 0 && (
        <p className="trade-side-nothing">{t('trade.window.partnerNothing')}</p>
      )}
      <div className="trade-gold">
        <CoinsGlyph size={22} aria-hidden="true" />
        {own && onGold ? (
          <>
            <Stepper
              hideLabel
              value={gold}
              min={0}
              max={purse ?? 0}
              label={t('trade.window.goldInput')}
              lessLabel={t('trade.window.goldLess')}
              moreLabel={t('trade.window.goldMore')}
              maxMessage={t('trade.window.goldOnlyHave', {
                gold: formatGp(purse ?? 0, i18n.language),
              })}
              onChange={(next) => onGold(next ?? 0)}
              decimalScale={2}
              pad
              required
              longPress
            />
            <span className="trade-purse">
              {t('trade.window.goldPurse', { gold: formatGp(purse ?? 0, i18n.language) })}
            </span>
          </>
        ) : (
          <span className="trade-gold-value">
            <VisuallyHidden>{t('trade.window.goldOf', { name: side.name })}: </VisuallyHidden>
            {t('trade.window.gp', { gold: formatGp(gold, i18n.language) })}
          </span>
        )}
      </div>
    </section>
  )
}
