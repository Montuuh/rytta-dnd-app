import { test, expect, type Page } from '@playwright/test'
import { campaignId, characterId, identityFixture, playerId } from './fixtures/identity.ts'
import { combatServer } from './fixtures/combat.ts'
import { chronicleServer } from './fixtures/chronicles.ts'
import { questServer } from './fixtures/quests.ts'
import { realtimeFixture } from './fixtures/realtime.ts'
import { showingFixture } from './fixtures/showing.ts'
import { tabletopServer } from './fixtures/tabletop.ts'
import { tradeServer } from './fixtures/trades.ts'

// RYT-267: a change that is said while a screen is read for the first time, by a reading that left
// before it. Without another reading the screen would show what there was until its next poll.
const base = `./campaign/${campaignId}`
const ofCampaign = { campaign_id: campaignId }
const modules = ['party', 'combat', 'tabletop', 'inventory', 'quests', 'chronicles']

type Case = {
  module: string
  player?: boolean
  path: string
  reads: string
  table: string
  row: Record<string, unknown>
  prepare?: (page: Page) => Promise<unknown>
}
const cases: Case[] = [
  {
    module: 'quests',
    path: 'quests',
    reads: 'list_quests',
    table: 'quest_signals',
    row: ofCampaign,
    prepare: (page) => questServer().install(page),
  },
  {
    module: 'stash',
    path: 'inventory?view=stash',
    player: true,
    reads: 'get_stash',
    table: 'stash_signals',
    row: ofCampaign,
  },
  {
    module: 'rest',
    player: true,
    path: 'party',
    reads: 'get_rest_state',
    table: 'rest_requests',
    row: ofCampaign,
  },
  {
    module: 'trades',
    player: true,
    path: 'party',
    reads: 'get_trade_state',
    table: 'trades',
    row: ofCampaign,
    prepare: (page) => tradeServer().install(page, characterId),
  },
  {
    module: 'fight',
    player: true,
    path: 'combat',
    reads: 'get_combat_state',
    table: 'encounter_signals',
    row: ofCampaign,
    prepare: (page) => combatServer().install(page),
  },
  {
    module: 'map',
    path: 'tabletop',
    reads: 'get_tabletop',
    player: true,
    table: 'tabletop_live',
    row: ofCampaign,
    prepare: (page) => tabletopServer().install(page),
  },
  {
    module: 'chronicles',
    path: 'chronicles',
    reads: 'get_chronicles',
    table: 'chronicle_signals',
    row: { ...ofCampaign, revision: 7 },
    prepare: (page) => chronicleServer().install(page),
  },
  {
    module: 'what is shown',
    player: true,
    path: 'party',
    reads: 'get_my_shows',
    table: 'show_signals',
    row: { user_id: playerId, ...ofCampaign },
    prepare: (page) => showingFixture(page),
  },
  {
    module: 'news',
    player: true,
    path: 'party',
    reads: 'news_summary',
    table: 'news_signals',
    row: { user_id: playerId, ...ofCampaign },
  },
  {
    module: 'notes of the session',
    path: 'party',
    reads: 'get_chronicle_live',
    table: 'chronicle_signals',
    row: ofCampaign,
  },
  {
    module: 'who asks to join',
    path: 'party',
    reads: 'list_campaign_join_requests',
    table: 'join_request_signals',
    row: ofCampaign,
  },
]

for (const { module, player, path, reads, table, row, prepare } of cases)
  test(`${module}: what changes while it is first read is read again`, async ({ page }) => {
    await identityFixture(page, { player, party: true, modules })
    await prepare?.(page)
    // Last: some of those servers answer for a table without live signals.
    const realtime = await realtimeFixture(page)
    const asked: string[] = []
    let answer = () => {}
    const held = new Promise<void>((resolve) => (answer = resolve))
    await page.route(`**/rest/v1/rpc/${reads}`, async (route) => {
      asked.push(route.request().postData() ?? '')
      if (asked.length === 1) await held
      await route.fallback()
    })
    await page.goto(`${base}/${path}`)
    // A cold start on a loaded machine.
    await expect.poll(() => asked.length, { timeout: 40_000 }).toBe(1)
    await expect.poll(() => realtime.push(table, row)).toBeGreaterThan(0)
    // The signal has reached the page, which has nothing to show yet.
    await page.waitForTimeout(300)
    answer()
    const same = () => asked.filter((body) => body === asked[0]).length
    await expect.poll(same, { timeout: 2500 }).toBe(2)
    await page.waitForTimeout(700)
    expect(same()).toBe(2)
  })
