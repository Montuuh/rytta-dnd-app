import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { UnstyledButton } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { ChevronRight, Settings } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { closeOnEscapeWhileOpening } from '@/shared/ui/escape-while-opening'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Drawer } from '@/shared/ui/overlays'
import { afterOverlayEntriesSettle } from '@/shared/ui/use-back-to-close'
import { dmPlaceHref, type DmPanel } from '../../domain/dm-panels'
import { CoverRow, CoverSheet } from '../cover-setting'
import { dmPanelIcons, dmPanelLabels } from '../dm-panel-meta'
import { useCoverSetting } from '../use-cover-setting'
import { HomeRow } from './home-blocks'
import '@/shared/ui/rows.css'
import './dm-home.css'

export type SettingRow = {
  panel: DmPanel
  value?: ReactNode
  count?: number
  description?: string
}

/** How many panels the row names before "y N más". */
const named = 3

/**
 * RYT-255 (M8): the campaign's settings folded into one row that opens them in a sheet: from the
 * bottom on a phone, from the right from 48em. Each keeps its current value. The cover comes first
 * (RYT-262) and opens its eight paintings over this sheet; Back and Escape close one at a time.
 */
export function CampaignSettingsBlock({
  campaignId,
  rows,
}: {
  campaignId: string
  rows: readonly SettingRow[]
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const wide = useMediaQuery('(min-width: 48em)')
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const cover = useCoverSetting()
  const [coverOpen, setCoverOpen] = useState(false)
  const coverRow = useRef<HTMLButtonElement>(null)
  const stopEarlyEscape = useRef<() => void>(() => {})
  useEffect(() => () => stopEarlyEscape.current(), [])
  const leave = () => {
    setOpen(false)
    setCoverOpen(false)
    stopEarlyEscape.current()
    cover.left(() => opener.current)
  }
  const close = () => {
    leave()
    focusWhenReady(() => opener.current, { leaving: '[role="dialog"]' })
  }
  const backToSettings = () => {
    setCoverOpen(false)
    stopEarlyEscape.current()
    focusWhenReady(() => coverRow.current)
  }
  // A choice closes the sheet first and then navigates, so its history entry is given back
  // before the panel's address lands.
  const choose = (event: MouseEvent<HTMLAnchorElement>, panel: DmPanel) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return
    event.preventDefault()
    leave()
    void afterOverlayEntriesSettle().then(() => navigate(dmPlaceHref(campaignId, panel)))
  }
  const labels = [t('start.create.cover'), ...rows.map((row) => t(dmPanelLabels[row.panel]))]
  const summary = t('centre.settings.summary', {
    names: labels.slice(0, named).join(', '),
    count: Math.max(0, labels.length - named),
  })
  return (
    // From 75em the side list of panels holds them all: this row is not drawn there.
    <section aria-labelledby="dm-home-settings" className="dm-home-block dm-in-side-nav">
      <h2 id="dm-home-settings" className="visually-hidden">
        {t('centre.settings.title')}
      </h2>
      <div className="rows">
        <div className="rows-line">
          <UnstyledButton
            ref={opener}
            className="rows-press"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-describedby="dm-home-settings-summary"
            onClick={() => {
              setOpen(true)
              stopEarlyEscape.current()
              stopEarlyEscape.current = closeOnEscapeWhileOpening(close)
            }}
          >
            <Settings size={22} aria-hidden="true" className="dm-row-icon" />
            <span className="rows-words">
              <span className="rows-name">{t('centre.settings.title')}</span>
              <span className="rows-note" id="dm-home-settings-summary">
                {summary}
              </span>
            </span>
            <ChevronRight size={18} aria-hidden="true" />
          </UnstyledButton>
        </div>
      </div>
      <Drawer
        opened={open}
        onClose={close}
        position={wide ? 'right' : 'bottom'}
        size={wide ? '24rem' : 'auto'}
        title={t('centre.settings.title')}
        className="bottom-sheet"
        data-position={wide ? 'right' : 'bottom'}
        returnFocus={false}
        // One Escape, one sheet.
        closeOnEscape={!coverOpen}
        closeButtonProps={{ 'aria-label': t('panel.close'), size: 44 }}
      >
        <ul className="rows dm-settings-rows">
          <CoverRow
            setting={cover}
            buttonRef={coverRow}
            expanded={coverOpen}
            onOpen={() => {
              cover.opened()
              setCoverOpen(true)
              stopEarlyEscape.current()
              stopEarlyEscape.current = closeOnEscapeWhileOpening(backToSettings)
            }}
          />
          {rows.map(({ panel, value, count, description }) => (
            <HomeRow
              key={panel}
              to={dmPlaceHref(campaignId, panel)}
              onClick={(event) => choose(event, panel)}
              icon={dmPanelIcons[panel]}
              label={t(dmPanelLabels[panel])}
              value={value}
              count={count}
              description={description}
            />
          ))}
        </ul>
      </Drawer>
      <CoverSheet opened={coverOpen} setting={cover} onBack={backToSettings} onClose={close} />
    </section>
  )
}
