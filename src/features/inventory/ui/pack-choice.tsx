import { useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActionIcon,
  Button,
  Checkbox,
  Loader,
  Menu,
  Radio,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from '@mantine/core'
import { useElementSize, useMergedRef } from '@mantine/hooks'
import {
  Ban,
  Check,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  Eye,
  EyeOff,
  PackageCheck,
  Search,
  SlidersHorizontal,
  Undo2,
  X,
} from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { shortPackName } from '@/shared/api/pack-origins'
import { formatGp, cpToGp } from '@/shared/lib/money'
import { newRequestId } from '@/shared/lib/request-id'
import { Drawer } from '@/shared/ui/overlays'
import { PackImagesContext } from '@/shared/ui/pack-images-context'
import { Windowed } from '@/shared/ui/windowed'
import {
  useBasicImport,
  useCampaignItemCatalogue,
  useCopyPackPictures,
  useItemEntryHidden,
  useSetItemsArchived,
} from '../api'
import { toImportItem } from '../domain/catalogue'
import { itemCategories, type ItemCategory, type ItemDefinition } from '../domain/item'
import {
  applyPreset,
  choicePlan,
  choiceRows,
  chunks,
  filterCounts,
  filterRows,
  groupState,
  openFilter,
  planSize,
  rowFate,
  showCounts,
  withTicks,
  type ChoiceFilter,
  type ChoicePreset,
  type ChoiceRow,
  type ChoiceShow,
  type Ticks,
} from '../domain/pack-choice'
import { itemPackTitle } from '../domain/pack-items'
import { ItemNote } from './item-note'
import { ItemThing } from './item-thing'
import { PackItemSheet } from './pack-item-sheet'
import { RemovalConfirm } from './removal-confirm'
import { BookshelfGlyph } from '@/shared/ui/glyphs/drawings/bookshelf'
import { ChestGlyph } from '@/shared/ui/glyphs/drawings/chest'
import { CrossedSwordsGlyph } from '@/shared/ui/glyphs/drawings/crossed-swords'
import { RarityMark } from '@/shared/ui/rarity-mark'
import { LoadError } from '@/shared/ui/load-error'
import { tabRow } from '@/shared/ui/tab-row'
import { footRoom } from '@/shared/ui/foot-room'
import '@/shared/ui/rows.css'
import './pack-choice.css'

/** The rail and the column rows need this much of the panel, in rem so larger text keeps a
 *  single column instead of pushing the table off screen. */
const wideFrom = { one: 56, several: 60 }
/** Groups open on their own while the list is this short. */
const openBelow = 40
const chunkSize = 40
/** Panel width, in rem, from which the pack item sheet is a third column. */
const paneFrom = 62

type Notice = { text: string; tone: 'ok' | 'warn' }
type Write = 'apply' | 'undo' | 'update'
/** What the last Apply did, so Undo can put it back. */
type Applied = { added: string[]; removed: string[]; text: string }

/**
 * RYT-228: the storeroom's "In the packs" view. Every item of the campaign's packs as a mirror
 * list: ticked is in the storeroom. Presets and group boxes tick; Apply brings in at once (with
 * Undo) and takes out after a confirmation that names what it touches.
 */
export function PackChoice({
  campaignId,
  definitions,
  initialShow = 'all',
  initialPreset,
  initialPacks = [],
}: {
  campaignId: string
  /** Every storeroom item, archived ones too. */
  definitions: readonly ItemDefinition[]
  initialShow?: ChoiceShow
  initialPreset?: ChoicePreset
  /** Content's "See and hide items" narrows the list to the pack it came from. */
  initialPacks?: string[]
}) {
  const { t, i18n } = useTranslation()
  const language = i18n.language.startsWith('en') ? 'en' : 'es'
  const catalogue = useCampaignItemCatalogue(campaignId)
  const importer = useBasicImport(campaignId)
  const archiver = useSetItemsArchived(campaignId)
  const hider = useItemEntryHidden(campaignId)
  const copyPictures = useCopyPackPictures(campaignId)
  const pictures = useContext(PackImagesContext).item
  const { ref: sizeRef, width } = useElementSize<HTMLDivElement>()
  const [filter, setFilter] = useState<ChoiceFilter>({
    ...openFilter,
    show: initialShow,
    packs: initialPacks,
  })
  const [ticks, setTicks] = useState<Ticks>(new Map())
  const [updates, setUpdates] = useState<ReadonlySet<string>>(new Set())
  // Categories the DM opened or closed against their default.
  const [toggled, setToggled] = useState<ReadonlySet<ItemCategory>>(new Set())
  const [filtering, setFiltering] = useState(false)
  /** The row whose sheet is open (P1 A: the picture and the name open it, the box ticks). */
  const [open, setOpen] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState<'apply' | 'undo' | 'update' | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [applied, setApplied] = useState<Applied | null>(null)
  /** The write that failed and the server's code, so the message names the action. */
  const [failed, setFailed] = useState<{ action: Write; code: string } | null>(null)
  const lastTicked = useRef<string | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const barFoot = useMergedRef(barRef, footRoom)
  /** When the control that had focus is gone (a row hidden away), focus lands on `fallback`, else
   *  on the bar's first button, else on the search field. After a write it always moves there:
   *  the button that started it (Apply, Undo, Remove in the dialog) is gone. */
  const refocus = (fallback?: string, force = false, frames = 30) =>
    requestAnimationFrame(() => {
      // A dialog still closing holds focus in its trap; wait until its window is gone (the root
      // that carries the class stays mounted, its dialog does not).
      if (frames > 0 && document.querySelector('.pick-confirm-modal [role="dialog"]')) {
        refocus(fallback, force, frames - 1)
        return
      }
      const active = document.activeElement
      if (!force && active && active !== document.body && active.isConnected) return
      const target =
        (fallback ? document.getElementById(fallback) : null) ??
        barRef.current?.querySelector<HTMLElement>('button') ??
        searchRef.current
      target?.focus()
    })
  // A finished write moves focus to the bar once it has rendered its outcome (Undo, the notice).
  const focusBar = useRef(false)
  useEffect(() => {
    if (busy || !focusBar.current) return
    focusBar.current = false
    refocus(undefined, true)
  })
  const applyButton = () =>
    barRef.current?.querySelector<HTMLElement>('[data-apply]') ?? searchRef.current
  const requests = useRef(new Map<string, string>())
  const requestFor = (payload: unknown) => {
    const key = JSON.stringify(payload)
    let id = requests.current.get(key)
    if (!id) {
      id = newRequestId()
      requests.current.set(key, id)
    }
    return id
  }

  const rows = useMemo(
    () => (catalogue.data ? choiceRows(catalogue.data, definitions) : []),
    [catalogue.data, definitions],
  )
  // The preset of a link ("Basic equipment" from the empty storeroom) ticks once the rows are in.
  const [presetDone, setPresetDone] = useState(!initialPreset)
  if (!presetDone && initialPreset && rows.length > 0) {
    setPresetDone(true)
    setTicks(applyPreset(rows, ticks, initialPreset))
  }
  const shown = useMemo(() => filterRows(rows, filter, language), [rows, filter, language])
  // The show choices stay put as the filter changes; their counts follow the rest of the filter.
  const totals = useMemo(() => showCounts(rows), [rows])
  const counts = useMemo(() => filterCounts(rows, filter), [rows, filter])
  const plan = useMemo(() => choicePlan(rows, ticks), [rows, ticks])
  const size = planSize(plan)
  const packs = catalogue.data?.packs ?? []
  const several = packs.length > 1
  const rem =
    typeof document === 'undefined'
      ? 16
      : parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
  const wide = width >= (several ? wideFrom.several : wideFrom.one) * rem
  const changing = filter.show === 'changed'
  const searching = filter.search.trim().length > 0
  const groups = useMemo(
    () =>
      itemCategories
        .map((category) => ({
          category,
          rows: shown.filter((row) => row.item.category === category),
        }))
        .filter((group) => group.rows.length > 0),
    [shown],
  )
  // Wide panels show the rows as a table; phones open a category at a time unless the list is short.
  const openByDefault = wide || searching || shown.length <= openBelow || groups.length === 1
  const expanded = (category: ItemCategory) => openByDefault !== toggled.has(category)
  const openRow = open ? rows.find((row) => row.key === open) : undefined
  // The sheet steps through the rows in the order the list shows them, folded categories too.
  const order = useMemo(
    () =>
      groups.flatMap((group) =>
        group.rows.map((row) => ({
          key: row.key,
          name: row.item.name[language] || row.item.name.en,
        })),
      ),
    [groups, language],
  )
  // A wide panel shows the sheet as a third column; the table then drops rarity, price and pack,
  // which the sheet shows. Narrower, it is a side sheet over the list.
  const paneRoom = width >= paneFrom * rem
  const pane = wide && paneRoom && Boolean(openRow)
  const step = (key: string) => {
    const row = rows.find((other) => other.key === key)
    if (row && !expanded(row.item.category))
      setToggled((current) => {
        const next = new Set(current)
        if (next.has(row.item.category)) next.delete(row.item.category)
        else next.add(row.item.category)
        return next
      })
    setOpen(key)
  }
  const closeSheet = () => {
    const key = open
    setOpen(null)
    // Focus returns to the row of the item the sheet showed last.
    if (key) refocus(`pick-open-${key}`, true)
  }

  const nameOf = (row: ChoiceRow) => row.item.name[language] || row.item.name.en
  const packOf = (row: ChoiceRow) =>
    shortPackName(itemPackTitle(row.source, language), row.source.srd, t('store.origin.srd'))
  const say = (next: Notice) => {
    setApplied(null)
    setNotice(next)
  }

  const tick = (row: ChoiceRow, on: boolean, shift = false) => {
    setFailed(null)
    if (changing) {
      setUpdates((current) => {
        const next = new Set(current)
        if (on) next.add(row.key)
        else next.delete(row.key)
        return next
      })
      return
    }
    // Shift ticks the stretch from the last box touched, as a file list does (P8 A).
    const from = lastTicked.current
      ? shown.findIndex((other) => other.key === lastTicked.current)
      : -1
    const to = shown.findIndex((other) => other.key === row.key)
    lastTicked.current = row.key
    const stretch =
      shift && from >= 0 && to >= 0
        ? shown.slice(Math.min(from, to), Math.max(from, to) + 1)
        : [row]
    setTicks((current) => withTicks(current, stretch, on))
  }
  const tickGroup = (members: ChoiceRow[], on: boolean) => {
    setFailed(null)
    if (changing) {
      setUpdates((current) => {
        const next = new Set(current)
        for (const row of members) {
          if (on) next.add(row.key)
          else next.delete(row.key)
        }
        return next
      })
      return
    }
    setTicks((current) => withTicks(current, members, on))
  }
  const preset = (choice: ChoicePreset) => {
    const next = applyPreset(rows, ticks, choice)
    const changed =
      [...next].filter(([key, on]) => ticks.get(key) !== on).length +
      [...ticks.keys()].filter((key) => !next.has(key)).length
    setTicks(next)
    setFiltering(false)
    // Presets tick the whole list, so it shows the whole list.
    if (filter.show === 'changed' || filter.show === 'hidden') setFilter({ ...filter, show: 'all' })
    // The bar counts what a preset ticked; only a preset that changed nothing, or unticked rows
    // the DM may not see, is said.
    if (!changed) say({ tone: 'ok', text: t('pick.preset.none') })
    else if (choice === 'mundane')
      say({ tone: 'ok', text: t('pick.preset.unticked', { count: changed }) })
    else setNotice(null)
  }

  /** Runs a write; `partial` holds what an Apply did before a later request failed. */
  const run = async (action: Write, work: () => Promise<Applied | Notice>, partial?: Applied) => {
    setFailed(null)
    try {
      const result = await work()
      // A failed request keeps its id so trying again never repeats it; a finished one forgets it.
      requests.current.clear()
      if ('added' in result) {
        setNotice(null)
        const undoable = result.added.length + result.removed.length > 0
        setApplied(undoable ? result : null)
        if (!undoable) setNotice({ tone: 'ok', text: result.text })
      } else say(result)
      focusBar.current = true
    } catch (error) {
      const code = error instanceof Error ? error.message : 'unavailable'
      // What did land can still be undone; the rest is ticked again by hand.
      if (partial && partial.added.length + partial.removed.length > 0) {
        setTicks(new Map())
        setApplied({
          ...partial,
          text: t(code === 'openOrders' ? 'pick.partialOrders' : 'pick.partial'),
        })
      } else setFailed({ action, code })
    } finally {
      setBusy(null)
    }
  }
  const apply = () => {
    if (busy || !catalogue.data || (size.add === 0 && size.remove === 0)) return
    setConfirming(false)
    setBusy('apply')
    const data = catalogue.data
    const done: Applied = { added: [], removed: [], text: '' }
    const { added, removed } = done
    void run(
      'apply',
      async () => {
        for (const chunk of chunks(plan.create)) {
          const items = chunk.map((item) => toImportItem(item, language, data.descriptions))
          const result = await importer.mutateAsync({ items, requestId: requestFor({ items }) })
          added.push(...result.created.map((entry) => entry.id))
          // RYT-223: a pack item brought in keeps its pack picture as its own.
          const copies = result.created.flatMap((entry) => {
            const packPath = pictures.get(entry.key)
            return packPath ? [{ definitionId: entry.id, packPath }] : []
          })
          if (copies.length) copyPictures.mutate(copies)
        }
        for (const chunk of chunks(plan.restore.map((definition) => definition.id))) {
          const payload = { definitionIds: chunk, archived: false }
          const result = await archiver.mutateAsync({ ...payload, requestId: requestFor(payload) })
          added.push(...result.changed)
        }
        for (const chunk of chunks(plan.remove.map((definition) => definition.id))) {
          const payload = { definitionIds: chunk, archived: true }
          const result = await archiver.mutateAsync({ ...payload, requestId: requestFor(payload) })
          removed.push(...result.changed)
        }
        setTicks(new Map())
        lastTicked.current = null
        const parts = [
          added.length ? t('pick.added', { count: added.length }) : null,
          removed.length ? t('pick.removed', { count: removed.length }) : null,
        ].filter(Boolean)
        return { added, removed, text: parts.join(' ') || t('pick.nothing') }
      },
      done,
    )
  }
  const undo = () => {
    if (busy || !applied) return
    setBusy('undo')
    const { added, removed } = applied
    void run('undo', async () => {
      for (const [ids, archived] of [
        [added, true],
        [removed, false],
      ] as const)
        for (const chunk of chunks(ids)) {
          const payload = { definitionIds: chunk, archived }
          await archiver.mutateAsync({ ...payload, requestId: requestFor(payload) })
        }
      return { tone: 'ok', text: t('pick.undone') }
    })
  }
  const update = () => {
    if (busy || !catalogue.data) return
    const data = catalogue.data
    const chosen = rows.filter((row) => updates.has(row.key) && row.differences.length > 0)
    if (!chosen.length) return
    setBusy('update')
    void run('update', async () => {
      let updated = 0
      for (const chunk of chunks(chosen)) {
        const items = chunk.map((row) => toImportItem(row.item, language, data.descriptions))
        const result = await importer.mutateAsync({
          items,
          updateExisting: true,
          requestId: requestFor({ items, updateExisting: true }),
        })
        updated += result.updated_count
      }
      setUpdates(new Set())
      return { tone: 'ok', text: t('pick.updated', { count: updated }) }
    })
  }
  const hide = (row: ChoiceRow, hidden: boolean, then?: () => void) => {
    if (hider.isPending) return
    // The row leaves this list; focus moves on to its neighbour.
    const at = shown.findIndex((other) => other.key === row.key)
    const neighbour = shown[at + 1] ?? shown[at - 1]
    hider.mutate(
      { packId: row.source.packId, entryKey: row.source.entryKey, hidden },
      {
        onSuccess: () => {
          // A hidden item still in the storeroom is unticked: Apply takes it out (P5 A).
          if (hidden && row.held) setTicks((current) => withTicks(current, [row], false))
          if (!hidden) setTicks((current) => withTicks(current, [row], row.held))
          say({
            tone: 'ok',
            text: hidden
              ? t(row.held ? 'pick.hiddenHeld' : 'pick.hidden', { name: nameOf(row) })
              : t('pick.shown', { name: nameOf(row) }),
          })
          refocus(neighbour ? `pick-${neighbour.key}` : undefined)
          then?.()
        },
        onError: () => say({ tone: 'warn', text: t('pick.hideError') }),
      },
    )
  }

  if (catalogue.isPending)
    return (
      <Text role="status" mt="md">
        {t('common.loading')}
      </Text>
    )
  if (catalogue.isError)
    return <LoadError error={catalogue.error} onRetry={() => void catalogue.refetch()} />
  if (packs.length === 0)
    return (
      <Stack gap="xs" align="flex-start" role="status" mt="md">
        <Text>{t('items.import.noPacks')}</Text>
        <Button
          component={Link}
          to={`/campaign/${campaignId}/members?panel=content`}
          variant="light"
          leftSection={<BookshelfGlyph size={18} aria-hidden="true" />}
        >
          {t('items.import.choosePacks')}
        </Button>
      </Stack>
    )

  const filtersActive =
    filter.packs.length > 0 || filter.category !== 'all' || filter.rarity !== 'all'
  const discard = () => {
    setTicks(new Map())
    setFailed(null)
    refocus()
  }
  const presetsBlock = <Presets packs={packs} language={language} onPreset={preset} wide={wide} />
  const filterControls = (
    <ChoiceFilters
      filter={filter}
      packs={packs}
      language={language}
      counts={counts}
      onChange={(next) => setFilter(next)}
    />
  )
  // The bar says one thing: the updates ticked, the changes to apply, or what the last Apply did.
  const barMode =
    changing && updates.size > 0
      ? 'update'
      : size.add + size.remove > 0
        ? 'plan'
        : applied
          ? 'applied'
          : null
  const bar =
    barMode || failed ? (
      <div
        className="pick-bar"
        role="region"
        aria-label={t('pick.barLabel')}
        data-page-foot=""
        ref={barFoot}
      >
        {failed && (
          <Text size="sm" c="red" role="alert" className="pick-bar-error">
            {t(
              failed.code === 'openOrders'
                ? // Only Apply and Undo archive items, so only they meet an open order.
                  `pick.openOrders.${failed.action === 'undo' ? 'undo' : 'apply'}`
                : `pick.error.${failed.action}`,
            )}
          </Text>
        )}
        {barMode === 'update' ? (
          <>
            <span className="pick-bar-sum">{t('pick.toUpdate', { count: updates.size })}</span>
            <Button
              onClick={update}
              aria-busy={busy === 'update' || undefined}
              leftSection={busy === 'update' ? <Loader size={16} /> : null}
            >
              {t('items.import.update', { count: updates.size })}
            </Button>
          </>
        ) : barMode === 'plan' ? (
          <>
            <span className="pick-bar-sum pick-bar-plan" aria-live="polite">
              {size.add > 0 && <span>{t('pick.toAdd', { count: size.add })}</span>}
              {size.remove > 0 && <span>{t('pick.toRemove', { count: size.remove })}</span>}
            </span>
            <Button variant="default" disabled={Boolean(busy)} onClick={discard}>
              {t('pick.discard')}
            </Button>
            <Button
              data-apply
              aria-busy={busy === 'apply' || undefined}
              leftSection={busy === 'apply' ? <Loader size={16} /> : null}
              onClick={() => (size.remove > 0 ? setConfirming(true) : apply())}
            >
              {t('pick.apply')}
            </Button>
          </>
        ) : barMode === 'applied' && applied ? (
          <>
            <span className="pick-bar-sum" role="status">
              <Check size={16} aria-hidden="true" /> {applied.text}
            </span>
            <Button
              variant="default"
              aria-busy={busy === 'undo' || undefined}
              leftSection={
                busy === 'undo' ? <Loader size={16} /> : <Undo2 size={16} aria-hidden="true" />
              }
              onClick={undo}
            >
              {t('pick.undo')}
            </Button>
            <ActionIcon
              variant="subtle"
              size={44}
              aria-label={t('common.close')}
              onClick={() => setApplied(null)}
            >
              <X size={16} aria-hidden="true" />
            </ActionIcon>
          </>
        ) : null}
      </div>
    ) : null

  return (
    <div
      className="pick"
      ref={sizeRef}
      data-wide={wide || undefined}
      data-several={(wide && several && !pane) || undefined}
      data-pane={pane || undefined}
    >
      <div className="pick-main">
        <div className="pick-tools">
          <TextInput
            ref={searchRef}
            className="pick-search"
            type="search"
            aria-label={t('pick.search')}
            placeholder={t('pick.searchPlaceholder', { count: packs.length })}
            leftSection={<Search size={16} aria-hidden="true" />}
            value={filter.search}
            onChange={(event) => setFilter({ ...filter, search: event.currentTarget.value })}
          />
          {!wide && (
            <Button
              variant="default"
              className="pick-filters-button"
              data-active={filtersActive || undefined}
              leftSection={<SlidersHorizontal size={16} aria-hidden="true" />}
              onClick={() => setFiltering(true)}
            >
              {t('pick.filters')}
            </Button>
          )}
        </div>
        {!wide && presetsBlock}
        <div
          ref={tabRow}
          className="pick-shows key-strip"
          role="group"
          aria-label={t('pick.showLabel')}
        >
          {(['all', 'held', 'changed', 'hidden'] as const)
            .filter(
              (show) =>
                show === 'all' || show === 'held' || totals[show] > 0 || filter.show === show,
            )
            .map((show) => (
              <UnstyledButton
                key={show}
                aria-pressed={filter.show === show}
                onClick={() => {
                  setFilter({ ...filter, show })
                  setFailed(null)
                }}
              >
                <span>{t(`pick.show.${show}`)}</span>
                <span className="store-category-count tabular">{counts.show[show]}</span>
              </UnstyledButton>
            ))}
        </div>
        {changing && <Text size="sm">{t('items.import.updateHint')}</Text>}
        {notice && (
          <div className="pick-notice" data-tone={notice.tone} role="status">
            <span>{notice.text}</span>
            <ActionIcon
              variant="subtle"
              size={44}
              aria-label={t('common.close')}
              onClick={() => setNotice(null)}
            >
              <X size={16} aria-hidden="true" />
            </ActionIcon>
          </div>
        )}
        {shown.length === 0 ? (
          <Stack align="center" gap="xs" py="xl">
            <Text>{t('pick.none')}</Text>
            {(filtersActive || searching) && (
              <Button
                variant="subtle"
                onClick={() => setFilter({ ...openFilter, show: filter.show })}
              >
                {t('store.clearFilters')}
              </Button>
            )}
          </Stack>
        ) : (
          <div className="pick-groups">
            {wide && (
              <div className="pick-head" aria-hidden="true">
                <span />
                <span>{t('store.sortName')}</span>
                {!pane && <span>{t('store.sortRarity')}</span>}
                {!pane && <span className="pick-num">{t('store.sortValue')}</span>}
                {several && !pane && <span>{t('pick.pack')}</span>}
                <span>{t('pick.state')}</span>
                <span />
              </div>
            )}
            {groups.map((group) => {
              const state = changing
                ? group.rows.every((row) => updates.has(row.key))
                  ? 'all'
                  : group.rows.some((row) => updates.has(row.key))
                    ? 'some'
                    : 'none'
                : groupState(group.rows, ticks)
              const label = t(`inventory.category.${group.category}`)
              const isOpen = expanded(group.category)
              const listId = `pick-list-${group.category}`
              const held = group.rows.filter((row) => row.held).length
              const selectable = group.rows.filter((row) => !(row.hidden && !row.held))
              return (
                <section key={group.category} className="pick-group" aria-label={label}>
                  <div className="pick-group-head">
                    {selectable.length > 0 && (
                      // The label gives the 24px box a 44px target.
                      <label className="pick-group-box">
                        <Checkbox
                          className="pick-box"
                          size="md"
                          checked={state === 'all'}
                          indeterminate={state === 'some'}
                          aria-label={t('pick.groupBox', { name: label })}
                          disabled={Boolean(busy)}
                          onChange={() => tickGroup(selectable, state !== 'all')}
                        />
                      </label>
                    )}
                    <UnstyledButton
                      className="pick-group-toggle"
                      aria-expanded={isOpen}
                      aria-controls={listId}
                      onClick={() =>
                        setToggled((current) => {
                          const next = new Set(current)
                          if (next.has(group.category)) next.delete(group.category)
                          else next.add(group.category)
                          return next
                        })
                      }
                    >
                      <span className="pick-group-name">{label}</span>
                      <span className="pick-group-count">
                        {filter.show === 'all'
                          ? t('pick.groupCount', { held, count: group.rows.length })
                          : group.rows.length}
                      </span>
                      {isOpen ? (
                        <ChevronDown size={18} aria-hidden="true" />
                      ) : (
                        <ChevronRight size={18} aria-hidden="true" />
                      )}
                    </UnstyledButton>
                  </div>
                  {isOpen && (
                    <div id={listId}>
                      {chunkRows(group.rows).map((chunk, index) => (
                        <Windowed
                          key={chunk[0]!.key}
                          estimate={chunk.length * 60}
                          initiallyMounted={index === 0}
                          // The row of the open sheet stays mounted: focus returns to it.
                          pinned={chunk.some((row) => row.key === open)}
                        >
                          <ul className="pick-list">
                            {chunk.map((row) => (
                              <PickRow
                                key={row.key}
                                row={row}
                                ticks={ticks}
                                changing={changing}
                                updating={updates.has(row.key)}
                                wide={wide}
                                compact={pane}
                                pack={several ? packOf(row) : null}
                                name={nameOf(row)}
                                busy={Boolean(busy)}
                                open={row.key === open}
                                popup={!(wide && paneRoom)}
                                onTick={tick}
                                onHide={hide}
                                onOpen={(key) => setOpen(key)}
                              />
                            ))}
                          </ul>
                        </Windowed>
                      ))}
                    </div>
                  )}
                </section>
              )
            })}
          </div>
        )}
        {packs.some((pack) => pack.srd) && (
          <Text size="xs" c="dimmed" className="pick-credit">
            {t('items.import.credit')}
          </Text>
        )}
      </div>
      {/* After the list in the DOM, so Tab reaches the search first; CSS puts it on the left. */}
      {wide && (
        <aside className="pick-rail" aria-label={t('pick.filters')}>
          <div className="pick-rail-block">
            <h3 className="pick-rail-title">{t('pick.presets')}</h3>
            {presetsBlock}
          </div>
          {filterControls}
        </aside>
      )}
      {openRow && catalogue.data && (
        <PackItemSheet
          row={openRow}
          order={order}
          placement={wide && paneRoom ? 'pane' : 'sheet'}
          pack={itemPackTitle(openRow.source, language)}
          fate={rowFate(openRow, ticks)}
          changing={changing}
          updating={updates.has(openRow.key)}
          busy={Boolean(busy)}
          language={language}
          descriptions={catalogue.data.descriptions}
          onTick={(on) => tick(openRow, on)}
          onHide={(hidden) => {
            // Hidden away, the item leaves the list: the sheet moves on to its neighbour.
            const at = order.findIndex((entry) => entry.key === openRow.key)
            const neighbour = order[at + 1] ?? order[at - 1]
            hide(openRow, hidden, () => {
              if (!hidden || filter.show === 'hidden') return
              if (neighbour) step(neighbour.key)
              else closeSheet()
            })
          }}
          onStep={step}
          onClose={closeSheet}
          onShowChanged={() => setFilter({ ...filter, show: 'changed' })}
        />
      )}
      {bar}
      <Drawer
        opened={filtering && !wide}
        position="bottom"
        size="auto"
        title={t('pick.filters')}
        onClose={() => setFiltering(false)}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      >
        <Stack gap="lg" pb="md">
          {filterControls}
          {filtersActive && (
            <Button
              variant="subtle"
              onClick={() => setFilter({ ...filter, packs: [], category: 'all', rarity: 'all' })}
            >
              {t('store.clearFilters')}
            </Button>
          )}
        </Stack>
      </Drawer>
      <RemovalConfirm
        opened={confirming}
        campaignId={campaignId}
        items={plan.remove}
        adding={size.add}
        onClose={() => {
          setConfirming(false)
          requestAnimationFrame(() => applyButton()?.focus())
        }}
        onConfirm={apply}
      />
    </div>
  )
}

const chunkRows = (rows: ChoiceRow[]) => chunks(rows, chunkSize)

function PickRow({
  row,
  ticks,
  changing,
  updating,
  wide,
  compact,
  pack,
  name,
  busy,
  open,
  popup,
  onTick,
  onHide,
  onOpen,
}: {
  row: ChoiceRow
  ticks: Ticks
  changing: boolean
  updating: boolean
  wide: boolean
  /** The sheet is a pane beside the table: rarity, price and pack leave the row. */
  compact: boolean
  pack: string | null
  name: string
  busy: boolean
  open: boolean
  /** The sheet opens as a dialog (a side or bottom sheet), not as the pane. */
  popup: boolean
  onTick: (row: ChoiceRow, on: boolean, shift: boolean) => void
  onHide: (row: ChoiceRow, hidden: boolean) => void
  onOpen: (key: string) => void
}) {
  const { t, i18n } = useTranslation()
  const fate = rowFate(row, ticks)
  const selectable = !(row.hidden && !row.held)
  const checked = changing ? updating : fate === 'stays' || fate === 'add'
  const price =
    row.item.costCp > 0
      ? t('store.value', { value: formatGp(cpToGp(row.item.costCp) ?? 0, i18n.language) })
      : null
  const state = changing
    ? t('pick.changes', {
        list: row.differences
          .map((difference) => t(`items.import.difference.${difference}`))
          .join(' · '),
      })
    : row.hidden && !row.held
      ? t('pick.fate.hidden')
      : t(`pick.fate.${fate}`)
  const fateKind = changing ? 'changed' : row.hidden && !row.held ? 'hidden' : fate
  const fateTag =
    wide || (fateKind !== 'stays' && fateKind !== 'none') ? (
      <span className="pick-fate" data-fate={fateKind}>
        {state}
      </span>
    ) : null
  const id = `pick-${row.key}`
  return (
    <li
      className="pick-row"
      data-fate={changing ? undefined : fate}
      data-hidden={row.hidden || undefined}
      data-open={open || undefined}
    >
      {/* The box column ticks (44px wide, the row's height); the rest of the row opens the sheet. */}
      <label className="pick-row-box" htmlFor={selectable ? id : undefined}>
        {selectable ? (
          <Checkbox
            id={id}
            className="pick-box"
            size="md"
            // Named by the row (name, price, pack, what Apply will do), as when the row was its label.
            aria-labelledby={`pick-open-${row.key}`}
            checked={checked}
            disabled={busy}
            // React fires a checkbox's change from its click, so the click's Shift is at hand.
            onChange={(event) =>
              onTick(row, event.currentTarget.checked, (event.nativeEvent as MouseEvent).shiftKey)
            }
          />
        ) : (
          <span className="pick-box-gap" aria-hidden="true">
            <EyeOff size={16} />
          </span>
        )}
      </label>
      <UnstyledButton
        id={`pick-open-${row.key}`}
        className="pick-row-main"
        aria-haspopup={popup ? 'dialog' : undefined}
        aria-expanded={open}
        onClick={() => onOpen(row.key)}
      >
        <span className="rows-face" aria-hidden="true">
          <ItemThing
            item={{
              icon: row.item.icon,
              category: row.item.category,
              basic_key: row.key,
              image_path: null,
            }}
            size={44}
          />
        </span>
        <span className="pick-row-body">
          <span className="pick-row-name user-copy">{name}</span>
          {wide ? null : (
            <span className="pick-row-meta">
              {/* On phones a pending change leads the second line, so the name keeps its room. */}
              {fateTag}
              <ItemNote rarity={row.item.rarity ?? 'common'} parts={[price, pack]} />
            </span>
          )}
        </span>
        {wide && !compact && (
          <span className="pick-cell">
            <RarityMark rarity={row.item.rarity ?? 'common'} />
          </span>
        )}
        {wide && !compact && <span className="pick-cell pick-num">{price ?? '—'}</span>}
        {wide && !compact && pack !== null && <span className="pick-cell user-copy">{pack}</span>}
        {wide && fateTag}
      </UnstyledButton>
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <ActionIcon
            variant="subtle"
            size={44}
            className="pick-more"
            aria-label={t('pick.more', { name })}
          >
            <Ellipsis size={18} aria-hidden="true" />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          {row.hidden ? (
            <Menu.Item
              leftSection={<Eye size={16} aria-hidden="true" />}
              onClick={() => onHide(row, false)}
            >
              {t('pick.unhide')}
            </Menu.Item>
          ) : (
            <Menu.Item
              leftSection={<EyeOff size={16} aria-hidden="true" />}
              onClick={() => onHide(row, true)}
            >
              {t('pick.hide')}
            </Menu.Item>
          )}
        </Menu.Dropdown>
      </Menu>
    </li>
  )
}

/** P3 A: presets tick the list; nothing applies until Apply. */
function Presets({
  packs,
  language,
  onPreset,
  wide,
}: {
  packs: { id: string; title_en: string; title_es: string }[]
  language: 'en' | 'es'
  onPreset: (preset: ChoicePreset) => void
  wide: boolean
}) {
  const { t } = useTranslation()
  const tiles = [
    { preset: 'basic' as const, icon: ChestGlyph },
    { preset: 'armory' as const, icon: CrossedSwordsGlyph },
    { preset: 'mundane' as const, icon: Ban },
  ]
  return (
    <div className="pick-presets" data-wide={wide || undefined}>
      {tiles.map(({ preset, icon: Icon }) => (
        <UnstyledButton
          key={preset}
          className="btn btn-leather pick-preset"
          onClick={() => onPreset(preset)}
        >
          <Icon size={22} aria-hidden="true" />
          <span>
            <span className="pick-preset-name">{t(`pick.preset.${preset}`)}</span>
            <span className="pick-preset-hint">{t(`pick.preset.${preset}Hint`)}</span>
          </span>
        </UnstyledButton>
      ))}
      <Menu position="bottom-start" withinPortal>
        <Menu.Target>
          <UnstyledButton className="btn btn-leather pick-preset" aria-haspopup="menu">
            <PackageCheck size={18} aria-hidden="true" />
            <span>
              <span className="pick-preset-name">{t('pick.preset.pack')}</span>
              <span className="pick-preset-hint">{t('pick.preset.packHint')}</span>
            </span>
          </UnstyledButton>
        </Menu.Target>
        <Menu.Dropdown>
          {packs.map((pack) => (
            <Menu.Item key={pack.id} onClick={() => onPreset({ pack: pack.id })}>
              <span className="user-copy">{itemPackTitle(pack, language)}</span>
            </Menu.Item>
          ))}
        </Menu.Dropdown>
      </Menu>
    </div>
  )
}

function ChoiceFilters({
  filter,
  packs,
  language,
  counts,
  onChange,
}: {
  filter: ChoiceFilter
  packs: { id: string; title_en: string; title_es: string }[]
  language: 'en' | 'es'
  counts: ReturnType<typeof filterCounts>
  onChange: (filter: ChoiceFilter) => void
}) {
  const { t } = useTranslation()
  const { pack: perPack, category: perCategory, categories } = counts
  return (
    <>
      {packs.length > 1 && (
        <Checkbox.Group
          className="pick-rail-block"
          label={t('pick.packs')}
          value={[...filter.packs]}
          onChange={(value) => onChange({ ...filter, packs: value })}
        >
          <div className="pick-options">
            {packs.map((pack) => (
              <Checkbox
                key={pack.id}
                value={pack.id}
                label={
                  <span className="pick-option">
                    <span className="user-copy">{itemPackTitle(pack, language)}</span>
                    <span className="pick-option-count tabular">{perPack(pack.id)}</span>
                  </span>
                }
              />
            ))}
          </div>
        </Checkbox.Group>
      )}
      <Radio.Group
        className="pick-rail-block"
        label={t('pick.category')}
        value={filter.category}
        onChange={(value) => onChange({ ...filter, category: value as ItemCategory | 'all' })}
      >
        <div className="pick-options">
          <Radio value="all" label={t('pick.allCategories')} />
          {categories.map((category) => (
            <Radio
              key={category}
              value={category}
              label={
                <span className="pick-option">
                  <span>{t(`inventory.category.${category}`)}</span>
                  <span className="pick-option-count tabular">{perCategory(category)}</span>
                </span>
              }
            />
          ))}
        </div>
      </Radio.Group>
      <Radio.Group
        className="pick-rail-block"
        label={t('pick.rarity')}
        value={filter.rarity}
        onChange={(value) => onChange({ ...filter, rarity: value as ChoiceFilter['rarity'] })}
      >
        <div className="pick-options">
          <Radio value="all" label={t('pick.rarityAll')} />
          <Radio value="common" label={t('pick.rarityCommon')} />
          <Radio value="magic" label={t('pick.rarityMagic')} />
        </div>
      </Radio.Group>
    </>
  )
}
