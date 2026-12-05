/**
 * The control that opened an overlay, to give focus back to when it closes. WebKit does not focus
 * a button on a click or a tap, so the focused element is then the page or a region around the
 * button; the control pressed in the last second stands in for it.
 */
const control =
  'button, a[href], input, select, textarea, [role="button"], [tabindex]:not([tabindex="-1"])'
let pressed: { el: HTMLElement; at: number } | null = null

if (typeof document !== 'undefined')
  document.addEventListener(
    'pointerdown',
    (event) => {
      const el = event.target instanceof Element ? event.target.closest<HTMLElement>(control) : null
      pressed = el ? { el, at: performance.now() } : null
    },
    true,
  )

export function openerOf(): HTMLElement | null {
  const active = document.activeElement
  const focused = active instanceof HTMLElement && active !== document.body ? active : null
  if (focused && focused.tabIndex >= 0) return focused
  if (pressed?.el.isConnected && performance.now() - pressed.at < 1000) return pressed.el
  return focused
}
