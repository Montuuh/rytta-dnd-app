import { useEffect, type PointerEvent as ReactPointerEvent } from 'react'
import { Menu } from '@mantine/core'
import { GripVertical } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useMenuEscape } from './use-menu-escape'
import './reorder-grip.css'

/**
 * The grip of a reorderable row: drag it, or press it for Move up, Move down, To the top and To
 * the bottom (keyboard and screen readers use the menu). `onMove` gets a `moveBefore` index.
 */
export function ReorderGrip({
  label,
  index,
  count,
  onDragStart,
  onMove,
  onOpenChange,
  className,
}: {
  /** The accessible name, naming the row: "Move «The dark lighthouse»". */
  label: string
  index: number
  count: number
  onDragStart: (event: ReactPointerEvent<HTMLButtonElement>) => void
  onMove: (before: number) => void
  /** The menu opened or closed, for a sheet or editor that must leave Escape to it. */
  onOpenChange?: (open: boolean) => void
  className?: string
}) {
  const { t } = useTranslation()
  const escape = useMenuEscape()
  // Every way the menu closes (Escape on the grip included) reaches the owner, and an unmounted
  // grip leaves no menu counted as open.
  const opened = escape.menu.opened
  useEffect(() => {
    onOpenChange?.(opened)
  }, [opened, onOpenChange])
  useEffect(() => () => onOpenChange?.(false), [onOpenChange])
  // A lone row has nothing to move past: an empty place keeps the rows aligned.
  if (count < 2) return <span className="reorder-grip-spacer" aria-hidden="true" />
  return (
    <Menu position="bottom-start" withinPortal {...escape.menu}>
      <Menu.Target>
        <button
          type="button"
          className={['reorder-grip', className].filter(Boolean).join(' ')}
          aria-label={label}
          onPointerDown={onDragStart}
          onClickCapture={(event) => {
            if (event.currentTarget.dataset.dragged) {
              delete event.currentTarget.dataset.dragged
              event.stopPropagation()
              event.preventDefault()
            }
          }}
          {...escape.target}
        >
          <GripVertical size={18} aria-hidden="true" />
        </button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item disabled={index === 0} onClick={() => onMove(index - 1)}>
          {t('common.moveUp')}
        </Menu.Item>
        <Menu.Item disabled={index >= count - 1} onClick={() => onMove(index + 2)}>
          {t('common.moveDown')}
        </Menu.Item>
        <Menu.Item disabled={index === 0} onClick={() => onMove(0)}>
          {t('common.moveTop')}
        </Menu.Item>
        <Menu.Item disabled={index >= count - 1} onClick={() => onMove(count)}>
          {t('common.moveBottom')}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}
