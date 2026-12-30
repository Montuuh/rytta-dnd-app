import { useEffect, useState } from 'react'
import { Menu } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import {
  Copy,
  Crosshair,
  DoorClosed,
  DoorOpen,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Move,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import type { DoorState, Item } from '../domain/model'

export interface MenuAt {
  item: Item
  /** Where it was asked for, in the window. */
  x: number
  y: number
  /** Opened by a finger that is still down. */
  held?: boolean
}

/**
 * The finger that opened the menu lifts over the map or over the menu itself. Until a moment after that,
 * nothing of the press counts: it neither closes the menu nor chooses what came up under the finger.
 */
function usePressOver(held: boolean) {
  const [over, setOver] = useState(!held)
  useEffect(() => {
    if (!held) return
    const kinds = ['mousedown', 'mouseup', 'click', 'touchend'] as const
    const swallow = (event: Event) => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    let timer = 0
    const lifted = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        for (const kind of kinds) window.removeEventListener(kind, swallow, true)
        setOver(true)
      }, 350)
    }
    for (const kind of kinds)
      window.addEventListener(kind, swallow, { capture: true, passive: false })
    window.addEventListener('pointerup', lifted, true)
    window.addEventListener('pointercancel', lifted, true)
    return () => {
      window.clearTimeout(timer)
      for (const kind of kinds) window.removeEventListener(kind, swallow, true)
      window.removeEventListener('pointerup', lifted, true)
      window.removeEventListener('pointercancel', lifted, true)
    }
  }, [held])
  return over
}

/** RYT-281: what can be done to one thing on the map, from the right button or a held finger. */
export function ItemMenu({
  at,
  name,
  canCopy,
  onClose,
  onOpen,
  onDoor,
  onHide,
  onLock,
  onMove,
  onCopy,
  onCenter,
  onRemove,
}: {
  at: MenuAt
  name: string
  canCopy: boolean
  onClose: () => void
  onOpen: () => void
  onDoor: (state: DoorState, secret?: boolean, reveal?: boolean) => void
  onHide: (hidden: boolean) => void
  onLock: (locked: boolean) => void
  onMove: () => void
  onCopy: () => void
  onCenter: () => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const { item } = at
  const over = usePressOver(at.held ?? false)
  const hides = item.kind === 'token' || item.kind === 'prop' || item.kind === 'area'
  const locks = item.kind === 'token' || item.kind === 'prop'
  return (
    <Menu
      opened
      closeOnClickOutside={over}
      onChange={(open) => !open && onClose()}
      position="right-start"
      withinPortal
      shadow="lg"
    >
      <Menu.Target>
        <span
          className="tt-menu-anchor"
          aria-hidden="true"
          style={{ left: `${at.x}px`, top: `${at.y}px` }}
        />
      </Menu.Target>
      <Menu.Dropdown aria-label={name}>
        <Menu.Label>{name}</Menu.Label>
        {item.kind === 'door' ? (
          <>
            {item.data.state === 'open' ? (
              <Menu.Item
                leftSection={<DoorClosed size={18} aria-hidden="true" />}
                onClick={() => onDoor('closed')}
              >
                {t('tabletop.menu.closeDoor')}
              </Menu.Item>
            ) : (
              <>
                <Menu.Item
                  leftSection={<DoorOpen size={18} aria-hidden="true" />}
                  onClick={() => onDoor('open')}
                >
                  {t('tabletop.menu.openDoor')}
                </Menu.Item>
                {Boolean(item.data.rooms?.length) && (
                  <Menu.Item
                    leftSection={<EyeOff size={18} aria-hidden="true" />}
                    onClick={() => onDoor('open', false, false)}
                  >
                    {t('tabletop.menu.openQuietly')}
                  </Menu.Item>
                )}
                <Menu.Item
                  leftSection={
                    item.data.state === 'locked' ? (
                      <LockOpen size={18} aria-hidden="true" />
                    ) : (
                      <Lock size={18} aria-hidden="true" />
                    )
                  }
                  onClick={() => onDoor(item.data.state === 'locked' ? 'closed' : 'locked')}
                >
                  {t(item.data.state === 'locked' ? 'tabletop.menu.unlock' : 'tabletop.menu.lock')}
                </Menu.Item>
              </>
            )}
          </>
        ) : (
          <Menu.Item
            leftSection={<SlidersHorizontal size={18} aria-hidden="true" />}
            onClick={onOpen}
          >
            {t('combat.detail.title')}
          </Menu.Item>
        )}
        {hides && (
          <Menu.Item
            leftSection={
              item.hidden ? (
                <Eye size={18} aria-hidden="true" />
              ) : (
                <EyeOff size={18} aria-hidden="true" />
              )
            }
            onClick={() => onHide(!item.hidden)}
          >
            {t(item.hidden ? 'tabletop.fight.show' : 'tabletop.fight.hide')}
          </Menu.Item>
        )}
        <Menu.Item
          leftSection={<Move size={18} aria-hidden="true" />}
          disabled={Boolean(item.locked)}
          onClick={onMove}
        >
          {t('tabletop.inspector.move')}
        </Menu.Item>
        {locks && (
          <Menu.Item
            leftSection={
              item.locked ? (
                <LockOpen size={18} aria-hidden="true" />
              ) : (
                <Lock size={18} aria-hidden="true" />
              )
            }
            onClick={() => onLock(!item.locked)}
          >
            {t(item.locked ? 'tabletop.menu.free' : 'tabletop.inspector.locked')}
          </Menu.Item>
        )}
        {canCopy && (
          <Menu.Item leftSection={<Copy size={18} aria-hidden="true" />} onClick={onCopy}>
            {t('tabletop.group.copy')}
          </Menu.Item>
        )}
        <Menu.Item leftSection={<Crosshair size={18} aria-hidden="true" />} onClick={onCenter}>
          {t('tabletop.inspector.centerTable')}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          className="tt-menu-danger"
          leftSection={<Trash2 size={18} aria-hidden="true" />}
          onClick={onRemove}
        >
          {t('tabletop.inspector.remove')}
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}
