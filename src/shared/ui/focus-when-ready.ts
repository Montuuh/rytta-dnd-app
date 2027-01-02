/**
 * Focus a control that may not exist yet: it appears after a refetch, or once a closing dialog's
 * transition ends. A single animation frame is not enough on a slow device, so this retries every
 * frame until `timeout`, then keeps the focus for a short `settle` window (and for as long as the
 * closing dialog is still mounted) in case it drops focus back onto the page. It gives up as soon as focus lands on another control,
 * so a user who has already moved on is never pulled back. Pass `from` (the control focused when
 * the action started) when the call comes after an await: by then the user may have moved. Pass
 * `leaving` (the overlay that is closing) when its focus trap can still land inside it late; by
 * default it is the dialog that holds `from`. A selector is read on every frame, for an overlay
 * closed so fast that it is not in the page yet when the return starts. A press anywhere ends
 * the return: the user has moved on, even where the press does not focus what it hit (WebKit).
 */
export function focusWhenReady(
  target: string | (() => HTMLElement | null | undefined),
  {
    preventScroll = false,
    timeout = 3000,
    settle = 300,
    from = document.activeElement,
    // Called as an overlay closes, focus is still inside it: a slow unmount must not read as "the
    // user moved on" (which ends the return and lets the removal drop focus on the page).
    leaving = from?.closest('[role="dialog"]') ?? null,
  }: {
    preventScroll?: boolean
    timeout?: number
    settle?: number
    from?: Element | null
    /** One overlay, or several that are leaving together (a menu and the dialog it opened). */
    leaving?: Element | null | (Element | null)[] | string
  } = {},
) {
  const fixed =
    typeof leaving === 'string'
      ? []
      : [leaving ?? null].flat().filter((el): el is Element => el !== null)
  const leavingAll = () =>
    typeof leaving === 'string' ? Array.from(document.querySelectorAll(leaving)) : fixed
  const resolve = () =>
    (typeof target === 'string' ? document.querySelector<HTMLElement>(target) : target()) ?? null
  const start = performance.now()
  let heldSince = 0
  let pressed = false
  const press = () => {
    pressed = true
  }
  document.addEventListener('pointerdown', press, true)
  const stop = () => document.removeEventListener('pointerdown', press, true)

  // Focus that sits on the page, on the control that asked, on something removed, on a
  // dialog's own container, inside the closing overlay, or on a region around the target that
  // Tab never reaches (WebKit gives a clicked panel focus, and an overlay returns it there) has
  // fallen back rather than been moved on purpose. While the target's page is still on its way any
  // such region may be the one around it: this waits, and decides when the target is there.
  const fallen = (active: Element | null, el: HTMLElement | null) =>
    !active ||
    active === document.body ||
    active === from ||
    !active.isConnected ||
    active.getAttribute('role') === 'dialog' ||
    leavingAll().some((overlay) => overlay.contains(active)) ||
    (active !== el && (!el || active.contains(el)) && (active as HTMLElement).tabIndex < 0)

  const tick = () => {
    if (pressed) return stop()
    const now = performance.now()
    const el = resolve()
    const active = document.activeElement
    if (el && active === el) {
      heldSince ||= now
      // Done once the hold window has passed AND the closing overlay is gone: its late removal
      // would otherwise drop focus on the page with nobody left to give it back.
      if (now - heldSince >= settle && !leavingAll().some((overlay) => overlay.isConnected))
        return stop()
    } else if (fallen(active, el) || (heldSince && active === document.body)) {
      if (el?.isConnected) {
        el.focus({ preventScroll })
        if (document.activeElement === el) heldSince ||= now
      }
    } else {
      return stop()
    }
    if (now - start < timeout) requestAnimationFrame(tick)
    else stop()
  }
  requestAnimationFrame(tick)
}
