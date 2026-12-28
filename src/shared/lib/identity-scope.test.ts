import { beforeEach, describe, expect, it, vi } from 'vitest'

describe('identity scope', () => {
  let scope: typeof import('./identity-scope')
  beforeEach(async () => {
    vi.resetModules()
    scope = await import('./identity-scope')
  })

  it('runs callbacks when the account changes or signs out, not for a repeat', () => {
    const clear = vi.fn()
    const stop = scope.onIdentityChange(clear)
    scope.identityChanged('a')
    expect(clear).toHaveBeenCalledTimes(1)
    scope.identityChanged('a')
    expect(clear).toHaveBeenCalledTimes(1)
    scope.identityChanged('b')
    expect(clear).toHaveBeenCalledTimes(2)
    scope.identityChanged(null)
    expect(clear).toHaveBeenCalledTimes(3)
    stop()
    scope.identityChanged('c')
    expect(clear).toHaveBeenCalledTimes(3)
  })

  it('says nothing while the session is being asked, nor on learning that nobody is signed in', () => {
    const clear = vi.fn()
    scope.onIdentityChange(clear)
    scope.identityChanged(undefined)
    expect(scope.currentIdentity()).toBeUndefined()
    scope.identityChanged(null)
    expect(scope.currentIdentity()).toBeNull()
    expect(clear).not.toHaveBeenCalled()
    scope.identityChanged('a')
    expect(clear).toHaveBeenCalledTimes(1)
    // Asking again does not sign anybody out.
    scope.identityChanged(undefined)
    expect(scope.currentIdentity()).toBe('a')
    expect(clear).toHaveBeenCalledTimes(1)
  })
})
