import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import {
  route,
  serviceWorkerSource,
  shellUrls,
  storable,
} from '../../scripts/lib/service-worker.mts'

const answer = (ok: boolean, type: string) => ({ ok, headers: { get: () => type } })
const scope = {
  origin: 'https://rytta.app',
  base: '/',
  shell: ['/', '/manifest.webmanifest', '/assets/index-a1.js'],
}
const get = (url: string, mode = 'cors') => ({ method: 'GET', mode, url })

describe('offline shell routing (RYT-128)', () => {
  it('answers navigations to the app from the network, then the cached shell', () => {
    expect(route(get('https://rytta.app/', 'navigate'), scope)).toBe('navigation')
    expect(route(get('https://rytta.app/index.html', 'navigate'), scope)).toBe('navigation')
    expect(route(get('https://rytta.app/?auth=callback', 'navigate'), scope)).toBe('navigation')
  })

  it('answers app routes from the network, then the cached shell without storing them (RYT-186)', () => {
    expect(route(get('https://rytta.app/campaign/abc/party', 'navigate'), scope)).toBe('route')
    expect(route(get('https://rytta.app/glossary/rule.long-rest', 'navigate'), scope)).toBe('route')
    expect(route(get('https://rytta.app/settings', 'navigate'), scope)).toBe('route')
    expect(route(get('https://rytta.app/privacy', 'navigate'), scope)).toBe('network')
    expect(route(get('https://rytta.app/en/terms/', 'navigate'), scope)).toBe('network')
    expect(route(get('https://rytta.app/google8b8d6f9672d29973.html', 'navigate'), scope)).toBe(
      'network',
    )
  })

  it('leaves other pages, other origins, writes and queries to the network', () => {
    expect(route(get('https://rytta.app/privacy/', 'navigate'), scope)).toBe('network')
    expect(route(get('https://abc.supabase.co/rest/v1/campaigns'), scope)).toBe('network')
    expect(route(get('https://abc.supabase.co/storage/v1/object/sign/x'), scope)).toBe('network')
    expect(
      route({ method: 'POST', mode: 'cors', url: 'https://rytta.app/assets/a.js' }, scope),
    ).toBe('network')
    expect(route(get('https://rytta.app/version.json?t=1'), scope)).toBe('network')
    expect(route(get('https://rytta.app/art/landing.webp'), scope)).toBe('network')
  })

  it('serves hashed build files and the listed shell files from the cache', () => {
    expect(route(get('https://rytta.app/assets/router-x1.js'), scope)).toBe('asset')
    expect(route(get('https://rytta.app/manifest.webmanifest'), scope)).toBe('shell')
  })

  it('keeps the pictures of the interface once they have been shown, and never beforehand', () => {
    for (const path of ['empty/satchel', 'empty-pages/quests', 'stash/planks']) {
      expect(route(get(`https://rytta.app/art/${path}.webp`), scope)).toBe('asset')
      expect(shellUrls('<link rel="manifest" href="/manifest.webmanifest" />', '/')).not.toContain(
        `/art/${path}.webp`,
      )
    }
    expect(route(get('https://rytta.app/art/covers/coast.webp'), scope)).toBe('network')
  })

  it('keeps to the production subpath', () => {
    const sub = { ...scope, base: '/rytta-dnd-app/' }
    expect(route(get('https://rytta.app/rytta-dnd-app/', 'navigate'), sub)).toBe('navigation')
    expect(route(get('https://rytta.app/rytta-dnd-app/campaign/a', 'navigate'), sub)).toBe('route')
    expect(route(get('https://rytta.app/campaign/a', 'navigate'), sub)).toBe('network')
    expect(route(get('https://rytta.app/assets/a.js'), sub)).toBe('network')
    expect(route(get('https://rytta.app/rytta-dnd-app/assets/a.js'), sub)).toBe('asset')
  })
})

