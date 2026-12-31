import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { focusWhenReady } from './focus-when-ready'

/** Just enough DOM for the focus loop: elements that can hold focus and be disconnected. */
class FakeElement {
  isConnected = true
  tabIndex = 0
  children: FakeElement[] = []
  role: string | null
  constructor(role: string | null = null) {
    this.role = role
  }
  getAttribute(name: string) {
    return name === 'role' ? this.role : null
  }
  contains(other: unknown): boolean {
    return other === this || this.children.some((child) => child.contains(other))
  }
  closest() {
    return null
  }
  focus() {
    if (this.isConnected) doc.activeElement = this
  }
}

const body = new FakeElement()
const doc = {
  activeElement: body as FakeElement,
  body,
  /** Overlays a selector finds; empty until a test mounts one. */
  overlays: [] as FakeElement[],
  querySelectorAll: () => doc.overlays.filter((overlay) => overlay.isConnected),
  listeners: new Set<() => void>(),
  addEventListener: (_type: string, run: () => void) => doc.listeners.add(run),
  removeEventListener: (_type: string, run: () => void) => doc.listeners.delete(run),
  press: () => doc.listeners.forEach((run) => run()),
}

beforeEach(() => {
  vi.useFakeTimers()
  doc.activeElement = body
  doc.overlays = []
  doc.listeners.clear()
  vi.stubGlobal('document', doc)
  vi.stubGlobal('performance', { now: () => Date.now() })
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 16))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('focusWhenReady', () => {
  it('RYT-288 waits on the page while the screen of its target is on its way', () => {
    const main = new FakeElement()
    main.tabIndex = -1
    const target = new FakeElement()
    let there = false
    doc.activeElement = main
    focusWhenReady(() => (there ? (target as unknown as HTMLElement) : null), {
      from: null,
      leaving: null,
    })
    vi.advanceTimersByTime(900)
    expect(doc.activeElement).toBe(main)
    main.children.push(target)
    there = true
    vi.advanceTimersByTime(50)
    expect(doc.activeElement).toBe(target)
  })

  it('RYT-288 leaves the focus where the person put it while the target was on its way', () => {
    const elsewhere = new FakeElement()
    const target = new FakeElement()
    let there = false
    doc.activeElement = body
    focusWhenReady(() => (there ? (target as unknown as HTMLElement) : null), {
      from: null,
      leaving: null,
    })
    vi.advanceTimersByTime(100)
    doc.activeElement = elsewhere
    vi.advanceTimersByTime(100)
    there = true
    vi.advanceTimersByTime(500)
    expect(doc.activeElement).toBe(elsewhere)
  })

  it('keeps returning focus until the closing overlay is gone, even after the settle window', () => {
    const target = new FakeElement()
    const overlay = new FakeElement('dialog')
    const inside = new FakeElement()
    overlay.children.push(inside)
    doc.activeElement = inside
    focusWhenReady(() => target as unknown as HTMLElement, {
      from: inside as unknown as Element,
      leaving: overlay as unknown as Element,
    })
    vi.advanceTimersByTime(700)
    expect(doc.activeElement).toBe(target)
    // A slow device removes the overlay well after the window; focus falls onto the page.
    overlay.isConnected = false
    inside.isConnected = false
    doc.activeElement = body
    vi.advanceTimersByTime(100)
    expect(doc.activeElement).toBe(target)
  })

  it('finishes after the settle window when no overlay is closing', () => {
    const target = new FakeElement()
    focusWhenReady(() => target as unknown as HTMLElement, { from: null, leaving: null })
    vi.advanceTimersByTime(700)
    expect(doc.activeElement).toBe(target)
    doc.activeElement = body
    vi.advanceTimersByTime(200)
    expect(doc.activeElement).toBe(body)
  })

  it('gives up when the person moves focus to another control, overlay or not', () => {
    const target = new FakeElement()
    const other = new FakeElement()
    const overlay = new FakeElement('dialog')
    focusWhenReady(() => target as unknown as HTMLElement, {
      from: null,
      leaving: overlay as unknown as Element,
    })
    vi.advanceTimersByTime(100)
    expect(doc.activeElement).toBe(target)
    doc.activeElement = other
    vi.advanceTimersByTime(1000)
    expect(doc.activeElement).toBe(other)
  })

  it('stops at the timeout even if the overlay never leaves', () => {
    const target = new FakeElement()
    const overlay = new FakeElement('dialog')
    focusWhenReady(() => target as unknown as HTMLElement, {
      from: null,
      leaving: overlay as unknown as Element,
      timeout: 1000,
    })
    vi.advanceTimersByTime(1200)
    doc.activeElement = body
    vi.advanceTimersByTime(500)
    expect(doc.activeElement).toBe(body)
  })
  it('reads a leaving selector every frame, for an overlay that mounts after the close', () => {
    const target = new FakeElement()
    focusWhenReady(() => target as unknown as HTMLElement, { from: null, leaving: '.sheet' })
    vi.advanceTimersByTime(50)
    expect(doc.activeElement).toBe(target)
    // The sheet mounts late and its trap pulls focus in, then it unmounts onto the page.
    const sheet = new FakeElement('dialog')
    const close = new FakeElement()
    sheet.children.push(close)
    doc.overlays = [sheet]
    doc.activeElement = close
    vi.advanceTimersByTime(50)
    expect(doc.activeElement).toBe(target)
    vi.advanceTimersByTime(400)
    sheet.isConnected = false
    close.isConnected = false
    doc.activeElement = body
    vi.advanceTimersByTime(100)
    expect(doc.activeElement).toBe(target)
  })
  it('takes focus back from a region around the target that Tab never reaches', () => {
    const target = new FakeElement()
    const region = new FakeElement()
    region.tabIndex = -1
    region.children.push(target)
    focusWhenReady(() => target as unknown as HTMLElement, { from: null, leaving: null })
    // WebKit focused the clicked panel, and the closing overlay gave focus back to it.
    doc.activeElement = region
    vi.advanceTimersByTime(50)
    expect(doc.activeElement).toBe(target)
  })
  it('ends the return when the user presses anywhere, even where the press focuses nothing', () => {
    const target = new FakeElement()
    const region = new FakeElement()
    region.tabIndex = -1
    region.children.push(target)
    focusWhenReady(() => target as unknown as HTMLElement, { from: null, leaving: null })
    vi.advanceTimersByTime(50)
    expect(doc.activeElement).toBe(target)
    // Still inside the settle window, a tap on the next control leaves focus on the panel.
    doc.press()
    doc.activeElement = region
    vi.advanceTimersByTime(500)
    expect(doc.activeElement).toBe(region)
    expect(doc.listeners.size).toBe(0)
  })
})
