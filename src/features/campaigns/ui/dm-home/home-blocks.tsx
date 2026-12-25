import { useId, type MouseEvent, type ReactNode } from 'react'
import { UnstyledButton } from '@mantine/core'
import { ChevronRight, Play, SmartphoneNfc, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useShow } from '@/shared/ui/show-context'
import { dmPlaceHref } from '../../domain/dm-panels'
import { dmPanelIcons } from '../dm-panel-meta'
import { GiftGlyph } from '@/shared/ui/glyphs/drawings/gift'
import { MapGlyph } from '@/shared/ui/glyphs/drawings/map'
import { OpenBookGlyph } from '@/shared/ui/glyphs/drawings/open-book'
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
  lastSession,
  onRehearse,
}: {
  campaignId: string
  /** What the last session record names (its encounter), shown on the journal tile. */
  lastSession: string | null
  onRehearse: (from: HTMLElement) => void
}) {
  const { t } = useTranslation()
  const show = useShow()
  const base = `/campaign/${campaignId}`
  const big: { to: string; icon: LucideIcon; label: string; detail?: string }[] = [
    { to: `${base}/tabletop`, icon: MapGlyph, label: t('centre.shortcuts.table') },
    {
      to: dmPlaceHref(campaignId, 'items', 'loot'),
      icon: GiftGlyph,
      label: t('centre.shortcuts.loot'),
    },
    {
      to: `${base}/session`,
      icon: OpenBookGlyph,
      label: t('centre.shortcuts.journal'),
      detail: lastSession ? t('centre.shortcuts.last', { what: lastSession }) : undefined,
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
              {detail && <span className="dm-big-detail user-copy">{detail}</span>}
            </Link>
          </li>
        ))}
        {show && (
          <li>
            <UnstyledButton
              className="dm-big-tile"
              aria-haspopup="dialog"
              onClick={() => show.choose()}
            >
              <SmartphoneNfc size={22} aria-hidden="true" className="dm-big-icon" />
              <span className="dm-big-label">{t('showing.show')}</span>
            </UnstyledButton>
          </li>
        )}
      </ul>
      <ul className="dm-small">
        {/* From 75em the side list of panels is the one home of Bestiario and the storeroom. */}
        <li className="dm-in-side-nav">
          <Link to={dmPlaceHref(campaignId, 'bestiary')} className="dm-small-row">
            <Bestiary size={18} aria-hidden="true" className="dm-small-icon" />
            <span className="dm-small-label">{t('centre.shortcuts.bestiary')}</span>
            <ChevronRight size={16} aria-hidden="true" className="dm-small-chevron" />
          </Link>
        </li>
        <li className="dm-in-side-nav">
          <Link to={dmPlaceHref(campaignId, 'items')} className="dm-small-row">
            <Items size={18} aria-hidden="true" className="dm-small-icon" />
            <span className="dm-small-label">{t('centre.shortcuts.storeroom')}</span>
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
