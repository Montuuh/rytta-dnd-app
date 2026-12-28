import { expect, test, type Locator, type Page } from '@playwright/test'
import { capture } from './fixtures/audit.ts'
import { bookServer } from './fixtures/chronicles-book.ts'
import { chronicleServer } from './fixtures/chronicles.ts'
import { combatServer } from './fixtures/combat.ts'
import { campaignId, dmId, identityFixture } from './fixtures/identity.ts'
import { enterPlayerView } from './fixtures/player-view.ts'
import { questServer } from './fixtures/quests.ts'
import { realtimeFixture } from './fixtures/realtime.ts'
import { shopsFixture } from './fixtures/shops.ts'
import { showingFixture } from './fixtures/showing.ts'
import { tabletopServer } from './fixtures/tabletop.ts'

// RYT-266: what stays at the top of every page (what the DM is showing, the Player view, no connection)
// and what sticks under it. A bar never goes behind it, and a map never moves because of it.
const home = `./campaign/${campaignId}`
const notices = (page: Page) => page.locator('.top-notices')
const strip = (page: Page) => page.getByRole('region', { name: 'Mostrando' })
const wide = 'identity-desktop'
const tablet = 'identity-tablet'
const phone = 'identity-mobile'

async function dm(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const world = await identityFixture(page, {
    party: true,
    linkedPlayer: true,
    inventory: true,
    sheet: 'complete',
    modules: [
      'party',
      'inventory',
      'chronicles',
      'combat',
      'tabletop',
      'quests',
      'glossary',
      'shops',
    ],
  })
  await chronicleServer({ album: true, dm: true }).install(page)
  await bookServer().install(page)
  const table = tabletopServer()
  await table.install(page)
  await combatServer().install(page)
  await questServer().install(page)
  await shopsFixture(page, world)
  const realtime = await realtimeFixture(page)
  const shows = await showingFixture(page)
  return {
    shows,
    table,
    signal: () =>
      expect
        .poll(() => realtime.push('show_signals', shows.signal(dmId, campaignId)))
        .toBeGreaterThan(0),
  }
}

/**
 * Scrolls the page until `bar` holds at the top. However little the fixture gives a page, there is
 * something to scroll: what holds the bar is made long. It must be whole, and under the notices.
 */
async function holds(bar: Locator) {
  await expect(bar).toBeVisible()
  await bar.evaluate((node) => {
    for (let at = node.parentElement; at && at.id !== 'main-content'; at = at.parentElement)
      at.style.minHeight = '3600px'
    window.scrollTo(0, node.getBoundingClientRect().top + window.scrollY + 900)
  })
  const at = await bar.evaluate((node) => {
    const { top, left, width } = node.getBoundingClientRect()
    const edge = document.querySelector('.top-notices')!.getBoundingClientRect().bottom
    const hit = document.elementFromPoint(left + width / 2, top + 4)
    return { top, edge, seen: node.contains(hit), position: getComputedStyle(node).position }
  })
  expect(at.position).toBe('sticky')
  expect(at.edge).toBeGreaterThan(40)
  expect(at.top).toBeGreaterThanOrEqual(at.edge - 0.5)
  expect(at.top).toBeLessThan(at.edge + 100)
  expect(at.seen).toBe(true)
}

const bars: { name: string; url: string; bar: string; on: string[] }[] = [
  {
    name: 'the search of the storeroom',
    url: `${home}/members?panel=items`,
    bar: '.store-sticky',
    on: [phone, tablet, wide],
  },
  {
    name: 'the search of the bestiary',
    url: `${home}/members?panel=bestiary`,
    bar: '.bst-toolbar-search',
    on: [phone],
  },
  {
    name: 'the index of the bestiary',
    url: `${home}/members?panel=bestiary`,
    bar: '.bst-index-row',
    on: [phone],
  },
  {
    name: 'the side list of the DM',
    url: `${home}/members?panel=items`,
    bar: '.dm-side-nav',
    on: [wide],
  },
  {
    name: 'the letters of the glossary',
    url: `${home}/glossary?cat=all`,
    bar: '.gl-thumbs',
    on: [phone, tablet],
  },
  {
    name: 'the index of the glossary',
    url: `${home}/glossary?cat=all`,
    bar: '.gl-index-col',
    on: [wide],
  },
  {
    name: 'the page of the book',
    url: `${home}/chronicles/book`,
    bar: '.chr-book-pagebar',
    on: [phone, tablet, wide],
  },
]
for (const { name, url, bar, on } of bars)
  test(`RYT-266 with something shown, nothing covers ${name}`, async ({ page }, info) => {
    test.skip(!on.includes(info.project.name), 'It does not hold at the top at this width')
    const { shows } = await dm(page)
    shows.put({ kind: 'letter' })
    await page.goto(url)
    await expect(strip(page)).toBeVisible()
    await holds(page.locator(bar).first())
    await capture(page, info.outputPath('holds.png'), { fullPage: false })
  })

