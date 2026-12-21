import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { focusAfter, type FocusAction } from '../domain/tray'
import { bellSelector } from './tray-store'

const element = (selector: string) => document.querySelector<HTMLElement>(selector)
const main = () => element('main') ?? element('#main-content')

/**
 * Applies `focusAfter` to the page: decides with what is there now, then focuses the target as
 * soon as it exists. Called before the overlay unmounts, so focus never rests on the page.
 */
export function moveFocus(
  action: FocusAction,
  { opener = null, leaving }: { opener?: HTMLElement | null; leaving?: string } = {},
) {
  const target = focusAfter(action, {
    opener: !!opener?.isConnected,
    bell: !!element(bellSelector),
  })
  const resolve = (): HTMLElement | null => {
    switch (target.kind) {
      case 'opener':
        return opener
      case 'bell':
        return element(bellSelector)
      case 'main':
        return main()
      case 'row':
        return element(`[data-news-row="${CSS.escape(target.id)}"] a`)
      case 'end':
        return element('.nw-end')
      case 'route':
        return null
    }
  }
  if (target.kind === 'route') return
  resolve()?.focus({ preventScroll: target.kind !== 'row' })
  focusWhenReady(resolve, leaving ? { leaving } : {})
}
