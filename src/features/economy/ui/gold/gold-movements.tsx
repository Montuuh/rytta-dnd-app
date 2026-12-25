import { useRef, useState } from 'react'
import { Alert, Button, NativeSelect } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, TriangleAlert, Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { StartingKitUndo } from '@/features/inventory'
import { MINUS } from '@/shared/lib/signed'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/shared/ui/kit/empty'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { economySnapshotQuery } from '../../api'
import { goldError } from '../../data/gold-repository'
import type { Movement } from '../../domain/gold'
import { useGoldMovements, useUndoGold } from '../../gold-api'
import { formatGold } from '../format'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import '@/shared/ui/rows.css'
import '../sheet.css'
import './gold.css'

type Entry = { key: string; group: string | null; rows: Movement[] }
type Run = { key: string; entries: Entry[] }
type Item = { type: 'entry'; entry: Entry } | { type: 'run'; run: Run }

/** One batch (an award, a charge, a loot hand-out, an undo) is one entry; every other movement is its own. */
function entriesOf(rows: readonly Movement[]): Entry[] {
  const entries: Entry[] = []
  for (const row of rows) {
    const last = entries.at(-1)
    if (row.group_id && last?.group === row.group_id) last.rows.push(row)
    else entries.push({ key: row.id, group: row.group_id, rows: [row] })
  }
  return entries
}

const undoable = (entry: Entry) =>
  entry.group !== null &&
  entry.rows.every(
    (row) => (row.kind === 'award' || row.kind === 'charge') && !row.reconstructed && !row.undone,
  )

const RUN_MIN = 3
/** Only plain, single-row movements of one kind and one character fold into a run. */
const foldable = (entry: Entry) => {
  const row = entry.rows[0]!
  return (
    entry.rows.length === 1 &&
    !undoable(entry) &&
    !row.undone &&
    row.kind !== 'undo' &&
    row.kind !== 'opening' &&
    row.kind !== 'unattributed' &&
    row.kind !== 'starting'
  )
}
const sameRun = (a: Entry, b: Entry) =>
  foldable(a) &&
  foldable(b) &&
  a.rows[0]!.kind === b.rows[0]!.kind &&
  a.rows[0]!.character_id === b.rows[0]!.character_id &&
  a.rows[0]!.created_at.slice(0, 10) === b.rows[0]!.created_at.slice(0, 10)

/** Nine sales to one character in a row read as one line that opens; the rest stay as they are. */
function itemsOf(entries: readonly Entry[]): Item[] {
  const items: Item[] = []
  for (let i = 0; i < entries.length;) {
    let j = i + 1
    while (j < entries.length && sameRun(entries[i]!, entries[j]!)) j += 1
    if (j - i >= RUN_MIN) {
      items.push({ type: 'run', run: { key: entries[i]!.key, entries: entries.slice(i, j) } })
    } else {
      for (let k = i; k < j; k += 1) items.push({ type: 'entry', entry: entries[k]! })
    }
    i = j
  }
  return items
}

function UndoButton({
  campaignId,
  entry,
  onDone,
}: {
  campaignId: string
  entry: Entry
  onDone: (message: string) => void
}) {
  const { t } = useTranslation()
  const undo = useUndoGold(campaignId)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const reason = entry.rows[0]?.reason ?? ''
  return (
    <div className="gd-entry-undo">
      <Button
        variant="default"
        loading={busy}
        leftSection={<Undo2 size={16} aria-hidden="true" />}
        aria-label={t('gold.moves.undoAria', { reason })}
        onClick={() => {
          setBusy(true)
          setFailed(null)
          undo(entry.group!)
            .then((done) => onDone(t(done.promise ? 'gold.undone.reopened' : 'gold.undone.plain')))
            .catch((error: unknown) => {
              const code = error instanceof Error ? goldError(error.message) : 'unavailable'
              setFailed(
                t(
                  code === 'undone' || code === 'state'
                    ? 'gold.undoFailed.done'
                    : code === 'insufficient' || code === 'invalid'
                      ? 'gold.undoFailed.spent'
                      : 'gold.undoFailed.other',
                ),
              )
            })
            .finally(() => setBusy(false))
        }}
      >
        {t('gold.undo')}
      </Button>
      {failed && (
        <p className="gd-short" role="alert">
          <TriangleAlert size={14} aria-hidden="true" />
          {failed}
        </p>
      )}
    </div>
  )
}

type Format = {
  gp: (value: number) => string
  time: (iso: string) => string
}

