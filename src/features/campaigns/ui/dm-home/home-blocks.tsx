import { Fragment, useId, type MouseEvent, type ReactNode } from 'react'
import { UnstyledButton } from '@mantine/core'
import { ChevronRight, Play, SmartphoneNfc, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useCartWaiting, useLootTools } from '@/shared/ui/loot-context'
import { useShow } from '@/shared/ui/show-context'
import { dmPlaceHref } from '../../domain/dm-panels'
import { dmPanelIcons } from '../dm-panel-meta'
import { GiftGlyph } from '@/shared/ui/glyphs/drawings/gift'
import { MapGlyph } from '@/shared/ui/glyphs/drawings/map'
import { OpenBookGlyph } from '@/shared/ui/glyphs/drawings/open-book'
import { tabRow } from '@/shared/ui/tab-row'
import '@/shared/ui/rows.css'
import './dm-home.css'

/** A ruled row: where to go, and at the end its count or current value. A count is read as its
 * sentence through `description`, never as a bare number. */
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
    <li className="rows-line">
      <Link
        to={to}
        onClick={onClick}
        className="rows-press"
        aria-describedby={description ? id : undefined}
      >
        <Icon size={24} aria-hidden="true" className="dm-row-icon" />
        <span className="rows-words rows-name">{label}</span>
        {shown !== undefined && shown !== null && (
          <span
            className={count === undefined ? 'rows-note tabular' : 'rows-value'}
            aria-hidden={description ? true : undefined}
          >
            {shown}
          </span>
        )}
        <ChevronRight size={18} aria-hidden="true" />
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
 * RYT-255 (M7): what the DM uses with the players in front of them, as one strip of keys, then a
 * short list for the rest. Ensayar en solitario opens a dialog; focus comes back to it through `onRehearse`.
 */
export function HomeShortcuts({
  campaignId,
  lastSession,
  onRehearse,
}: {
  campaignId: string
  /** What the last session record names (its encounter), told by the journal's key. */
  lastSession: string | null
  onRehearse: (from: HTMLElement) => void
}) {
  const { t } = useTranslation()
  const show = useShow()
  const loot = useLootTools()
  const waiting = useCartWaiting()
  const base = `/campaign/${campaignId}`
  const keys: { to: string; icon: LucideIcon; label: string; detail?: string }[] = [
    { to: `${base}/tabletop`, icon: MapGlyph, label: t('centre.shortcuts.table') },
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
      <div ref={tabRow} className="key-strip dm-keys" data-grow="">
        {keys.map(({ to, icon: Icon, label, detail }, place) => (
          <Fragment key={label}>
            <Link to={to}>
              <Icon size={28} aria-hidden="true" />
              {label}
              {detail && <span className="dm-key-detail user-copy">{detail}</span>}
            </Link>
            {/* RYT-273: over this page, with what waits in the cart. */}
            {place === 0 && loot && (
              <UnstyledButton aria-haspopup="dialog" onClick={() => loot.open()}>
                <GiftGlyph size={28} aria-hidden="true" />
                {t('centre.shortcuts.loot')}
                {waiting && <span className="dm-key-detail">{waiting}</span>}
              </UnstyledButton>
            )}
          </Fragment>
        ))}
        {show && (
          <UnstyledButton aria-haspopup="dialog" onClick={() => show.choose()}>
            <SmartphoneNfc size={28} strokeWidth={1.6} aria-hidden="true" />
            {t('showing.show')}
          </UnstyledButton>
        )}
      </div>
      <ul className="rows">
        {/* From 75em the side list of panels is the one home of Bestiario and the storeroom. */}
        <li className="rows-line dm-in-side-nav">
          <Link to={dmPlaceHref(campaignId, 'bestiary')} className="rows-press">
            <Bestiary size={24} aria-hidden="true" className="dm-row-icon" />
            <span className="rows-words rows-name">{t('centre.shortcuts.bestiary')}</span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        </li>
        <li className="rows-line dm-in-side-nav">
          <Link to={dmPlaceHref(campaignId, 'items')} className="rows-press">
            <Items size={24} aria-hidden="true" className="dm-row-icon" />
            <span className="rows-words rows-name">{t('centre.shortcuts.storeroom')}</span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        </li>
        <li className="rows-line">
          <UnstyledButton
            className="rows-press"
            aria-haspopup="dialog"
            onClick={(event) => onRehearse(event.currentTarget)}
          >
            <Play size={20} aria-hidden="true" className="dm-row-icon" />
            <span className="rows-words rows-name">{t('centre.shortcuts.rehearse')}</span>
          </UnstyledButton>
        </li>
      </ul>
    </section>
  )
}
