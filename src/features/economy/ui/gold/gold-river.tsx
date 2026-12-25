import type { ReactNode } from 'react'
import { Alert, Button } from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { MINUS } from '@/shared/lib/signed'
import { Empty, EmptyHeader, EmptyMedia, EmptyTitle } from '@/shared/ui/kit/empty'
import { Skeleton } from '@/shared/ui/kit/skeleton'
import { economySnapshotQuery } from '../../api'
import { useGoldMovements } from '../../gold-api'
import { riverOf } from '../../domain/gold'
import type { RiverLevel } from '../../domain/snapshot'
import { formatGold } from '../format'
import { CoinsGlyph } from '@/shared/ui/glyphs/drawings/coins'
import '@/shared/ui/ledger-table.css'
import '../sheet.css'
import './gold.css'

const sources = ['award', 'loot', 'sale', 'manual_in'] as const
const sinks = ['purchase', 'charge', 'manual_out'] as const

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0)
const round2 = (value: number) => Math.round(value * 100) / 100

/**
 * One level of the river as a ledger: what came in, what went out, and the balance, each line with
 * a thin rule whose length is its share of the busiest line of the whole river (the figure is
 * always written; the rule only helps the eye compare levels).
 */
function Level({ level, scale, current }: { level: RiverLevel; scale: number; current: boolean }) {
  const { t, i18n } = useTranslation()
  const language = i18n.language
  const gp = (value: number) => t('economy.gp', { value: formatGold(value, language) })
  const date = (iso: string) =>
    new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short' }).format(new Date(iso))
  const came = round2(sum(sources.map((key) => level.sources[key])))
  const went = round2(sum(sinks.map((key) => level.sinks[key])))
  const net = round2(came - went)
  const lines = (
    kind: 'src' | 'sink',
    keys: readonly (keyof RiverLevel['sources'] | keyof RiverLevel['sinks'])[],
  ) =>
    keys
      .map((key) => ({
        key,
        value: (kind === 'src'
          ? level.sources[key as keyof RiverLevel['sources']]
          : level.sinks[key as keyof RiverLevel['sinks']]) as number,
      }))
      .filter((line) => line.value > 0)
  const incoming = lines('src', sources)
  const outgoing = lines('sink', sinks)
  const when = level.from
    ? level.to
      ? t('gold.river.between', { from: date(level.from), to: date(level.to) })
      : t('gold.river.since', { date: date(level.from) })
    : t('gold.river.before')
  const heading =
    level.level === null
      ? t('economy.river.noLevel')
      : t('gold.river.level', { level: level.level })
  const empty = incoming.length === 0 && outgoing.length === 0

  const table = (
    <table className="ledger gd-ledger">
      <caption className="visually-hidden">{`${heading}, ${when}`}</caption>
      <thead className="visually-hidden">
        <tr>
          <th scope="col">{t('gold.river.concept')}</th>
          <th scope="col">{t('gold.river.gold')}</th>
        </tr>
      </thead>
      <tbody>
        {incoming.length > 0 && (
          <tr className="gd-ledger-head">
            <th scope="rowgroup" colSpan={2}>
              {t('gold.river.came')}
            </th>
          </tr>
        )}
        {incoming.map((line) => (
          <tr key={line.key} className="gd-ledger-line" data-side="in">
            <th scope="row">{t(`gold.river.src.${line.key}` as 'gold.river.src.award')}</th>
            <td className="ledger-num ledger-strong">
              <span
                className="gd-rule"
                aria-hidden="true"
                style={{ width: `${(line.value / scale) * 100}%` }}
              />
              +{gp(line.value)}
            </td>
          </tr>
        ))}
        {incoming.length > 0 && (
          <tr className="gd-ledger-total">
            <th scope="row">{t('gold.river.in')}</th>
            <td className="ledger-num ledger-strong">+{gp(came)}</td>
          </tr>
        )}
        {outgoing.length > 0 && (
          <tr className="gd-ledger-head">
            <th scope="rowgroup" colSpan={2}>
              {t('gold.river.went')}
            </th>
          </tr>
        )}
        {outgoing.map((line) => (
          <tr key={line.key} className="gd-ledger-line" data-side="out">
            <th scope="row">{t(`gold.river.sink.${line.key}` as 'gold.river.sink.purchase')}</th>
            <td className="ledger-num ledger-strong">
              <span
                className="gd-rule"
                aria-hidden="true"
                style={{ width: `${(line.value / scale) * 100}%` }}
              />
              {MINUS}
              {gp(line.value)}
            </td>
          </tr>
        ))}
        {outgoing.length > 0 && (
          <tr className="gd-ledger-total">
            <th scope="row">{t('gold.river.out')}</th>
            <td className="ledger-num ledger-strong">{`${MINUS}${gp(went)}`}</td>
          </tr>
        )}
        <tr className="gd-ledger-net">
          <th scope="row">{t('gold.river.net')}</th>
          <td className="ledger-num" data-sign={net > 0 ? 'up' : net < 0 ? 'down' : 'flat'}>
            {net > 0 ? '+' : net < 0 ? MINUS : ''}
            {gp(Math.abs(net))}
          </td>
        </tr>
      </tbody>
    </table>
  )

  return (
    <details className="gd-level" open={current || undefined}>
      <summary className="gd-level-summary">
        <span className="gd-level-title">
          <ChevronDown size={18} aria-hidden="true" className="eco-chev" />
          {heading}
        </span>
        <span className="gd-level-when">{when}</span>
        <span
          className="gd-level-net tabular"
          data-sign={net > 0 ? 'up' : net < 0 ? 'down' : 'flat'}
        >
          {empty
            ? t('gold.river.still')
            : `${net > 0 ? '+' : net < 0 ? MINUS : ''}${gp(Math.abs(net))}`}
        </span>
      </summary>
      {empty ? <p className="eco-quiet">{t('gold.river.empty')}</p> : table}
      {level.transfers > 0 && (
        <p className="eco-quiet">{t('gold.river.transfers', { amount: gp(level.transfers) })}</p>
      )}
    </details>
  )
}

