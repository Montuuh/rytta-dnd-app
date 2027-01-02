import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ActionIcon,
  Alert,
  Button,
  Checkbox,
  CloseButton,
  Drawer,
  Text,
  TextInput,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, Link2, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { useUndoNotice } from '@/features/economy'
import {
  catalogueQuery,
  lootFailures,
  lootPeopleQuery,
  NoCharacters,
  Sack,
  useLootDelivery,
} from '@/features/inventory'
import { groupLots, pickLots, useStash } from '@/features/stash'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { LoadError } from '@/shared/ui/load-error'
import { useCartWords, type LootAsk } from '@/shared/ui/loot-context'
import { DrawerRoot } from '@/shared/ui/overlays'
import { ignoreSecondTap } from '@/shared/ui/second-tap'
import { useBackToClose } from '@/shared/ui/use-back-to-close'
import { usePhone } from '@/shared/ui/use-viewport'
import { useCart, type Prepared } from '../data/cart-store'
import {
  addBatch,
  allocationsOf,
  byPerson,
  canUndo,
  emptyCart,
  fitted,
  goldIn,
  goldOf,
  isEmpty,
  mostAllocations,
  setGold,
  unitsOf,
  unsent,
  type Cart,
  type GoldSource,
  type Writing,
} from '../domain/cart'
import { BatchPicker, type Deleting } from './batches'
import { CartList, EmptyCart } from './cart-list'
import { GoldView } from './gold-view'
import { useGp, useNames, type Shelf } from './names'
import { useSecrets } from './use-secrets'
import { Pick, type Source } from './pick'
import { startWriting, usePromise } from './writing'
import './cart.css'

type View = 'pick' | 'cart' | 'batch' | GoldSource
/** Where it opens. One cart pays one promise: another has to wait, and the same one is already there. */
function arrive(ask: LootAsk, cart: Cart) {
  const asked = ask.gold?.promiseId
  const paying = cart.pays?.promiseId
  if (asked && paying)
    return asked === paying
      ? { view: 'gold' as View, prefill: undefined, other: false }
      : { view: 'cart' as View, prefill: undefined, other: true }
  return { view: (ask.gold ? 'gold' : 'pick') as View, prefill: ask.gold, other: false }
}

/**
 * RYT-273: the loot cart. On a phone, what can be handed out and then the cart; on a tablet the two side
 * by side. It is kept on the device until it is delivered or emptied, and one press delivers it whole.
 */