describe('offline shell build output', () => {
  const html = `<link rel="manifest" href="/manifest.webmanifest" />
    <script type="module" crossorigin src="/assets/index-a1.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/jsx-b2.js">
    <link rel="stylesheet" crossorigin href="/assets/index-c3.css">
    <link rel="icon" href="/favicon.svg" />
    <link rel="preconnect" href="https://fonts.example" />`

  it('precaches index.html, the manifest and the build files the page loads first', () => {
    expect(shellUrls(html, '/')).toEqual([
      '/',
      '/manifest.webmanifest',
      '/assets/index-a1.js',
      '/assets/jsx-b2.js',
      '/assets/index-c3.css',
    ])
  })

  it('never stores HTML in place of a script or a style', () => {
    expect(storable('/assets/index-a1.js', answer(true, 'application/javascript'))).toBe(true)
    expect(storable('/assets/index-c3.css', answer(true, 'text/css'))).toBe(true)
    expect(storable('/', answer(true, 'text/html; charset=utf-8'))).toBe(true)
    // The host's page fallback for a file it does not hold yet.
    expect(storable('/assets/index-a1.js', answer(true, 'text/html; charset=utf-8'))).toBe(false)
    expect(storable('https://rytta.app/assets/index-c3.css', answer(true, 'text/html'))).toBe(false)
    expect(storable('/assets/index-a1.js', answer(false, 'application/javascript'))).toBe(false)
  })

  it('fails the install rather than keep a shell file the host answered with HTML', () => {
    const source = serviceWorkerSource({ buildId: 'b1', base: '/', shell: ['/assets/a.js'] })
    expect(source).toContain("fetch(url, { cache: 'reload' })")
    expect(source).toContain('if (!storable(url, response)) throw')
    expect(source).not.toContain('cache.addAll')
    expect(source).not.toContain('cache.add(')
  })

  it('RYT-288 keeps the frame of the app, with the copies the browser already has', async () => {
    const shell = shellUrls(html, '/', ['router-d4.js'])
    expect(shell).toContain('/assets/router-d4.js')
    const asked: [string, string | undefined][] = []
    const kept: string[] = []
    const js = answer(true, 'application/javascript')
    // One build file was answered with a page and the browser remembers it.
    const poisoned = new Set(['/assets/jsx-b2.js'])
    let install: (event: { waitUntil: (done: Promise<unknown>) => void }) => void = () => {}
    let done: Promise<unknown> = Promise.resolve()
    runInNewContext(serviceWorkerSource({ buildId: 'b1', base: '/', shell }), {
      URL,
      self: {
        location: { origin: 'https://rytta.app' },
        addEventListener: (type: string, run: typeof install) => {
          if (type === 'install') install = run
        },
      },
      caches: { open: async () => ({ put: async (url: string) => void kept.push(url) }) },
      fetch: async (url: string, options?: { cache?: string }) => {
        asked.push([url, options?.cache])
        return poisoned.has(url) && !options?.cache ? answer(true, 'text/html') : js
      },
    })
    install({ waitUntil: (work) => (done = work) })
    await done
    expect(kept.sort()).toEqual([...shell].sort())
    // The page and the manifest past the cache; the build files from it, but the one that is not it.
    expect(asked.filter(([, cache]) => cache === 'reload').map(([url]) => url)).toEqual([
      '/',
      '/manifest.webmanifest',
      '/assets/jsx-b2.js',
    ])
  })

  it('writes a worker with one cache per build that never stores another origin', () => {
    const source = serviceWorkerSource({ buildId: 'b1', base: '/', shell: shellUrls(html, '/') })
    expect(source).toContain('const CACHE = "rytta-shell-b1"')
    expect(source).toContain("key.startsWith('rytta-shell-') && key !== CACHE")
    expect(source).not.toMatch(/supabase|authorization/i)
    expect(() => new Function(source.replace(/^\/\*.*\*\/$/m, ''))).not.toThrow()
  })

  it('RYT-264 shows notices and opens their screen, and keeps nothing of them', () => {
    const source = serviceWorkerSource({ buildId: 'b1', base: '/', shell: ['/'] })
    const listeners = [...source.matchAll(/self\.addEventListener\('([a-z]+)'/g)].map((m) => m[1])
    expect(listeners).toEqual([
      'install',
      'activate',
      'message',
      'fetch',
      'push',
      'notificationclick',
    ])
    const notices = source.slice(source.indexOf('const appPath'))
    expect(notices).not.toMatch(/caches|indexedDB|fetch\(/)
  })
})
