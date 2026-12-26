import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  bootScript,
  bootShape,
  openedKey,
  type BootFacts,
} from '../../src/shared/lib/boot-shape.ts'
import { forgetDeviceData } from '../../src/shared/lib/device-data.ts'

const session = 'sb-rytta-test-auth-token'
const facts = (over: Partial<BootFacts> = {}): BootFacts => ({
  opened: true,
  keys: ['rytta-theme', session],
  pathname: '/',
  hash: '',
  base: '/',
  ...over,
})

const cases: [string, BootFacts, string][] = [
  ['the first visit', facts({ opened: false, keys: [] }), 'compass'],
  ['a session from before the mark', facts({ opened: false }), 'compass'],
  ['visited, nobody signed in', facts({ keys: ['rytta-theme'] }), 'header'],
  ['half a sign-in', facts({ keys: [`${session}-code-verifier`] }), 'header'],
  ['signed in, My campaigns', facts(), 'hub'],
  ['the installed app', facts({ pathname: '/index.html' }), 'hub'],
  ['an old settings link', facts({ pathname: '/settings' }), 'hub'],
  ['a campaign', facts({ pathname: '/campaign/x' }), 'campaign'],
  ['a campaign page', facts({ pathname: '/campaign/x/party/y' }), 'campaign'],
  ['a campaign page, signed out', facts({ pathname: '/campaign/x/party', keys: [] }), 'header'],
  ['a table screen', facts({ pathname: '/campaign/x/tabletop-table' }), 'compass'],
  ['the invitation screen', facts({ pathname: '/campaign/x/invite-table' }), 'compass'],
  ['another page', facts({ pathname: '/library/pack' }), 'header'],
  ['an old hash address', facts({ hash: '#/campaign/x/party?tab=y' }), 'campaign'],
  ['a subpath', facts({ pathname: '/app/campaign/x', base: '/app/' }), 'campaign'],
  ['a bare subpath', facts({ pathname: '/app', base: '/app/' }), 'hub'],
]

describe('what the screen shows while the app opens', () => {
  it.each(cases)('%s', (_, given, shape) => {
    expect(bootShape(given)).toBe(shape)
  })

  it.each(cases)('the boot script decides the same: %s', (_, given, shape) => {
    const stored = new Map(given.keys.map((key) => [key, 'x']))
    if (given.opened) stored.set(openedKey, '1')
    const dataset: Record<string, string> = {}
    // The script reads the names through Object.keys, as the browser's own storage allows.
    const localStorage = Object.assign(
      Object.create({ getItem: (key: string) => stored.get(key) ?? null }),
      Object.fromEntries(stored),
    )
    runInNewContext(bootScript().replace('%BASE_URL%', given.base), {
      localStorage,
      location: { pathname: given.pathname, hash: given.hash },
      document: { documentElement: { dataset } },
    })
    expect(dataset.boot).toBe(shape)
  })
})

describe('the mark of a device that has opened the app', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('outlives signing out', () => {
    const kept = new Map([
      [openedKey, '1'],
      ['rytta.book.draft.x', 'private'],
    ])
    vi.stubGlobal('localStorage', {
      get length() {
        return kept.size
      },
      key: (at: number) => [...kept.keys()][at] ?? null,
      removeItem: (key: string) => kept.delete(key),
    })
    forgetDeviceData()
    expect([...kept]).toEqual([[openedKey, '1']])
  })
})
