import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  ActionIcon,
  Button,
  SegmentedControl,
  Text,
  TextInput,
  UnstyledButton,
} from '@mantine/core'
import { ChevronRight, EyeClosed, Plus, Search } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  Destinations,
  isSealed,
  ItemNote,
  ItemThing,
  kept,
  mayHide,
  useBaseChoice,
  type ItemDefinition,
} from '@/features/inventory'
import { PursePicture, thingName } from '@/features/stash'
import { rankSearch } from '@/shared/lib/search-rank'
import { localizedName } from '@/shared/lib/translations'
import { useAiTools } from '@/shared/ui/ai-tools-context'
import { tabRow } from '@/shared/ui/tab-row'
import {
  addUnits,
  inCart,
  nextRecipients,
  sumOf,
  type Cart,
  type CartThing,
  type GoldSource,
} from '../domain/cart'
import { useGp, useNames, type Shelf } from './names'
import type { Secrets } from './use-secrets'

export type Source = 'store' | 'stash'

type Row = {
  key: string
  thing: CartThing
  name: string
  also: string
  item: ItemDefinition
  image: string | null
  /** How many the stash has; null for the storeroom, which has as many as wanted. */
  has: number | null
}

/** One press, one more for whoever is marked. */
const ThingRow = memo(function ThingRow({
  row,
  note,
  held,
  blocked,
  seems,
  onAdd,
  onHide,
}: {
  row: Row
  note: string | null
  /** Somebody has it in the cart. */
  held: boolean
  blocked: boolean
  /** RYT-293: what it will seem to whoever gets it, when that is not what it is. */
  seems: string | null
  onAdd: (row: Row) => void
  onHide: (row: Row) => void
}) {
  const { t } = useTranslation()
  return (
    <li className="rows-line cart-row">
      <UnstyledButton
        className="rows-press"
        aria-disabled={blocked || undefined}
        onClick={() => !blocked && onAdd(row)}
      >
        <span className="rows-face" aria-hidden="true">
          <ItemThing item={row.item} image={row.image} size={44} />
        </span>
        <span className="rows-words">
          <span className="rows-name user-copy">{row.name}</span>
          {seems && (
            <span className="rows-note user-copy">{t('secret.store.given', { name: seems })}</span>
          )}
          {note ? (
            <span className="rows-note user-copy" data-held={held || undefined}>
              {note}
            </span>
          ) : seems ? null : (
            <ItemNote
              rarity={row.item.rarity}
              sealed={isSealed(row.item)}
              parts={[t(`inventory.category.${row.item.category}`)]}
            />
          )}
        </span>
        <span className="visually-hidden">{t('lootCart.add')}</span>
        <span className="cart-key" aria-hidden="true">
          <Plus size={20} strokeWidth={2.4} />
        </span>
      </UnstyledButton>
      {row.has === null && mayHide(row.item) && (
        <ActionIcon
          variant="subtle"
          size={44}
          className="cart-hide"
          aria-label={t('secret.loot.hide', { name: row.name })}
          title={t('secret.loot.hide', { name: row.name })}
          onClick={() => onHide(row)}
        >
          <EyeClosed size={22} aria-hidden="true" />
        </ActionIcon>
      )}
    </li>
  )
})

/**
 * RYT-273 (R1): who it is for stays in sight, and each press puts one more in the cart for them. The
 * storeroom and, when it has something, the stash (A3).
 */