export function CartDrawer({
  campaignId,
  ask,
  onDelivered,
  onClose,
}: {
  campaignId: string
  /** How it was asked for; asked again while it is open, it goes there. */
  ask: LootAsk
  onDelivered: () => void
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const phone = usePhone()
  const userId = useAuth().state.user!.id
  const roster = useQuery(lootPeopleQuery(userId, campaignId))
  const catalogue = useQuery(catalogueQuery(userId, campaignId))
  const stash = useStash(campaignId)
  const kept = useCart(userId, campaignId)
  const delivery = useLootDelivery<Prepared>(campaignId, 'loot', kept.unanswered)
  const announce = useUndoNotice(campaignId)
  const words = useCartWords()
  const gp = useGp()
  const { held } = delivery
  const cart = held?.cart ?? kept.cart
  // On its way, or without an answer: what was sent is what there is until it is known.
  const locked = delivery.pending || delivery.failure === 'lost'

  const [asked, setAsked] = useState(ask)
  const [first] = useState(() => arrive(ask, cart))
  const [view, setView] = useState<View>(held ? 'cart' : first.view)
  const [source, setSource] = useState<Source>(ask.from === 'stash' ? 'stash' : 'store')
  const [prefill, setPrefill] = useState(first.prefill)
  // A second promise was asked for: said beside the one it pays.
  const [other, setOther] = useState(first.other)
  const [touched, setFaces] = useState<string[] | null>(null)
  // Gold being written is kept while the DM goes back to look at something.
  const [writing, setWriting] = useState<Partial<Record<GoldSource, Writing>>>({})
  if (asked !== ask) {
    setAsked(ask)
    if (!locked) {
      const next = arrive(ask, cart)
      setView(next.view)
      setPrefill(next.prefill)
      setOther(next.other)
      if (next.prefill) setWriting({})
      if (ask.from) setSource('stash')
    }
  }
  const [saving, setSaving] = useState(Boolean(held?.batch))
  const [batchName, setBatchName] = useState(held?.batch ?? '')
  const [emptied, setEmptied] = useState<Cart | null>(null)
  const [query, setQuery] = useState('')
  const [deleting, setDeleting] = useState<Deleting | null>(null)

  const content = useRef<HTMLDivElement>(null)
  const failureLine = useRef<HTMLDivElement>(null)
  // The pressed button went busy and dropped focus: the failure is where the keyboard is, and Retry is
  // the next stop.
  const { failedAt } = delivery
  useEffect(() => {
    if (failedAt) failureLine.current?.focus()
  }, [failedAt])
  // Nothing under the finger that opened it is pressed by the second tap.
  useEffect(() => ignoreSecondTap(), [])

  const people = useMemo(() => roster.data ?? [], [roster.data])
  // Nobody in particular is the stash; with one character there is no group to keep things for.
  const faces = touched ?? (people.length === 1 ? [people[0]!.id] : [])
  const shelf = useMemo<Shelf>(
    () => ({
      items: new Map(
        (catalogue.data ?? []).filter((item) => !item.archived).map((item) => [item.id, item]),
      ),
      piles: new Map(
        groupLots(stash.data?.lots ?? [], i18n.language).map((pile) => [pile.key, pile]),
      ),
      people,
    }),
    [catalogue.data, stash.data?.lots, i18n.language, people],
  )
  const { nameOf, whoOf } = useNames(shelf)
  const { secrets, dialog: secretDialog } = useSecrets(campaignId)
  const purse = stash.data?.gold ?? null
  const usesStash = Object.keys(cart.purse).length > 0 || cart.lines.some((l) => 'pile' in l.thing)
  const usesStore = cart.lines.some((line) => 'item' in line.thing)
  const known = Boolean(roster.data && (!usesStore || catalogue.data) && (!usesStash || stash.data))
  const promise = usePromise(campaignId, cart.pays?.promiseId ?? null)
  const settled = promise === null ? cart.pays?.promiseId : promise && promise.status !== 'open'
  const there = known
    ? fitted(cart, {
        items: new Set(shelf.items.keys()),
        people: new Set(people.map((person) => person.id)),
        piles: new Map([...shelf.piles].map(([key, pile]) => [key, pile.quantity])),
        purse: purse ?? 0,
      })
    : cart
  // A promise paid or taken back meanwhile cannot be paid again.
  const possible =
    settled && there.pays ? { ...there, pays: { ...there.pays, promiseId: null } } : there
  const changed = !locked && possible !== cart

  const change = (next: (cart: Cart) => Cart) => {
    if (locked) return
    delivery.edited()
    setEmptied(null)
    setOther(false)
    kept.update(next)
  }
  const go = (next: View) => {
    ignoreSecondTap()
    setView(next)
    // The control that was pressed leaves with its view: the keyboard goes to the head of the new one.
    // Back among the things it is where one goes on: the way to the cart, or the first of the list.
    const heads =
      next !== 'pick'
        ? ['.cart-back']
        : [...(phone ? ['.cart-see:not(:disabled)'] : []), '.cart-rows .rows-press']
    focusWhenReady(
      () => {
        for (const head of heads) {
          const found = content.current?.querySelector<HTMLElement>(head)
          if (found) return found
        }
        return null
      },
      { leaving: null, preventScroll: true },
    )
  }
  /** The gold still being written forgets the promise too. */
  const untie = () =>
    setWriting(({ gold, purse }) => ({
      purse,
      gold: gold && { ...gold, pays: gold.pays && { ...gold.pays, promiseId: null } },
    }))
  /** The line that takes the place of the one taken out, or the last. */
  const nextLine = () => {
    const keys = () => [
      ...(content.current?.querySelectorAll<HTMLElement>(
        '.cart-line-units .amount-step:first-child',
      ) ?? []),
    ]
    const before = keys()
    const place = Math.max(0, before.indexOf(document.activeElement as HTMLElement))
    focusWhenReady(
      () => {
        const after = keys()
        if (after.length === before.length) return null
        return (
          after[Math.min(place, after.length - 1)] ??
          content.current?.querySelector<HTMLElement>('.cart-owner-gold, .cart-none p')
        )
      },
      { leaving: null },
    )
  }
  /** What was pressed goes with what it did: the keyboard stays in the cart. */
  const stay = (...heads: string[]) =>
    focusWhenReady(
      () => {
        for (const head of heads) {
          const found = content.current?.querySelector<HTMLElement>(head)
          if (found) return found
        }
        return null
      },
      { leaving: null, preventScroll: true },
    )
  const left = {
    gold: unsent(writing.gold, cart.gold),
    purse: unsent(writing.purse, cart.purse),
  }
  const waits = [left.gold, left.purse].filter((more) => more !== null)
  const missing = waits.includes(0) ? 0 : waits.reduce((sum, more) => sum + more, 0)
  const back = () => {
    if (deleting) return setDeleting(null)
    setPrefill(undefined)
    go('pick')
  }
  // On a tablet the cart is always beside the rest.
  const shown: View = !phone && view === 'cart' ? 'pick' : view
  // "Dar oro" with nothing else in the cart is only that: leaving it leaves the cart.
  const alone = Boolean(ask.gold) && view === 'gold' && isEmpty(cart)
  const inner = shown !== 'pick' && !locked && !alone
  // Each step is one of the phone's Back too.
  useBackToClose(inner, back)
  useBackToClose(inner && deleting !== null, () => setDeleting(null))
  const close = () => {
    if (delivery.busy()) return
    if (inner) back()
    else onClose()
  }

  const allocations = allocationsOf(
    cart,
    (item) => shelf.items.get(item)?.revision ?? -1,
    (key) => {
      const pile = shelf.piles.get(key)
      return pile ? pickLots(pile, pile.quantity) : []
    },
  )
  const canSave = cart.lines.some((line) => 'item' in line.thing)
  const batch = saving && canSave ? batchName.trim() : null
  const tooMany = allocations.length > mostAllocations
  const failure = delivery.failure ? lootFailures[delivery.failure] : null
  const total = words(unitsOf(cart), goldIn(cart))
  // On a tablet the cart is in sight while gold is being written: what is not in it yet would stay behind.
  const writes = !phone && !locked && (view === 'gold' || view === 'purse')
  const ready = known && !isEmpty(cart) && !changed && !tooMany && batch !== '' && !writes
  const told = () =>
    byPerson(cart, people)
      .map((own) =>
        t('loot.toOne', {
          who: whoOf(own.to),
          what: [
            ...own.lines.map((line) =>
              line.quantity > 1
                ? t('loot.several', { name: nameOf(line.thing), n: line.quantity })
                : nameOf(line.thing),
            ),
            ...(own.gold + own.purse > 0 ? [gp(own.gold + own.purse)] : []),
          ].join(', '),
        }),
      )
      .join('. ')
  const deliver = async () => {
    if (!ready && delivery.failure !== 'lost') return
    const screen = held ?? {
      cart,
      batch,
      told: t(canUndo(cart) ? 'lootCart.goldDone' : 'loot.deliveredLine', { summary: told() }),
    }
    const id = await delivery.send({ allocations, name: batch, gold: goldOf(cart) }, screen)
    if (!id) return
    kept.update(() => emptyCart)
    setWriting({})
    if (canUndo(screen.cart)) announce({ group_id: id }, screen.told)
    else notifications.show({ message: <span className="user-copy">{screen.told}</span> })
    ignoreSecondTap()
    onDelivered()
    onClose()
  }

  const load = (query: {
    isPending: boolean
    isError: boolean
    error: unknown
    refetch: () => unknown
  }) =>
    query.isPending ? (
      <Text role="status">{t('common.loading')}</Text>
    ) : (
      query.isError && (
        <LoadError look="line" error={query.error} onRetry={() => void query.refetch()} />
      )
    )
  const titles: Record<View, string> = {
    pick: t('loot.open'),
    cart: t('lootCart.title'),
    batch: t('loot.saved'),
    gold: t('lootCart.gold.title'),
    purse: t('lootCart.gold.titlePurse'),
  }
  const backKey = (
    <ActionIcon
      variant="subtle"
      size={44}
      className="cart-back"
      aria-label={t('common.back')}
      onClick={back}
    >
      <ChevronLeft size={22} aria-hidden="true" />
    </ActionIcon>
  )

  const half: ReactNode = !roster.data ? (
    <div className="cart-scroll">{load(roster)}</div>
  ) : shown === 'batch' ? (
    <div className="cart-scroll">
      <BatchPicker
        campaignId={campaignId}
        deleting={deleting}
        onDeleting={setDeleting}
        onPick={async (saved) => {
          // A lot was saved with things, not with what they seem: each one with a secret is asked about here too.
          const goes = new Map<string, string | null>()
          for (const { definition_id: id } of saved) {
            const item = shelf.items.get(id)
            if (item && !goes.has(id)) goes.set(id, (await secrets.ask(item))?.id ?? null)
          }
          const left = [...goes].filter(([, to]) => to === null).map(([id]) => nameOf({ item: id }))
          if (left.length > 0)
            notifications.show({ message: t('secret.loot.left', { names: left.join(', ') }) })
          change((now) =>
            addBatch(
              now,
              saved.flatMap((line) => {
                const id = goes.has(line.definition_id)
                  ? goes.get(line.definition_id)
                  : line.definition_id
                return id ? [{ ...line, definition_id: id }] : []
              }),
            ),
          )
          go(phone ? 'cart' : 'pick')
        }}
      />
    </div>
  ) : shown === 'gold' || shown === 'purse' ? (
    <GoldView
      key={shown}
      campaignId={campaignId}
      source={shown}
      cart={cart}
      people={people}
      purse={purse}
      written={
        writing[shown] ?? startWriting(shown, cart, people, shown === 'gold' ? prefill : undefined)
      }
      onWrite={(next) => setWriting((before) => ({ ...before, [shown]: next }))}
      onKeep={(gold, more) => {
        change((now) => setGold(now, shown, gold, more))
        setPrefill(undefined)
        setWriting((before) => ({ ...before, [shown]: undefined }))
        go(phone && Object.keys(gold).length > 0 ? 'cart' : 'pick')
      }}
    />
  ) : (
    <Pick
      campaignId={campaignId}
      cart={cart}
      shelf={shelf}
      purse={purse ?? 0}
      first={ask.item}
      faces={faces}
      onFaces={setFaces}
      source={source}
      onSource={setSource}
      unsentGold={left}
      query={query}
      onQuery={setQuery}
      waiting={catalogue.data ? null : load(catalogue)}
      onChange={change}
      onGold={go}
      secrets={secrets}
      onBatch={() => go('batch')}
    />
  )
  const right = (
    <div className="cart-side">
      <div className="cart-scroll">
        {isEmpty(cart) ? (
          <EmptyCart
            onRestore={
              emptied
                ? () => {
                    kept.update(() => emptied)
                    setEmptied(null)
                    stay('.cart-line .amount-step', '.cart-owner-gold')
                  }
                : undefined
            }
          />
        ) : (
          <CartList
            campaignId={campaignId}
            cart={cart}
            possible={known ? possible : cart}
            shelf={shelf}
            locked={locked}
            onChange={change}
            onGold={go}
            onTaken={nextLine}
          >
            {(promise || settled || cart.reason) && (
              <div className="cart-told">
                {(promise || settled) && (
                  <div className="cart-tie">
                    <Link2 size={16} aria-hidden="true" />
                    <span className="user-copy">
                      {promise &&
                        t('lootCart.pays', {
                          amount: promise.gold === null ? '' : gp(promise.gold),
                          quest: promise.quest_title ?? t('gold.promise.noQuest'),
                        })}{' '}
                      {settled && <span className="cart-line-gone">{t('lootCart.settled')}</span>}
                    </span>
                    <ActionIcon
                      variant="subtle"
                      size={44}
                      aria-label={t('lootCart.untie')}
                      disabled={locked}
                      onClick={() => {
                        change((now) => ({
                          ...now,
                          pays: now.pays && { ...now.pays, promiseId: null },
                        }))
                        untie()
                        stay('.cart-owner-gold')
                      }}
                    >
                      <X size={18} aria-hidden="true" />
                    </ActionIcon>
                  </div>
                )}
                {cart.reason && (
                  <p className="user-copy">{t('lootCart.why', { reason: cart.reason })}</p>
                )}
              </div>
            )}
            <div className="cart-more">
              {canSave && (
                <Checkbox
                  label={t('lootCart.save')}
                  checked={saving}
                  disabled={locked}
                  onChange={(event) => {
                    delivery.edited()
                    setSaving(event.currentTarget.checked)
                  }}
                />
              )}
              {canSave && saving && (
                <TextInput
                  label={t('loot.name')}
                  maxLength={80}
                  value={batchName}
                  disabled={locked}
                  onChange={(event) => {
                    delivery.edited()
                    setBatchName(event.currentTarget.value)
                  }}
                />
              )}
              <Button
                variant="subtle"
                className="cart-clear"
                disabled={locked}
                onClick={() => {
                  delivery.edited()
                  kept.update(() => emptyCart)
                  setWriting({})
                  setEmptied(cart)
                  stay('.cart-none button')
                }}
              >
                {t('lootCart.clear')}
              </Button>
            </div>
          </CartList>
        )}
      </div>
      {!isEmpty(cart) && (
        <div className="cart-foot">
          {!known && !locked && (load(roster) || (usesStore && load(catalogue)) || load(stash))}
          {changed && !failure && (
            <div className="cart-changed" role="alert">
              <p>{t('lootCart.changed')}</p>
              <Button
                variant="default"
                onClick={() => {
                  change(() => possible)
                  if (settled) untie()
                  stay('.cart-deliver:not(:disabled)', '.cart-none p')
                }}
              >
                {t('lootCart.fit')}
              </Button>
            </div>
          )}
          {tooMany && !failure && <p className="cart-why">{t('loot.tooMany')}</p>}
          {other && (
            <p className="cart-why" role="alert">
              {t('lootCart.paysOther')}
            </p>
          )}
          {!writes && !locked && waits.length > 0 && (
            <p className="cart-why">
              {missing > 0
                ? t('lootCart.unsentHere', { amount: gp(missing) })
                : t('lootCart.changesHere')}
            </p>
          )}
          {writes && <p className="cart-why">{t('lootCart.goldFirst')}</p>}
          {batch === '' && !changed && <p className="cart-why">{t('loot.needsName')}</p>}
          {failure && (
            <Alert ref={failureLine} tabIndex={-1} role="alert" color="red">
              {t(failure.text)}
            </Alert>
          )}
          <Button
            size="md"
            fullWidth
            className="cart-deliver"
            variant={writes ? 'default' : 'filled'}
            loading={delivery.pending}
            disabled={delivery.failure !== 'lost' && (!ready || Boolean(failure?.blocks))}
            onClick={() => void deliver()}
          >
            {failure && !failure.blocks
              ? t('common.retry')
              : t('lootCart.deliver', { what: total })}
          </Button>
        </div>
      )}
    </div>
  )

  return (
    <DrawerRoot
      opened
      onClose={close}
      returnFocus={false}
      position={phone ? 'bottom' : 'right'}
      size={phone ? '92%' : 'min(60rem, 94vw)'}
      closeOnEscape={!delivery.pending}
      closeOnClickOutside={!delivery.pending}
    >
      <Drawer.Overlay />
      <Drawer.Content className="cart-drawer" ref={content}>
        <Drawer.Header className="cart-head">
          {phone && shown !== 'pick' && !locked && backKey}
          <Drawer.Title className="cart-title">{titles[phone ? shown : 'pick']}</Drawer.Title>
          <CloseButton
            size={44}
            aria-label={t('common.close')}
            disabled={delivery.pending}
            onClick={onClose}
          />
        </Drawer.Header>
        <Drawer.Body className="cart-body">
          {secretDialog}
          {roster.data?.length === 0 && !locked ? (
            <div className="cart-nobody">
              <NoCharacters campaignId={campaignId} />
            </div>
          ) : phone ? (
            shown === 'cart' ? (
              right
            ) : (
              <>
                {half}
                {shown === 'pick' && (
                  <div className="cart-bar">
                    <span className="cart-face" aria-hidden="true">
                      <Sack />
                    </span>
                    <span className="cart-bar-words" role="status">
                      <b>{t('lootCart.title')}</b>
                      <span>{total ?? t('lootCart.empty')}</span>
                    </span>
                    <Button
                      className="cart-see"
                      variant={total ? 'filled' : 'default'}
                      disabled={!total}
                      onClick={() => go('cart')}
                    >
                      {t('lootCart.see')}
                    </Button>
                  </div>
                )}
              </>
            )
          ) : (
            <>
              <div className="cart-left" inert={locked || undefined}>
                {shown !== 'pick' && (
                  <div className="cart-panel-head">
                    {backKey}
                    <h3>{titles[shown]}</h3>
                  </div>
                )}
                {half}
              </div>
              <section className="cart-right" aria-labelledby="cart-right-title">
                <h3 id="cart-right-title" className="cart-panel-title">
                  {t('lootCart.title')}
                </h3>
                {right}
              </section>
            </>
          )}
        </Drawer.Body>
      </Drawer.Content>
    </DrawerRoot>
  )
}