test('RYT-266 a card of the cast stops under it, and its end can be read', async ({
  page,
}, info) => {
  test.skip(info.project.name === phone, 'One column on a phone')
  const { shows } = await dm(page)
  shows.put({ kind: 'letter' })
  await page.goto(`${home}/chronicles/cast`)
  await page
    .getByRole('navigation', { name: 'Reparto' })
    .getByRole('button', { name: /^Andy/ })
    .click()
  const card = page.locator('.chr-layout > .chr-card')
  await holds(card)
  const box = (await card.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height)
})

test('RYT-266 the purse stops under the line of the Player view, and at the top without it', async ({
  page,
}) => {
  await dm(page)
  await page.goto(`${home}/shops`)
  await enterPlayerView(page)
  await page.getByRole('link', { name: 'Tiendas' }).first().click()
  await holds(page.locator('.purse-bar').first())
  await page.locator('.preview-line-back').click()
  await expect(notices(page)).toHaveCSS('height', '0px')
  expect(
    await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--notices-h').trim(),
    ),
  ).toBe('0px')
})

test('RYT-266 and under the line that says there is no connection', async ({ page, context }) => {
  await dm(page)
  await page.goto(`${home}/members?panel=items`)
  await expect(page.locator('.store-sticky')).toBeVisible()
  await context.setOffline(true)
  await expect(page.locator('.connection-strip')).toBeVisible({ timeout: 20_000 })
  await holds(page.locator('.store-sticky'))
})

/** Where the board and what is drawn on it are, and how long the page is. */
const places = (page: Page) =>
  page.evaluate(() => {
    const box = (selector: string) => {
      const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect()
      return [x, y, width, height].map(Math.round)
    }
    const root = document.documentElement
    return {
      board: box('.tt-viewport'),
      world: box('.tt-world-wrap'),
      scroll: Math.round(window.scrollY),
      page: root.scrollHeight,
      sideways: root.scrollWidth > window.innerWidth,
    }
  })
function scene(server: ReturnType<typeof tabletopServer>) {
  const { id } = server.act('save_tabletop_scene', {
    target_campaign: campaignId,
    target_scene: null,
    request_id: 'scene',
    fields: {
      name: 'La cala del faro',
      cols: 20,
      rows: 12,
      ground: 'grass',
      rooms: [],
      fog: { on: false, ops: [] },
      items: [
        { kind: 'token', x: 4, y: 4, w: 1, h: 1, label: 'Centinela', data: { color: 'red' } },
      ],
    },
  }) as { id: string }
  server.act('set_tabletop_live', {
    target_campaign: campaignId,
    request_id: 'live',
    patch: { scene_id: id },
  })
  return id
}
const lying = { width: 844, height: 390 }

for (const turned of [false, true])
  test(`RYT-266 the board stays where it is when the strip comes and goes${turned ? ', lying down' : ''}`, async ({
    page,
  }, info) => {
    test.skip(turned && info.project.name !== phone, 'A phone on its side')
    if (turned) await page.setViewportSize(lying)
    const { shows, table, signal } = await dm(page)
    await page.goto(`${home}/tabletop/${scene(table)}`)
    await expect(page.locator('.tt-viewport')).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(500)
    const before = await places(page)
    expect(before.sideways).toBe(false)
    const id = shows.put({ kind: 'letter' })
    await signal()
    await expect(strip(page)).toBeVisible()
    await page.waitForTimeout(300)
    await capture(page, info.outputPath('board.png'), { fullPage: false })
    expect(await places(page)).toEqual(before)
    // Over the top of the board, and over nothing else.
    const over = (await strip(page).boundingBox())!
    const [x, y, width, height] = before.board as [number, number, number, number]
    expect(over.y).toBeGreaterThanOrEqual(y - 1)
    expect(over.y + over.height).toBeLessThanOrEqual(y + height)
    if (turned || info.project.name !== phone) {
      expect(over.x).toBeGreaterThanOrEqual(x - 1)
      expect(over.x + over.width).toBeLessThanOrEqual(x + width + 1)
    }
    // RYT-281: on a phone the map zooms with two fingers and keeps one key, the one that fits it.
    for (const name of info.project.name === phone ? ['Encajar el mapa'] : ['Acercar', 'Alejar'])
      expect((await page.getByRole('button', { name }).boundingBox())!.y).toBeGreaterThanOrEqual(
        over.y + over.height,
      )
    shows.stop(id)
    await signal()
    await expect(strip(page)).toHaveCount(0)
    expect(await places(page)).toEqual(before)
  })

test('RYT-266 the map of a Player does not move when the connection goes', async ({
  page,
  context,
}, info) => {
  test.skip(info.project.name === phone, 'There the turn strip has a line of its own for it')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, {
    player: true,
    party: true,
    modules: ['party', 'combat', 'tabletop'],
  })
  await combatServer().install(page)
  const server = tabletopServer()
  await server.install(page)
  scene(server)
  await page.goto(`${home}/tabletop`)
  await expect(page.locator('.tt-viewport')).toBeVisible({ timeout: 15_000 })
  await page.waitForTimeout(500)
  const before = await places(page)
  await context.setOffline(true)
  await expect(page.locator('.connection-strip')).toBeVisible({ timeout: 20_000 })
  await capture(page, info.outputPath('player-board.png'), { fullPage: false })
  expect(await places(page)).toEqual(before)
})
