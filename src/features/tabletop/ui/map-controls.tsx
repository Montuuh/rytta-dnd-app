import type { ReactNode } from 'react'
import { Menu } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Frame, Maximize, Minus, Plus, Undo2, Users } from 'lucide-react'
import { tabRow } from '@/shared/ui/tab-row'

// RYT-281: the keys that float over the DM's map.

/** Playing, a tap acts and the furniture stays put; preparing, everything can be moved. */
export type Mode = 'play' | 'prepare'

export function MapMode({ mode, onChange }: { mode: Mode; onChange: (mode: Mode) => void }) {
  const { t } = useTranslation()
  return (
    <div
      ref={tabRow}
      className="key-strip tt-mode"
      role="group"
      aria-label={t('tabletop.mode.label')}
    >
      {(['prepare', 'play'] as const).map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={mode === key}
          onClick={() => mode !== key && onChange(key)}
        >
          {t(`tabletop.mode.${key}`)}
        </button>
      ))}
    </div>
  )
}

/** What the table shows: centred here once, or following the party as it moves. */
export function TableMenu({
  canCenter,
  onCenter,
  follow,
  onFollow,
}: {
  /** Only a table set up knows which part of the map it shows. */
  canCenter: boolean
  onCenter: () => void
  follow: boolean
  onFollow: (on: boolean) => void
}) {
  const { t } = useTranslation()
  return (
    <Menu position="bottom-end" withinPortal closeOnItemClick={false}>
      <Menu.Target>
        <button type="button" aria-label={t('tabletop.tableMenu')}>
          <Frame size={18} aria-hidden="true" />
          <span className="tt-key-long">{t('module.tabletop')}</span>
        </button>
      </Menu.Target>
      <Menu.Dropdown>
        {!canCenter && <Menu.Label maw={260}>{t('tabletop.uncalibrated')}</Menu.Label>}
        <Menu.Item
          closeMenuOnClick
          disabled={!canCenter}
          leftSection={<Frame size={18} aria-hidden="true" />}
          onClick={onCenter}
        >
          {t('tabletop.frame.here')}
        </Menu.Item>
        <Menu.CheckboxItem
          checked={follow}
          closeMenuOnClick
          disabled={!canCenter}
          rightSection={<Users size={18} aria-hidden="true" />}
          onChange={onFollow}
        >
          {t('tabletop.frame.follow')}
        </Menu.CheckboxItem>
      </Menu.Dropdown>
    </Menu>
  )
}

/** Undo always in the same corner, with the zoom. */
export function MapCorner({
  keys,
  last,
  onUndo,
  onIn,
  onOut,
  onFit,
}: {
  /** A phone keeps here the keys of the table's screen. */
  keys?: ReactNode
  /** What the key takes back, in words; null while there is nothing. */
  last: string | null
  onUndo: () => void
  onIn: () => void
  onOut: () => void
  onFit: () => void
}) {
  const { t } = useTranslation()
  const off = !last
  return (
    <div className="tt-corner dark-ground">
      {keys}
      <div
        ref={tabRow}
        className="tt-zoom key-strip"
        role="group"
        aria-label={t('tabletop.zoom.label')}
      >
        <button
          type="button"
          className="tt-undo"
          aria-keyshortcuts="Control+Z Meta+Z"
          aria-label={last ? t('tabletop.undo.of', { what: last }) : t('tabletop.undo')}
          title={last ? t('tabletop.undo.of', { what: last }) : undefined}
          aria-disabled={off || undefined}
          onClick={() => {
            if (!off) onUndo()
          }}
        >
          <Undo2 size={18} aria-hidden="true" />
          <span className="tt-key-long">{t('tabletop.undo')}</span>
        </button>
        <button
          type="button"
          className="tt-icon-button is-zoom"
          onClick={onOut}
          aria-label={t('tabletop.zoom.out')}
        >
          <Minus size={18} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="tt-icon-button is-zoom"
          onClick={onIn}
          aria-label={t('tabletop.zoom.in')}
        >
          <Plus size={18} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="tt-icon-button"
          onClick={onFit}
          aria-label={t('tabletop.zoom.fit')}
        >
          <Maximize size={18} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}
