import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  askForSets,
  awakeUrl,
  bootFilesMark,
  bootPath,
  bootScript,
  bootSets,
  bootShape,
  openedKey,
} from '../../src/shared/lib/boot-shape.ts'
import { forgetDeviceData } from '../../src/shared/lib/device-data.ts'

const session = 'sb-rytta-test-auth-token'
type Opening = {
  opened: boolean
  keys: string[]
  pathname: string
  hash: string
  hostname: string
  base: string
}
const facts = (over: Partial<Opening> = {}): Opening => ({
  opened: true,
  keys: ['rytta-theme', session],
  pathname: '/',
  hash: '',
  hostname: 'rytta.app',
  base: '/',
  ...over,
})
const pathOf = (given: Opening) => bootPath(given, given.base)

const cases: [string, Opening, string][] = [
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
    expect(bootShape({ ...given, path: pathOf(given) })).toBe(shape)
  })

  it.each(cases)('the boot script decides the same: %s', async (_, given, shape) => {
    expect((await runBoot(given)).dataset.boot).toBe(shape)
  })
})

/** Runs the boot script as the page does; the build has written `files` in it. */
async function runBoot(given: Opening, files?: object, lang = 'es', awake: string | null = null) {
  const stored = new Map(given.keys.map((key) => [key, 'x']))
  if (given.opened) stored.set(openedKey, '1')
  const dataset: Record<string, string> = {}
  const links: Record<string, unknown>[] = []
  let later: { type: string; run: () => void } | null = null
  // The script reads the names through Object.keys, as the browser's own storage allows.
  const localStorage = Object.assign(
    Object.create({ getItem: (key: string) => stored.get(key) ?? null }),
    Object.fromEntries(stored),
  )
  const asked: unknown[][] = []
  const script = bootScript(awake)
    .replaceAll('%BASE_URL%', given.base)
    .replace(bootFilesMark, () => (files ? JSON.stringify(files) : bootFilesMark))
  runInNewContext(script, {
    localStorage,
    location: { pathname: given.pathname, hash: given.hash, hostname: given.hostname },
    document: {
      documentElement: { dataset, lang },
      createElement: () => ({}),
      head: { append: (link: Record<string, unknown>) => links.push(link) },
      addEventListener: (type: string, run: () => void) => (later = { type, run }),
    },
    requestAnimationFrame: (run: () => void) => run(),
    // Without signal: nothing may be left to say so.
    fetch: (...call: unknown[]) => {
      asked.push(call)
      return Promise.reject(new Error('offline'))
    },
  })
  const first = links.length
  const settled = () => new Promise((done) => setTimeout(done, 0))
  // The app runs before its texts have come: nothing else is asked for yet.
  if (later) (later as { run: () => void }).run()
  await settled()
  const waiting = links.length
  for (const link of links) (link.onload as () => void)()
  await settled()
  return {
    dataset,
    links,
    first,
    waiting,
    asked,
    waitsFor: (later as { type: string } | null)?.type,
  }
}

