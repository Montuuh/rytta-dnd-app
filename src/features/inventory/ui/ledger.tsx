import { localizedName } from '@/shared/lib/translations'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Anchor, Button, Loader, Text, UnstyledButton } from '@mantine/core'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Undo2 } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { showsData, StaleLine } from '@/features/campaigns'
import { formatGp } from '@/shared/lib/money'
import { signed } from '@/shared/lib/signed'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { LoadError } from '@/shared/ui/load-error'
import { tabRow } from '@/shared/ui/tab-row'
import { ledgerQuery, pricedOrdersQuery } from '../api'
import {
  attunementMark,
  revealMark,
  stashSide,
  undoRemainingMs,
  type InventoryEvent,
  type ItemDefinition,
  type ItemStack,
} from '../domain/item'
import {
  dayOf,
  ledgerDays,
  ledgerFilters,
  priceOf,
  wornOutcome,
  type DayRow,
  type LedgerFilter,
} from '../domain/ledger'
import { ItemThing } from './item-thing'
import { StartingKitUndo } from './starting-kit-undo'
import { BackpackGlyph } from '@/shared/ui/glyphs/drawings/backpack'
import { ChestGlyph } from '@/shared/ui/glyphs/drawings/chest'
import { LeatherArmorGlyph } from '@/shared/ui/glyphs/drawings/leather-armor'
import '@/shared/ui/rows.css'
import './item-card.css'
import './log.css'

const day = 24 * 60 * 60 * 1000

/**
 * What happened to the things of a character, by days, a ruled line each (RYT-292): how many came or went, what
 * a purchase cost, and the changes of equipment of a moment together. What can be undone says for how long.
 */
