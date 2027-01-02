import { test, expect, type BrowserContext, type Page, type Route } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import {
  campaignId,
  characterId,
  identityFixture,
  session,
  storageKey,
} from './fixtures/identity.ts'
import { questServer } from './fixtures/quests.ts'
import { combatServer } from './fixtures/combat.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { playerLine, profileMenu } from './fixtures/player-view.ts'

// RYT-128 and RYT-013 run against the production subpath build with its service worker.
test.use({ serviceWorkers: 'allow' })

const backend = /\/(rest|auth|storage)\/v1\//
// Back online but the backend still fails: data calls and its health check.
const failing = /\/(rest\/v1\/|auth\/v1\/health)/

async function axeClean(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(audit.violations.map((v) => v.id)).toEqual([])
}

/** After one online visit the worker controls the page and holds the shell. */
async function shellReady(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
    if (!navigator.serviceWorker.controller)
      await new Promise((resolve) =>
        navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true }),
      )
  })
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const names = await caches.keys()
        return names.filter((name) => name.startsWith('rytta-shell-')).length
      }),
    )
    .toBe(1)
  // The worker stores what the page loaded before it took over (the English texts among them)
  // when the page tells it: only then does a reload without signal find all of it.
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const loaded = performance
          .getEntriesByType('resource')
          .map(({ name }) => name)
          .filter((name) => /\/assets\/[^?]+\.(?:js|css)$/.test(name))
        const held = await Promise.all(loaded.map((url) => caches.match(url, { ignoreVary: true })))
        return loaded.filter((_, at) => !held[at])
      }),
    )
    .toEqual([])
}

test('RYT-128 a reload without signal opens the app with its offline line, then recovers', async ({
  page,
  context,
}, info) => {
  await identityFixture(page)
  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'Mis campañas', exact: true })).toBeVisible()
  await shellReady(page)

  // The fixture answers backend calls even offline; without signal they cannot reach anything.
  const unreachable = (route: Route) => route.abort('internetdisconnected')
  await page.route(backend, unreachable)
  await context.setOffline(true)
  await page.reload()
  const strip = page.locator('.connection-strip')
  await expect(strip).toContainText('Sin conexión · lo que ves puede estar desactualizado')
  await expect(
    page.locator('[aria-live="polite"]').filter({ hasText: 'Sin conexión' }),
  ).toBeAttached()
  await expect(page.locator('.app-header')).toBeVisible()
  const placeholder = page.locator('.load-error')
  await expect(placeholder).toContainText('Esta pantalla necesita conexión')
  await expect(placeholder).toContainText('Se cargará sola cuando vuelva la red.')
  await expectTouchTargets(page, '.load-error button')
  await axeClean(page)
  await capture(page, `test-results/ryt-128-offline-${info.project.name}.png`)

  // Only the app's own static files are cached: no backend, Auth or Storage response.
  const cached = await page.evaluate(async () => {
    const urls: string[] = []
    for (const name of await caches.keys()) {
      const cache = await caches.open(name)
      for (const request of await cache.keys()) urls.push(request.url)
    }
    return urls
  })
  expect(cached.length).toBeGreaterThan(2)
  for (const url of cached) {
    const parsed = new URL(url)
    expect(parsed.origin).toBe(new URL(page.url()).origin)
    expect(parsed.pathname.startsWith('/rytta-dnd-app/')).toBe(true)
    expect(parsed.search).toBe('')
    expect(url).not.toMatch(/supabase\.co|\/(rest|auth|storage|realtime)\/v1\/|version\.json/)
  }

  // The network returns: the screen loads by itself and the line confirms, then goes away.
  await page.unroute(backend, unreachable)
  await context.setOffline(false)
  await expect(page.getByRole('heading', { name: 'Mis campañas', exact: true })).toBeVisible()
  await expect(page.getByText('The Sunken Coast').first()).toBeVisible()
  await expect(strip).toContainText('Conexión recuperada · datos al día')
  await capture(page, `test-results/ryt-013-recovered-${info.project.name}.png`)
  await expect(strip).toHaveCount(0, { timeout: 6000 })
})

test('RYT-013 a refresh that fails after reconnecting offers Retry, which reloads the screen', async ({
  page,
  context,
}, info) => {
  await identityFixture(page)
  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'Mis campañas', exact: true })).toBeVisible()
  await expect(page.getByText('The Sunken Coast').first()).toBeVisible()
  await context.setOffline(true)
  const strip = page.locator('.connection-strip')
  await expect(strip).toContainText('Sin conexión')
  // Back online, but the backend still fails once.
  let fail = true
  await page.route(failing, async (route) => {
    if (!fail) return route.fallback()
    await route.fulfill({ status: 503, body: '{}' })
  })
  await context.setOffline(false)
  await expect(strip).toContainText('No se pudo actualizar')
  // What was on screen stays, marked by the line as possibly out of date.
  await expect(page.getByText('The Sunken Coast').first()).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  const retry = strip.getByRole('button', { name: 'Reintentar' })
  await expect(retry).toHaveAccessibleDescription('No se pudo actualizar')
  await expectTouchTargets(strip, 'button')
  await axeClean(page)
  await capture(page, `test-results/ryt-013-failed-${info.project.name}.png`)
  fail = false
  await retry.focus()
  await page.keyboard.press('Enter')
  await expect(strip).toContainText('Conexión recuperada · datos al día')
  // Retry went away with the problem: focus lands on the main content, never on <body>.
  await expect(page.locator('#main-content')).toBeFocused()
  await expect(strip).toHaveCount(0, { timeout: 6000 })
})

test('RYT-013 one screen failing on its own is not a connection problem', async ({
  page,
  context,
}) => {
  await identityFixture(page)
  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'Mis campañas', exact: true })).toBeVisible()
  await expect(page.getByText('The Sunken Coast').first()).toBeVisible()
  await context.setOffline(true)
  const strip = page.locator('.connection-strip')
  await expect(strip).toContainText('Sin conexión')
  // Back online: the invitations fail on the server, the campaigns load.
  await page.route('**/rest/v1/rpc/list_my_invitations', (route) =>
    route.fulfill({ status: 500, body: '{}' }),
  )
  await context.setOffline(false)
  // RYT-161: something on screen did not refresh, so the line never says "up to date"; the
  // screen says it instead, over the invitations it keeps.
  await expect(strip).toContainText('Conexión recuperada')
  await expect(strip).not.toContainText('datos al día')
  await expect(page.getByText('The Sunken Coast').first()).toBeVisible()
  await expect(page.locator('.stale-line')).toContainText('No se pudo actualizar')
  await expect(strip).toHaveCount(0, { timeout: 6000 })
})