const signed = (value: number, gp: (value: number) => string) =>
  `${value > 0 ? '+' : MINUS}${gp(Math.abs(value))}`

function EntryItem({
  campaignId,
  entry,
  format,
  onUndone,
}: {
  campaignId: string
  entry: Entry
  format: Format
  onUndone: (message: string) => void
}) {
  const { t } = useTranslation()
  const reasonRef = useRef<HTMLParagraphElement>(null)
  const first = entry.rows[0]!
  const single = entry.rows.length === 1
  // An undo row reads as what it undid: "Deshecho: Misión de la torre".
  const reason =
    (first.kind === 'undo' && first.reason
      ? t('gold.moves.undoOf', { reason: first.reason })
      : first.kind === 'starting' && first.reason
        ? t('gold.moves.starting', { reason: first.reason })
        : first.kind === 'stash'
          ? t(first.delta < 0 ? 'economy.moves.toStash' : 'economy.moves.fromStash')
          : first.reason) ||
    (first.kind === 'opening'
      ? t('gold.moves.opening')
      : first.reconstructed
        ? t('gold.moves.rebuilt')
        : t('gold.moves.noReason'))
  const kind = t(`gold.kind.${first.kind}` as 'gold.kind.award')
  // The kind is not said twice: "Venta 41" already says it is a sale.
  const kindShown =
    first.kind !== 'undo' &&
    first.kind !== 'stash' &&
    !reason.toLocaleLowerCase().startsWith(kind.toLocaleLowerCase())
  const undone = entry.rows.every((row) => row.undone)
  const net = entry.rows.reduce((sum, row) => sum + row.delta, 0)
  const meta = [
    kindShown ? kind : null,
    single ? first.character_name : null,
    format.time(first.created_at),
    single ? t('gold.moves.after', { amount: format.gp(first.balance_after) }) : null,
    undone ? t('gold.moves.undone') : null,
  ].filter(Boolean)
  return (
    <li className="gd-entry" data-kind={first.kind} data-undone={undone || undefined}>
      <p className="gd-entry-top">
        <span ref={reasonRef} tabIndex={-1} className="gd-entry-reason user-copy">
          {reason}
        </span>
        <span className="gd-entry-delta tabular" data-sign={net > 0 ? 'up' : 'down'}>
          {signed(net, format.gp)}
        </span>
      </p>
      <p className="gd-entry-meta user-copy">{meta.join(' · ')}</p>
      {first.reason && first.reconstructed && (
        <p className="eco-quiet">{t('gold.moves.rebuiltNote')}</p>
      )}
      {!single && (
        <ul className="gd-entry-lines">
          {entry.rows.map((row) => (
            <li key={row.id}>
              <span className="gd-entry-name user-copy">
                {row.character_name}
                <span className="gd-entry-after tabular">
                  {' · '}
                  {t('gold.moves.after', { amount: format.gp(row.balance_after) })}
                </span>
              </span>
              <span className="gd-entry-delta tabular" data-sign={row.delta > 0 ? 'up' : 'down'}>
                {signed(row.delta, format.gp)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {/* RYT-247: a starting kit is undone whole (items and gold) by its own undo. */}
      {first.kind === 'starting' && single && first.group_id && (
        <StartingKitUndo
          campaignId={campaignId}
          characterId={first.character_id}
          characterName={first.character_name}
          kitId={first.group_id}
          gold={first.delta}
        />
      )}
      {undoable(entry) && (
        <UndoButton
          campaignId={campaignId}
          entry={entry}
          onDone={(message) => {
            onUndone(message)
            reasonRef.current?.focus({ preventScroll: true })
          }}
        />
      )}
    </li>
  )
}

function RunItem({
  campaignId,
  run,
  format,
  onUndone,
}: {
  campaignId: string
  run: Run
  format: Format
  onUndone: (message: string) => void
}) {
  const { t } = useTranslation()
  const first = run.entries[0]!.rows[0]!
  const total = run.entries.reduce((sum, entry) => sum + entry.rows[0]!.delta, 0)
  return (
    <li className="gd-run">
      <details>
        <summary className="gd-run-summary">
          <span className="gd-entry-reason gd-run-title user-copy">
            <ChevronDown size={18} aria-hidden="true" className="eco-chev" />
            {t('gold.moves.run', {
              name: first.character_name,
              count: run.entries.length,
              kind: t(`gold.kindPlural.${first.kind}` as 'gold.kindPlural.sale'),
            })}
          </span>
          <span className="gd-entry-delta tabular" data-sign={total > 0 ? 'up' : 'down'}>
            {signed(total, format.gp)}
          </span>
        </summary>
        <ol className="rows gd-run-entries">
          {run.entries.map((entry) => (
            <EntryItem
              key={entry.key}
              campaignId={campaignId}
              entry={entry}
              format={format}
              onUndone={onUndone}
            />
          ))}
        </ol>
      </details>
    </li>
  )
}

/**
 * The gold journal (RYT-211): every movement of the campaign's gold, newest first, with who, how
 * much, the purse after and why. Awards and charges can be undone from here; gold moved by a
 * shop, a trade or a hand edit has its own place to be undone.
 */
export function GoldMovements({ campaignId }: { campaignId: string }) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const { state } = useAuth()
  const [character, setCharacter] = useState<string | null>(null)
  const [undone, setUndone] = useState('')
  const people = useQuery({ ...economySnapshotQuery(state.user?.id ?? '', campaignId) })
  const list = useGoldMovements(campaignId, character)
  const gp = (value: number) => t('economy.gp', { value: formatGold(value, language) })
  const format: Format = {
    gp,
    time: (iso) =>
      new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' }).format(
        new Date(iso),
      ),
  }
  const dayLabel = new Intl.DateTimeFormat(language, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
  const rows = list.data?.pages.flatMap((page) => page.movements) ?? []
  const entries = entriesOf(rows)
  // Entries come newest first; a day header opens each new calendar day.
  const days: { key: string; label: string; items: Item[] }[] = []
  for (const item of itemsOf(entries)) {
    const at = item.type === 'run' ? item.run.entries[0]!.rows[0]! : item.entry.rows[0]!
    const label = dayLabel.format(new Date(at.created_at))
    const last = days.at(-1)
    if (last?.key === label) last.items.push(item)
    else days.push({ key: label, label, items: [item] })
  }

  return (
    <section className="gd-moves" aria-labelledby="gd-moves-title">
      <div className="gd-moves-head">
        <h3 id="gd-moves-title" className="eco-h">
          {t('gold.moves.title')}
        </h3>
        {people.data && (
          <NativeSelect
            label={t('gold.moves.who')}
            className="gd-moves-filter"
            value={character ?? ''}
            onChange={(event) => setCharacter(event.currentTarget.value || null)}
            data={[
              { value: '', label: t('gold.moves.everyone') },
              ...people.data.characters.map((entry) => ({ value: entry.id, label: entry.name })),
            ]}
          />
        )}
      </div>
      {list.isPending && (
        <div role="status" className="eco-loading">
          <span className="visually-hidden">{t('gold.moves.loading')}</span>
          <Skeleton className="tw:h-16 tw:w-full" />
          <Skeleton className="tw:h-16 tw:w-full" />
          <Skeleton className="tw:h-16 tw:w-full" />
        </div>
      )}
      {list.isError && (
        <Alert color="red" role="alert" icon={<TriangleAlert size={18} aria-hidden="true" />}>
          <p>{t('gold.moves.error')}</p>
          <Button variant="default" mt="sm" onClick={() => void list.refetch()}>
            {t('common.retry')}
          </Button>
        </Alert>
      )}
      {list.isSuccess && entries.length === 0 && (
        <Empty className="eco-empty">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <CoinsGlyph aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>{t('gold.moves.emptyTitle')}</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}
      {/* Said here, not in a toast: on a tablet the toast would cover this sheet's close button. */}
      <p className="eco-quiet" role="status">
        {undone}
      </p>
      {days.map((day) => (
        <div key={day.key} className="gd-day">
          <h4 className="gd-day-h">{day.label}</h4>
          <ol className="rows">
            {day.items.map((item) =>
              item.type === 'run' ? (
                <RunItem
                  key={item.run.key}
                  campaignId={campaignId}
                  run={item.run}
                  format={format}
                  onUndone={setUndone}
                />
              ) : (
                <EntryItem
                  key={item.entry.key}
                  campaignId={campaignId}
                  entry={item.entry}
                  format={format}
                  onUndone={setUndone}
                />
              ),
            )}
          </ol>
        </div>
      ))}
      {list.hasNextPage && (
        <Button
          variant="default"
          fullWidth
          loading={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          {t('gold.moves.older')}
        </Button>
      )}
      {list.isFetchNextPageError && (
        <Alert color="red" role="alert">
          {t('gold.moves.error')}
        </Alert>
      )}
    </section>
  )
}
