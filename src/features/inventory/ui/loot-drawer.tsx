import { useEffect, useRef, useState } from 'react'
import {
  ActionIcon,
  Alert,
  Button,
  Checkbox,
  Group,
  Stack,
  Text,
  TextInput,
  Title,
  UnstyledButton,
} from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { Plus, Search, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { formatGp } from '@/shared/lib/money'
import { newRequestId } from '@/shared/lib/request-id'
import { rankSearch } from '@/shared/lib/search-rank'
import { localizedName } from '@/shared/lib/translations'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { lootBatchesQuery, lootPeopleQuery, useDeleteLootBatch, useLootDelivery } from '../api'
import type { ItemDefinition } from '../domain/item'
import { emptyLootGold, lootGoldOf, lootGoldReady, type LootGoldDraft } from '../domain/loot-gold'
import {
  allocationsOf,
  fromBatch,
  lootFailures,
  mostAllocations,
  mostUnits,
  newLine,
  settled,
  usualRecipients,
  whereTo,
  type LootAllocation,
  type LootLine,
  type LootThing,
  type LootWhere,
} from '../domain/loot-lines'
import { Destinations } from './destinations'
import { ItemNote } from './item-note'
import { ItemThing } from './item-thing'
import { useAiTools } from '@/shared/ui/ai-tools-context'
import { RewardEntry } from '@/shared/ui/reward-entry'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { ignoreSecondTap } from '@/shared/ui/second-tap'
import { LootGold } from './loot-gold'
import { LootLineFrame } from './loot-line'
import { NoCharacters } from './no-characters'
import { Stepper } from './stepper'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import { ChestGlyph } from '@/shared/ui/glyphs/drawings/chest'
import '@/shared/ui/rows.css'
import './loot-drawer.css'

function BatchPicker({
  campaignId,
  onPick,
}: {
  campaignId: string
  onPick: (allocations: LootAllocation[]) => void
}) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const remove = useDeleteLootBatch(campaignId)
  const [deleting, setDeleting] = useState<{ id: string; name: string; requestId: string } | null>(
    null,
  )
  const [cursors, setCursors] = useState<(string | null)[]>([null])
  const batches = useQuery(lootBatchesQuery(state.user!.id, campaignId, cursors.at(-1) ?? null))
  if (deleting)
    return (
      <Stack>
        <Title order={3}>{t('loot.delete', { name: deleting.name })}</Title>
        <Text>{t('loot.deleteHint')}</Text>
        {remove.isError && <Alert role="alert">{t('query.error')}</Alert>}
        <Group>
          <Button variant="default" disabled={remove.isPending} onClick={() => setDeleting(null)}>
            {t('common.cancel')}
          </Button>
          <Button
            color="red"
            loading={remove.isPending}
            onClick={() =>
              remove.mutate(deleting, {
                onSuccess: () => {
                  setDeleting(null)
                  setCursors([null])
                },
              })
            }
          >
            {t('store.delete')}
          </Button>
        </Group>
      </Stack>
    )
  return (
    <Stack gap="xs">
      <Title order={3}>{t('loot.saved')}</Title>
      {batches.isPending && <Text role="status">{t('common.loading')}</Text>}
      {batches.isError && (
        <Alert role="alert">
          {t('query.error')}{' '}
          <Button variant="subtle" onClick={() => void batches.refetch()}>
            {t('common.retry')}
          </Button>
        </Alert>
      )}
      {batches.data?.length === 0 && <Text>{t('loot.noBatches')}</Text>}
      {batches.data && batches.data.length > 0 && (
        <div className="rows">
          {batches.data.map((batch) => (
            <div key={batch.id} className="rows-line">
              <UnstyledButton className="rows-press" onClick={() => onPick(batch.allocations)}>
                <span className="rows-name user-copy">{batch.name}</span>
              </UnstyledButton>
              <ActionIcon
                variant="subtle"
                size={44}
                aria-label={t('loot.delete', { name: batch.name })}
                onClick={() => {
                  remove.reset()
                  setDeleting({ id: batch.id, name: batch.name, requestId: newRequestId() })
                }}
              >
                <Trash2 size={18} />
              </ActionIcon>
            </div>
          ))}
        </div>
      )}
      <Group>
        {cursors.length > 1 && (
          <Button variant="subtle" onClick={() => setCursors(cursors.slice(0, -1))}>
            {t('loot.previous')}
          </Button>
        )}
        {batches.data?.length === 20 && (
          <Button
            variant="subtle"
            onClick={() => setCursors([...cursors, batches.data!.at(-1)!.name])}
          >
            {t('loot.next')}
          </Button>
        )}
      </Group>
    </Stack>
  )
}