export function Ledger({
  stacks,
  definitions,
  dm,
  userId,
  actorName,
  ordersHref,
  pending,
  onUndo,
  character,
}: {
  stacks: Map<string, ItemStack>
  definitions: Map<string, ItemDefinition>
  dm: boolean
  userId: string
  actorName: (id: string | null) => string
  /** Where a purchase, sale or revert is itemised. */
  ordersHref: string
  pending: boolean
  onUndo: (event: InventoryEvent) => void
  /** Whose ledger it is: the DM undoes a starting kit from its line (RYT-247). */
  character: { campaignId: string; id: string; name: string }
}) {
  const { t, i18n } = useTranslation()
  const [now, setNow] = useState(() => Date.now())
  const [filter, setFilter] = useState<LedgerFilter>('all')
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [])
  const ledger = useInfiniteQuery(ledgerQuery(userId, character.campaignId, character.id, filter))
  const root = useRef<HTMLDivElement>(null)
  const events = useMemo(() => ledger.data?.pages.flat() ?? [], [ledger.data])
  const bought = events.some((event) => event.kind === 'purchase' || event.kind === 'sale')
  const orders = useQuery({
    ...pricedOrdersQuery(userId, character.campaignId, character.id),
    enabled: bought,
  })
  const days = useMemo(() => ledgerDays(events), [events])

  const dayTitle = (key: string) =>
    key === dayOf(now)
      ? t('ledger.today')
      : key === dayOf(now - day)
        ? t('ledger.yesterday')
        : new Date(`${key}T12:00:00`).toLocaleDateString(i18n.language, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            ...(key.slice(0, 4) !== dayOf(now).slice(0, 4) && { year: 'numeric' }),
          })
  const time = (at: string) =>
    new Date(at).toLocaleTimeString(i18n.language, { timeStyle: 'short' })
  const named = (id: unknown) => {
    const definition = definitions.get(String(id ?? ''))
    return definition ? localizedName(definition, i18n.language) : t('inventory.ledger.unknownItem')
  }
  const listed = (ids: string[]) =>
    new Intl.ListFormat(i18n.language, { type: 'conjunction' }).format(ids.map(named))

  const line = (row: DayRow) => {
    if (row.type === 'kit') {
      const first = row.events[0]!
      return (
        <li
          key={`kit-${row.kitId}-${row.phase}`}
          className="rows-line ledger-entry kind-kit"
          data-undone={row.undone || undefined}
        >
          <span className="rows-face log-face" aria-hidden="true">
            <BackpackGlyph size={26} />
          </span>
          <div className="rows-words log-words">
            <Text size="sm" className="user-copy">
              {t(
                row.phase === 'grant'
                  ? 'inventory.ledger.startingKit'
                  : 'inventory.ledger.startingKitUndo',
                { count: row.units, actor: actorName(first.actor_id) },
              )}
              {row.undone && <span className="log-undone"> · {t('inventory.ledger.undone')}</span>}
            </Text>
            <Text size="xs" c="dimmed">
              {time(first.created_at)}
            </Text>
            {dm && row.phase === 'grant' && (
              <StartingKitUndo
                campaignId={character.campaignId}
                characterId={character.id}
                characterName={character.name}
                kitId={row.kitId}
              />
            )}
          </div>
        </li>
      )
    }
    if (row.type === 'worn' && row.events.length > 1) {
      const { on, off } = wornOutcome(row)
      const shown = definitions.get(on[0] ?? off[0] ?? '')
      const what =
        on.length > 0
          ? [
              t('ledger.changeOn', { names: listed(on) }),
              ...(off.length > 0 ? [t('ledger.changeOff', { names: listed(off) })] : []),
            ].join('; ')
          : off.length > 0
            ? t('ledger.changeOnlyOff', { names: listed(off) })
            : t('ledger.changeBack')
      return (
        <li key={row.events[0]!.id} className="rows-line ledger-entry kind-worn">
          <span className="rows-face log-face" aria-hidden="true">
            {shown ? <ItemThing item={shown} size={44} /> : <LeatherArmorGlyph size={26} />}
          </span>
          <div className="rows-words log-words">
            <Text size="sm" className="user-copy">
              {actorName(row.actorId)}: {what}
            </Text>
            <Text size="xs" c="dimmed">
              {time(row.events[0]!.created_at)}
            </Text>
          </div>
        </li>
      )
    }
    const event = row.type === 'worn' ? row.events[0]! : row.event
    const stack = stacks.get(event.item_id)
    // What the row was about then: its stack may be another item since (RYT-224).
    const definitionId =
      (event.after_value.definition_id as string | undefined) ?? stack?.definition_id
    const definition = definitionId ? definitions.get(definitionId) : undefined
    const side = stashSide(event)
    const mark = attunementMark(event)
    const found = revealMark(event)
    const remaining = undoRemainingMs(event, now, dm, userId)
    const name = named(definitionId)
    const price = priceOf(event, orders.data ?? [])
    const traded = event.kind === 'purchase' || event.kind === 'sale' || event.kind === 'revert'
    return (
      <li
        key={event.id}
        className={`rows-line ledger-entry kind-${event.kind}`}
        data-undone={event.undone_by ? true : undefined}
      >
        <span className="rows-face log-face" aria-hidden="true">
          {definition ? (
            <ItemThing item={definition} image={stack?.image_path} size={44} />
          ) : (
            <ChestGlyph size={26} />
          )}
        </span>
        <div className="rows-words log-words">
          <Text size="sm" className="user-copy">
            {found
              ? t(`ledger.reveal.${found}`, {
                  name,
                  was: named(String(event.after_value.was ?? '')),
                })
              : mark
                ? t(
                    mark === 'ended'
                      ? 'ledger.attunementEnded'
                      : event.after_value.rested
                        ? 'ledger.attunedRest'
                        : 'ledger.attuned',
                    { actor: actorName(event.actor_id), name },
                  )
                : t(side ? `stash.ledger.${side}` : `inventory.ledger.${event.kind}`, {
                    actor: actorName(event.actor_id),
                    name,
                    amount: Math.abs(event.quantity_delta),
                  })}
            {event.undone_by && (
              <span className="log-undone"> · {t('inventory.ledger.undone')}</span>
            )}
          </Text>
          <Text size="xs" c="dimmed">
            {time(event.created_at)}
            {price &&
              ` · ${t('ledger.at', {
                shop: price.shop,
                gold: t('gold.amount', { value: formatGp(price.gold, i18n.language) }),
              })}`}
            {traded && (
              <>
                {' · '}
                <Anchor component={Link} to={ordersHref} size="xs" className="ledger-orders-link">
                  {t('inventory.ledger.seeOrders')}
                </Anchor>
              </>
            )}
          </Text>
        </div>
        {event.quantity_delta !== 0 && (
          <span className="rows-value log-count" aria-hidden="true">
            {signed(event.quantity_delta)}
          </span>
        )}
        {remaining > 0 && (
          <UnstyledButton
            className="btn btn-leather undo-button"
            disabled={pending}
            onClick={() => onUndo(event)}
            aria-label={
              Number.isFinite(remaining)
                ? t('inventory.ledger.undoTimed', {
                    name,
                    minutes: Math.ceil(remaining / 60_000),
                  })
                : t('inventory.ledger.undoAny', { name })
            }
          >
            <Undo2 size={16} aria-hidden="true" />
            <span aria-hidden="true" className="tabular">
              {Number.isFinite(remaining)
                ? t('inventory.undo.short', { minutes: Math.ceil(remaining / 60_000) })
                : t('inventory.undo.action')}
            </span>
          </UnstyledButton>
        )}
      </li>
    )
  }

  // The first of the new lines takes the keyboard: the button may be gone with the last page.
  const more = async () => {
    if (ledger.isFetchingNextPage) return
    const lines = () => root.current?.querySelectorAll<HTMLElement>('.ledger-entry') ?? []
    const had = lines().length
    const read = await ledger.fetchNextPage()
    if (read.isError) return
    const arrived = performance.now()
    focusWhenReady(() => {
      const now = lines()
      // The page may be read and not drawn yet; one that adds no line leaves the keyboard on the last.
      const next = now[had] ?? (performance.now() - arrived > 500 ? now[now.length - 1] : null)
      if (next) next.tabIndex = -1
      return next
    })
  }

  return (
    <div className="ledger" ref={root}>
      <div
        ref={tabRow}
        className="key-strip"
        data-grow=""
        role="group"
        aria-label={t('ledger.filter')}
      >
        {ledgerFilters.map((value) => (
          <UnstyledButton
            key={value}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {t(`ledger.filter.${value}`)}
          </UnstyledButton>
        ))}
      </div>
      {!ledger.isFetchNextPageError && <StaleLine queries={[ledger]} />}
      {ledger.isPending && <Text role="status">{t('common.loading')}</Text>}
      {!showsData(ledger) && ledger.isError && (
        <LoadError error={ledger.error} onRetry={() => void ledger.refetch()} />
      )}
      {ledger.data && events.length === 0 && (
        <Text c="dimmed" className="ledger-empty">
          {t(filter === 'all' ? 'inventory.ledger.empty' : 'ledger.none')}
        </Text>
      )}
      {days.map((one) => (
        <section key={one.day} aria-labelledby={`ledger-${one.day}`}>
          <h2 id={`ledger-${one.day}`} className="ledger-day">
            {dayTitle(one.day)}
          </h2>
          <ol className="rows log" aria-labelledby={`ledger-${one.day}`}>
            {one.rows.map(line)}
          </ol>
        </section>
      ))}
      {ledger.isFetchNextPageError && (
        <Text c="var(--danger)" role="alert" size="sm">
          {t('ledger.moreFailed')}
        </Text>
      )}
      {ledger.hasNextPage && (
        <Button
          variant="default"
          className="log-more"
          aria-busy={ledger.isFetchingNextPage}
          aria-disabled={ledger.isFetchingNextPage || undefined}
          leftSection={ledger.isFetchingNextPage ? <Loader size={16} /> : undefined}
          onClick={() => void more()}
        >
          {t(ledger.isFetchNextPageError ? 'common.retry' : 'ledger.more')}
        </Button>
      )}
    </div>
  )
}
