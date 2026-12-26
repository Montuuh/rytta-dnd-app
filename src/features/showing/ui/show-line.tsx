import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { SmartphoneNfc } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ignorePresses } from './hands'
import './show-line.css'

export type ShowLineProps = {
  by: string | null
  /** The campaign's name, when it is not the one on screen. */
  campaign: string | null
  /** `from`: what had the keyboard, to give it back later. */
  onOpen: (from: HTMLElement | null) => void
}

const presses = [
  'pointerdown',
  'pointerup',
  'mousedown',
  'mouseup',
  'touchstart',
  'touchend',
  'click',
] as const

/** The narrowest line that still says its words. */
const besideMin = 280
/** Sheets and dialogs that take the screen; the small ones beside a button leave the line where it is. */
const covering =
  '.mantine-Modal-content, .mantine-Drawer-content, [data-slot="drawer-popup"], [role="dialog"][aria-modal="true"]'
const covered = () =>
  [...document.querySelectorAll(covering)].filter((sheet) => sheet.getClientRects().length > 0)

/**
 * RYT-266 (M2): the line at the top for whoever was in the middle of something. With the page in sight
 * it is one more of its notices; with a sheet open it goes over it, beside the one that leaves room for
 * it, and any other that reaches the top makes room: its own bar is never under the line.
 */
export function ShowLine({ by, campaign, onOpen }: ShowLineProps): ReactNode {
  const { t } = useTranslation()
  const button = useRef<HTMLButtonElement>(null)
  const before = useRef<HTMLElement | null>(null)

  const [end, setEnd] = useState(0)
  const [over, setOver] = useState(() => covered().length > 0)
  useEffect(() => {
    const root = document.documentElement
    const look = () => {
      const sheets = covered()
      setOver(sheets.length > 0)
      const height = button.current?.offsetHeight ?? 0
      const atTop = sheets
        .map((sheet) => sheet.getBoundingClientRect())
        .filter(({ top }) => top < height)
      const left = Math.min(...atTop.map((sheet) => sheet.left))
      // Beside a sheet at the right of a tablet nothing has to move.
      const beside = atTop.length > 0 && left >= besideMin
      setEnd(beside ? Math.round(window.innerWidth - left) : 0)
      // Once a sheet has made room it is no longer in the way, and it keeps the room.
      if (sheets.length === 0) root.removeAttribute('data-show-line')
      else if (atTop.length > 0 && !beside && !root.hasAttribute('data-show-line')) {
        root.setAttribute('data-show-line', '')
        // Its keys have just moved: a press on its way was for what was there.
        ignorePresses()
      }
      root.style.setProperty('--show-line', `${height}px`)
    }
    const timer = window.setInterval(look, 150)
    look()
    return () => {
      window.clearInterval(timer)
      root.removeAttribute('data-show-line')
      root.style.removeProperty('--show-line')
    }
  }, [])

  const open = useEffectEvent(() => {
    const active = document.activeElement
    const from = active === button.current ? before.current : active
    onOpen(from instanceof HTMLElement ? from : null)
  })
  useEffect(() => {
    // Taken before anything else hears of it: a sheet closes with a press outside it, and a field loses
    // the keyboard with one.
    const take = (event: Event) => {
      if (!(event.target instanceof Node) || !button.current?.contains(event.target)) return
      event.stopImmediatePropagation()
      if (event.type === 'mousedown') event.preventDefault()
      if (event.type === 'click') open()
    }
    for (const kind of presses) window.addEventListener(kind, take, true)
    return () => {
      for (const kind of presses) window.removeEventListener(kind, take, true)
    }
  }, [])

  const line = (
    <button
      ref={button}
      type="button"
      className="show-line"
      data-over={over || undefined}
      style={over && end > 0 ? { insetInlineEnd: end, width: 'auto' } : undefined}
      onFocus={({ relatedTarget }) => {
        before.current = relatedTarget instanceof HTMLElement ? relatedTarget : null
      }}
    >
      <SmartphoneNfc size={21} aria-hidden="true" />
      <span className="show-line-words user-copy">
        <b>{by === null ? t('showing.arrivesDm') : t('showing.arrives', { name: by })}</b>
        {campaign && <span>{campaign}</span>}
      </span>
      <span className="quiet-word show-line-look">{t('showing.look')}</span>
    </button>
  )
  const notices = over ? null : document.querySelector('.top-notices')
  return createPortal(line, notices ?? document.body)
}
