import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { holdAside } from '@/shared/ui/use-page-at-least'
import { triggerSelector } from './open-sheet'
import { SheetBody, SheetTitle } from './sheet-body'

/**
 * Its upper edge is the page's: under the header while it is in sight and, once it has scrolled away,
 * under the notices that hold at the top. Styles cannot say where the header is.
 */
function followPage(node: HTMLElement) {
  const main = document.getElementById('main-content')
  const notices = document.querySelector('.top-notices')
  let top = -1
  const place = () => {
    // Over a map the notices lie on its board and take no room from the column.
    const over = notices?.getBoundingClientRect()
    const under = over && over.right > node.getBoundingClientRect().left + 1 ? over.bottom : 0
    const next = Math.max(0, Math.round(main?.getBoundingClientRect().top ?? 0), Math.round(under))
    if (next === top) return
    top = next
    node.style.top = `${next}px`
  }
  place()
  const observer = new ResizeObserver(place)
  for (const one of [main, notices, document.querySelector('.app-header'), document.body])
    if (one) observer.observe(one)
  window.addEventListener('scroll', place, { passive: true })
  window.addEventListener('resize', place)
  return () => {
    observer.disconnect()
    window.removeEventListener('scroll', place)
    window.removeEventListener('resize', place)
  }
}

const hands = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const
/** Tells of whoever puts a hand on the page; what it returns stops telling. */
function onHand(tell: (event: Event) => void) {
  for (const hand of hands) window.addEventListener(hand, tell, { capture: true, passive: true })
  return () => {
    for (const hand of hands) window.removeEventListener(hand, tell, { capture: true })
  }
}

/**
 * Keeps the page where it is while its width changes, until somebody moves it. The fight draws its
 * list anew, and WebKit then sends the page to the top, or follows what is read some frames late.
 */
function holdPage(top: number) {
  const page = window.location.pathname
  const until = performance.now() + 800
  let frame = 0
  const letGo = () => {
    cancelAnimationFrame(frame)
    forget()
  }
  const forget = onHand(letGo)
  const keep = () => {
    if (window.location.pathname !== page || performance.now() > until) return letGo()
    if (window.scrollY !== top) window.scrollTo(0, top)
    frame = requestAnimationFrame(keep)
  }
  keep()
  return letGo
}

/** D3: at the side of the fight and of the map, which go on: a column of the page, not a dialog. */
export function Beside() {
  const { t } = useTranslation()
  const column = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const node = column.current!
    const from = window.scrollY
    const page = window.location.pathname
    const aside = holdAside()
    const letGo = followPage(node)
    // As wide as so many letters: larger ones take more from the page.
    const observer = new ResizeObserver(aside.measure)
    observer.observe(node)
    const release = from ? holdPage(from) : undefined
    // Whoever has not touched the page since finds it where it was.
    let touched = false
    const forget = onHand((event) => {
      const on = event.target instanceof Element ? event.target : null
      if (!node.contains(on) && !on?.closest(triggerSelector)) touched = true
    })
    return () => {
      release?.()
      forget()
      observer.disconnect()
      letGo()
      aside.release()
      if (!touched && window.location.pathname === page) holdPage(from)
    }
  }, [])
  return (
    <aside ref={column} className="chs-content chs-beside" aria-label={t('cheat.title')}>
      <div className="chs-body">
        <SheetBody
          title={
            <h2 className="chs-title">
              <SheetTitle />
            </h2>
          }
        />
      </div>
    </aside>
  )
}