describe('RYT-288 what an opening asks for before the app runs', () => {
  const sets = (over: Partial<Opening>, language = 'es') => {
    const given = facts(over)
    return bootSets({ ...given, path: pathOf(given) }, language)
  }

  it.each<[string, Partial<Opening>, string[]]>([
    ['My campaigns', {}, []],
    ['a visitor with a link to a campaign', { pathname: '/campaign/x/party', keys: [] }, []],
    ['the first screen of a campaign', { pathname: '/campaign/x' }, ['campaign', 'home']],
    ['the party', { pathname: '/campaign/x/party' }, ['campaign', 'party']],
    ['a sheet', { pathname: '/campaign/x/party/y' }, ['campaign', 'sheet']],
    ['the characters of a Player', { pathname: '/campaign/x/party/roster' }, ['campaign', 'party']],
    ['a fight', { pathname: '/campaign/x/combat/y' }, ['campaign', 'combat']],
    ['a table screen', { pathname: '/campaign/x/tabletop-table' }, []],
    ['an old hash address', { hash: '#/campaign/x/shops?tab=y' }, ['campaign', 'shops']],
  ])('%s', (_, over, more) => {
    expect(sets(over)).toEqual(['es', 'app', ...more])
    expect(sets(over, 'en')).toEqual(['en', 'app', ...more])
  })

  const files = {
    files: ['es-1.js', 'en-1.js', 'router-1.js', 'router-1.css', 'party-1.js'],
    sets: { es: [0], en: [1], app: [2, 3], campaign: [2], party: [4] },
  }

  it('asks once for each file of those sets, the styles without applying them', async () => {
    const { links, first, waiting, waitsFor } = await runBoot(
      facts({ pathname: '/app/campaign/x/party', base: '/app/' }),
      files,
      'en',
    )
    expect(links.map(({ rel, as, href }) => [rel, as, href])).toEqual([
      ['modulepreload', undefined, '/app/assets/en-1.js'],
      ['modulepreload', undefined, '/app/assets/router-1.js'],
      ['preload', 'style', '/app/assets/router-1.css'],
      ['modulepreload', undefined, '/app/assets/party-1.js'],
    ])
    // The app asks for them again without credentials: another mode would fetch them twice.
    expect(links.every(({ crossOrigin }) => crossOrigin === '')).toBe(true)
    // The texts say that the app is loading: they come first, and the rest once they are here and the
    // app runs.
    expect([first, waiting]).toEqual([1, 1])
    expect(waitsFor).toBe('DOMContentLoaded')
    expect(links.map(({ fetchPriority }) => fetchPriority)).toEqual(['auto', 'low', 'low', 'low'])
  })

  it('asks for nothing it has no names for: a section without a set, a page not built', async () => {
    expect((await runBoot(facts({ pathname: '/campaign/x/unknown' }), files)).links).toHaveLength(3)
    expect((await runBoot(facts({ pathname: '/campaign/x/party' }))).links).toHaveLength(0)
  })

  it('marks a script that did not come, for the app to ask for it again', () => {
    const marks: string[] = []
    const link = { setAttribute: (name: string) => marks.push(name) } as Record<string, unknown>
    vi.stubGlobal('document', { createElement: () => link, head: { append: () => {} } })
    askForSets({ files: ['a.js'], sets: { app: [0] } }, ['app'], '/', 'low')
    ;(link.onerror as () => void)()
    expect(marks).toEqual(['data-failed'])
    vi.unstubAllGlobals()
  })
})

describe('RYT-301 the connections an opening asks for before the app runs', () => {
  const awake = awakeUrl('https://x.supabase.co/', 'sb_publishable_k')

  it('are six for whoever has a session, as plain requests', async () => {
    const { asked, dataset } = await runBoot(facts(), undefined, 'es', awake)
    expect(asked).toHaveLength(6)
    expect(asked[0]).toEqual([
      'https://x.supabase.co/rest/v1/rpc/awake?apikey=sb_publishable_k',
      { cache: 'no-store', credentials: 'omit' },
    ])
    expect(dataset.boot).toBe('hub')
  })
  it.each(['localhost', '127.0.0.1', '[::1]'])(
    'are none on %s, which only calls PRE',
    async (hostname) => {
      expect((await runBoot(facts({ hostname }), undefined, 'es', awake)).asked).toEqual([])
    },
  )
  it('are none for a visitor, nor where there is no server', async () => {
    expect((await runBoot(facts({ keys: ['rytta-theme'] }), undefined, 'es', awake)).asked).toEqual(
      [],
    )
    expect((await runBoot(facts())).asked).toEqual([])
    expect(awakeUrl(undefined, 'k')).toBeNull()
    expect(awakeUrl('https://x.supabase.co', undefined)).toBeNull()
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
