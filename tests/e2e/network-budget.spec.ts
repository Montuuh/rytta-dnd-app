import { randomUUID } from 'node:crypto'
import { test, expect, type Page } from '@playwright/test'
import { campaignId, characterId, identityFixture } from './fixtures/identity.ts'
import { realtimeFixture } from './fixtures/realtime.ts'
import { searchTable } from './fixtures/table-search.ts'

/**
 * RYT-114: request volume of an idle tab. The Supabase contract fixture answers every call, the
 * page clock is faked, and each request to the project is counted per endpoint family.
 */
const origin = 'https://rytta-test.supabase.co'
const inventoryUrl = `./campaign/${campaignId}/inventory`
const membersUrl = `./campaign/${campaignId}/members`

const families: Record<string, RegExp> = {
  campaigns: /^rpc\/list_my_campaigns/,
  invitations: /^rpc\/list_my_invitations$/,
  members: /^rpc\/list_campaign_members$/,
  trades: /^rpc\/get_trade_state$/,
  rest: /^rpc\/get_rest_state$/,
  combat: /^rpc\/get_combat_state$|^encounters/,
  glossary: /glossary/,
  // RYT-254: a Player's news counts (the tray reads only when opened or when something arrives).
  news: /^rpc\/news_summary$/,
  newsList: /^rpc\/(list_my_news|mark_news)/,
  // RYT-266: what is being shown to a Player, and for a DM what they are showing.
  shows: /^rpc\/get_my_shows$/,
  dmShows: /^rpc\/get_dm_shows$/,
}

function counter(page: Page) {
  const counts: Record<string, number> = {}
  const raw: Record<string, number> = {}
  page.on('request', (request) => {
    if (!request.url().startsWith(origin)) return
    const { pathname } = new URL(request.url())
    if (pathname.startsWith('/storage/v1/object/sign/')) {
      const key = `sign:${pathname.split('/')[5]}`
      counts[key] = (counts[key] ?? 0) + 1
      return
    }
    const rest = pathname.replace('/rest/v1/', '')
    if (rest === pathname) return
    raw[rest] = (raw[rest] ?? 0) + 1
    for (const [family, pattern] of Object.entries(families))
      if (pattern.test(rest)) counts[family] = (counts[family] ?? 0) + 1
  })
  return {
    snapshot: () => ({ ...counts }),
    raw: () => ({ ...raw }),
    since(before: Record<string, number>) {
      const out: Record<string, number> = {}
      for (const key of new Set([...Object.keys(counts), ...Object.keys(before)]))
        out[key] = (counts[key] ?? 0) - (before[key] ?? 0)
      return out
    },
  }
}

/** Advance the page clock in steps so every interval fires and its request can settle. */
async function idle(page: Page, ms: number) {
  for (let spent = 0; spent < ms; spent += 5_000) {
    await page.clock.runFor(5_000)
    await page.waitForTimeout(15)
  }
}