/** The picker: a search field and every item in alphabetical order, in 48px rows. */
function ItemPicker({
  items,
  onPick,
  onBack,
  onBatch,
}: {
  items: ItemDefinition[]
  onPick: (item: ItemDefinition) => void
  onBack: () => void
  /** A saved batch instead, offered while the distribution has no line yet. */
  onBatch?: () => void
}) {
  const { t, i18n } = useTranslation()
  const [query, setQuery] = useState('')
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const frame = requestAnimationFrame(() => field.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [])
  const nameOf = (item: ItemDefinition) => localizedName(item, i18n.language)
  const sorted = [...items].sort((a, b) => nameOf(a).localeCompare(nameOf(b), i18n.language))
  const found = rankSearch(sorted, query, (item) => [item.name, nameOf(item)])
  return (
    <Stack gap="sm">
      <TextInput
        ref={field}
        data-autofocus
        type="search"
        aria-label={t('loot.pickSearch')}
        placeholder={t('loot.pickSearch')}
        leftSection={<Search size={16} aria-hidden="true" />}
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || !found[0]) return
          event.preventDefault()
          onPick(found[0])
        }}
        classNames={{ input: 'loot-pick-search' }}
      />
      {found.length === 0 ? (
        <Text c="dimmed" role="status">
          {t('store.noMatch')}
        </Text>
      ) : (
        <ul className="rows" aria-label={t('loot.pickList')}>
          {found.map((item) => (
            <li key={item.id} className="rows-line">
              <UnstyledButton className="rows-press loot-pick-row" onClick={() => onPick(item)}>
                <span className="rows-face" aria-hidden="true">
                  <ItemThing item={item} size={44} />
                </span>
                <span className="rows-words">
                  <span className="rows-name loot-pick-name user-copy">{nameOf(item)}</span>
                  <ItemNote
                    rarity={item.rarity}
                    parts={[t(`inventory.category.${item.category}`)]}
                  />
                </span>
                <Plus size={20} aria-hidden="true" className="loot-pick-add" />
              </UnstyledButton>
            </li>
          ))}
        </ul>
      )}
      {onBatch && (
        <Button variant="subtle" className="loot-load" onClick={onBatch}>
          {t('loot.load')}
        </Button>
      )}
      <Button variant="subtle" onClick={onBack}>
        {t('common.back')}
      </Button>
    </Stack>
  )
}

/** Says in one line where everything goes. `whole` names every thing, for once it is delivered. */
function useWhereText(nameOf: (itemId: string) => string) {
  const { t, i18n } = useTranslation()
  const things = (list: LootThing[], whole: boolean) => {
    const named = list.map((thing) =>
      'gold' in thing
        ? t('economy.gp', { value: formatGp(thing.gold, i18n.language) })
        : thing.quantity > 1
          ? t('loot.several', { name: nameOf(thing.itemId), n: thing.quantity })
          : nameOf(thing.itemId),
    )
    return whole || named.length < 4
      ? named.join(', ')
      : t('loot.andMore', { what: named.slice(0, 2).join(', '), count: named.length - 2 })
  }
  const listed = new Intl.ListFormat(i18n.language, { style: 'long', type: 'conjunction' })
  return ({ people, stash }: LootWhere, whole = false) => {
    const parts = people.map((group) =>
      t(group.names.length > 1 ? 'loot.toEach' : 'loot.toOne', {
        who: listed.format(group.names),
        what: things(group.things, whole),
      }),
    )
    if (stash.length > 0)
      parts.push(
        t('loot.toOne', {
          who: t('loot.toStash'),
          what: whole
            ? things(stash, true)
            : t(people.length > 0 ? 'loot.theRest' : 'loot.everything'),
        }),
      )
    return parts.join('. ')
  }
}

/** Focus within the view, which stays: once it is there the keyboard is the DM's again. */
const focusHere = (target: () => HTMLElement | null | undefined) =>
  focusWhenReady(target, { leaving: null })

