import { useLayoutEffect, type RefObject } from 'react'
import { noticesRoot, watchNotices } from './feedback'

/**
 * m3: the map's notices never cover its floating controls (zoom, Fit, the kinds, the plots), so
 * for the ten seconds Undo is offered every control stays in reach: beside them where there is
 * room (a tablet), above them where there is not (a phone), narrower beside them when the screen
 * is too short for it above them (large text on a laptop), and never over the plots column or an
 * open side panel. What the keyboard reaches on the map is never under it either: the notice moves
 * above (or below) it and Undo stays further on in the tab order. It says where on the page's root
 * (`data-thr-notice`, `data-thr-notice-shift` and the `--thr-notice-*` lengths, threads.css) and
 * clears them when it ends. `layout` names what moves the controls without resizing them (the
 * plots column or a side panel opening).
 */
export function useNoticeClearance(frame: RefObject<HTMLElement | null>, layout: string) {
  useLayoutEffect(() => {
    const dock = frame.current?.querySelector<HTMLElement>('.thr-legend-dock')
    if (!dock) return
    const root = document.documentElement
    const clear = () => {
      delete root.dataset.thrNotice
      delete root.dataset.thrNoticeShift
      delete root.dataset.thrNoticeAside
      delete root.dataset.thrNoticeSlim
      for (const name of ['--thr-notice-lift', '--thr-notice-left', '--thr-notice-width'])
        root.style.removeProperty(name)
    }
    const notices = document.querySelector<HTMLElement>(
      `${noticesRoot}[data-position="bottom-center"]`,
    )
    const shown = (selector: string) => {
      const node = frame.current?.querySelector(selector)
      const box = node?.getBoundingClientRect()
      return box && box.width > 0 && getComputedStyle(node!).visibility !== 'hidden'
        ? box
        : undefined
    }
    const shift = (left: number, wide: number) => {
      root.dataset.thrNoticeShift = ''
      root.style.setProperty('--thr-notice-left', `${Math.round(left)}px`)
      root.style.setProperty('--thr-notice-width', `${Math.round(wide)}px`)
    }
    const lift = (by: number) => {
      root.dataset.thrNotice = 'above'
      root.style.setProperty('--thr-notice-lift', `${Math.max(0, Math.round(by))}px`)
    }
    // Nothing rises over the toolbar, or over the map's top where the toolbar is not above it.
    const ceiling = (below: number) => {
      const map = frame.current?.getBoundingClientRect()
      const toolbar = document.querySelector('.thr-toolbar')?.getBoundingClientRect()
      return Math.max(0, map?.top ?? 0, toolbar && toolbar.top < below ? toolbar.bottom : 0)
    }
    // Narrowed, a notice still shows Undo's whole label inside it.
    const fits = () =>
      [...(notices?.querySelectorAll<HTMLElement>('.chr-notice') ?? [])].every((line) => {
        const edge = line.getBoundingClientRect().right + 1
        return [...line.querySelectorAll<HTMLElement>('button, .mantine-Button-label')].every(
          (part) =>
            part.getBoundingClientRect().right <= edge && part.scrollWidth <= part.clientWidth + 1,
        )
      })
    // On one line, Undo whole: the shortest the notice can be.
    const oneLine = () => {
      const line = notices?.querySelector<HTMLElement>('.chr-notice')
      const undo = line?.querySelector<HTMLElement>('button')
      return !!line && !!undo && line.offsetHeight <= undo.offsetHeight + 4 && fits()
    }
    const settle = () => {
      const box = dock.getBoundingClientRect()
      const map = frame.current?.getBoundingClientRect()
      const across = window.innerWidth
      const rem = parseFloat(getComputedStyle(root).fontSize) || 16
      const width = Math.min(noticeWidth * rem, across - 2 * noticeMargin * rem)
      // An open side panel ends the room on the right, as the screen's edge does.
      const panel = shown('.thr-panel')
      const end = panel ? panel.left : across
      clear()
      // The people still off the map, in their row below it, are never covered either (R31-S2):
      // they are dragged onto the map. The row's empty room is free.
      const canvas = frame.current?.querySelector('.thr-canvas')?.getBoundingClientRect()
      const offMap = [
        ...(frame.current?.querySelectorAll('.thr-row-title, .thr-row-person') ?? []),
      ].map((one) => one.getBoundingClientRect())
      const onTray = () => {
        const at = notices?.getBoundingClientRect()
        return (
          !!at &&
          at.height > 0 &&
          offMap.some(
            (one) =>
              one.width > 0 &&
              one.left < at.right &&
              at.left < one.right &&
              one.top < at.bottom &&
              at.top < one.bottom,
          )
        )
      }
      // Centred at the foot, it already clears the controls.
      if ((across - width) / 2 >= box.right + 8 && (across + width) / 2 <= end - 12 && !onTray())
        return
      // At the map's foot rather than over those people.
      const offTray = () => {
        if (onTray() && canvas) lift(window.innerHeight - canvas.bottom + 8)
      }
      // R29-S1: below the map, where there is room under it and no row of people there, it covers
      // neither a control nor a zone.
      const foot = notices?.getBoundingClientRect()
      if (
        canvas &&
        foot &&
        foot.height > 0 &&
        foot.top >= canvas.bottom + 4 &&
        !onTray() &&
        (across + width) / 2 <= end - 12
      )
        return
      // Beside the controls, short of the minimap (it is dragged and zoomed too), the panel and
      // the map's own edge (R31-N1).
      // Far away it hides (threads.css), a moment after the far view starts: gone already (R32-B1).
      const minimap = frame.current?.matches('[data-far]') ? undefined : shown('.thr-minimap')
      const room =
        Math.min(minimap ? minimap.left : across, end, (map?.right ?? across) + 4) - box.right - 24
      if (room >= Math.min(width, 20 * rem)) {
        root.dataset.thrNotice = 'beside'
        shift(box.right + 12, Math.min(width, room))
        offTray()
        return
      }
      // R29-S1: where the tools lie in a row along the map's foot (a tablet), the notice lies on
      // that row beside them when it still fits on one line there, Undo whole: the zones keep the
      // map above the row.
      const along =
        Math.min(end - 12, across - noticeMargin * rem, (map?.right ?? across) - 8) - box.right - 12
      if (getComputedStyle(dock).flexDirection === 'row' && along >= narrowest * rem) {
        shift(box.right + 12, Math.min(width, along))
        lift(window.innerHeight - box.bottom)
        if (oneLine()) return
        // Undo without its icon, as narrower beside the zoom buttons.
        root.dataset.thrNoticeSlim = ''
        if (oneLine()) return
        clear()
      }
      // Above the controls, unless it would rise over the toolbar (or the map's top) there: then
      // beside them, narrower, where there is any room for it.
      const tall = notices?.offsetHeight ?? 0
      if (tall > 0 && box.top - 8 - tall < ceiling(box.top) && room >= narrowest * rem) {
        root.dataset.thrNotice = 'beside'
        shift(box.right + 12, room)
        offTray()
        return
      }
      // Above the controls and below the toolbar (the gap between the toolbar and the map counts
      // here: the toolbar is what must stay clear). Centred over the map between the plots column
      // and the panel, over neither of them; where it does not fit there, right of the zoom
      // buttons, above the kinds alone. Placed before it is measured: narrower, the words take
      // more lines and the notice grows taller.
      const height = window.innerHeight
      const toolbar = document.querySelector('.thr-toolbar')?.getBoundingClientRect()
      const roof =
        toolbar && toolbar.top < box.top ? toolbar.bottom + 4 : Math.max(0, map?.top ?? 0) + 8
      const below = [...dock.querySelectorAll('.thr-zoom, .thr-dock-stack > *')]
        .map((control) => control.getBoundingClientRect())
        .filter((control) => control.width > 0)
      if (minimap) below.push(minimap)
      const floor = Math.min(height, map?.bottom ?? height)
      const column = shown('.thr-plots-col')
      const zoom = shown('.thr-zoom')
      const to = Math.min(end - 12, across - noticeMargin * rem, (map?.right ?? across) - 8)
      const starts = [
        column ? column.right + 12 : Math.max(noticeMargin * rem, (map?.left ?? 0) + 12),
        ...(zoom ? [zoom.right + 12] : []),
      ]
      const tryAt = (from: number | null, least = narrowest) => {
        clear()
        if (from !== null) {
          const wide = Math.min(width, Math.max(least * rem, to - from))
          shift(from + Math.max(0, to - from - wide) / 2, wide)
          // Narrower than Undo with its icon: Undo keeps its word and drops the icon. So it does
          // where its words would take a second line beside the icon (R31-N2).
          if (wide < narrowest * rem || !oneLine()) root.dataset.thrNoticeSlim = ''
        }
        const at = notices?.getBoundingClientRect()
        const tall = notices?.offsetHeight ?? 0
        const under = Math.min(
          floor,
          ...below
            .filter((control) => !at || (control.left < at.right && control.right > at.left))
            .map((control) => control.top),
        )
        lift(Math.min(height - under + 8, height - roof - tall))
        return under - 8 - tall >= roof && fits()
      }
      const first = column || panel ? starts[0]! : null
      if (tryAt(first)) return
      for (const from of starts.slice(first === null ? 0 : 1))
        if (to - from >= slimmest * rem && tryAt(from, slimmest)) return
      // Nowhere clear of both: the toolbar stays clear, and the notice lies over the controls' top.
      tryAt(first)
    }
    // The keyboard's place on the map stays in sight. A ring of zones that scrolls brings it up
    // above the notice; else the notice moves above it, or below it where it still clears the
    // controls; where neither fits it steps out of sight until the keyboard moves on.
    const clearFocus = () => {
      const active = document.activeElement
      if (!(active instanceof HTMLElement) || !frame.current?.contains(active)) return
      if (!active.matches(':focus-visible')) return
      const cards = [...document.querySelectorAll(`${noticesRoot} .mantine-Notification-root`)].map(
        (card) => card.getBoundingClientRect(),
      )
      if (cards.length === 0) return
      const top = Math.min(...cards.map((card) => card.top))
      const bottom = Math.max(...cards.map((card) => card.bottom))
      const left = Math.min(...cards.map((card) => card.left))
      const right = Math.max(...cards.map((card) => card.right))
      const at = active.getBoundingClientRect()
      if (!(at.left < right && left < at.right && at.top < bottom && top < at.bottom)) return
      const scroller = active.closest<HTMLElement>('[data-scrolls]')
      const rise = at.bottom - (top - 8)
      if (scroller) {
        const box = scroller.getBoundingClientRect()
        const spare = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop
        if (spare >= rise && at.top - rise >= box.top) {
          scroller.scrollTop += rise
          return
        }
      }
      const tall = bottom - top
      const height = window.innerHeight
      if (at.top - 8 - tall >= ceiling(at.top)) return lift(height - at.top + 8)
      if (at.bottom + 8 + tall <= dock.getBoundingClientRect().top - 8)
        return lift(height - at.bottom - 8 - tall)
      root.dataset.thrNoticeAside = ''
    }
    // R30-B1: between a press inside a notice and its release nothing moves it: the button stays
    // under the finger or the pointer, and it is placed again once the press ends.
    let pressing = false
    let owed = false
    const place = () => {
      if (pressing) {
        owed = true
        return
      }
      settle()
      clearFocus()
    }
    place()
    // A frame later: placing the notices resizes them, and they are watched too.
    let frameId = 0
    const later = () => {
      cancelAnimationFrame(frameId)
      frameId = requestAnimationFrame(place)
    }
    const observer = new ResizeObserver(later)
    observer.observe(dock)
    // R29-B1: placed again once a notice has grown in (it enters short), so it is where it stays
    // by the time a finger reaches it.
    if (notices) observer.observe(notices)
    // Far away the minimap hides (threads.css): the room beside the controls changes without a
    // resize, as the map zooms out after Rearrange.
    const far = new MutationObserver(later)
    if (frame.current)
      far.observe(frame.current, { attributes: true, attributeFilter: ['data-far'] })
    const press = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(noticesRoot)) pressing = true
    }
    const release = () => {
      if (!pressing) return
      // After the click that follows the release.
      setTimeout(() => {
        pressing = false
        if (owed) {
          owed = false
          later()
        }
      })
    }
    document.addEventListener('pointerdown', press, { capture: true })
    document.addEventListener('pointerup', release, { capture: true })
    document.addEventListener('pointercancel', release, { capture: true })
    // A notice shown, or grown to two lines, may no longer fit above the controls.
    const unwatch = watchNotices(place)
    window.addEventListener('resize', place)
    // The page scrolls at large text sizes, and the phone's ring of zones scrolls on its own.
    document.addEventListener('scroll', place, { passive: true, capture: true })
    // A press inside a notice focuses its button: the notice stays put under the finger.
    const fromMap = (event: FocusEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest(noticesRoot)) place()
    }
    const leaving = (event: FocusEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest(noticesRoot)) later()
    }
    document.addEventListener('focusin', fromMap)
    document.addEventListener('focusout', leaving)
    return () => {
      cancelAnimationFrame(frameId)
      observer.disconnect()
      far.disconnect()
      document.removeEventListener('pointerdown', press, { capture: true })
      document.removeEventListener('pointerup', release, { capture: true })
      document.removeEventListener('pointercancel', release, { capture: true })
      unwatch()
      window.removeEventListener('resize', place)
      document.removeEventListener('scroll', place, { capture: true })
      document.removeEventListener('focusin', fromMap)
      document.removeEventListener('focusout', leaving)
      clear()
    }
  }, [frame, layout])
}

/** Mantine's notices: at most 27.5rem wide (its containerWidth), 1rem from the screen's sides. */
const noticeWidth = 27.5
const noticeMargin = 1
/** The narrowest a notice beside the controls may be, in rem: Undo still fits beside a word. */
const narrowest = 12
/** Narrower still, beside the zoom buttons, rather than over a control: Undo above its words. */
const slimmest = 10