async function prepare(page: Page, dm = false) {
  const fixture = await identityFixture(page, { player: !dm, sheet: 'complete', inventory: true })
  // Every item carries a picture: the satchel signs them together, not one request each.
  fixture.inventory.definitions.forEach((definition, i) => {
    definition.image_path = `pre/${campaignId}/items/${i}.webp`
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.install()
}

const joined = (joins: string[], table: string) =>
  joins.some((t) => t.startsWith(`realtime:${table}:`))
const minutes = 5

test('RYT-114 a Player tab idle for five minutes with realtime up stays inside the request budget', async ({
  page,
}, info) => {
  test.setTimeout(120_000)
  const realtime = await realtimeFixture(page)
  await prepare(page)
  const requests = counter(page)
  await page.goto(inventoryUrl)
  await expect(page.getByRole('button', { name: /Poción de curación, cantidad 3/ })).toBeVisible()
  await expect.poll(() => joined(realtime.joins, 'trades')).toBe(true)
  await expect.poll(() => joined(realtime.joins, 'rest')).toBe(true)
  await page.waitForTimeout(500)
  const loaded = requests.snapshot()
  await idle(page, minutes * 60_000)
  const counts = requests.since(loaded)
  await info.attach('idle-player-realtime-up', {
    body: JSON.stringify({ loaded, idle: counts, raw: requests.raw() }, null, 2),
    contentType: 'application/json',
  })
  console.log('player idle 5 min, realtime up', JSON.stringify(counts))
  // Minute cadence: five reads in five minutes, one more of slack for the boundary.
  expect(counts.campaigns ?? 0).toBeLessThanOrEqual(6)
  expect(counts.invitations ?? 0).toBeLessThanOrEqual(6)
  expect(counts.members ?? 0).toBe(0)
  expect(counts.trades ?? 0).toBeLessThanOrEqual(6)
  expect(counts.rest ?? 0).toBeLessThanOrEqual(6)
  expect(counts.combat ?? 0).toBe(0)
  expect(counts.glossary ?? 0).toBe(0)
  expect(requests.snapshot().glossary ?? 0).toBe(0)
  // News: the count read on entry, and again when its channel subscribes (anything sent before
  // it was up), then the minute safety poll.
  expect(loaded.news ?? 0).toBeLessThanOrEqual(2)
  expect(counts.news ?? 0).toBeLessThanOrEqual(6)
  expect(requests.snapshot().newsList ?? 0).toBe(0)
  // What is shown to them: on entry and when its channel subscribes, then the minute safety poll.
  expect(loaded.shows ?? 0).toBeGreaterThanOrEqual(1)
  expect(loaded.shows ?? 0).toBeLessThanOrEqual(2)
  expect(counts.shows ?? 0).toBeLessThanOrEqual(6)
  expect(requests.snapshot().dmShows ?? 0).toBe(0)
  // Pictures are signed in one batch for the whole satchel and not again within the hour.
  expect(requests.snapshot()['sign:item-images'] ?? 0).toBe(1)
  expect(counts['sign:item-images'] ?? 0).toBe(0)
})

test('RYT-114 trades and rest return to the fast poll as soon as realtime goes down', async ({
  page,
}, info) => {
  test.setTimeout(120_000)
  const realtime = await realtimeFixture(page)
  await prepare(page)
  const requests = counter(page)
  await page.goto(inventoryUrl)
  await expect(page.getByRole('button', { name: /Poción de curación, cantidad 3/ })).toBeVisible()
  await expect.poll(() => joined(realtime.joins, 'trades')).toBe(true)
  await expect.poll(() => joined(realtime.joins, 'rest')).toBe(true)
  await page.waitForTimeout(500)
  const loaded = requests.snapshot()
  await idle(page, 2 * 60_000)
  const connected = requests.since(loaded)
  expect(connected.trades ?? 0).toBeLessThanOrEqual(3)

  await realtime.drop()
  const dropped = requests.snapshot()
  await idle(page, 2 * 60_000)
  const down = requests.since(dropped)
  await info.attach('idle-player-realtime-down', {
    body: JSON.stringify({ connected, down }, null, 2),
    contentType: 'application/json',
  })
  console.log('player idle 2 min, realtime up', JSON.stringify(connected))
  console.log('player idle 2 min, realtime down', JSON.stringify(down))
  // The channel error refetches at once and the 10 s trade and 30 s rest cadence resumes.
  expect(down.trades ?? 0).toBeGreaterThanOrEqual(10)
  expect(down.rest ?? 0).toBeGreaterThanOrEqual(3)
  // Campaigns have no realtime channel: the minute cadence does not depend on it.
  expect(down.campaigns ?? 0).toBeLessThanOrEqual(3)
  expect(down.glossary ?? 0).toBe(0)
  // RYT-254 (Q8): the news counts fall back to a 20 s check while the channel is down.
  expect(connected.news ?? 0).toBeLessThanOrEqual(3)
  expect(down.news ?? 0).toBeGreaterThanOrEqual(5)
  // RYT-266: something shown is awaited at the table, so without the channel it is asked every 10 s.
  expect(connected.shows ?? 0).toBeLessThanOrEqual(3)
  expect(down.shows ?? 0).toBeGreaterThanOrEqual(10)
})

test('RYT-114 a DM tab idle for five minutes reads members once a minute', async ({
  page,
}, info) => {
  test.setTimeout(120_000)
  const realtime = await realtimeFixture(page)
  await prepare(page, true)
  const requests = counter(page)
  await page.goto(membersUrl)
  await expect.poll(() => realtime.joins.length).toBeGreaterThan(0)
  await page.waitForTimeout(500)
  const loaded = requests.snapshot()
  await idle(page, minutes * 60_000)
  const counts = requests.since(loaded)
  await info.attach('idle-dm-realtime-up', {
    body: JSON.stringify({ loaded, idle: counts, raw: requests.raw() }, null, 2),
    contentType: 'application/json',
  })
  console.log('dm idle 5 min, realtime up', JSON.stringify(counts))
  expect(counts.members ?? 0).toBeLessThanOrEqual(6)
  expect(counts.campaigns ?? 0).toBeLessThanOrEqual(6)
  expect(counts.glossary ?? 0).toBe(0)
  // The DM has no tray: nothing of the news is read.
  expect((requests.snapshot().news ?? 0) + (requests.snapshot().newsList ?? 0)).toBe(0)
  // RYT-266: with nothing being shown, the strip looks once a minute.
  expect(counts.dmShows ?? 0).toBeGreaterThanOrEqual(1)
  expect(counts.dmShows ?? 0).toBeLessThanOrEqual(6)
  expect(counts.shows ?? 0).toBeLessThanOrEqual(6)
})

/** RYT-300: what the screens that stay open show, and who tells them that it changed. */
const shown =
  /^(characters|character_sheets|character_vitals|character_resources|inventory_items|inventory_events|item_definitions|rpc\/(get_storeroom_notes|get_item_reveals|list_item_proposals|get_party_overview|get_character_play_lock))$/
const sum = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0)
const openScreens = {
  'the satchel': { url: inventoryUrl, here: /Poción de curación, cantidad 3/ },
  'the party': { url: `./campaign/${campaignId}/party`, here: null },
  'the sheet': { url: `./campaign/${campaignId}/party/${characterId}`, here: null },
}
for (const [name, { url, here }] of Object.entries(openScreens))
  test(`RYT-300 ${name}, open and untouched for five minutes, hardly asks`, async ({
    page,
  }, info) => {
    test.setTimeout(120_000)
    const realtime = await realtimeFixture(page)
    await prepare(page)
    const requests = counter(page)
    let bytes = 0
    page.on('response', async (response) => {
      if (response.url().startsWith(origin))
        bytes += (await response.body().catch(() => Buffer.alloc(0))).length
    })
    await page.goto(url)
    await expect(
      here ? page.getByRole('button', { name: here }) : page.getByText('Arin').first(),
    ).toBeVisible()
    await page.waitForTimeout(800)
    const loaded = requests.raw()
    bytes = 0
    await idle(page, minutes * 60_000)
    const asked = Object.fromEntries(
      Object.entries(requests.raw())
        .map(([call, count]) => [call, count - (loaded[call] ?? 0)] as const)
        .filter(([, count]) => count > 0),
    )
    const readings = Object.fromEntries(Object.entries(asked).filter(([call]) => shown.test(call)))
    await info.attach('idle', { body: JSON.stringify({ asked, bytes }, null, 2) })
    console.log(
      `${name}, idle 5 min: ${sum(asked)} requests, ${bytes} bytes`,
      JSON.stringify(asked),
    )
    expect(joined(realtime.joins, 'changes')).toBe(true)
    expect(asked['rpc/get_campaign_stamps'] ?? 0).toBeLessThanOrEqual(6)
    // What it shows is known to be right since the last question, not since the last reading.
    const stamp = page.locator('.refresh-stamp')
    if ((await stamp.count()) > 0) await expect(stamp.first()).not.toContainText(/hace [2-9]/)
    // Once more in all that time, in case a change was never told: three readings ask for the characters.
    for (const [call, count] of Object.entries(readings))
      expect(count, call).toBeLessThanOrEqual(call === 'characters' ? 3 : 2)
  })

const reads = (requests: ReturnType<typeof counter>, call: string) => requests.raw()[call] ?? 0
/** The satchel of a Player, open, with what its server keeps and every request it gets. */
async function openSatchel(page: Page) {
  const fixture = await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  const requests = counter(page)
  await page.goto(inventoryUrl)
  await expect(page.getByRole('button', { name: /Poción de curación, cantidad 3/ })).toBeVisible()
  const potion = fixture.inventory.stacks.find((stack) => stack.quantity === 3)!
  return { inventory: fixture.inventory, requests, potion }
}
const change = { campaign_id: campaignId, part: 'things' }

test('RYT-300 what the DM gives is at once in the open satchel, without the rest of the campaign', async ({
  page,
}) => {
  const realtime = await realtimeFixture(page)
  const { inventory, requests, potion } = await openSatchel(page)
  await expect.poll(() => joined(realtime.joins, 'changes')).toBe(true)
  await expect.poll(() => reads(requests, 'rpc/get_campaign_stamps')).toBeGreaterThanOrEqual(2)
  await page.waitForTimeout(400)
  const before = requests.raw()
  potion.quantity = 5
  // One operation says each part it touched: they are gathered.
  for (let said = 0; said < 3; said++) realtime.push('campaign_changes', change, 'INSERT')
  await expect(page.getByRole('button', { name: /Poción de curación, cantidad 5/ })).toBeVisible({
    timeout: 3_000,
  })
  await page.waitForTimeout(400)
  const asked = (call: string) => reads(requests, call) - (before[call] ?? 0)
  expect(asked('rpc/get_campaign_stamps')).toBe(1)
  expect(asked('inventory_items')).toBe(1)
  expect(asked('item_definitions')).toBe(0)
  expect(asked('character_vitals')).toBe(0)

  // Made and given in one go: this one is not among the things at hand.
  const lamp = { ...inventory.definitions[0]!, id: randomUUID(), name: 'Farol de la sal' }
  inventory.definitions.push(lamp)
  inventory.stacks.push({ ...potion, id: randomUUID(), definition_id: lamp.id, quantity: 1 })
  realtime.push('campaign_changes', change, 'INSERT')
  await expect(page.getByRole('button', { name: /Farol de la sal/ }).first()).toBeVisible({
    timeout: 3_000,
  })
  expect(asked('item_definitions')).toBe(1)
})

test('RYT-300 without the live channel a change is there in ten seconds', async ({ page }) => {
  await realtimeFixture(page, { up: false })
  await page.clock.install()
  const { requests, potion } = await openSatchel(page)
  await idle(page, 30_000)
  const quiet = requests.raw()
  potion.quantity = 2
  await idle(page, 15_000)
  await expect(page.getByRole('button', { name: /Poción de curación, cantidad 2/ })).toBeVisible()
  expect(reads(requests, 'inventory_items') - (quiet['inventory_items'] ?? 0)).toBe(1)
  expect(quiet['inventory_items'] ?? 0).toBeLessThanOrEqual(1)
})

test('RYT-300 when nobody can say what changed, the screens ask as often as before', async ({
  page,
}) => {
  await realtimeFixture(page)
  await page.clock.install()
  let down = true
  const { requests, potion } = await openSatchel(page)
  await page.route(/\/rpc\/get_campaign_stamps$/, (route) =>
    down ? route.fulfill({ status: 404, json: { message: 'not found' } }) : route.fallback(),
  )
  await idle(page, 70_000)
  const before = requests.raw()
  potion.quantity = 2
  await idle(page, 90_000)
  await expect(page.getByRole('button', { name: /Poción de curación, cantidad 2/ })).toBeVisible()
  // Every 20 seconds; each answer starts the wait again, so a slow one may leave out a turn.
  expect(
    reads(requests, 'inventory_items') - (before['inventory_items'] ?? 0),
  ).toBeGreaterThanOrEqual(3)

  // Back again: after its next answer they are quiet.
  down = false
  await idle(page, 90_000)
  const back = requests.raw()
  await idle(page, 120_000)
  expect(reads(requests, 'inventory_items') - (back['inventory_items'] ?? 0)).toBeLessThanOrEqual(1)
})

test('RYT-300 what changed while the screen was opening is read once more', async ({ page }) => {
  await realtimeFixture(page)
  await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  const potion = page.getByRole('button', { name: /Poción de curación, cantidad 3/ })
  let age = 0
  await page.route(/\/rpc\/get_campaign_stamps$/, async (route) => {
    // The satchel is on screen before anybody says what changed.
    await expect(potion).toBeVisible()
    await route.fulfill({ json: { things: { stamp: '4@1', age } } })
  })
  const requests = counter(page)
  for (const [changed, readings] of [
    [2, 2],
    [900, 1],
  ] as const) {
    age = changed
    const before = reads(requests, 'inventory_items')
    await page.goto('about:blank')
    await page.goto(inventoryUrl)
    await expect(potion).toBeVisible()
    await page.waitForTimeout(1_200)
    expect(reads(requests, 'inventory_items') - before, `${changed} s ago`).toBe(readings)
  }
})

test('RYT-300 who is no longer the DM does not keep what they read as one', async ({ page }) => {
  await realtimeFixture(page)
  await prepare(page, true)
  const list = /\/rpc\/list_my_campaigns_with_modules$/
  const first = page.waitForResponse(list)
  const requests = counter(page)
  await page.goto(`./campaign/${campaignId}/party`)
  const campaigns = (await (await first).json()) as { id: string; role: string }[]
  await expect(page.getByText('Arin').first()).toBeVisible()
  await idle(page, 30_000)
  const before = requests.raw()
  await page.route(list, (route) =>
    route.fulfill({
      json: campaigns.map((c) => (c.id === campaignId ? { ...c, role: 'player' } : c)),
    }),
  )
  await idle(page, 45_000)
  for (const call of ['characters', 'rpc/get_party_overview'])
    expect(reads(requests, call) - (before[call] ?? 0), call).toBeGreaterThanOrEqual(1)
})

test('RYT-301 the connections are asked for before the app runs, and only with a session', async ({
  page,
  baseURL,
}) => {
  const asked: string[] = []
  page.on('request', (request) => {
    const { pathname } = new URL(request.url())
    if (pathname.endsWith('/rpc/awake')) asked.push(request.method())
    else if (request.url().startsWith(origin) || /\/assets\/index-/.test(pathname))
      asked.push(pathname.split('/').at(-1)!)
  })
  await identityFixture(page, { player: true })
  // The same build at an address of its own: on this computer nothing but PRE is called.
  const { origin: here, pathname: base } = new URL(baseURL!)
  const site = 'https://rytta.example'
  await page.route(`${site}/**`, async (route) =>
    route.fulfill({
      response: await route.fetch({ url: route.request().url().replace(site, here) }),
    }),
  )
  await page.goto(site + base)
  await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
  // Plain requests: a GET with nothing that the server has to allow first.
  expect(asked.filter((name) => name === 'GET')).toHaveLength(6)
  const first = asked.findIndex((name) => /^(?!GET)(?!index-)/.test(name))
  expect(asked.lastIndexOf('GET')).toBeLessThan(first)

  await page.evaluate(() => localStorage.clear())
  asked.length = 0
  await page.goto('about:blank')
  await page.addInitScript(() => localStorage.clear())
  await page.goto(site + base)
  await page.waitForLoadState('networkidle')
  expect(asked.filter((name) => name === 'GET')).toEqual([])
})

test('RYT-254 the hub reads the news counts of every campaign once', async ({ page }) => {
  await identityFixture(page, { player: true })
  const requests = counter(page)
  const bodies: unknown[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/rpc/news_summary')) bodies.push(request.postDataJSON())
  })
  await page.goto('./')
  await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible()
  await page.waitForTimeout(500)
  expect(requests.snapshot().news ?? 0).toBe(1)
  expect(bodies).toEqual([{ target_campaign: null }])
})

