import { expect, test, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import {
  archivedIds,
  campaignId,
  characterId,
  dmId,
  freeIds,
  identityFixture,
  playerId,
} from './fixtures/identity.ts'
import { clippedLabels, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { economyServer, potionId, swordId } from './fixtures/economy.ts'
import { newsServer, type Arrival, type NewsServer } from './fixtures/news.ts'
import { realtimeFixture } from './fixtures/realtime.ts'
import { localPaintings } from './fixtures/stash.ts'

// RYT-265: what the table hears of the stash (one card per batch, at once only on a quiet screen),
// what waited for somebody away, the stash in the Treasury, and the things of somebody who left.
const campaign = `./campaign/${campaignId}`
const uuid = (n: number) => `e0000000-0000-4000-8000-${String(n).padStart(12, '0')}`

const thing = (n: number, name: string, basic_key: string, category: string, en: string) => ({
  definition_id: uuid(n),
  name,
  translations: { en: { name: en } },
  icon: 'flask',
  category,
  basic_key,
  image_path: null,
})
const lantern = thing(1, 'Farol de niebla', 'lantern', 'gear', 'Mist lantern')
const potion = thing(2, 'Poción de curación', 'potionOfHealing', 'consumable', 'Healing potion')
const rope = thing(3, 'Cuerda de cáñamo', 'rope', 'gear', 'Hempen rope')
const line = (item: { definition_id: string; name: string }, quantity: number, n: number) => ({
  event_id: uuid(100 + n),
  item_id: uuid(200 + n),
  definition_id: item.definition_id,
  name: item.name,
  quantity,
})
/** The lighthouse's loot: a lantern, three potions and 120 gp. */
const left = (extra: Arrival = {}): Arrival => ({
  payload: {
    items: [line(lantern, 1, 1), line(potion, 3, 2)],
    gold: { delta: 120, reason: null },
  },
  subject: { title: lantern.name, picture_path: null, things: [lantern, potion] },
  ...extra,
})
const bow = (extra: Arrival = {}): Arrival => ({
  payload: {
    items: [
      {
        event_id: uuid(301),
        item_id: uuid(302),
        definition_id: uuid(4),
        name: 'Arco largo',
        quantity: 1,
      },
    ],
  },
  ...extra,
})

async function prefer(page: Page, language: string, theme: string) {
  await page.addInitScript(
    ([language, theme]) => {
      localStorage.setItem('rytta-language', language!)
      localStorage.setItem('rytta-theme', theme!)
    },
    [language, theme],
  )
}

async function asPlayer(
  page: Page,
  {
    path = 'party',
    before = () => {},
  }: { path?: string; before?: (news: NewsServer) => void } = {},
) {
  const fixture = await identityFixture(page, {
    player: true,
    party: true,
    sheet: 'complete',
    inventory: true,
    modules: ['party', 'inventory', 'glossary', 'combat'],
  })
  // The bow the DM gave is in the satchel: its painting comes from there.
  fixture.inventory.definitions.push({
    ...fixture.inventory.definitions[0]!,
    id: uuid(4),
    name: 'Arco largo',
    category: 'weapon',
    basic_key: 'longbow',
  } as never)
  await localPaintings(page)
  const realtime = await realtimeFixture(page)
  const news = newsServer({
    campaignId,
    playerId,
    dmId,
    characterId,
    characterName: 'Arin',
    actorName: 'Olga',
  })
  news.install(page, realtime)
  before(news)
  // The first count is read with the channel up: what arrives from then on is news of this visit.
  let read = 0
  page.on('requestfinished', (request) => {
    if (!request.url().includes('/rpc/news_summary')) return
    if (realtime.joins.some((topic) => topic.includes(':signals:'))) read += 1
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${campaign}/${path}`)
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  await expect.poll(() => read).toBeGreaterThan(0)
  return news
}
const card = (page: Page) => page.locator('.nw-loot')
const notice = (page: Page) => page.locator('.nw-notice')
const bell = (page: Page) => page.locator('[data-news-bell]')

async function audit(page: Page, scope: string) {
  // A colour measured halfway through an entrance is not the one people read.
  await page
    .locator(scope)
    .first()
    .evaluate((node) =>
      Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
    )
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    (
      await new AxeBuilder({ page })
        .include(scope)
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze()
    ).violations,
  ).toEqual([])
  await expectTouchTargets(page.locator(scope), 'a:visible, button:visible')
  expect(await clippedLabels(page.locator(scope), 'button, a')).toEqual([])
}
async function shot(page: Page, name: string) {
  if (!process.env.RYT_EVIDENCE) return
  await page.waitForLoadState('networkidle').catch(() => undefined)
  await page.waitForTimeout(400)
  const width = page.viewportSize()!.width
  await page.screenshot({ path: `docs/evidence/ui-review/ryt-265/s5-${width}-${name}.png` })
}

for (const [language, theme] of [
  ['es', 'default'],
  ['es', 'parchment'],
  ['en', 'default'],
] as const)
  test(`RYT-265 what the DM leaves in the stash is one card, at once (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    await prefer(page, language, theme)
    const news = await asPlayer(page)
    // By its name: which control is the first of the page changes while the page fills.
    const back = page
      .getByRole('main')
      .getByRole('link', { name: es ? /^Mis personajes/ : /^My characters/ })
    await back.focus()
    const row = news.arrive('stash_left', left())
    const dialog = page.getByRole('dialog', {
      name: es ? 'Olga deja en el alijo Farol de niebla' : 'Olga leaves in the stash Mist lantern',
    })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByRole('listitem')).toHaveText(
      es ? ['Poción de curación ×3', '120 po'] : ['Healing potion ×3', '120 gp'],
    )
    await expect(dialog.locator('.nw-loot-art img')).toHaveCount(3)
    await expect(notice(page)).toHaveCount(0)
    await audit(page, '.nw-loot')
    await shot(page, `card-stash-${language}-${theme}`)
    await dialog.getByRole('button', { name: es ? 'Cerrar' : 'Close' }).click()
    await expect(card(page)).toHaveCount(0)
    // It opened by itself: the keyboard goes back to where it was.
    await expect(back).toBeFocused()
    await expect.poll(() => news.count('mark_news_card_shown')).toBe(1)
    expect(
      news.calls.find((call) => call.method === 'mark_news_card_shown')!.body.news_ids,
    ).toEqual([row.id])
    await expect(notice(page)).toHaveCount(0)
    await page.reload()
    await expect(bell(page)).toBeVisible()
    await expect(card(page)).toHaveCount(0)
    // In the tray it stays, and leads to the stash.
    await bell(page).click()
    const line = page.getByRole('dialog').getByRole('link', {
      name: es
        ? /Olga ha dejado en el alijo Farol de niebla y 1 cosa más/
        : /Olga left Mist lantern/,
    })
    await expect(line).toHaveAttribute('href', /inventory\?view=stash$/)
    await shot(page, `tray-stash-${language}-${theme}`)
  })

test('RYT-265 "Ver el alijo" opens the stash', async ({ page }) => {
  const news = await asPlayer(page)
  news.arrive('stash_left', left())
  await card(page).getByRole('link', { name: 'Ver el alijo' }).click()
  await expect(page).toHaveURL(/\/inventory\?view=stash$/)
  await expect(page.locator('.stash-table')).toBeVisible()
  await expect(card(page)).toHaveCount(0)
})

test('RYT-265 while somebody writes the notice tells it, and no card comes after', async ({
  page,
}) => {
  const news = await asPlayer(page, { path: 'glossary' })
  const field = page.locator('main input').first()
  await field.fill('ven')
  news.arrive('stash_left', left())
  await expect(notice(page)).toContainText(
    'Olga ha dejado en el alijo Farol de niebla y 1 cosa más',
  )
  await expect(field).toBeFocused()
  await expect(card(page)).toHaveCount(0)
  await shot(page, 'notice-writing')
  await field.blur()
  // Longer than the quiet moment a waiting card asks for.
  await page.waitForTimeout(2500)
  await expect(card(page)).toHaveCount(0)
})

test('RYT-265 a fight is never covered: the notice tells it', async ({ page }) => {
  const news = await asPlayer(page, { path: 'combat' })
  news.arrive('stash_left', left())
  await expect(notice(page)).toContainText('Olga ha dejado en el alijo')
  await expect(card(page)).toHaveCount(0)
})

test('RYT-265 a card that was already waiting lets the person finish what they write', async ({
  page,
}) => {
  await asPlayer(page, {
    path: 'glossary',
    before: (news) => {
      news.arrive('stash_left', left({ ago: 60_000 }), true)
      news.delay(2500, 'list_my_news')
    },
  })
  const field = page.locator('main input').first()
  await field.fill('ven')
  await page.waitForTimeout(3500)
  await expect(card(page)).toHaveCount(0)
  await expect(field).toBeFocused()
  await field.blur()
  await expect(card(page)).toBeVisible()
  await expect(notice(page)).toHaveCount(0)
})

test('RYT-265 a page nobody looks at decides when they come back', async ({ page }) => {
  const news = await asPlayer(page)
  const see = (state: 'hidden' | 'visible') =>
    page.evaluate((state) => {
      Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
      Object.defineProperty(document, 'hidden', { value: state === 'hidden', configurable: true })
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    }, state)
  await see('hidden')
  news.arrive('stash_left', left())
  await page.waitForTimeout(1000)
  await expect(card(page)).toHaveCount(0)
  await expect(notice(page)).toHaveCount(0)
  await see('visible')
  await expect(card(page)).toBeVisible()
  await expect(notice(page)).toHaveCount(0)
})

test('RYT-265 what the same batch gives this person comes first, in the one card', async ({
  page,
}) => {
  const news = await asPlayer(page)
  const at = new Date().toISOString()
  const same = { created_at: at, updated_at: at }
  news.arrive('stash_left', left(same), true)
  news.arrive('item_received', bow(same))
  const dialog = page.getByRole('dialog', { name: 'Olga te da Arco largo' })
  await expect(dialog).toContainText('En el alijo: Farol de niebla, Poción de curación ×3 y 120 po')
  await expect(notice(page)).toHaveCount(0)
  await audit(page, '.nw-loot')
  await shot(page, 'card-mine-and-stash')
  await dialog.getByRole('button', { name: 'Guardar en la mochila' }).click()
  await expect(card(page)).toHaveCount(0)
  await expect.poll(() => news.count('mark_news_card_shown')).toBe(1)
  await expect(notice(page)).toHaveCount(0)
})

test('RYT-265 a gift that waited and gold of a later batch are both said in the card', async ({
  page,
}) => {
  const news = await asPlayer(page, {
    path: 'glossary',
    before: (news) => {
      news.arrive('item_received', bow({ ago: 60_000 }), true)
      news.delay(2500, 'list_my_news')
    },
  })
  const at = new Date().toISOString()
  const same = { created_at: at, updated_at: at }
  const payload = { delta: 50, balance_after: 75, reason: null, movement: 'loot' }
  news.arrive('stash_left', left(same), true)
  news.arrive('gold_changed', { ...same, payload })
  const dialog = page.getByRole('dialog', { name: 'Olga te da Arco largo' })
  await expect(dialog).toContainText('+50 po')
  await expect(dialog).toContainText('En el alijo: Farol de niebla')
  await shot(page, 'card-mine-gold-and-stash')
})

for (const theme of ['default', 'parchment'])
  test(`RYT-265 who was away finds it on coming back, with the day (${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, theme === 'default')
    await prefer(page, 'es', theme)
    const news = await asPlayer(page)
    const day = new Date(Date.now() - 6 * 86_400_000)
    const said = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' })
      .format(day)
      .replace(/\.$/, '')
    const back = new Date().toISOString()
    news.arrive(
      'item_received',
      bow({ created_at: day.toISOString(), updated_at: back, away: true }),
    )
    const dialog = page.getByRole('dialog', { name: 'Olga te dio Arco largo' })
    await expect(dialog).toContainText(`el ${said}, cuando no estabas`)
    await expect(notice(page)).toHaveCount(0)
    await expect(dialog.getByRole('link', { name: 'Ver' })).toBeVisible()
    await audit(page, '.nw-loot')
    await shot(page, `card-away-${theme}`)
    await dialog.getByRole('button', { name: 'Guardar en la mochila' }).click()
    await bell(page).click()
    await expect(
      page.getByRole('dialog').getByRole('link', { name: /Olga te ha dado Arco largo/ }),
    ).toContainText(`el ${said}, cuando no estabas`)
  })

test('RYT-265 only gold, long names and many things read whole at 150% text', async ({ page }) => {
  const news = await asPlayer(page)
  await page.addStyleTag({ content: 'html { font-size: 150% !important; }' })
  news.arrive('stash_left', {
    payload: { gold: { delta: 1250.5, reason: 'Lo que guardaba el farero' } },
    subject: { title: null, things: [] },
  })
  const gold = page.getByRole('dialog', { name: /^Olga deja en el alijo 1250,50 po$/ })
  await expect(gold).toContainText('Lo que guardaba el farero')
  await audit(page, '.nw-loot')
  await shot(page, 'card-gold-150')
  await gold.getByRole('button', { name: 'Cerrar' }).click()
  await expect(card(page)).toHaveCount(0)
  const long = {
    ...lantern,
    name: 'Farol de niebla de los guardianes del faro de la Puerta de Sal',
  }
  const items = [
    long,
    potion,
    rope,
    ...Array.from({ length: 5 }, (_, n) =>
      thing(20 + n, `Vela ${n + 1}`, 'candle', 'gear', 'Candle'),
    ),
  ]
  news.arrive('stash_left', {
    payload: { items: items.map((item, n) => line(item, 1, 10 + n)), more: 3 },
    subject: { title: long.name, things: [{ ...long, translations: null }, potion, rope] },
  })
  const dialog = page.getByRole('dialog', { name: new RegExp(long.name) })
  await expect(dialog.getByRole('listitem').last()).toHaveText('y 6 cosas más')
  // The keyboard is in this card, though the one before had just closed.
  await page.waitForTimeout(500)
  await expect(dialog.getByRole('button', { name: 'Cerrar' })).toBeFocused()
  await dialog.getByRole('link', { name: 'Ver el alijo' }).scrollIntoViewIfNeeded()
  await audit(page, '.nw-loot')
  await shot(page, 'card-many-150')
  // The narrowest phone too. Both sides are measured: a centred row also spills to the left.
  const { width, height } = page.viewportSize()!
  for (const narrow of [width, 360]) {
    await page.setViewportSize({ width: narrow, height })
    const spill = () =>
      dialog.locator('.nw-loot-art').evaluate((art) => {
        const frame = art.getBoundingClientRect()
        const paintings = [...art.querySelectorAll('img')].map((img) => img.getBoundingClientRect())
        return paintings.length === 3
          ? Math.max(...paintings.flatMap((p) => [frame.left - p.left, p.right - frame.right]))
          : Infinity
      })
    // The page takes a moment to settle at its new size.
    await expect.poll(spill, { message: `at ${narrow}` }).toBeLessThanOrEqual(0.5)
  }
  await audit(page, '.nw-loot')
  await dialog.locator('.nw-loot-art').scrollIntoViewIfNeeded()
  await shot(page, 'card-many-150')
})

test('RYT-265 a share of the stash’s gold is told as such', async ({ page }) => {
  const news = await asPlayer(page)
  news.arrive('gold_changed', {
    actor_name: 'Tomás',
    actor_role: 'player',
    payload: { delta: 48, balance_after: 73, reason: null, movement: 'stash_share' },
  })
  await expect(notice(page)).toContainText('+48 po · del alijo')
  await expect(notice(page)).toContainText('Repartido por Tomás · ahora tienes 73 po')
})

// ---- The Treasury ---------------------------------------------------------------------------------

const treasury = `${campaign}/members?panel=treasury`
const flow = (loot: number) => ({
  level: 5,
  from: null,
  to: null,
  sources: { award: 100, loot, sale: 0, manual_in: 0 },
  sinks: { purchase: 20, charge: 0, manual_out: 0 },
  transfers: 0,
})
const stashSnapshot = {
  gold: 146,
  holdings: [
    { definition_id: potionId, source: 'dm', quantity: 2 },
    { definition_id: swordId, source: 'dm', quantity: 1 },
  ],
  river: [{ from: null, loot: 120, sale: 25, manual_in: 0, manual_out: 5 }],
  reward_groups: 1,
}

for (const theme of ['default', 'parchment'])
  test(`RYT-265 the Treasury counts the stash after the purses (${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, theme === 'default')
    await prefer(page, 'es', theme)
    await identityFixture(page, { modules: ['party'], party: true })
    let withStash = false
    await economyServer({
      extra: () => ({ river: [flow(5)], ...(withStash ? { stash: stashSnapshot } : {}) }),
    }).install(page)
    await page.goto(treasury)
    const purses = page.locator('.tr-purses')
    await expect(purses).toBeVisible()
    await expect(purses.locator('.tr-purse-stash')).toHaveCount(0)
    const budget = await page.locator('.tr-budget-line').textContent()
    withStash = true
    await page.reload()
    await expect(purses.locator('.tr-purse-stash')).toHaveText(
      /^Alijo246\spo146\spo y cosas por 100\spo$/,
    )
    // It has no band and no verdict of its own.
    await expect(purses.getByRole('meter')).toHaveCount(4)
    expect(await page.locator('.tr-budget-line').textContent()).not.toBe(budget)
    await purses.locator('.tr-purse-stash').scrollIntoViewIfNeeded()
    await audit(page, '.tr-panel')
    await shot(page, `treasury-${theme}`)
    await page.getByRole('button', { name: 'Diario de oro' }).click()
    const ledger = page.getByRole('dialog').getByRole('table')
    await expect(ledger).toContainText('Botín')
    await expect(ledger.getByRole('row', { name: /^Botín/ })).toContainText('125 po')
    await expect(ledger.getByRole('row', { name: /^Ventas/ })).toContainText('25 po')
  })

test('RYT-265 a campaign without a party level has its Treasury and its river', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party'], party: true })
  await economyServer({
    extra: () => ({
      campaign: { party_level: null, level_since: null, suggested_level: null },
      characters: [{ id: characterId, name: 'Arin', status: 'active', level: null, gold: 30 }],
      holdings: [],
      river: [{ ...flow(5), level: null }],
      stash: { ...stashSnapshot, holdings: [] },
    }),
  }).install(page)
  await page.goto(treasury)
  await expect(page.locator('.tr-level')).toContainText('El grupo no tiene nivel')
  await page.getByRole('button', { name: 'Diario de oro' }).click()
  const dialog = page.getByRole('dialog', { name: 'Diario de oro' })
  await expect(dialog.locator('.gd-level-title')).toHaveText('Sin nivel')
  await expect(dialog.locator('.gd-level-when')).toHaveText('desde el inicio de la campaña')
  await shot(page, 'river-no-level')
})

// ---- Somebody goes --------------------------------------------------------------------------------

/** The things of the characters without a Player, passed as stash_all_of does (fixtures/stash.ts has no such call). */
async function passing(page: Page, options: Parameters<typeof identityFixture>[1]) {
  const fixture = await identityFixture(page, { inventory: true, party: true, ...options })
  await localPaintings(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const sent: Record<string, unknown>[] = []
  let fails = 0
  let lost = 0
  // The identity fixture answers no purse to the satchel's own read.
  const purses = new Map<string, number>([
    [characterId, 25],
    [freeIds[0]!, 10],
    [archivedIds[0]!, 1],
  ])
  await page.route('**/rest/v1/character_resources?*', (route) => {
    const id = new URL(route.request().url()).searchParams.get('character_id')?.slice(3)
    return route.fulfill({ json: { gold: purses.get(id ?? '') ?? 0 } })
  })
  await page.route('**/rest/v1/rpc/stash_all_of', async (route) => {
    const body = route.request().postDataJSON() as Record<string, string>
    sent.push(body)
    if (fails > 0) {
      fails -= 1
      return route.fulfill({
        status: 400,
        json: { code: 'P0001', message: 'Stash full', details: null, hint: null },
      })
    }
    fixture.inventory.stacks.splice(
      0,
      Infinity,
      ...fixture.inventory.stacks.filter((s) => s.character_id !== body.target_character),
    )
    purses.set(body.target_character!, 0)
    if (lost > 0) {
      lost -= 1
      return route.abort('connectionreset')
    }
    return route.fulfill({
      json: {
        group_id: body.request_id,
        stash: {
          ...{ revision: 1, gold: 0, dm: true, me: null, people: [], lots: [], moves: [] },
          ...{ more_moves: false, gold_moves: [], more_gold: false },
        },
      },
    })
  })
  /** Somebody gives them gold from another device. */
  const give = (id: string, gold: number) => void purses.set(id, gold)
  return { fixture, sent, give, failOnce: () => void (fails = 1), loseOnce: () => void (lost = 1) }
}

const passItem = (page: Page) => page.getByRole('menuitem', { name: 'Pasar sus cosas al alijo' })
const passDialog = (page: Page) =>
  page.getByRole('dialog', { name: /Pasar sus cosas al alijo|Ya está en el alijo/ })

for (const theme of ['default', 'parchment'])
  test(`RYT-265 whoever is removed leaves things behind, and the DM may pass them (${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, theme === 'default')
    await prefer(page, 'es', theme)
    const { sent, failOnce, loseOnce } = await passing(page, { linkedPlayer: true })
    await page.goto(`${campaign}/members`)
    await page.getByRole('button', { name: 'Acciones de Arin' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Retirar miembro' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Confirmar' }).click()
    const line = page.locator('.member-removed')
    await expect(line).toContainText('Arin ya no está en la campaña.')
    await expect(line).toBeFocused()
    await shot(page, `removed-${theme}`)
    const offer = line.getByRole('button', { name: 'Pasar al alijo las cosas de Arin' })
    await offer.click()
    const dialog = passDialog(page)
    await expect(dialog).toContainText(/\d+ cosas y 25 po de Arin/)
    await audit(page, '[role="dialog"]')
    await shot(page, `pass-${theme}`)
    failOnce()
    await dialog.getByRole('button', { name: 'Pasar al alijo' }).click()
    await expect(dialog.getByRole('alert')).toHaveText('El alijo está lleno: coged algo antes.')
    // Without an answer nobody knows whether it was done: trying again is the same request.
    loseOnce()
    await dialog.getByRole('button', { name: 'Pasar al alijo' }).click()
    await expect(dialog.getByRole('alert')).toContainText('No ha llegado la respuesta')
    // It was done: what was asked stays on screen, whatever the satchel reads now.
    await page.waitForTimeout(700)
    await expect(dialog).toContainText(/\d+ cosas y 25 po de Arin/)
    await dialog.getByRole('button', { name: 'Pasar al alijo' }).click()
    await expect(dialog.getByRole('heading', { name: 'Ya está en el alijo' })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Cerrar' }).last()).toBeFocused()
    expect(sent.map((body) => body.target_character)).toEqual([
      characterId,
      characterId,
      characterId,
    ])
    expect(sent[2]!.request_id).toBe(sent[1]!.request_id)
    await shot(page, `passed-${theme}`)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    // Nothing is left to offer.
    await expect(offer).toHaveCount(0)
    await expect(line).toContainText('Arin ya no está en la campaña.')
  })

test('RYT-265 Grupo and Personajes offer it for who has no Player, and for archived ones', async ({
  page,
}) => {
  await passing(page, { free: ['Nico'], archived: ['Eira'], linkedPlayer: true })
  await page.goto(`${campaign}/party`)
  // Somebody with a Player is never emptied in one touch.
  await page.getByRole('button', { name: 'Más acciones para Arin' }).click()
  await expect(page.getByRole('menuitem', { name: 'Editar recursos' })).toBeVisible()
  await expect(passItem(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  const more = page.getByRole('button', { name: 'Más acciones para Nico' })
  await more.click()
  await passItem(page).click()
  await expect(passDialog(page)).toContainText('10 po de Nico')
  await page.keyboard.press('Escape')
  await expect(passDialog(page)).toHaveCount(0)
  await expect(more).toBeFocused()
  await more.click()
  await passItem(page).click()
  await passDialog(page).getByRole('button', { name: 'Pasar al alijo' }).click()
  await expect(passDialog(page).getByRole('link', { name: 'Ver el alijo' })).toBeVisible()
  await page.keyboard.press('Escape')
  await more.click()
  await expect(page.getByRole('menuitem', { name: 'Archivar personaje' })).toBeVisible()
  await expect(passItem(page)).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.goto(`${campaign}/party/roster`)
  await page.getByRole('button', { name: /Archivados/ }).click()
  const menu = page.getByRole('button', { name: 'Más acciones para Eira' })
  await menu.scrollIntoViewIfNeeded()
  await expect(page.getByRole('button', { name: 'Restaurar a Eira' })).toBeVisible()
  await expect(menu).toBeVisible()
  await page.waitForTimeout(400)
  await shot(page, 'archived')
  await menu.click()
  await expect(passItem(page)).toBeVisible()
  await shot(page, 'archived-menu')
  await passItem(page).click()
  await expect(passDialog(page)).toContainText('1 po de Eira')
})

test('RYT-265 who was emptied and gets something new is offered again', async ({ page }) => {
  const { give } = await passing(page, { free: ['Nico'] })
  await page.goto(`${campaign}/party`)
  const more = page.getByRole('button', { name: 'Más acciones para Nico' })
  await more.click()
  await passItem(page).click()
  await passDialog(page).getByRole('button', { name: 'Pasar al alijo' }).click()
  await expect(passDialog(page).getByRole('link', { name: 'Ver el alijo' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(passDialog(page)).toHaveCount(0)
  await more.click()
  await expect(page.getByRole('menuitem', { name: 'Archivar personaje' })).toBeVisible()
  await expect(passItem(page)).toHaveCount(0)
  give(freeIds[0]!, 40)
  // The menu is open: it is offered in it as soon as the read is not fresh.
  await expect(passItem(page)).toBeVisible({ timeout: 30_000 })
  await passItem(page).click()
  await expect(passDialog(page)).toContainText('40 po de Nico')
})

test('RYT-265 the search finds the stash by what people call it', async ({ page }) => {
  await asPlayer(page)
  await page.keyboard.press('Control+k')
  await page.keyboard.type('cofre')
  await expect(page.getByRole('option', { name: /Alijo/ }).first()).toBeVisible()
  await shot(page, 'search')
  await page.getByRole('option', { name: /Alijo/ }).first().click()
  await expect(page).toHaveURL(/\/inventory\?view=stash$/)
  await expect(page.locator('.stash-table')).toBeVisible()
})
