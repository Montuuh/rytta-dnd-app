import { describe, expect, it, vi } from 'vitest'
import { createBackStack } from './use-back-to-close'

/** A browser history in miniature: back() is asynchronous and fires popstate, as in browsers. */
function fakeBrowser() {
  const entries: unknown[] = [{ idx: 0 }]
  let at = 0
  let listener = () => {}
  const history = {
    get state() {
      return entries[at]
    },
    pushState(state: unknown) {
      entries.splice(at + 1)
      entries.push(state)
      at += 1
    },
    replaceState(state: unknown, _title?: string) {
      entries[at] = state
    },
    back() {
      if (at === 0) return
      at -= 1
      queueMicrotask(() => listener())
    },
  }
  const win = {
    history,
    addEventListener: (_type: 'popstate', next: () => void) => {
      listener = next
    },
  }
  return {
    win,
    get depth() {
      return at
    },
    /** What the router does on a link click: a new entry with a higher index. */
    navigate: () => history.pushState({ idx: ((entries[at] as { idx: number }).idx ?? 0) + 1 }),
    /** A router `replace` (search params): the entry's state is written without overlay tokens. */
    replace: () => {
      entries[at] = { idx: (entries[at] as { idx: number }).idx ?? 0 }
    },
    /** The phone's Back button. */
    pressBack: async () => {
      history.back()
      await tick()
    },
  }
}
const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('createBackStack', () => {
  it('gives an open overlay one entry and closes it on Back', async () => {
    const browser = fakeBrowser()
    const stack = createBackStack(browser.win)
    const close = vi.fn()
    stack.register(close)
    expect(browser.depth).toBe(1)
    await browser.pressBack()
    expect(close).toHaveBeenCalledOnce()
    expect(browser.depth).toBe(0)
  })

  it('removes the entry without closing again when closed by other means', async () => {
    const browser = fakeBrowser()
    const stack = createBackStack(browser.win)
    const close = vi.fn()
    const release = stack.register(close)
    release()
    await tick()
    expect(browser.depth).toBe(0)
    expect(close).not.toHaveBeenCalled()
  })

  it('closes nested overlays in order, one Back each', async () => {
    const browser = fakeBrowser()
    const stack = createBackStack(browser.win)
    const order: string[] = []
    stack.register(() => order.push('drawer'))
    stack.register(() => order.push('dialog'))
    expect(browser.depth).toBe(2)
    await browser.pressBack()
    expect(order).toEqual(['dialog'])
    await browser.pressBack()
    expect(order).toEqual(['dialog', 'drawer'])
    expect(browser.depth).toBe(0)
  })

  it('closing the dialog first (Escape) leaves the drawer on its own entry', async () => {
    const browser = fakeBrowser()
    const stack = createBackStack(browser.win)
    const drawer = vi.fn()
    stack.register(drawer)
    const releaseDialog = stack.register(() => {})
    releaseDialog()
    await tick()
    expect(browser.depth).toBe(1)
    expect(drawer).not.toHaveBeenCalled()
    await browser.pressBack()
    expect(drawer).toHaveBeenCalledOnce()
  })

  it.each([
    ['from the bottom up', [0, 1, 2]],
    ['from the top down', [2, 1, 0]],
  ])('gives back every entry of overlays closed in one commit, %s', async (_order, order) => {
    // The search, a definition over it and a term opened inside: the close button ends all three.
    const browser = fakeBrowser()
    const stack = createBackStack(browser.win)
    const close = vi.fn()
    const releases = [0, 1, 2].map(() => stack.register(close))
    expect(browser.depth).toBe(3)
    for (const at of order) releases[at]!()
    await stack.idle()
    expect(browser.depth).toBe(0)
    expect(close).not.toHaveBeenCalled()
  })

  it('does not pop a new overlay opened right after another closed', async () => {
    const browser = fakeBrowser()
    const stack = createBackStack(browser.win)
    const first = stack.register(() => {})
    const second = vi.fn()
    first()
    stack.register(second)
    await tick()
    await tick()
    expect(second).not.toHaveBeenCalled()
    expect(browser.depth).toBe(1)
  })

  it('skips the leftover entry once after the page navigated away from an open overlay', async () => {
    const browser = fakeBrowser()
    const stack = createBackStack(browser.win)
    const close = vi.fn()
    const release = stack.register(close)
    browser.navigate()
    release()
    await tick()
    expect(browser.depth).toBe(2)
    expect(close).not.toHaveBeenCalled()
    await browser.pressBack()
    await tick()
    // Back from the new page lands on the page that had the overlay, past the leftover entry.
    expect(browser.depth).toBe(0)
    expect(close).not.toHaveBeenCalled()
  })

  it('keeps the sheet open when a dialog over it closes after a router replace', async () => {
    const browser = fakeBrowser()
    const stack = createBackStack(browser.win)
    const sheet = vi.fn()
    stack.register(sheet)
    await tick()
    // The map opens another card in the sheet: the URL is replaced, the sheet's token with it.
    browser.replace()
    const dialog = stack.register(() => {})
    await tick()
    dialog()
    await tick()
    await tick()
    expect(sheet).not.toHaveBeenCalled()
    // Back still closes the sheet afterwards.
    await browser.pressBack()
    await tick()
    expect(browser.depth).toBe(0)
  })

  it('puts back the tokens of overlays still open after a router replace', async () => {
    const browser = fakeBrowser()
    const stack = createBackStack(browser.win)
    const sheet = vi.fn()
    stack.register(sheet)
    await tick()
    const before = (browser.win.history.state as { ryttaOverlays: string[] }).ryttaOverlays
    // Another card in the sheet: the router replaces the entry without the token.
    browser.win.history.replaceState({ idx: 0, usr: null }, '')
    stack.restore(before)
    const dialog = vi.fn()
    stack.register(dialog)
    await tick()
    await browser.pressBack()
    await tick()
    expect(dialog).toHaveBeenCalledTimes(1)
    expect(sheet).not.toHaveBeenCalled()
    await browser.pressBack()
    await tick()
    expect(sheet).toHaveBeenCalledTimes(1)
  })

  it('does not put back the token of an overlay that closed meanwhile', async () => {
    const browser = fakeBrowser()
    const stack = createBackStack(browser.win)
    const release = stack.register(() => {})
    await tick()
    const before = (browser.win.history.state as { ryttaOverlays: string[] }).ryttaOverlays
    browser.win.history.replaceState({ idx: 0, usr: 'next card' }, '')
    release()
    await tick()
    stack.restore(before)
    expect(browser.win.history.state).toEqual({ idx: 0, usr: 'next card' })
    expect(browser.depth).toBe(1)
  })
})
