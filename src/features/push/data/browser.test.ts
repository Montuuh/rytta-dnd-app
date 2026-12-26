import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeNotice, deviceBrowser } from './browser'

// Node has the same navigator.locks as the browsers.
describe('one tab at a time', () => {
  afterEach(() => vi.unstubAllGlobals())
  const held = () => {
    let release = () => {}
    const done = deviceBrowser.alone(() => new Promise<void>((resolve) => (release = resolve)))
    return { done, release: () => release() }
  }
  it('waits for the other', async () => {
    const first = held()
    const step = vi.fn(async () => {})
    const second = deviceBrowser.alone(step)
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(step).not.toHaveBeenCalled()
    first.release()
    await Promise.all([first.done, second])
    expect(step).toHaveBeenCalledTimes(1)
  })
  it('goes ahead once its patience ends', async () => {
    const first = held()
    const step = vi.fn(async () => {})
    await deviceBrowser.alone(step, 20)
    expect(step).toHaveBeenCalledTimes(1)
    await new Promise((resolve) => setTimeout(resolve, 5))
    first.release()
    await first.done
  })
  it('a step that fails is not run twice', async () => {
    const step = vi.fn(async () => {
      throw new Error('no')
    })
    await expect(deviceBrowser.alone(step)).rejects.toThrow('no')
    expect(step).toHaveBeenCalledTimes(1)
  })
  it('without locks runs at once', async () => {
    vi.stubGlobal('navigator', {})
    const step = vi.fn(async () => {})
    await deviceBrowser.alone(step)
    expect(step).toHaveBeenCalledTimes(1)
  })
})

describe('closing one notice', () => {
  afterEach(() => vi.unstubAllGlobals())
  const withWorker = (getRegistration: () => Promise<unknown>) =>
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration } })
  it('closes those of its tag and asks for no other', async () => {
    const close = vi.fn()
    const getNotifications = vi.fn(async () => [{ close }, { close }])
    withWorker(async () => ({ getNotifications }))
    await closeNotice('shown:c1')
    expect(getNotifications).toHaveBeenCalledWith({ tag: 'shown:c1' })
    expect(close).toHaveBeenCalledTimes(2)
  })
  it('is quiet without a worker, without a registration and when the browser refuses', async () => {
    vi.stubGlobal('navigator', {})
    await expect(closeNotice('shown:c1')).resolves.toBeUndefined()
    withWorker(async () => undefined)
    await expect(closeNotice('shown:c1')).resolves.toBeUndefined()
    withWorker(() => Promise.reject(new Error('SecurityError')))
    await expect(closeNotice('shown:c1')).resolves.toBeUndefined()
  })
})