/** RYT-257: what the search reads and the inventory screen does not. */
const searchReads = [
  'rpc/get_party_overview',
  'rpc/list_quests',
  'rpc/get_chronicles',
  'rpc/get_storefront',
  'rpc/get_combat_state',
]
test('RYT-257 the closed search asks for nothing, and open it reads once and never polls', async ({
  page,
}, info) => {
  test.setTimeout(120_000)
  await realtimeFixture(page)
  await searchTable(page)
  await page.clock.install()
  const requests = counter(page)
  const parts: string[] = []
  page.on('request', (request) => {
    if (/assets\/search-results-/.test(request.url())) parts.push(request.url())
  })
  await page.goto(inventoryUrl)
  await expect(page.getByRole('button', { name: /Poción de curación/ }).first()).toBeVisible()
  // Neither its data nor its own code: both wait for a hand on the magnifier.
  await idle(page, 60_000)
  const closed = requests.raw()
  expect(parts).toEqual([])
  for (const call of searchReads) expect(closed[call] ?? 0, `${call}, closed`).toBe(0)

  await page.getByRole('button', { name: 'Buscar en la campaña' }).click()
  await expect(page.getByRole('combobox', { name: 'Buscar en la campaña' })).toBeFocused()
  await page.keyboard.type('faro')
  await expect(page.getByRole('option').first()).toBeVisible()
  await idle(page, 5_000)
  const opened = requests.raw()
  for (const call of searchReads) expect(opened[call] ?? 0, `${call}, opened`).toBe(1)
  const cost = Object.fromEntries(
    Object.entries(opened)
      .map(([call, count]) => [call, count - (closed[call] ?? 0)] as const)
      .filter(([, count]) => count > 0),
  )
  await info.attach('search-opened', { body: JSON.stringify(cost, null, 2) })
  console.log('player opens the search', JSON.stringify(cost))
  await idle(page, minutes * 60_000)
  const later = requests.raw()
  for (const call of searchReads) expect(later[call] ?? 0, `${call}, left open`).toBe(1)
})

