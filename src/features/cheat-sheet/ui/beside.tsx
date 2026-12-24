import { useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { holdAside } from '@/shared/ui/use-page-at-least'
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

/** D3: at the side of the fight and of the map, which go on: a column of the page, not a dialog. */
export function Beside() {
  const { t } = useTranslation()
  const column = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const node = column.current!
    const aside = holdAside()
    const letGo = followPage(node)
    // As wide as so many letters: larger ones take more from the page.
    const observer = new ResizeObserver(aside.measure)
    observer.observe(node)
    return () => {
      observer.disconnect()
      letGo()
      aside.release()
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