export function Pick({
  campaignId,
  cart,
  shelf,
  purse,
  first,
  faces,
  onFaces,
  source,
  onSource,
  query,
  onQuery: setQuery,
  unsentGold,
  waiting,
  onChange,
  onGold,
  onBatch,
  secrets,
}: {
  campaignId: string
  cart: Cart
  shelf: Shelf
  /** The gold in the stash. */
  purse: number
  /** The item this was opened from goes first. */
  first?: string
  faces: string[]
  onFaces: (next: string[]) => void
  source: Source
  onSource: (next: Source) => void
  /** Gold written in its view and not put in the cart. */
  unsentGold: Record<GoldSource, number | null>
  query: string
  onQuery: (next: string) => void
  /** The storeroom on its first reading, or why it cannot be read. */
  waiting: ReactNode
  onChange: (change: (cart: Cart) => Cart) => void
  onGold: (source: GoldSource) => void
  onBatch: () => void
  secrets: Secrets
}) {
  const { t, i18n } = useTranslation()
  const gp = useGp()
  const { nameOf, whoOf, holders } = useNames(shelf)
  const Propose = useAiTools()?.Propose
  const base = useBaseChoice(campaignId)
  // RYT-293 (D1): what is prepared or cursed is asked about; any other magic goes as it is, and its row hides it.
  const { ask, answered } = secrets
  const wanted = useDeferredValue(query)
  const [added, setAdded] = useState('')
  const language = i18n.language
  const rows = useMemo<Row[]>(() => {
    if (source === 'stash')
      return [...shelf.piles.values()].map((pile) => ({
        key: pile.key,
        thing: { pile: pile.key },
        name: thingName(pile, language),
        also: pile.definition.name,
        item: pile.definition,
        image: pile.image_path,
        has: pile.quantity,
      }))
    // RYT-293: what only makes something seem another thing is in the cart, not on the shelf.
    return kept([...shelf.items.values()])
      .map((item) => ({
        key: item.id,
        thing: { item: item.id },
        name: localizedName(item, language),
        also: item.name,
        item,
        image: null,
        has: null,
      }))
      .sort(
        (a, b) =>
          Number(b.key === first) - Number(a.key === first) ||
          a.name.localeCompare(b.name, language),
      )
  }, [source, shelf.items, shelf.piles, language, first])
  const found = useMemo(
    () => rankSearch(rows, wanted, (row) => [row.also, row.name]),
    [rows, wanted],
  )
  // Nobody marked is the stash, which cannot give to itself.
  const nobody = source === 'stash' && faces.length === 0
  const add = async (row: Row, hide = false) => {
    // RYT-291: a magic weapon without a type goes in as the one it is.
    const whole = row.has === null ? await base.resolve(row.item) : row.item
    if (!whole) return
    const made = row.has === null ? await ask(whole, hide) : whole
    if (!made) return
    const thing = made === row.item ? row.thing : { item: made.id }
    const name = made === row.item ? row.name : localizedName(made, language)
    const to = nextRecipients(faces)
    // The last of a pile go to the first ones marked.
    const room = row.has === null ? to.length : row.has - inCart(cart, row.thing)
    if (room <= 0) return
    const next = addUnits(cart, thing, to.slice(0, room))
    onChange((now) => addUnits(now, thing, to.slice(0, room)))
    setAdded(t('lootCart.added', { name, where: holders(next, thing) ?? '' }))
  }
  /** What the assistant proposes, one by one: what is prepared or cursed is asked about here too. */
  const addProposed = async (lines: { item: ItemDefinition; quantity: number }[]) => {
    const names: string[] = []
    for (const { item, quantity } of lines) {
      const made = await ask(item)
      if (!made) continue
      onChange((now) => addUnits(now, { item: made.id }, nextRecipients(faces), quantity))
      names.push(localizedName(made, language))
    }
    setAdded(names.join(', '))
  }
  // The rows are memoized: they always press the latest.
  const latest = useRef(add)
  useEffect(() => {
    latest.current = add
  })
  const [press] = useState(() => (row: Row) => void latest.current(row))
  const [hide] = useState(() => (row: Row) => void latest.current(row, true))
  const goldSource: GoldSource = source === 'stash' ? 'purse' : 'gold'
  const gold = cart[goldSource]
  const waits = unsentGold[goldSource]
  const goldNote =
    waits !== null
      ? waits > 0
        ? t('lootCart.unsent', { amount: gp(waits) })
        : t('lootCart.changes')
      : sumOf(gold) > 0
        ? Object.entries(gold)
            .map(([to, amount]) => t('lootCart.holds', { who: whoOf(to), n: gp(amount) }))
            .join(', ')
        : null
  const noteOf = (row: Row) => {
    const who = holders(cart, row.thing)
    if (row.has === null) return who
    const left = row.has - inCart(cart, row.thing)
    const there = left > 0 ? t('lootCart.left', { count: left }) : t('lootCart.noneLeft')
    return who ? `${there}. ${who}` : there
  }
  return (
    <div className="cart-pick">
      {base.dialog}
      <div className="cart-to">
        <span className="cart-to-word" aria-hidden="true">
          {t('lootCart.for')}
        </span>
        <Destinations
          campaignId={campaignId}
          people={shelf.people}
          value={faces}
          withStash={source === 'store'}
          facesRef={tabRow}
          label={t('lootCart.forWhom')}
          onChange={onFaces}
        />
      </div>
      <div className="cart-scroll">
        {(shelf.piles.size > 0 || purse > 0 || source === 'stash') && (
          <SegmentedControl
            fullWidth
            className="cart-source"
            aria-label={t('lootCart.source')}
            value={source}
            onChange={(next) => {
              setQuery('')
              onSource(next as Source)
            }}
            data={[
              { value: 'store', label: t('lootCart.fromStore') },
              { value: 'stash', label: t('lootCart.fromStash') },
            ]}
          />
        )}
        {nobody && (
          <p className="cart-why" id="cart-nobody">
            {t('lootCart.chooseFace')}
          </p>
        )}
        {rows.length > 8 && (
          <TextInput
            type="search"
            className="cart-search"
            aria-label={t(source === 'stash' ? 'stash.search' : 'loot.pickSearch')}
            placeholder={t(source === 'stash' ? 'stash.search' : 'loot.pickSearch')}
            leftSection={<Search size={16} aria-hidden="true" />}
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing || nobody) return
              event.preventDefault()
              const best = rankSearch(rows, query, (row) => [row.also, row.name])[0]
              if (best && query.trim()) void add(best)
            }}
          />
        )}
        {source === 'store' && !wanted.trim() && (
          <div className="cart-ways">
            <Button variant="subtle" onClick={onBatch}>
              {t('loot.load')}
            </Button>
            {Propose && (
              <Propose
                kind="loot"
                describe={(proposal) => {
                  if (proposal.kind !== 'loot') return null
                  const known = proposal.items.filter((line) => shelf.items.has(line.itemId))
                  return known.length
                    ? t('aiForge.propose.items', {
                        count: known.length,
                        names: known
                          .map((line) => `${line.quantity} × ${nameOf({ item: line.itemId })}`)
                          .join(', '),
                      })
                    : t('aiForge.propose.none')
                }}
                usable={(proposal) =>
                  proposal.kind === 'loot' &&
                  proposal.items.some((line) => shelf.items.has(line.itemId))
                }
                onProposal={(proposal) => {
                  if (proposal.kind !== 'loot') return
                  void addProposed(
                    proposal.items.flatMap(({ itemId, quantity }) => {
                      const item = shelf.items.get(itemId)
                      return item ? [{ item, quantity }] : []
                    }),
                  )
                }}
              />
            )}
          </div>
        )}
        <div aria-live="polite" className="visually-hidden-live">
          {added}
        </div>
        <ul
          className="rows cart-rows"
          aria-label={t(source === 'stash' ? 'lootCart.stashThings' : 'loot.pickList')}
        >
          {(source === 'store' || purse > 0 || sumOf(cart.purse) > 0) && !wanted.trim() && (
            <li className="rows-line cart-row">
              <UnstyledButton className="rows-press" onClick={() => onGold(goldSource)}>
                <span className="rows-face cart-purse" aria-hidden="true">
                  <PursePicture />
                </span>
                <span className="rows-words">
                  <span className="rows-name">{t('lootCart.gold.title')}</span>
                  <span className="rows-note user-copy" data-held={goldNote ? true : undefined}>
                    {goldNote ??
                      (source === 'stash'
                        ? t('lootCart.pursed', { amount: gp(purse) })
                        : t('lootCart.goldRow'))}
                  </span>
                </span>
                <span className="cart-key" aria-hidden="true">
                  <ChevronRight size={20} strokeWidth={2.2} />
                </span>
              </UnstyledButton>
            </li>
          )}
          {found.map((row) => {
            // What goes as something else is in the cart under what it seems.
            const given = row.has === null ? answered.get(row.item.id) : undefined
            const thing = given ? { item: given.id } : row.thing
            const note = noteOf({ ...row, thing })
            const taken = inCart(cart, thing)
            return (
              <ThingRow
                key={row.key}
                row={row}
                note={note}
                held={taken > 0}
                blocked={nobody || (row.has !== null && taken >= row.has)}
                seems={given && given.id !== row.item.id ? localizedName(given, language) : null}
                onAdd={press}
                onHide={hide}
              />
            )
          })}
        </ul>
        {source === 'store' && waiting}
        {rows.length > 0 && found.length === 0 && (
          <Text c="dimmed" role="status">
            {t('store.noMatch')}
          </Text>
        )}
        {source === 'stash' && rows.length === 0 && purse === 0 && (
          <Text c="dimmed">{t('stash.empty')}</Text>
        )}
      </div>
    </div>
  )
}