test.describe('RYT-288 a screen opens with its files asked for together', () => {
  const partyUrl = `./campaign/${campaignId}/party`
  const files = (page: Page) => {
    const asked: string[] = []
    page.on('request', (request) => {
      const name = /\/assets\/(.+)-[\w-]{8}(\.(?:js|css))$/.exec(new URL(request.url()).pathname)
      if (name) asked.push(name[1]! + name[2]!)
    })
    return asked
  }
  const part = [
    'party',
    'trade-layer',
    'glossary-layer',
    'ai-layer',
    'pending-layer',
    'live-layer',
  ].map((name) => `${name}.js`)

  test('the layers and the page are on their way before the frame has come', async ({ page }) => {
    await identityFixture(page, { player: true })
    const asked = files(page)
    const scripts: string[] = []
    page.on('request', (request) => {
      if (/\/assets\/.+\.js$/.test(request.url())) scripts.push(request.url())
    })
    let release = () => {}
    const held = new Promise<void>((done) => (release = done))
    await page.route('**/assets/router-*.js', async (route) => {
      await held
      await route.fallback()
    })
    await page.goto(partyUrl, { waitUntil: 'commit' })
    for (const name of ['catalogue-es.js', 'supabase.js', 'screens.css', ...part])
      await expect.poll(() => asked, name).toContain(name)
    // Only what this screen shows.
    for (const other of ['catalogue-en', 'character-sheet', 'inventory-page', 'combat-page'])
      expect(asked).not.toContain(`${other}.js`)
    release()
    await expect(page.getByText('Arin').first()).toBeVisible()
    // Each once: the app takes what was asked for, it does not ask again.
    const twice = scripts.filter((url, at) => scripts.indexOf(url) !== at)
    expect(twice).toEqual([])
  })

  test('a file that fails on its way is asked for again, and nobody notices', async ({ page }) => {
    await identityFixture(page, { player: true })
    let refused = 0
    await page.route('**/assets/party-*.js', (route) =>
      refused++ ? route.fallback() : route.abort(),
    )
    await page.goto(partyUrl)
    await expect(page.getByText('Arin').first()).toBeVisible()
    expect(refused).toBeGreaterThan(1)
    await expect(page.locator('#main-content').getByRole('alert')).toHaveCount(0)
  })

  test('My campaigns fetches a campaign in advance, and opening it asks for no layer', async ({
    page,
  }) => {
    await identityFixture(page, { player: true })
    const asked = files(page)
    await page.goto('./')
    await expect(page.getByRole('heading', { name: 'Mis campañas', exact: true })).toBeVisible()
    for (const name of part) await expect.poll(() => asked, name).toContain(name)
    const before = asked.length
    await page
      .getByRole('link', { name: /The Sunken Coast/ })
      .first()
      .click()
    await expect(page.getByText('Arin').first()).toBeVisible()
    expect(asked.slice(before).filter((name) => part.includes(name))).toEqual([])
  })

  test('a table that loses the signal goes to a screen it had not opened', async ({
    page,
    context,
  }) => {
    await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
    const asked = files(page)
    await page.goto(partyUrl)
    await expect(page.getByText('Arin').first()).toBeVisible()
    for (const name of ['character-sheet.js', 'inventory-page.js', 'combat-page.js'])
      await expect.poll(() => asked, { message: name, timeout: 20_000 }).toContain(name)
    await page.waitForLoadState('networkidle')
    await context.setOffline(true)
    const nav = page.locator('nav.bottom-nav, nav.nav-tabs').filter({ visible: true }).first()
    await nav.getByRole('link', { name: 'Inventario' }).click()
    await expect(page).toHaveURL(/\/inventory$/)
    // The screen is there and waits for what it reads; none of its files is missing.
    await expect(page.locator('#main-content')).toContainText('Cargando…')
    await page.waitForTimeout(500)
    await expect(page.locator('.part-failure')).toHaveCount(0)
    await context.setOffline(false)
    await expect(page.getByRole('button', { name: /Poción de curación/ }).first()).toBeVisible()
  })

  test('an opening reads the rules of its packs at once, and not the content library', async ({
    page,
  }) => {
    await identityFixture(page)
    const requests = counter(page)
    await page.goto(membersUrl)
    await expect(page.locator('.member-list')).toBeVisible()
    await page.waitForLoadState('networkidle')
    const raw = requests.raw()
    expect(raw['rpc/get_content_library'] ?? 0).toBe(0)
    expect(raw['rpc/get_campaign_rule_indexes']).toBe(1)
    expect(raw['rpc/get_campaign_rule_pack'] ?? 0).toBe(0)
  })
})