/**
 * The gold river (RYT-211): where the party's gold came from and where it went, level by level, as
 * a ledger column of sources and sinks. It reads the DM's Treasury snapshot (last six levels).
 * Starting kits stay out of it, as opening balances do; when they are all the gold that moved, the
 * section is left out instead of saying that no gold moved above a kit's entry (RYT-247).
 */
export function GoldRiver({ campaignId, title }: { campaignId: string; title: string }) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const query = useQuery({ ...economySnapshotQuery(state.user?.id ?? '', campaignId) })
  const moves = useGoldMovements(campaignId, null)
  const river = query.data && riverOf(query.data)
  const section = (content: ReactNode) => (
    <section aria-labelledby="gd-river-title">
      <h3 id="gd-river-title" className="eco-h">
        {title}
      </h3>
      {content}
    </section>
  )
  if (query.isPending)
    return section(
      <div role="status" className="eco-loading">
        <span className="visually-hidden">{t('gold.river.loading')}</span>
        <Skeleton className="tw:h-16 tw:w-full" />
        <Skeleton className="tw:h-40 tw:w-full" />
      </div>,
    )
  if (!query.data)
    return section(
      <Alert color="red" role="alert" icon={<TriangleAlert size={18} aria-hidden="true" />}>
        <p>{t('gold.river.error')}</p>
        <Button variant="default" mt="sm" onClick={() => void query.refetch()}>
          {t('common.retry')}
        </Button>
      </Alert>,
    )
  if (!river || river.length === 0) {
    const kitsOnly = (moves.data?.pages ?? []).some((page) =>
      page.movements.some((row) => row.kind === 'starting'),
    )
    if (kitsOnly) return null
    return section(
      <Empty className="eco-empty">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <CoinsGlyph aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>{t('gold.river.noneTitle')}</EmptyTitle>
        </EmptyHeader>
      </Empty>,
    )
  }
  const levels = [...river].reverse()
  const scale = Math.max(
    1,
    ...levels.flatMap((level) => [...Object.values(level.sources), ...Object.values(level.sinks)]),
  )
  return section(
    <div className="gd-river">
      {levels.map((level, index) => (
        <Level
          key={`${level.level}-${level.from ?? 'start'}`}
          level={level}
          scale={scale}
          current={index === 0}
        />
      ))}
    </div>,
  )
}
