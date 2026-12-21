import { useId, type MouseEvent, type ReactNode } from 'react'
import { UnstyledButton } from '@mantine/core'
import { BookOpen, ChevronRight, Gift, Map as TableMap, Play, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { dmPlaceHref } from '../../domain/dm-panels'
import { dmPanelIcons } from '../dm-panel-meta'
import './dm-home.css'

/** A ruled row: where to go, and at the end its count (accent) or current value (muted). A count
 * is read as its sentence through `description`, never as a bare number. */
export function HomeRow({
  to,
  onClick,
  icon: Icon,
  label,
  count,
  value,
  description,
}: {
  to: string
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void
  icon: LucideIcon
  label: string
  count?: number
  value?: ReactNode
  description?: string
}) {
  const id = useId()
  const shown = count ?? value
  return (
    <li>
      <Link
        to={to}
        onClick={onClick}
        className="dm-row"
        aria-describedby={description ? id : undefined}
      >
        <Icon size={20} aria-hidden="true" className="dm-row-icon" />
        <span className="dm-row-label">{label}</span>
        {shown !== undefined && shown !== null && (
          <span
            className={`dm-row-value tabular${count !== undefined ? ' is-count' : ''}`}
            aria-hidden={description ? true : undefined}
          >
            {shown}
          </span>
        )}
        <ChevronRight size={18} aria-hidden="true" className="dm-row-chevron" />
      </Link>
      {description && (
        <span id={id} className="visually-hidden">
          {description}
        </span>
      )}
    </li>
  )
}

/**
 * RYT-255 (M7): what the DM uses with the players in front of them, large, then a short list for
 * the rest. Ensayar en solitario opens a dialog; focus comes back to it through `onRehearse`.
 */
export function HomeShortcuts({
  campaignId,
  journalResume,
  proposals,
  onRehearse,
}: {
  campaignId: string
  /** The journal has a record to pick up. */
  journalResume: boolean
  /** Item proposals waiting: said on the storeroom row. */
  proposals: number
  onRehearse: (from: HTMLElement) => void
}) {
  const { t } = useTranslation()
  const base = `/campaign/${campaignId}`
  const proposalsId = useId()
  const big: { to: string; icon: LucideIcon; label: string; detail?: string }[] = [
    { to: `${base}/tabletop`, icon: TableMap, label: t('centre.shortcuts.table') },
    {
      to: dmPlaceHref(campaignId, 'items', 'loot'),
      icon: Gift,
      label: t('centre.shortcuts.loot'),
    },
    {
      to: `${base}/session`,
      icon: BookOpen,
      label: t('centre.shortcuts.journal'),
      detail: journalResume ? t('centre.shortcuts.resume') : undefined,
    },
  ]
  const Bestiary = dmPanelIcons.bestiary
  const Items = dmPanelIcons.items
  return (
    <section aria-labelledby="dm-home-table" className="dm-home-block">
      <h2 id="dm-home-table" className="dm-home-title" tabIndex={-1}>
        {t('centre.shortcuts.title')}
      </h2>
      <ul className="dm-big">
        {big.map(({ to, icon: Icon, label, detail }) => (
          <li key={label}>
            <Link to={to} className="dm-big-tile">
              <Icon size={22} aria-hidden="true" className="dm-big-icon" />
              <span className="dm-big-label">{label}</span>
              {detail && <span className="dm-big-detail">{detail}</span>}
            </Link>
          </li>
        ))}
      </ul>
      <ul className="dm-small">
        <li>
          <Link to={dmPlaceHref(campaignId, 'bestiary')} className="dm-small-row">
            <Bestiary size={18} aria-hidden="true" className="dm-small-icon" />
            <span className="dm-small-label">{t('centre.shortcuts.bestiary')}</span>
            <ChevronRight size={16} aria-hidden="true" className="dm-small-chevron" />
          </Link>
        </li>
        <li>
          <Link
            to={dmPlaceHref(campaignId, 'items')}
            className="dm-small-row"
            aria-describedby={proposals ? proposalsId : undefined}
          >
            <Items size={18} aria-hidden="true" className="dm-small-icon" />
            <span className="dm-small-label">{t('centre.shortcuts.storeroom')}</span>
            {proposals > 0 && (
              <span className="dm-small-value" id={proposalsId}>
                {t('centre.waiting.proposals', { count: proposals })}
              </span>
            )}
            <ChevronRight size={16} aria-hidden="true" className="dm-small-chevron" />
          </Link>
        </li>
        <li>
          <UnstyledButton
            className="dm-small-row"
            aria-haspopup="dialog"
            onClick={(event) => onRehearse(event.currentTarget)}
          >
            <Play size={18} aria-hidden="true" className="dm-small-icon" />
            <span className="dm-small-label">{t('centre.shortcuts.rehearse')}</span>
          </UnstyledButton>
        </li>
      </ul>
    </section>
  )
}