/** What a delivery without an answer brings back to the view. */
type Prepared = {
  lines: LootLine[]
  gold: LootGoldDraft | null
  /** The name of the batch it is also saved as. */
  batch: string | null
  told: string
}

/**
 * The loot view: one line per thing, the gold as one more, and under each where it goes. RYT-265
 * (G7): that is the group's stash until the DM touches a face. One fixed action delivers it all,
 * closes the view and leaves the result to the page. `initial` starts the view with that item in it.
 */
export function LootDrawer({
  campaignId,
  items,
  initial,
  onDelivered,
  onClose,
}: {
  campaignId: string
  items: ItemDefinition[]
  initial?: ItemDefinition
  /** What was delivered, as one sentence for the page's status line. */
  onDelivered?: (text: string) => void
  onClose: () => void
}) {
  const { state } = useAuth()
  const { t, i18n } = useTranslation()
  const phone = usePhone()
  const roster = useQuery(lootPeopleQuery(state.user!.id, campaignId))
  const delivery = useLootDelivery<Prepared>(campaignId, 'loot')
  const { held } = delivery
  // RYT-193 (P11 A): the Forge proposes campaign items for the moment; the lines stay editable.
  const Propose = useAiTools()?.Propose
  const [lines, setLines] = useState<LootLine[]>(
    () => held?.lines ?? (initial ? [newLine(initial.id, 1)] : []),
  )
  const [loadingBatch, setLoadingBatch] = useState(false)
  // Without an item to start from the picker is the first thing the view shows.
  const [picking, setPicking] = useState(!initial && !held)
  const [saveBatch, setSaveBatch] = useState(Boolean(held?.batch))
  // RYT-211: the gold that goes with the items (or alone).
  const [gold, setGold] = useState<LootGoldDraft | null>(held?.gold ?? null)
  const [batchName, setBatchName] = useState(held?.batch ?? '')
  const view = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const addGold = useRef<HTMLButtonElement>(null)
  const failureLine = useRef<HTMLDivElement>(null)
  // The pressed button went busy and dropped focus: the failure is where the keyboard is, and
  // Retry is the next stop.
  const { failedAt } = delivery
  useEffect(() => {
    if (failedAt) failureLine.current?.focus()
  }, [failedAt])
  // Nothing under the finger that opened it is pressed by the second tap.
  useEffect(() => ignoreSecondTap(), [])
  const people = roster.data ?? []
  // What was laid down before the group was read takes its destination now, once: a character who
  // comes or goes later never moves what the DM has prepared.
  const usual = usualRecipients(people)
  const [known, setKnown] = useState(false)
  if (!known && roster.data) {
    setKnown(true)
    setLines((prior) => prior.map((line) => settled(line, usual)))
    setGold((prior) => prior && settled(prior, usual))
  }
  const fresh = (itemId: string, quantity = 1) => newLine(itemId, quantity, known ? usual : null)
  const itemNames = new Map(items.map((item) => [item.id, localizedName(item, i18n.language)]))
  const nameOf = (itemId: string) => itemNames.get(itemId) ?? t('loot.missingItem')
  const allocations = allocationsOf(
    lines,
    (itemId) => items.find((item) => item.id === itemId)?.revision ?? -1,
  )
  const missing =
    lines.some((line) => !itemNames.has(line.itemId)) ||
    [...lines, ...(gold ? [gold] : [])].some((entry) =>
      entry.recipients?.some((id) => !people.some((person) => person.id === id)),
    )
  const goldReady = lootGoldReady(gold)
  const unitsOver = allocations.some((entry) => entry.quantity > mostUnits)
  const problem = missing
    ? 'loot.changed'
    : unitsOver
      ? 'loot.tooManyUnits'
      : allocations.length > mostAllocations
        ? 'loot.tooMany'
        : null
  // A saved batch is its item lines: with no line there is nothing to save.
  const saving = saveBatch && lines.length > 0
  const valid =
    !roster.isPending &&
    (allocations.length > 0 || goldReady) &&
    !problem &&
    (gold === null || goldReady) &&
    (!saving || Boolean(batchName.trim()))
  const units = allocations.reduce((sum, entry) => sum + entry.quantity, 0)
  // Why the action waits, said above it in place of where everything goes.
  const reason =
    saving && !batchName.trim()
      ? t('loot.needsName')
      : gold !== null && !goldReady
        ? t('gold.loot.needsAmount')
        : null
  const where = whereTo(
    allocations,
    goldReady ? { amount: gold!.amount!, recipients: gold!.recipients ?? [] } : null,
    people,
  )
  const whereText = useWhereText(nameOf)
  const failure = delivery.failure ? lootFailures[delivery.failure] : null
  // On its way, or without an answer: what was sent is what there is until it is known.
  const locked = delivery.pending || delivery.failure === 'lost'
  const change = (key: string, patch: Partial<LootLine>) => {
    delivery.edited()
    setLines((prior) => prior.map((line) => (line.key === key ? { ...line, ...patch } : line)))
  }
  const deliver = async () => {
    if (!valid && delivery.failure !== 'lost') return
    const batch = saving ? batchName.trim() : null
    const told = held?.told ?? t('loot.deliveredLine', { summary: whereText(where, true) })
    const draft = { allocations, name: batch, gold: lootGoldOf(gold) }
    if (!(await delivery.send(draft, { lines, gold, batch, told }))) return
    onDelivered?.(told)
    ignoreSecondTap()
    onClose()
  }
  const showLines = () => {
    ignoreSecondTap()
    setPicking(false)
    setLoadingBatch(false)
    focusHere(() => addButton.current)
  }
  const close = () => {
    if (delivery.busy()) return
    // An empty picker is where the view started: Escape closes the view rather than showing it empty.
    if (picking && (lines.length > 0 || gold)) showLines()
    else if (loadingBatch) showLines()
    else onClose()
  }
  const price = t('economy.gp', { value: formatGp(gold?.amount ?? 0, i18n.language) })
  return (
    <Drawer
      opened
      onClose={close}
      returnFocus={false}
      position={phone ? 'bottom' : 'right'}
      size={phone ? '88%' : 490}
      title={t('loot.open')}
      closeOnEscape={!delivery.pending}
      // A tap beside the view does not throw away what is prepared.
      closeOnClickOutside={lines.length === 0 && gold === null}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      classNames={{ content: 'loot-drawer', title: 'loot-title', body: 'loot-drawer-body' }}
    >
      {roster.data?.length === 0 && !locked ? (
        <NoCharacters campaignId={campaignId} />
      ) : loadingBatch ? (
        <Stack>
          <BatchPicker
            campaignId={campaignId}
            onPick={(saved) => {
              delivery.edited()
              setLines(fromBatch(saved))
              showLines()
            }}
          />
          <Button variant="subtle" onClick={showLines}>
            {t('common.back')}
          </Button>
        </Stack>
      ) : picking ? (
        <Stack gap="md">
          {Propose && (
            <Propose
              kind="loot"
              describe={(proposal) => {
                if (proposal.kind !== 'loot') return null
                const known = proposal.items.filter((line) => itemNames.has(line.itemId))
                return known.length
                  ? t('aiForge.propose.items', {
                      count: known.length,
                      names: known
                        .map((line) => `${line.quantity} × ${nameOf(line.itemId)}`)
                        .join(', '),
                    })
                  : t('aiForge.propose.none')
              }}
              usable={(proposal) =>
                proposal.kind === 'loot' &&
                proposal.items.some((line) => itemNames.has(line.itemId))
              }
              onProposal={(proposal) => {
                if (proposal.kind !== 'loot') return
                const usable = proposal.items.filter((line) => itemNames.has(line.itemId))
                if (!usable.length) return
                delivery.edited()
                setLines((prior) => [
                  ...prior,
                  ...usable.map((line) => fresh(line.itemId, line.quantity)),
                ])
                showLines()
              }}
            />
          )}
          <ItemPicker
            items={items}
            onPick={(item) => {
              delivery.edited()
              setLines((prior) => [...prior, fresh(item.id)])
              showLines()
            }}
            onBack={showLines}
            onBatch={
              lines.length === 0
                ? () => {
                    setPicking(false)
                    setLoadingBatch(true)
                  }
                : undefined
            }
          />
        </Stack>
      ) : (
        <div className="loot-view" ref={view}>
          {roster.isError && (
            <Alert role="alert">
              {t('query.error')}{' '}
              <Button variant="subtle" onClick={() => void roster.refetch()}>
                {t('common.retry')}
              </Button>
            </Alert>
          )}
          {roster.isPending && <Text role="status">{t('common.loading')}</Text>}
          {lines.map((line) => {
            const item = items.find((entry) => entry.id === line.itemId)
            const name = nameOf(line.itemId)
            const recipients = line.recipients ?? []
            return (
              <LootLineFrame
                key={line.key}
                disabled={locked}
                picture={
                  item ? (
                    <ItemThing
                      item={item}
                      size={46}
                      viewable={name}
                      className="loot-line-picture"
                    />
                  ) : (
                    <span className="loot-line-picture" aria-hidden="true">
                      <ChestGlyph size={28} />
                    </span>
                  )
                }
                name={name}
                each={recipients.length > 1 ? t('loot.each', { what: line.quantity }) : null}
                amount={
                  <Stepper
                    label={t('loot.quantityEach')}
                    hideLabel
                    value={line.quantity}
                    min={1}
                    max={mostUnits}
                    required
                    disabled={locked}
                    onChange={(quantity) => change(line.key, { quantity: quantity ?? 1 })}
                  />
                }
                removeLabel={t('loot.remove', { name })}
                onRemove={() => {
                  delivery.edited()
                  setLines((prior) => prior.filter((entry) => entry.key !== line.key))
                  focusHere(() => addButton.current)
                }}
              >
                <Destinations
                  campaignId={campaignId}
                  people={people}
                  value={recipients}
                  label={t('loot.recipients')}
                  onChange={(next) => change(line.key, { recipients: next })}
                />
              </LootLineFrame>
            )
          })}
          {gold && (
            <LootGold
              campaignId={campaignId}
              value={gold}
              people={people}
              disabled={locked}
              onChange={(next) => {
                delivery.edited()
                setGold(next)
              }}
              onRemove={() => {
                delivery.edited()
                setGold(null)
                focusHere(() => addGold.current)
              }}
            />
          )}
          <div className="loot-add">
            {lines.length < mostAllocations && (
              <Button
                ref={addButton}
                variant="subtle"
                leftSection={<Plus size={18} aria-hidden="true" />}
                disabled={locked}
                onClick={() => {
                  ignoreSecondTap()
                  setPicking(true)
                }}
              >
                {t('loot.add')}
              </Button>
            )}
            {!gold && (
              <Button
                ref={addGold}
                variant="subtle"
                leftSection={<CoinsGlyph size={20} aria-hidden="true" />}
                disabled={locked}
                onClick={() => {
                  delivery.edited()
                  setGold(emptyLootGold(known ? usual : null))
                  focusHere(() => view.current?.querySelector('.loot-gold-amount input'))
                }}
              >
                {t('gold.loot.add')}
              </Button>
            )}
            {!locked && <RewardEntry source="loot" />}
          </div>
          {lines.length === 0 && (
            <Button
              variant="subtle"
              className="loot-load"
              disabled={locked}
              onClick={() => setLoadingBatch(true)}
            >
              {t('loot.load')}
            </Button>
          )}
          {lines.length > 0 && (
            <Checkbox
              label={t('loot.save')}
              checked={saveBatch}
              disabled={locked}
              onChange={(event) => {
                delivery.edited()
                setSaveBatch(event.currentTarget.checked)
              }}
            />
          )}
          {saving && (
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
          {problem && !failure && !roster.isPending && <Alert role="alert">{t(problem)}</Alert>}
          {failure && (
            <Alert ref={failureLine} tabIndex={-1} role="alert" color="red">
              {t(failure.text)}
            </Alert>
          )}
          <div className="loot-dock">
            {reason ? (
              <p className="loot-reason">{reason}</p>
            ) : (
              (allocations.length > 0 || goldReady) &&
              !missing && <p className="loot-summary user-copy">{whereText(where)}</p>
            )}
            <Button
              size="md"
              fullWidth
              loading={delivery.pending}
              disabled={delivery.failure !== 'lost' && (!valid || Boolean(failure?.blocks))}
              onClick={() => void deliver()}
            >
              {failure && !failure.blocks
                ? t('common.retry')
                : units === 0 && goldReady
                  ? t(
                      (gold?.recipients?.length ?? 0) > 1
                        ? 'gold.loot.deliverGold'
                        : 'gold.loot.deliverOne',
                      { amount: price },
                    )
                  : t(goldReady ? 'loot.deliverWithGold' : 'loot.deliver', { count: units })}
            </Button>
          </div>
        </div>
      )}
    </Drawer>
  )
}