test('RYT-128 the version notice reloads into the new build with the worker in place', async ({
  page,
}) => {
  await identityFixture(page)
  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'Mis campañas', exact: true })).toBeVisible()
  await shellReady(page)
  await page.route('**/version.json*', (route) =>
    route.fulfill({ contentType: 'application/json', body: '{"id":"next-build"}' }),
  )
  await page.reload()
  const update = page.locator('.update-notice')
  await expect(update).toBeVisible()
  const started = Date.now()
  await Promise.all([
    page.waitForEvent('load'),
    update.getByRole('button', { name: 'Recargar' }).click(),
  ])
  expect(Date.now() - started).toBeLessThan(5000)
  await expect(page.getByRole('heading', { name: 'Mis campañas', exact: true })).toBeVisible()
  expect(await page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
})

for (const [language, theme] of [
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-013 the connection line and offline placeholder (${language}, ${theme})`, async ({
    page,
    context,
  }, info) => {
    limitMatrix(info, false)
    const es = language === 'es'
    await page.addInitScript(
      ({ language, theme }) => {
        localStorage.setItem('rytta-language', language)
        localStorage.setItem('rytta-theme', theme)
      },
      { language, theme },
    )
    await identityFixture(page)
    await page.goto('./')
    await expect(page.locator('main h1')).toBeVisible()
    await shellReady(page)
    const unreachable = (route: Route) => route.abort('internetdisconnected')
    await page.route(backend, unreachable)
    await context.setOffline(true)
    await page.reload()
    const strip = page.locator('.connection-strip')
    await expect(strip).toContainText(
      es
        ? 'Sin conexión · lo que ves puede estar desactualizado'
        : 'Offline · what you see may be out of date',
    )
    await expect(page.locator('.load-error')).toContainText(
      es ? 'Esta pantalla necesita conexión' : 'This screen needs a connection',
    )
    await axeClean(page)
    await capture(page, `test-results/ryt-013-offline-${language}-${theme}.png`)
    await page.unroute(backend, unreachable)
    let fail = true
    await page.route(failing, (route) =>
      fail ? route.fulfill({ status: 503, body: '{}' }) : route.fallback(),
    )
    await context.setOffline(false)
    await expect(strip).toContainText(es ? 'No se pudo actualizar' : 'Could not update')
    await axeClean(page)
    await capture(page, `test-results/ryt-013-failed-${language}-${theme}.png`)
    fail = false
    await strip.getByRole('button', { name: es ? 'Reintentar' : 'Try again' }).click()
    await expect(strip).toContainText(
      es ? 'Conexión recuperada · datos al día' : 'Connection back · up to date',
    )
    await axeClean(page)
    await capture(page, `test-results/ryt-013-recovered-${language}-${theme}.png`)
  })
}

test('RYT-013 inside a campaign a failed refresh keeps its header and navigation', async ({
  page,
  context,
}, info) => {
  await identityFixture(page)
  await page.goto(`./campaign/20000000-0000-4000-8000-000000000001`)
  const header = page.locator('.app-header')
  await expect(header).toContainText('The Sunken Coast')
  const nav = page.locator('nav.bottom-nav, nav.nav-tabs').filter({ visible: true }).first()
  await expect(nav).toBeVisible()
  await context.setOffline(true)
  const strip = page.locator('.connection-strip')
  await expect(strip).toContainText('Sin conexión')
  await page.route(failing, (route) => route.fulfill({ status: 503, body: '{}' }))
  await context.setOffline(false)
  await expect(strip).toContainText('No se pudo actualizar')
  await expect(header).toContainText('The Sunken Coast')
  await expect(nav).toBeVisible()
  await axeClean(page)
  await capture(page, `test-results/ryt-013-failed-campaign-${info.project.name}.png`)
})

// RYT-161: a refresh the server cannot answer (the backend itself is up) keeps what each screen
// had, with one quiet line and Retry; nothing is hidden and no red alert covers the table.
const screens = [
  {
    name: 'party',
    path: 'party',
    setup: (page: Page) => identityFixture(page),
    shows: (page: Page) => page.getByText('Arin').first(),
  },
  {
    name: 'inventory',
    path: 'inventory',
    setup: (page: Page) =>
      identityFixture(page, { player: true, sheet: 'complete', inventory: true }),
    shows: (page: Page) => page.getByRole('button', { name: /Poción de curación, cantidad 3/ }),
  },
  {
    name: 'combat',
    path: 'combat',
    setup: async (page: Page) => {
      await identityFixture(page, { modules: ['party', 'combat'] })
      const server = combatServer()
      await server.install(page)
      server.seedActive()
    },
    shows: (page: Page) => page.getByText('Bridge ambush').first(),
  },
  {
    name: 'sheet',
    path: `party/${characterId}`,
    setup: (page: Page) => identityFixture(page, { player: true, sheet: 'complete' }),
    shows: (page: Page) => page.locator('.hp-current'),
  },
  {
    name: 'quests',
    path: 'quests',
    setup: async (page: Page) => {
      await identityFixture(page, { modules: ['party', 'quests'] })
      await questServer({ dm: true }).install(page)
    },
    shows: (page: Page) => page.locator('.quest-entry').filter({ hasText: 'The cult’s new moon' }),
  },
] as const

for (const screen of screens)
  test(`RYT-161 ${screen.name} keeps its data after a failed refresh, with one line and Retry`, async ({
    page,
    context,
  }, info) => {
    await screen.setup(page)
    await page.goto(`./campaign/${campaignId}/${screen.path}`)
    await expect(screen.shows(page)).toBeVisible()
    await context.setOffline(true)
    const strip = page.locator('.connection-strip')
    await expect(strip).toContainText('Sin conexión')
    // Offline the line under the header says it: the screen adds nothing.
    await expect(page.locator('.stale-line')).toHaveCount(0)
    let fail = true
    await page.route('**/rest/v1/**', async (route) => {
      if (!fail) return route.fallback()
      await route.fulfill({ status: 500, body: '{}' })
    })
    await context.setOffline(false)
    await expect(strip).toContainText('Conexión recuperada')
    await expect(strip).not.toContainText('datos al día')
    const line = page.locator('.stale-line')
    await expect(line).toHaveCount(1)
    await expect(line).toContainText('No se pudo actualizar.')
    await expect(screen.shows(page)).toBeVisible()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expectTouchTargets(line, 'button')
    await axeClean(page)
    await capture(page, `test-results/ryt-161-${screen.name}-stale-${info.project.name}.png`)
    fail = false
    const retry = line.getByRole('button', { name: 'Reintentar' })
    await retry.focus()
    await page.keyboard.press('Enter')
    await expect(line).toHaveCount(0)
    await expect(screen.shows(page)).toBeVisible()
    // Retry went with the problem: focus is on the main content, not on <body>.
    await expect(page.locator('#main-content')).toBeFocused()
  })

test('RYT-161 a slow screen after reconnecting: "connection back", then "up to date"', async ({
  page,
  context,
}) => {
  await identityFixture(page)
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(page.getByText('Arin').first()).toBeVisible()
  await context.setOffline(true)
  const strip = page.locator('.connection-strip')
  await expect(strip).toContainText('Sin conexión')
  // Back online, the party overview takes longer than the line waits (6 s).
  let slow = true
  await page.route('**/rest/v1/rpc/get_party_overview', async (route) => {
    if (slow) {
      slow = false
      await new Promise((resolve) => setTimeout(resolve, 9000))
    }
    await route.fallback()
  })
  await context.setOffline(false)
  await expect(strip).toContainText('Reconectando')
  await expect(strip).toHaveText('Conexión recuperada', { timeout: 9000 })
  await expect(page.getByText('Arin').first()).toBeVisible()
  await expect(strip).toContainText('Conexión recuperada · datos al día', { timeout: 9000 })
  await expect(strip).toHaveCount(0, { timeout: 6000 })
})

test('RYT-161 the line in English on Parchment', async ({ page, context }, info) => {
  await page.addInitScript(() => {
    localStorage.setItem('rytta-language', 'en')
    localStorage.setItem('rytta-color-scheme', 'light')
  })
  await identityFixture(page)
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(page.getByText('Arin').first()).toBeVisible()
  await context.setOffline(true)
  await page.route('**/rest/v1/**', (route) => route.fulfill({ status: 500, body: '{}' }))
  await context.setOffline(false)
  const line = page.locator('.stale-line')
  await expect(line).toContainText('Could not update.')
  await expect(line.getByRole('button', { name: 'Try again' })).toBeVisible()
  await expect(page.locator('.connection-strip')).toContainText('Connection back')
  await axeClean(page)
  await capture(page, `test-results/ryt-161-party-stale-en-light-${info.project.name}.png`)
})

test('RYT-161 a sheet whose inventory never loaded says so in place', async ({ page }, info) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.route('**/rest/v1/inventory_items*', (route) =>
    route.fulfill({ status: 500, body: '{}' }),
  )
  await page.goto(`./campaign/${campaignId}/party/${characterId}`)
  await expect(page.locator('.hp-current')).toBeVisible()
  const line = page.locator('.stale-line')
  await expect(line).toHaveCount(1, { timeout: 15_000 })
  await expect(line).toContainText('No se cargó el inventario: el equipo y la CA pueden faltar.')
  await expectTouchTargets(line, 'button')
  await axeClean(page)
  await capture(page, `test-results/ryt-161-sheet-missing-${info.project.name}.png`)
})

const shellKeys = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage).filter((key) => key.startsWith('rytta-campaign-shell:')),
  )

for (const [language, scheme] of [
  ['es', 'dark'],
  ['en', 'light'],
] as const)
  test(`RYT-160 a reload without signal inside a campaign keeps its name and navigation (${language}, ${scheme})`, async ({
    page,
    context,
  }, info) => {
    limitMatrix(info, language === 'es')
    await page.addInitScript(
      ({ language, scheme }) => {
        localStorage.setItem('rytta-language', language)
        localStorage.setItem('rytta-color-scheme', scheme)
      },
      { language, scheme },
    )
    const es = language === 'es'
    await identityFixture(page)
    await page.goto(`./campaign/${campaignId}/party`)
    await expect(page.getByText('Arin').first()).toBeVisible()
    await shellReady(page)
    // Only the header and navigation's needs are kept: nothing of the campaign's data.
    const kept = await page.evaluate(() =>
      Object.entries(localStorage)
        .filter(([key]) => key.startsWith('rytta-campaign-shell:'))
        .map(([, value]) => value)
        .join(),
    )
    expect(kept).toContain('The Sunken Coast')
    expect(kept).not.toContain('Arin')
    expect(Object.keys(JSON.parse(kept)[campaignId]).sort()).toEqual([
      'id',
      'name',
      'player_modules',
      'role',
    ])

    const unreachable = (route: Route) => route.abort('internetdisconnected')
    await page.route(backend, unreachable)
    await context.setOffline(true)
    await page.reload()
    const header = page.locator('.app-header')
    await expect(header).toContainText('The Sunken Coast')
    await expect(page.locator('.connection-strip')).toContainText(es ? 'Sin conexión' : 'Offline')
    await expect(
      page.getByRole('heading', { level: 1, name: es ? 'Grupo' : 'Party' }),
    ).toBeVisible()
    await expect(page.locator('.load-error')).toContainText(
      es ? 'Esta pantalla necesita conexión' : 'This screen needs a connection',
    )
    const nav = page.locator('nav.bottom-nav, nav.nav-tabs').filter({ visible: true }).first()
    await expect(nav).toBeVisible()
    await expectTouchTargets(page, '.load-error button')
    await axeClean(page)
    await capture(
      page,
      `test-results/ryt-160-offline-${language}-${scheme}-${info.project.name}.png`,
    )
    // The navigation works without signal: each section names itself and waits for the network.
    await nav.getByRole('link', { name: es ? 'Combate' : 'Combat' }).click()
    await expect(
      page.getByRole('heading', { level: 1, name: es ? 'Combate' : 'Combat' }),
    ).toBeVisible()
    await expect(page.locator('.load-error')).toBeVisible()
    await nav.getByRole('link', { name: es ? 'Grupo' : 'Party' }).click()

    // The network returns: the section loads by itself.
    await page.unroute(backend, unreachable)
    await context.setOffline(false)
    await expect(page.getByText('Arin').first()).toBeVisible()
    await expect(page.locator('.load-error')).toHaveCount(0)
  })

test('RYT-160 a campaign never opened on this device has no shell offline', async ({
  page,
  context,
}) => {
  await identityFixture(page)
  await page.goto('./')
  await expect(page.getByText('The Sunken Coast').first()).toBeVisible()
  await shellReady(page)
  expect(await shellKeys(page)).toEqual([])
  await page.route(backend, (route) => route.abort('internetdisconnected'))
  await context.setOffline(true)
  await page.goto(`./campaign/${campaignId}/party`)
  await page.reload()
  await expect(page.locator('.load-error')).toBeVisible()
  await expect(page.locator('.app-header')).not.toContainText('The Sunken Coast')
})

test('RYT-160 signing out removes the kept campaigns', async ({ page }) => {
  await identityFixture(page)
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(page.getByText('Arin').first()).toBeVisible()
  await expect.poll(() => shellKeys(page)).toHaveLength(1)
  await page.getByRole('button', { name: /Sesión de dm@example.com/ }).click()
  await page.getByRole('menuitem', { name: 'Cerrar sesión', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Continuar con Google' })).toBeVisible()
  expect(await shellKeys(page)).toEqual([])
})

test('RYT-160 sections that are not modules keep their own title offline', async ({
  page,
  context,
}) => {
  await identityFixture(page)
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(page.getByText('Arin').first()).toBeVisible()
  await shellReady(page)
  await page.route(backend, (route) => route.abort('internetdisconnected'))
  await context.setOffline(true)
  for (const [path, title] of [
    ['members', 'Centro de mando DM'],
    [`party/${characterId}`, 'Ficha'],
    ['', 'Centro de mando DM'],
    ['tabletop-table', 'Mesa'],
  ] as const) {
    await page.goto(`./campaign/${campaignId}/${path}`)
    await page.reload()
    // The table screen lies under the miniatures without the app's header.
    if (path !== 'tabletop-table')
      await expect(page.locator('.app-header')).toContainText('The Sunken Coast')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(new RegExp(`^${title}`))
    await expect(page.locator('.load-error')).toBeVisible()
    // Nothing is offered with the kept campaign: no Player view without the members.
    await expect(playerLine(page)).toHaveCount(0)
    if (path === 'tabletop-table') continue
    await profileMenu(page).click()
    await expect(page.getByRole('menuitem', { name: 'Ajustes' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Ver como jugador' })).toHaveCount(0)
    await page.keyboard.press('Escape')
  }
})

test.describe('RYT-268 the cheat sheet without connection', () => {
  const trigger = (page: Page) => page.locator('header [data-cheat-trigger]')
  const sheet = (page: Page) => page.getByRole('dialog', { name: 'Chuleta' })
  const line = (page: Page, id: string) => sheet(page).locator(`[data-line="${id}"]`)
  const unreachable = (route: Route) => route.abort('internetdisconnected')
  const marks = (page: Page) =>
    page.evaluate(() =>
      Object.entries(localStorage).filter(([key]) => key.startsWith('rytta-cheat:')),
    )
  const cached = (page: Page) =>
    page.evaluate(async () => {
      const found: { url: string; text: string }[] = []
      for (const name of await caches.keys()) {
        const cache = await caches.open(name)
        for (const request of await cache.keys()) {
          // A file written twice is missing for an instant between one and the other: the next look has it.
          const file = await cache.match(request, { ignoreVary: true })
          if (!file) continue
          found.push({
            url: request.url,
            text: /\.js$/.test(request.url) ? await file.text() : '',
          })
        }
      }
      return found
    })
  const parts = /\/assets\/(leaves|whole-(?:es|en|index))-[^/]+\.js$/
  /** The four files of the sheet are with the offline shell. */
  const kept = (page: Page) =>
    expect
      .poll(async () =>
        (await cached(page)).flatMap(({ url }) => parts.exec(url)?.[1] ?? []).sort(),
      )
      .toEqual(['leaves', 'whole-en', 'whole-es', 'whole-index'])
  async function cut(page: Page, context: BrowserContext) {
    await page.route(backend, unreachable)
    await context.setOffline(true)
  }
  async function back(page: Page, context: BrowserContext) {
    await page.unroute(backend, unreachable)
    await context.setOffline(false)
  }
  /** At a table with connection, once; what comes later has none. */
  async function openedBefore(page: Page) {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await identityFixture(page)
    await page.goto(`./campaign/${campaignId}/party`)
    await expect(page.getByText('Arin').first()).toBeVisible()
    await shellReady(page)
    await trigger(page).click()
    await expect(line(page, 'action.attack')).toBeVisible()
    await kept(page)
    await page.keyboard.press('Escape')
    await expect(sheet(page)).toHaveCount(0)
  }
  /** The four leaves, and a rule read whole, with nothing asked of anybody. */
  async function works(page: Page) {
    await trigger(page).click()
    for (const [name, id] of [
      ['Combate', 'action.dodge'],
      ['Estados', 'condition.prone'],
      ['Pruebas', 'object.armor'],
      ['Camino', 'hazard.falling'],
    ] as const) {
      await sheet(page).getByRole('tab', { name }).click()
      await line(page, id).click()
      const rule = sheet(page).locator('.chs-rule')
      await expect(rule.getByRole('heading', { level: 2 })).toBeFocused()
      await expect(rule.locator('.gl-prose')).not.toBeEmpty()
      await expect(rule).toContainText('SRD 5.2.1, página')
      await page.keyboard.press('Escape')
      await expect(line(page, id)).toBeFocused()
    }
    await expect(sheet(page).getByRole('alert')).toHaveCount(0)
  }

  test('after a reload in a campaign, and the connection that returns takes nothing away', async ({
    page,
    context,
  }, info) => {
    await openedBefore(page)
    expect(await marks(page)).toEqual([
      [expect.stringMatching(/^rytta-cheat:/), '{"v":1,"kept":false,"leaf":"combat"}'],
    ])
    await cut(page, context)
    await page.reload()
    await expect(page.locator('.load-error')).toBeVisible()
    await works(page)
    await capture(page, `test-results/ryt-268-offline-${info.project.name}.png`)

    // Read while the campaign comes back under it: the same leaf, the same place, the same rule.
    await sheet(page).getByRole('tab', { name: 'Estados' }).click()
    await line(page, 'condition.unconscious').click()
    const rule = sheet(page).locator('.chs-rule')
    await expect(rule.getByRole('heading', { level: 2 })).toHaveText('Inconsciente')
    await sheet(page).evaluate((el) => {
      const [body, article] = [el.querySelector('.chs-strip'), el.querySelector('.gl-entry')]
      Object.assign(window, { read: [el, body, article] })
      el.querySelector('.chs-rule .chs-scroll')!.scrollTop = 90
    })
    await back(page, context)
    await expect(page.getByText('Arin').first()).toBeAttached()
    await expect(page.locator('.load-error')).toHaveCount(0)
    // Its terms are links once the campaign's glossary is back.
    await expect(rule.locator('.glossary-term').first()).toBeAttached()
    expect(
      await sheet(page).evaluate((el) => {
        const { read } = window as unknown as { read: Element[] }
        return [
          read.every((node) => node.isConnected) && read[0] === el,
          el.querySelector('.chs-rule .chs-scroll')!.scrollTop,
        ]
      }),
    ).toEqual([true, 90])
    await page.keyboard.press('Escape')
    await expect(line(page, 'condition.unconscious')).toBeFocused()

    // Nothing of the backend nor of the campaign is in any cache.
    for (const { url, text } of await cached(page)) {
      expect(new URL(url).origin).toBe(new URL(page.url()).origin)
      expect(url).not.toMatch(/\/(rest|auth|storage|realtime)\/v1\//)
      expect(text).not.toContain('The Sunken Coast')
    }
    expect(JSON.stringify(await marks(page))).not.toContain('Sunken')
  })

  test('on the campaigns page, only where it was opened before and while there is no connection', async ({
    page,
    context,
  }) => {
    await identityFixture(page)
    await page.goto('./')
    await expect(page.getByText('The Sunken Coast').first()).toBeVisible()
    await shellReady(page)
    await cut(page, context)
    await page.reload()
    await expect(page.locator('.load-error')).toBeVisible()
    await expect(trigger(page)).toHaveCount(0)
    await back(page, context)
    await expect(page.getByText('The Sunken Coast').first()).toBeVisible()

    await openedBefore(page)
    await cut(page, context)
    await page.goto('./')
    await page.reload()
    await expect(page.locator('.load-error')).toBeVisible()
    await axeClean(page)
    await works(page)
    // With the connection the button goes, and the sheet that is open stays.
    await back(page, context)
    await expect(trigger(page)).toHaveCount(0)
    await expect(line(page, 'hazard.falling')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sheet(page)).toHaveCount(0)
    await expect(page.locator('#main-content')).toBeFocused()
    await expect(page.getByText('The Sunken Coast').first()).toBeVisible()
  })

  test('with a session that has run out, over the sign-in page', async ({ page, context }) => {
    test.setTimeout(90_000)
    await openedBefore(page)
    await cut(page, context)
    await page.addInitScript(
      ({ key, value }) => {
        localStorage.setItem(key, JSON.stringify({ ...value, expires_at: 1, expires_in: 0 }))
      },
      { key: storageKey, value: session() },
    )
    await page.reload()
    // The app waits up to eight seconds for the session (ADR 082).
    await expect(page.getByRole('button', { name: 'Continuar con Google' })).toBeVisible({
      timeout: 15_000,
    })
    await expect(trigger(page)).toBeVisible()
    await works(page)
    await page.keyboard.press('Escape')
    // In a campaign this device never opened nobody knows the role.
    await page.goto('./campaign/20000000-0000-4000-8000-000000000009')
    await expect(page.getByRole('button', { name: 'Continuar con Google' })).toBeVisible({
      timeout: 15_000,
    })
    await expect(trigger(page)).toHaveCount(0)
  })

  test('after a new build, without opening it again', async ({ page, context }) => {
    await openedBefore(page)
    // What a release leaves: a new cache with the shell alone.
    await page.evaluate(async () => {
      for (const name of await caches.keys()) {
        const cache = await caches.open(name)
        for (const request of await cache.keys())
          if (/\/assets\/(leaves|whole)-/.test(request.url)) await cache.delete(request)
      }
    })
    expect((await cached(page)).filter(({ url }) => parts.test(url))).toEqual([])
    await page.reload()
    await expect(page.getByText('Arin').first()).toBeVisible()
    await kept(page)
    await cut(page, context)
    await page.reload()
    await expect(page.locator('.load-error')).toBeVisible()
    await works(page)
  })

  test('a device where it was never opened fetches nothing of it; signing out forgets it', async ({
    page,
  }) => {
    await identityFixture(page)
    await page.goto(`./campaign/${campaignId}/party`)
    await expect(page.getByText('Arin').first()).toBeVisible()
    await shellReady(page)
    await page.waitForTimeout(3000)
    expect((await cached(page)).filter(({ url }) => parts.test(url))).toEqual([])
    expect(await marks(page)).toEqual([])
    await trigger(page).click()
    await expect(line(page, 'action.attack')).toBeVisible()
    await page.keyboard.press('Escape')
    expect(await marks(page)).toHaveLength(1)
    await profileMenu(page).click()
    await page.getByRole('menuitem', { name: 'Cerrar sesión', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Continuar con Google' })).toBeVisible()
    expect(await marks(page)).toEqual([])
    await expect(trigger(page)).toHaveCount(0)
  })

  test('a Player has none without connection either', async ({ page, context }) => {
    await openedBefore(page)
    // The same device, in a campaign they play in.
    await identityFixture(page, { player: true })
    await page.goto(`./campaign/${campaignId}/party`)
    await expect(page.getByText('Arin').first()).toBeVisible()
    await expect(trigger(page)).toHaveCount(0)
    await cut(page, context)
    await page.reload()
    await expect(page.locator('.app-header')).toContainText('The Sunken Coast')
    await expect(trigger(page)).toHaveCount(0)
  })
})

test.describe('RYT-259 a part of the app that does not load', () => {
  // Without the worker, so every part is asked of the network. Runs in WebKit too, which remembers
  // a failed preload even after a reload.
  test.use({ serviceWorkers: 'block' })

  /** Refuses one part's file until `mend()`. */
  async function breakPart(page: Page, name: string) {
    let broken = true
    await page.route(new RegExp(`/assets/${name}-[^/]+\\.js`), (route) =>
      broken ? route.abort() : route.fallback(),
    )
    return () => (broken = false)
  }
  const failure = (page: Page) => page.locator('#main-content').getByRole('alert')
  const markPage = (page: Page) =>
    page.evaluate(() => ((window as unknown as { kept: boolean }).kept = true))
  const pageKept = (page: Page) =>
    page.evaluate(() => (window as unknown as { kept?: boolean }).kept === true)

  test('a page says so in its place and Retry brings it, without a reload', async ({ page }) => {
    await identityFixture(page, { modules: ['party', 'shops'] })
    const mend = await breakPart(page, 'shops-page')
    await page.goto(`./campaign/${campaignId}/party`)
    await expect(page.getByText('Arin').first()).toBeVisible()
    await markPage(page)
    const nav = page.locator('nav.bottom-nav, nav.nav-tabs').filter({ visible: true }).first()
    const shops = page.getByRole('link', { name: /^Tiendas/ }).filter({ visible: true })
    if ((await shops.count()) === 0)
      await nav.getByRole('button', { name: 'Abrir más secciones' }).click()
    await shops.first().click()
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'No se ha podido abrir Tiendas.',
    )
    await expect(page.locator('.app-header')).toContainText('The Sunken Coast')
    await expect(nav).toBeVisible()
    await expectTouchTargets(page, '.part-failure button')
    await axeClean(page)
    // Another screen opens as ever, and coming back asks for the part again.
    await nav.getByRole('link', { name: 'Grupo' }).click()
    await expect(page.getByText('Arin').first()).toBeVisible()
    await page.goBack()
    await expect(failure(page)).toBeVisible()
    mend()
    const retry = failure(page).getByRole('button', { name: 'Reintentar' })
    await retry.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1, name: 'Tiendas' })).toBeVisible()
    await expect(failure(page)).toHaveCount(0)
    expect(await pageKept(page)).toBe(true)
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false)
  })

  test('still missing after Retry, the page is offered, and a reload brings the part', async ({
    page,
  }) => {
    await identityFixture(page, { modules: ['party', 'shops'] })
    const mend = await breakPart(page, 'shops-page')
    await page.goto(`./campaign/${campaignId}/shops`)
    await failure(page).getByRole('button', { name: 'Reintentar' }).click()
    const reload = failure(page).getByRole('button', { name: 'Recargar' })
    await expect(reload).toBeVisible()
    await Promise.all([page.waitForEvent('load'), reload.click()])
    // The browser may answer from the failure it remembers: Retry reads the file again.
    await expect(failure(page)).toBeVisible()
    mend()
    await failure(page).getByRole('button', { name: 'Reintentar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Tiendas' })).toBeVisible()
  })

  test('a layer of the campaign fails inside the frame and comes with Retry', async ({ page }) => {
    await identityFixture(page)
    const mend = await breakPart(page, 'ai-layer')
    await page.goto(`./campaign/${campaignId}/party`)
    await expect(failure(page)).toContainText('No se ha podido abrir Grupo.')
    await expect(page.locator('.app-header')).toContainText('The Sunken Coast')
    mend()
    await failure(page).getByRole('button', { name: 'Reintentar' }).click()
    await expect(page.getByText('Arin').first()).toBeVisible()
  })

  test('an extra of the campaign that cannot load leaves its pages', async ({ page }) => {
    await identityFixture(page)
    await breakPart(page, '(?:pending-layer|campaign-ai-panel|ai-connections)')
    for (const path of ['party', 'members', '']) {
      await page.goto(`./campaign/${campaignId}/${path}`)
      const title = page.getByRole('heading', { level: 1 })
      await expect(title).toBeAttached()
      await expect(title).not.toContainText('No se ha podido')
      await expect(failure(page)).toHaveCount(0)
    }
  })

  test('a page its feature loads by itself comes back with Retry too', async ({ page }) => {
    await identityFixture(page, { modules: ['party', 'quests'] })
    await questServer().install(page)
    const mend = await breakPart(page, 'quests-page')
    await page.goto(`./campaign/${campaignId}/quests`)
    await expect(failure(page)).toContainText('No se ha podido abrir Misiones.')
    mend()
    await failure(page).getByRole('button', { name: 'Reintentar' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Misiones' })).toBeVisible()
    await expect(failure(page)).toHaveCount(0)
  })

  test('a sheet that cannot load says so in a dialog, and closing it goes on', async ({ page }) => {
    await identityFixture(page)
    await breakPart(page, 'cart-drawer')
    await page.goto(`./campaign/${campaignId}/party?do=give`)
    const dialog = page.getByRole('dialog', { name: 'No se ha podido abrir Repartir botín.' })
    await expect(dialog.getByRole('button', { name: 'Reintentar' })).toBeVisible()
    await axeClean(page)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await expect(page.getByText('Arin').first()).toBeVisible()
  })

  test('the app itself: the first screen offers the retry', async ({ page }) => {
    await identityFixture(page)
    const mend = await breakPart(page, 'router')
    await page.goto(`./campaign/${campaignId}/party`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('No se ha podido abrir Rytta.')
    mend()
    await page.getByRole('button', { name: 'Reintentar' }).click()
    await expect(page.getByText('Arin').first()).toBeVisible()
  })

  for (const [what, name] of [
    ['the texts', 'catalogue-es'],
    ['the list of campaigns', 'supabase-repository'],
    ['the frame', 'router'],
    ['the session', 'live-auth-provider'],
  ])
    test(`RYT-288 one lost request of ${what} does not keep the app shut`, async ({ page }) => {
      await identityFixture(page)
      let lost = 0
      await page.route(new RegExp(`/assets/${name}-[^/]+\\.js`), (route) =>
        lost++ ? route.fallback() : route.abort(),
      )
      await page.goto(`./campaign/${campaignId}/party`)
      await expect(page.getByText('Arin').first()).toBeVisible()
      expect(lost).toBeGreaterThan(1)
    })

  test('RYT-288 after a long loss of the texts Retry opens the app, and so does a reload', async ({
    page,
  }) => {
    await identityFixture(page)
    const mend = await breakPart(page, 'catalogue-es')
    await page.goto(`./campaign/${campaignId}/party`)
    const retry = page.getByRole('button', { name: /Reintentar/ })
    await expect(retry).toBeVisible({ timeout: 20_000 })
    await page.reload()
    await expect(retry).toBeVisible({ timeout: 20_000 })
    mend()
    await retry.click()
    await expect(page.getByText('Arin').first()).toBeVisible()
    await page.reload()
    await expect(page.getByText('Arin').first()).toBeVisible()
  })

  test('RYT-288 the home of a DM says its name when it does not load', async ({ page }) => {
    await identityFixture(page)
    const mend = await breakPart(page, 'campaign-landing')
    await page.goto(`./campaign/${campaignId}`)
    await expect(failure(page)).toContainText('No se ha podido abrir Inicio.')
    mend()
    await failure(page).getByRole('button', { name: 'Reintentar' }).click()
    await expect(page.getByRole('heading', { name: 'Ahora' })).toBeVisible()
  })

  test('RYT-288 the styles that did not come are had with Retry, not left out', async ({
    page,
  }) => {
    await identityFixture(page)
    let broken = true
    await page.route(/\/assets\/screens-[^/]+\.css/, (route) =>
      broken ? route.abort() : route.fallback(),
    )
    await page.goto(`./campaign/${campaignId}/party`)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('No se ha podido abrir Rytta.')
    broken = false
    await page.getByRole('button', { name: 'Reintentar' }).click()
    await expect(page.getByText('Arin').first()).toBeVisible()
    const styled = () =>
      page.evaluate(() =>
        [...document.styleSheets].some(
          ({ href, cssRules }) => /\/screens-/.test(href ?? '') && cssRules.length > 100,
        ),
      )
    expect(await styled()).toBe(true)
  })

  const styled = (page: Page, name: string) =>
    page.evaluate(
      (name) =>
        [...document.styleSheets].some(({ href, ownerNode }) => {
          if (!new RegExp(`/${name}-[^/]+\\.css`).test(href ?? '')) return false
          return (ownerNode as HTMLLinkElement).sheet!.cssRules.length > 100
        }),
      name,
    )
  const opens = (page: Page) => expect(page.getByText('Arin').first()).toBeVisible()
  const startedAgain = (page: Page) =>
    page.evaluate(() => Object.keys(sessionStorage).filter((key) => /started/.test(key)))

  for (const [what, name] of [
    ['a library', 'react-[^/]+\\.js'],
    ['the script itself', 'index-[^/]+\\.js'],
  ])
    test(`RYT-289 the page starts again by itself when it loses ${what} once`, async ({ page }) => {
      await identityFixture(page)
      let lost = 0
      await page.route(new RegExp(`/assets/${name}`), (route) =>
        lost++ ? route.fallback() : route.abort(),
      )
      await page.goto(`./campaign/${campaignId}/party`)
      await opens(page)
      expect(lost).toBeGreaterThan(1)
      expect(await startedAgain(page)).toEqual([])
    })

  test('RYT-289 a style of the page lost once is put in its place', async ({ page }) => {
    await identityFixture(page)
    let lost = 0
    await page.route(/\/assets\/index-[^/]+\.css/, (route) =>
      lost++ ? route.fallback() : route.abort(),
    )
    await page.goto(`./campaign/${campaignId}/party`)
    await markPage(page)
    await opens(page)
    await expect.poll(() => styled(page, 'index')).toBe(true)
    expect(await pageKept(page)).toBe(true)
  })

  for (const [language, theme, title, hint, label, busy] of [
    [
      'es',
      'default',
      'No se ha podido abrir Rytta.',
      'Comprueba la conexión y vuelve a intentarlo.',
      'Reintentar',
      'Cargando…',
    ],
    [
      'en',
      'parchment',
      'Rytta could not be opened.',
      'Check your connection and try again.',
      'Try again',
      'Loading…',
    ],
  ] as const)
    test(`RYT-289 without any of its files the page says so and Retry opens it (${language}, ${theme})`, async ({
      page,
    }, info) => {
      limitMatrix(info, language === 'es')
      await identityFixture(page)
      await page.addInitScript(
        ([language, theme]) => {
          localStorage.setItem('rytta-language', language)
          localStorage.setItem('rytta-theme', theme)
        },
        [language, theme] as const,
      )
      let broken = true
      await page.route(/\/assets\//, (route) => (broken ? route.abort() : route.fallback()))
      await page.goto(`./campaign/${campaignId}/party`)
      // None of the application's styles is here: these are the page's own.
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title)
      await expect(page.getByRole('alert')).toContainText(hint)
      const retry = page.getByRole('button')
      await expectTouchTargets(page, 'button')
      await axeClean(page)
      await capture(page, info.outputPath('lost.png'))
      // Without connection the press is seen, and the way out stays where it was.
      await retry.focus()
      await page.keyboard.press('Enter')
      await expect(retry).toHaveText(busy)
      await expect(retry).toHaveText(label)
      await expect(retry).toBeFocused()
      broken = false
      await retry.click()
      await opens(page)
      expect(await startedAgain(page)).toEqual([])
    })

  test('RYT-289 one press opens the page though a file of the screen is still missing', async ({
    page,
  }) => {
    await identityFixture(page)
    let broken = true
    // The party's own file is asked for early, and nobody answers; the application can bring it once it
    // runs, so the press does not wait for it.
    let party = 0
    await page.route(/\/assets\//, (route) => {
      if (broken) return route.abort()
      if (/\/party-[^/]+\.js/.test(route.request().url()) && !party++) return
      return route.fallback()
    })
    await page.goto(`./campaign/${campaignId}/party`)
    const retry = page.getByRole('button', { name: 'Reintentar' })
    await expect(retry).toBeVisible()
    broken = false
    await Promise.all([page.waitForEvent('domcontentloaded', { timeout: 8_000 }), retry.click()])
    await opens(page)
    expect(party).toBeGreaterThan(1)
  })

  test('RYT-289 a press that nobody answers gives the button back', async ({ page }) => {
    await page.clock.install()
    await identityFixture(page)
    let silent = false
    await page.route(/\/assets\//, (route) => (silent ? undefined : route.abort()))
    await page.goto(`./campaign/${campaignId}/party`)
    const retry = page.getByRole('button', { name: 'Reintentar' })
    await expect(retry).toBeVisible()
    silent = true
    await retry.click()
    const busy = page.getByRole('button', { name: 'Cargando…' })
    await expect(busy).toBeVisible()
    await page.clock.fastForward(5_000)
    await expect(busy).toBeVisible()
    await page.clock.fastForward(6_000)
    await expect(retry).toBeVisible()
    await expect(retry).not.toHaveAttribute('aria-disabled')
  })

  test('RYT-289 a page that does not start with its files at hand stops trying', async ({
    page,
  }) => {
    await identityFixture(page)
    let broken = true
    // Read by itself it comes; as part of the page it never does.
    await page.route(/\/assets\/index-[^/]+\.js/, (route) =>
      broken && route.request().resourceType() === 'script' ? route.abort() : route.fallback(),
    )
    let opened = 0
    page.on('domcontentloaded', () => opened++)
    await page.goto(`./campaign/${campaignId}/party`)
    const retry = page.getByRole('button', { name: 'Reintentar' })
    await expect(retry).toBeVisible()
    const times = opened
    expect(times).toBeLessThanOrEqual(4)
    await page.waitForTimeout(600)
    expect(opened).toBe(times)
    broken = false
    await retry.click()
    await opens(page)
  })

  test('RYT-289 a file that a part brings asks for one press at most', async ({ page }) => {
    await identityFixture(page)
    let lost = 0
    await page.route(/\/assets\/storage-errors-[^/]+\.js/, (route) =>
      lost++ ? route.fallback() : route.abort(),
    )
    await page.goto(`./campaign/${campaignId}/party`)
    const here = page.getByText('Arin').first()
    const retry = page.getByRole('button', { name: 'Reintentar' })
    await expect(here.or(retry).first()).toBeVisible()
    if (await retry.isVisible()) await retry.click()
    await opens(page)
    expect(lost).toBeGreaterThan(1)
  })

  test('RYT-289 Retry of a part that nobody answers gives the button back', async ({ page }) => {
    await page.clock.install()
    await identityFixture(page)
    let silent = false
    await page.route(/\/assets\/cart-drawer-[^/]+\.js/, (route) =>
      silent ? undefined : route.abort(),
    )
    await page.goto(`./campaign/${campaignId}/party?do=give`)
    const dialog = page.getByRole('dialog', { name: 'No se ha podido abrir Repartir botín.' })
    const retry = dialog.getByRole('button', { name: 'Reintentar' })
    await expect(retry).toBeVisible()
    silent = true
    await retry.click()
    await expect(retry).toHaveAttribute('aria-disabled', 'true')
    await page.clock.fastForward(5_000)
    await expect(retry).toHaveAttribute('aria-disabled', 'true')
    await page.clock.fastForward(6_000)
    const again = dialog.getByRole('button', { name: 'Recargar' })
    await expect(again).toBeVisible()
    await expect(again).not.toHaveAttribute('aria-disabled')
  })

  test('small parts leave quietly; a window says so when it is opened', async ({ page }) => {
    await identityFixture(page, { modules: ['party'] })
    const mend = await breakPart(page, 'invite-screen')
    await page.goto(`./campaign/${campaignId}/members`)
    const list = page.locator('.member-list')
    await expect(list).toBeVisible()
    await expect(failure(page)).toHaveCount(0)
    await page.getByRole('button', { name: 'Invitar jugador', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'No se ha podido abrir Invitar a la mesa.' })
    await expect(dialog).toBeVisible()
    await expect(list).toBeAttached()
    mend()
    await dialog.getByRole('button', { name: 'Reintentar' }).click()
    await expect(page.getByRole('dialog', { name: 'Invitar a la mesa' })).toBeVisible()
    await expect(dialog).toHaveCount(0)
  })
})

test.describe('RYT-264 notices on the phone', () => {
  const cachedUrls = (page: Page) =>
    page.evaluate(async () => {
      const urls: string[] = []
      for (const name of await caches.keys())
        for (const request of await (await caches.open(name)).keys()) urls.push(request.url)
      // The app's own files may still be arriving; anything else would be of the notice.
      return urls.filter((url) => !/\/assets\/[^?]+\.(?:js|css|woff2)$/.test(url)).sort()
    })
  /** What the worker says to the page of a touched notice; answers what the page replies. */
  const touch = (page: Page, path: string, stay: string[] = []) =>
    page.evaluate(
      ({ path, stay }) =>
        new Promise<unknown>((resolve) => {
          const { port1, port2 } = new MessageChannel()
          port1.onmessage = (event) => resolve(event.data)
          setTimeout(() => resolve('silence'), 2000)
          const data = { type: 'rytta-open', path, stay }
          navigator.serviceWorker.dispatchEvent(
            new MessageEvent('message', { data, ports: [port2] }),
          )
        }),
      { path, stay },
    )
  const campaign = `/campaign/${campaignId}`
  const asking = (page: Page) => page.getByRole('dialog', { name: '¿Descartar lo escrito?' })

  test('a push reaches the worker and leaves nothing in the caches', async ({ page, context }) => {
    await context.grantPermissions(['notifications'])
    await identityFixture(page)
    await page.goto('./')
    await expect(page.getByRole('heading', { name: 'Mis campañas', exact: true })).toBeVisible()
    await shellReady(page)
    expect(
      await page.evaluate(
        () =>
          new Promise((resolve) => {
            const { port1, port2 } = new MessageChannel()
            port1.onmessage = (event) => resolve(event.data)
            navigator.serviceWorker.controller!.postMessage('rytta-push?', [port2])
          }),
      ),
    ).toBe(true)
    const before = await cachedUrls(page)
    const cdp = await context.newCDPSession(page)
    const registered = new Promise<string>((resolve) =>
      cdp.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
        if (registrations[0]) resolve(registrations[0].registrationId)
      }),
    )
    await cdp.send('ServiceWorker.enable')
    const registrationId = await registered
    // `always`: shown and closed, whether or not this browser says that the page is visible.
    const message = {
      v: 1,
      title: 'Te toca, Bruna',
      body: 'La Puerta de Sal',
      lang: 'es',
      tag: `turn:${campaignId}`,
      path: `${campaign}/combat`,
      stay: [],
      renotify: true,
      always: true,
    }
    for (const data of [JSON.stringify(message), '{unreadable'])
      await cdp.send('ServiceWorker.deliverPushMessage', {
        origin: new URL(page.url()).origin,
        registrationId,
        data,
      })
    await page.waitForTimeout(500)
    expect(await cachedUrls(page)).toEqual(before)
  })

  test('a touched notice goes to its screen, and nowhere that is not ours', async ({ page }) => {
    await identityFixture(page)
    await page.goto(`.${campaign}/party`)
    await expect(page.getByText('Arin').first()).toBeVisible()
    await page.evaluate(() => Object.assign(window, { samePage: true }))
    for (const foreign of [
      'https://evil.test/',
      '//evil.test/x',
      '/admin',
      `${campaign}/members`,
    ]) {
      expect(await touch(page, foreign)).toBe(true)
      await expect(page).toHaveURL(new RegExp(`${campaign}/party$`))
    }
    expect(await touch(page, `${campaign}/inventory?character=${characterId}`)).toBe(true)
    await expect(page).toHaveURL(new RegExp(`${campaign}/inventory\\?character=${characterId}$`))
    // Already where it leads.
    expect(await touch(page, campaign, [`${campaign}/inventory`])).toBe(true)
    await expect(page).toHaveURL(/\/inventory/)
    expect(await page.evaluate(() => 'samePage' in window)).toBe(true)
  })

  test('what is half written in a sheet is asked for before a notice leaves it', async ({
    page,
  }) => {
    await identityFixture(page)
    await page.goto(`.${campaign}/party`)
    await page.getByRole('button', { name: 'Nuevo personaje', exact: true }).click()
    const field = page.getByLabel('Nombre del personaje')
    await field.fill('Tomás')
    expect(await touch(page, `${campaign}/inventory`)).toBe(true)
    await expect(asking(page)).toBeVisible()
    await axeClean(page)
    await page.getByRole('button', { name: 'Seguir escribiendo' }).click()
    await expect(asking(page)).toHaveCount(0)
    await expect(field).toHaveValue('Tomás')
    await expect(field).toBeFocused()
    await expect(page).toHaveURL(/\/party/)
    await touch(page, `${campaign}/inventory`)
    await asking(page).getByRole('button', { name: 'Descartar' }).click()
    await expect(page).toHaveURL(/\/inventory$/)
  })

  test('Ajustes closes for the page a notice opens, and asks about what was typed in it', async ({
    page,
  }) => {
    await identityFixture(page)
    await page.goto(`.${campaign}`)
    const drawer = page.getByRole('dialog', { name: 'Ajustes', exact: true })
    const openSettings = async () => {
      await page.getByRole('button', { name: /^Perfil/ }).click()
      await page.getByRole('menuitem', { name: 'Ajustes', exact: true }).click()
      await expect(drawer).toBeVisible()
    }
    await openSettings()
    await touch(page, `${campaign}/party`)
    await expect(page).toHaveURL(new RegExp(`${campaign}/party$`))
    await expect(drawer).toHaveCount(0)
    // Its history entry went first: one Back is the page before.
    await page.goBack()
    await expect(page).toHaveURL(new RegExp(`${campaign}$`))
    await expect(drawer).toHaveCount(0)

    await openSettings()
    const name = drawer.getByRole('textbox').first()
    await name.fill('Bruna')
    await touch(page, `${campaign}/party`)
    await asking(page).getByRole('button', { name: 'Seguir escribiendo' }).click()
    await expect(asking(page)).toHaveCount(0)
    await expect(drawer).toBeVisible()
    await expect(name).toHaveValue('Bruna')
    await touch(page, `${campaign}/party`)
    await asking(page).getByRole('button', { name: 'Descartar' }).click()
    await expect(page).toHaveURL(new RegExp(`${campaign}/party$`))
    await expect(drawer).toHaveCount(0)
    await page.goBack()
    await expect(page).toHaveURL(new RegExp(`${campaign}$`))
  })

  test('a page that guards its changes asks by itself, once', async ({ page }) => {
    await identityFixture(page, { modules: ['party', 'quests'] })
    await questServer({ dm: true }).install(page)
    await page.goto(`.${campaign}/quests`)
    await page.getByRole('button', { name: 'Nueva misión' }).click()
    await page.locator('form.quest-editor').getByLabel('Título').fill('La Puerta de Sal')
    expect(await touch(page, `${campaign}/party`)).toBe(true)
    await expect(
      page.getByRole('dialog', { name: '¿Descartar los cambios sin guardar?' }),
    ).toBeVisible()
    await expect(asking(page)).toHaveCount(0)
    await expect(page).toHaveURL(/\/quests/)
  })
})
