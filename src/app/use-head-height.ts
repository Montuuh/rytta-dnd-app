import { useLayoutEffect } from 'react'

/** One fight, at its console or in the order the table sees; not the list, nor the table's screen. */
const fight = /^\/campaign\/[^/]+\/combat\/[^/]+\/?$/

/**
 * RYT-268: every turn of a fight scrolls the page to whoever acts, and the DM's cheat sheet is one touch
 * away all the same: the header's row stays in sight there. This marks the page (`html[data-head]`) and
 * measures the row, as `--head-row`; styles.css says when there is height for it, and gives what
 * sticks and scrolls under it `--head-h`, which is 0 everywhere else.
 */
export function useHeadHeight(offered: boolean, pathname: string) {
  const stays = offered && fight.test(pathname)
  useLayoutEffect(() => {
    const row = document.querySelector<HTMLElement>('.app-header > .topbar')
    if (!stays || !row) return
    const root = document.documentElement
    const measure = () => root.style.setProperty('--head-row', `${row.offsetHeight}px`)
    root.setAttribute('data-head', '')
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(row, { box: 'border-box' })
    return () => {
      observer.disconnect()
      root.removeAttribute('data-head')
      root.style.removeProperty('--head-row')
    }
  }, [stays])
}
