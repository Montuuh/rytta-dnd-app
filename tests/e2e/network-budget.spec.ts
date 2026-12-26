import { test, expect, type Page } from '@playwright/test'
import { campaignId, identityFixture } from './fixtures/identity.ts'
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
