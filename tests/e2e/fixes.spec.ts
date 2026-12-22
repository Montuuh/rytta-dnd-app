import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, characterId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { economyServer } from './fixtures/economy.ts'
import { shopIds, shopsFixture } from './fixtures/shops.ts'
import { itemRow, itemSheet } from './fixtures/storeroom.ts'

// RYT-209: marks beside prices and the fixes the DM applies with one tap and can undo. The server
// is the economy fixture (fixtures/economy.ts): TEST DATA, never live data. Its apply_economy_fix
// checks revisions and returns before/after and the inverse like the SQL function, whose own
// behaviour is verified in tests/database/economy-fix.test.ts. The rules and the fix options are
// unit-tested in src/features/economy/domain.
const shops = `./campaign/${campaignId}/shops`
const modules = ['party', 'inventory', 'shops']
const listing = (n: number) => `73000000-0000-4000-8000-${String(100 + n).padStart(12, '0')}`
const ringListing = listing(2)

type Fixture = Awaited<ReturnType<typeof identityFixture>>

const names = {
  potion: 'Poción de curación',
  sword: 'Espada larga',
  shield: 'Escudo',
  arrow: 'Flecha',
  ring: 'Anillo de la marea',
}

/**
 * The Treasury's snapshot for the shops fixture: the ring is rare but sold and valued at 300 gp, a
 * price one rarity down; everything else is priced as it should be. `level` and `rares` build the
 * level-4 party of the Forge case.
 */
function world(fixture: Fixture, options: { level?: number; rares?: boolean } = {}) {
  const byName = (name: string) => fixture.inventory.definitions.find((d) => d.name === name)!
  const definition = (
    name: string,
    patch: Record<string, unknown>,
  ): Record<string, unknown> & { id: string } => ({
    id: String(byName(name).id),
    revision: 1,
    name,
    translations: null,
    category: 'gear',
    rarity: 'common',
    value_gp: null,
    basic_key: null,
    origin: 'dm',
    is_template: false,
    archived: false,
    properties: {},
    pack: null,
    ...patch,
  })
  const rareValue = options.rares ? 4000 : null
  const definitions = [
    definition(names.potion, { category: 'consumable', value_gp: 50 }),
    definition(names.sword, {
      category: 'weapon',
      value_gp: options.rares ? 4000 : 15,
      rarity: options.rares ? 'rare' : 'common',
      properties: options.rares ? { attackBonus: 2, damageBonus: 2, dice: '1d8' } : {},
    }),
    definition(names.shield, {
      category: 'shield',
      value_gp: rareValue,
      rarity: options.rares ? 'rare' : 'common',
      properties: options.rares ? { acBonus: 3 } : { acBonus: 2 },
    }),
    definition(names.arrow, { category: 'ammo', value_gp: 1 }),
    definition(names.ring, {
      category: 'treasure',
      rarity: 'rare',
      value_gp: options.rares ? 4000 : 300,
    }),
  ]
  // The storeroom shows the same value the snapshot reads, so neither contradicts the other.
  for (const entry of definitions)
    byName(String(entry.name)).value_gp = entry.value_gp as number | null
  const characters = [
    { id: characterId, name: 'Arin', status: 'active', level: options.level ?? 5, gold: 800 },
    ...[2, 3, 4].map((n) => ({
      id: `40000000-0000-4000-8000-0000000000b${n}`,
      name: ['Bera', 'Tomás', 'Lio'][n - 2]!,
      status: 'active',
      level: options.level ?? 5,
      gold: 800,
    })),
  ]
  const shopRow = (id: string, name: string, patch: Record<string, unknown> = {}) => ({
    id,
    revision: 0,
    name,
    kind: null,
    visibility: 'party',
    mode: 'auto',
    resale_percent: 50,
    is_open: true,
    access: [],
    modifiers: [],
    ...patch,
  })
  const row = (n: number, shop: string, name: string, price: number, patch = {}) => ({
    id: listing(n),
    revision: 0,
    shop_id: shop,
    definition_id: String(byName(name).id),
    price,
    stock: null,
    visibility: 'shop',
    access: [],
    ...patch,
  })
  return {
    campaign: {
      party_level: options.level ?? 5,
      level_since: '2026-11-20T18:00:00Z',
      suggested_level: options.level ?? 5,
    },
    characters,
    definitions,
    holdings: [],
    shops: [
      shopRow(shopIds.market, 'Mercado del puerto', {
        modifiers: [{ character_id: characterId, percent: -20 }],
      }),
      shopRow(shopIds.smith, 'El Yunque de Ámbar', { mode: 'approval', resale_percent: 30 }),
    ],
    listings: [
      row(0, shopIds.market, names.potion, 50),
      row(1, shopIds.market, names.arrow, 1),
      row(2, shopIds.market, names.ring, options.rares ? 4000 : 300, {
        visibility: 'selected',
        access: [characterId],
      }),
      row(3, shopIds.smith, names.sword, options.rares ? 4000 : 20),
    ],
  }
}

async function prefer(page: Page, language: string, theme: string) {
  await page.addInitScript(
    ({ language, theme }) => {
      localStorage.setItem('rytta-language', language)
      localStorage.setItem('rytta-theme', theme)
    },
    { language, theme },
  )
}

async function open(page: Page, language = 'es', theme = 'default') {
  await prefer(page, language, theme)
  const fixture = await identityFixture(page, { inventory: true, modules })
  await shopsFixture(page, fixture)
  const server = economyServer({ world: world(fixture) as never })
  await server.install(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  return { fixture, server }
}

/** The fix sheet: its title is the finding's headline, so it is found by its content. */
const sheetOf = (page: Page) => page.getByRole('dialog').filter({ has: page.locator('.fx-sheet') })

const row = (page: Page, name: string) => page.locator('.stock-row').filter({ hasText: name })
const toggle = (page: Page, name: string) => row(page, name).locator('.stock-row-main')

async function audit(page: Page, scope: string) {
  await page
    .locator(scope)
    .first()
    .evaluate((node) =>
      Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
    )
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(page.locator(scope).first(), 'button:visible, a:visible')
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include(scope)
    .analyze()
  expect(axe.violations).toEqual([])
}

const evidence = (page: Page, project: string, name: string) =>
  process.env.RYT_EVIDENCE
    ? page.screenshot({
        path: `docs/evidence/RYT-209/${name}-${project.replace('identity-', '')}.png`,
      })
    : Promise.resolve()

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-209 a priced listing shows its mark in words and the fix sheet previews the change (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(
      info,
      (language === 'es' && theme === 'default') || (language === 'en' && theme === 'parchment'),
    )
    const es = language === 'es'
    await open(page, language, theme)
    await page.goto(shops)
    const ring = es ? 'Anillo de la marea' : 'Anillo de la marea'
    const marked = toggle(page, ring)
    await expect(marked).toBeVisible()
    // The mark is plain words beside the price and names the row as its description.
    await expect(marked.locator('.fx-mark')).toContainText(
      es ? /Bajo para raro: referencia 4\s000\spo/ : /Low for rare: reference 4,000\sgp/,
    )
    await expect(marked).toHaveAccessibleDescription(
      es ? /Bajo para raro: referencia 4\s000\spo/ : /Low for rare: reference 4,000\sgp/,
    )
    // A listing no finding touches shows nothing, and has no description.
    const plain = toggle(page, es ? 'Poción de curación' : 'Poción de curación')
    await expect(plain.locator('.fx-mark')).toHaveCount(0)
    await expect(plain).toHaveAccessibleDescription('')
    await capture(page, info.outputPath(`marks-${language}-${theme}.png`))
    await marked.scrollIntoViewIfNeeded()
    await evidence(page, info.project.name, `mark-${language}-${theme}`)

    // Open the editor: the same finding with its evidence and the Fix.
    await marked.click()
    const fix = page.getByRole('button', {
      name: es ? /^Corregir: Bajo para raro/ : /^Fix: Low for rare/,
    })
    await expect(fix).toBeVisible()
    await fix.scrollIntoViewIfNeeded()
    await evidence(page, info.project.name, `note-${language}-${theme}`)
    await fix.click()
    const sheet = sheetOf(page)
    await expect(sheet).toBeVisible()
    // Two ways: bring the prices to the reference, or lower the rarity to what the price says.
    await expect(sheet.getByRole('radio')).toHaveCount(2)
    await expect(sheet.getByRole('radio', { checked: true })).toContainText(
      es
        ? /Fija valor y precio en Mercado del puerto a 4\s000\spo/
        : /Set value and price at Mercado del puerto to 4,000\sgp/,
    )
    const changes = sheet.locator('.fx-change')
    await expect(changes).toHaveCount(2)
    await expect(changes.first()).toContainText(es ? /300\spo.*4\s000\spo/ : /300\sgp.*4,000\sgp/)
    await expect(
      sheet.getByRole('heading', {
        name: es ? /^Qué cambia/ : /^What changes/,
      }),
    ).toBeVisible()
    await audit(page, '[role="dialog"]')
    await capture(page, info.outputPath(`sheet-${language}-${theme}.png`))
    await evidence(page, info.project.name, `fix-sheet-${language}-${theme}`)

    // Choosing the other way changes the preview: one row, the rarity.
    await sheet.getByRole('radio').nth(1).check()
    await expect(sheet.locator('.fx-change')).toHaveCount(1)
    await expect(sheet.locator('.fx-change')).toContainText(es ? 'Poco común' : 'Uncommon')

    // Escape closes the sheet and focus returns to the button that opened it.
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    await expect(fix).toBeFocused()
  })
}

test('RYT-209 apply clears the mark, Undo brings it back and a stale screen is refused', async ({
  page,
}) => {
  const { server, fixture } = await open(page)
  await page.goto(shops)
  const marked = toggle(page, 'Anillo de la marea')
  await expect(marked.locator('.fx-mark')).toBeVisible()
  await marked.click()
  await page.getByRole('button', { name: /^Corregir: Bajo para raro/ }).click()
  const sheet = sheetOf(page)

  // Another DM edited the item meanwhile: its revision moved, so the sheet's batch is stale.
  const ring = fixture.inventory.definitions.find((d) => d.name === 'Anillo de la marea')!
  server.touch('item', String(ring.id))
  await sheet.getByRole('button', { name: 'Aplicar 2 cambios' }).click()
  await expect(sheet.getByRole('alert')).toContainText('Alguien lo ha cambiado mientras tanto')
  expect(server.fixCalls).toHaveLength(1)
  expect(server.rows().listings.find((l) => l.id === ringListing)!.price).toBe(300)
  // The sheet read the new revisions again: applying once more goes through.
  await expect(sheet.getByRole('button', { name: 'Aplicar 2 cambios' })).toBeEnabled()
  await sheet.getByRole('button', { name: 'Aplicar 2 cambios' }).click()
  await expect(sheet).toBeHidden()
  expect(server.fixCalls).toHaveLength(2)
  expect(server.fixCalls[1]!.requestId).not.toBe(server.fixCalls[0]!.requestId)

  // Only the previewed rows changed, each with the revision the DM saw.
  expect(server.fixCalls[1]!.actions).toEqual([
    { kind: 'item', definition_id: String(ring.id), revision: 2, value_gp: 4000 },
    { kind: 'listing', listing_id: ringListing, revision: 0, price: 4000 },
  ])
  const rows = server.rows()
  expect(rows.listings.find((l) => l.id === ringListing)).toMatchObject({
    price: 4000,
    revision: 1,
  })
  expect(rows.definitions.find((d) => d.id === String(ring.id))).toMatchObject({
    value_gp: 4000,
    revision: 3,
  })
  // The finding clears (the open editor drops its note) and the notification offers Undo.
  await expect(row(page, 'Anillo de la marea').locator('.fx-note')).toHaveCount(0)
  const notice = page
    .locator('.mantine-Notification-root')
    .filter({ hasText: 'Corregido: 2 cambios aplicados.' })
  await expect(notice).toBeVisible()
  // The row the fix came from keeps focus; the notice stays until it is used or closed.
  await expect(marked).toBeFocused()
  await evidence(page, 'identity-mobile', 'undo-notice')
  await notice.getByRole('button', { name: 'Deshacer la corrección' }).click()
  await expect(
    page.locator('.mantine-Notification-root').filter({ hasText: 'Corrección deshecha' }),
  ).toBeVisible()
  expect(server.fixCalls).toHaveLength(3)
  await expect(marked).toBeFocused()
  // Undo re-sends the inverse under a new request id; the previous values are back.
  expect(server.fixCalls[2]!.requestId).not.toBe(server.fixCalls[1]!.requestId)
  expect(server.rows().listings.find((l) => l.id === ringListing)!.price).toBe(300)
  await expect(row(page, 'Anillo de la marea').locator('.fx-note')).toContainText('Bajo para raro')
  // One statement of the mark: the open editor carries the note, the row's own mark is hidden.
  await expect(marked.locator('.fx-mark')).toHaveCount(0)

  // Undo after someone else changed the row is refused and says nothing was restored.
  await expect(toggle(page, 'Anillo de la marea')).toHaveAttribute('aria-expanded', 'true')
  await page.getByRole('button', { name: /^Corregir: Bajo para raro/ }).click()
  await sheetOf(page).getByRole('button', { name: 'Aplicar 2 cambios' }).click()
  const second = page
    .locator('.mantine-Notification-root')
    .filter({ hasText: 'Corregido: 2 cambios aplicados.' })
  await expect(second).toBeVisible()
  server.touch('listing', ringListing)
  await second.getByRole('button', { name: 'Deshacer la corrección' }).click()
  await expect(
    page.locator('.mantine-Notification-root').filter({ hasText: 'No se puede deshacer' }),
  ).toBeVisible()
  expect(server.rows().listings.find((l) => l.id === ringListing)!.price).toBe(4000)
})

test('RYT-209 the resale slider says where buying here and selling back starts to pay', async ({
  page,
}, info) => {
  await open(page)
  await page.goto(shops)
  await page.getByText('Ajustes de tienda', { exact: true }).click()
  const hint = page.locator('.fx-hint')
  await expect(hint).toContainText(
    'Hasta el 80 % nadie gana comprando aquí y revendiendo (Arin tiene un modificador de −20 %).',
  )
  const slider = page.getByRole('slider', { name: 'Compra objetos al' })
  await slider.focus()
  // 50 to 85 in steps of 5: past the limit, the hint names who gains and how much.
  for (let step = 0; step < 7; step += 1) await page.keyboard.press('ArrowRight')
  await expect(hint).toContainText(/Arin gana 15\spo por unidad/)
  await expect(hint).toContainText('Déjala en 80 % o menos')
  await capture(page, info.outputPath('resale-hint.png'))
  await evidence(page, info.project.name, 'resale-hint')
})

test('RYT-209 the storeroom item pane shows the reference, its source and the rarity check', async ({
  page,
}, info) => {
  const fixture = await identityFixture(page, { inventory: true, modules: ['party'] })
  const server = economyServer({ world: world(fixture) as never })
  await server.install(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/members?panel=items`)
  await expect(itemRow(page, 'Anillo de la marea')).toBeVisible()
  await itemRow(page, 'Anillo de la marea').getByRole('button').click()
  const pane = itemSheet(page, 'Anillo de la marea')
  await expect(pane).toBeVisible()
  const reference = pane.getByRole('region', { name: 'Precio de referencia' })
  await expect(reference).toContainText(/4\s000\spo/)
  await expect(reference).not.toContainText('Referencia 4')
  await expect(reference).toContainText('El valor SRD de un objeto raro')
  await expect(reference).toContainText(
    /Su valor de 300\spo está fuera de la banda de raro \(1\s265\spo a 12\s649\spo\)/,
  )
  await expect(reference.getByRole('button', { name: /^Corregir/ })).toBeVisible()
  await capture(page, info.outputPath('item-reference.png'))
  await evidence(page, info.project.name, 'item-reference')
  // An item no finding touches carries its reference and no Fix.
  await page.keyboard.press('Escape')
  await itemRow(page, 'Flecha').getByRole('button').click()
  await expect(
    itemSheet(page, 'Flecha')
      .getByRole('region', { name: 'Precio de referencia' })
      .getByRole('button'),
  ).toHaveCount(0)
})

test('RYT-209 a Player never gets marks, hints or the reference', async ({ page }) => {
  const fixture = await identityFixture(page, {
    player: true,
    inventory: true,
    sheet: 'complete',
    modules,
  })
  await shopsFixture(page, fixture)
  const server = economyServer({ world: world(fixture) as never })
  await server.install(page)
  await page.goto(shops)
  await expect(page.getByRole('heading', { level: 1, name: 'Tiendas' })).toBeVisible()
  await expect(page.locator('.fx-mark, .fx-hint, .fx-note')).toHaveCount(0)
  expect(server.calls.filter((c) => c.method === 'get_economy_snapshot')).toHaveLength(0)
})

test('RYT-209 a Forge loot of three rare items at level 4 is flagged before it is used', async ({
  page,
}, info) => {
  test.setTimeout(60_000)
  const fixture = await identityFixture(page, { inventory: true, sheet: 'complete', modules })
  const server = economyServer({ world: world(fixture, { level: 4, rares: true }) as never })
  await server.install(page)
  const byName = (name: string) =>
    String(fixture.inventory.definitions.find((d) => d.name === name)!.id)
  const loot = {
    items: [names.ring, names.sword, names.shield].map((name) => ({
      item_id: byName(name),
      quantity: 1,
    })),
    note: 'Un alijo bajo el altar.',
  }
  await page.route(/\/rest\/v1\/rpc\/ai_my_status$/, (route) =>
    route.fulfill({
      json: {
        assistants: ['forge'],
        campaign_spent_usd: 0,
        campaign_cap_usd: 30,
        oracle_remaining_usd: null,
      },
    }),
  )
  await page.route(/\/functions\/v1\/ai(-pre)?$/, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 })
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: `event: done\ndata: ${JSON.stringify({ result: loot, costUsd: 0.02 })}\n\n`,
    })
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/members?panel=items&do=loot`)
  const drawer = page.getByRole('dialog', { name: 'Repartir botín' })
  await drawer.getByRole('button', { name: 'Proponer botín' }).click()
  await drawer.getByRole('button', { name: 'Proponer', exact: true }).click()
  const check = drawer.getByRole('note')
  await expect(check).toBeVisible()
  await expect(check).toHaveAccessibleName('Choca con la carta (1)')
  await expect(check).toContainText(
    'Añade 3 objetos raros; el grupo pasaría a tener 3 y la carta prevé 0 al nivel 4.',
  )
  // The check sits with the proposal, before "Use".
  const proposal = drawer.locator('.afg-proposal')
  await expect(proposal.getByRole('note')).toBeVisible()
  await expect(
    proposal
      .getByRole('button', { name: /^Usar/ })
      .or(proposal.getByRole('button', { name: 'Usar' })),
  ).toBeVisible()
  await audit(page, '[role="dialog"]')
  await capture(page, info.outputPath('forge-loot-check.png'))
  await evidence(page, info.project.name, 'forge-loot-check')
  expect(server.calls.some((c) => c.method === 'get_economy_snapshot')).toBe(true)
})

test('RYT-209 merging look-alike items asks first and says it cannot be undone', async ({
  page,
}, info) => {
  const fixture = await identityFixture(page, { inventory: true, modules: ['party'] })
  const base = world(fixture)
  const rope = (n: number, name: string, value: number) => ({
    id: `d9000000-0000-4000-8000-00000000000${n}`,
    revision: 1,
    name,
    translations: null,
    category: 'gear',
    rarity: 'common',
    value_gp: value,
    basic_key: null,
    origin: 'dm',
    is_template: false,
    archived: false,
    properties: {},
    pack: null,
  })
  const server = economyServer({
    world: {
      ...base,
      definitions: [...base.definitions, rope(2, 'flecha', 9)],
    } as never,
  })
  await server.install(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/members?panel=items`)
  // The look-alike pair is a Treasury finding; its Fix is reachable from the item's pane.
  await page.locator('.store-row').filter({ hasText: 'Flecha' }).first().getByRole('button').click()
  const pane = itemSheet(page)
  await pane.getByRole('button', { name: /^Corregir/ }).click()
  const sheet = sheetOf(page)
  await sheet.getByRole('radio', { name: /Fusiona/ }).check()
  await sheet.getByRole('button', { name: 'Fusionar objetos' }).click()
  await expect(sheet.getByRole('alert')).toContainText('Una fusión no se puede deshacer')
  // The irreversible step passes axe in this theme (a filled red failed contrast in Hearth).
  await audit(page, '[role="dialog"]')
  await evidence(page, info.project.name, 'merge-confirm')
  await expect(sheet.getByRole('button', { name: /^Fusionar y conservar/ })).toBeVisible()
  await sheet.getByRole('button', { name: 'Volver' }).click()
  await expect(sheet.getByRole('alert')).toHaveCount(0)
  expect(server.merges).toHaveLength(0)
  await sheet.getByRole('button', { name: 'Fusionar objetos' }).click()
  await sheet.getByRole('button', { name: /^Fusionar y conservar/ }).click()
  await expect.poll(() => server.merges.length).toBe(1)
})

test('RYT-209 a fix from the open editor reaches the Price field and Save never writes the old price back', async ({
  page,
}, info) => {
  // The shop read answers with the rows the fix wrote, as the hosted backend does.
  await prefer(page, 'es', 'default')
  const fixture = await identityFixture(page, { inventory: true, modules })
  const shopData = await shopsFixture(page, fixture)
  const server = economyServer({
    world: world(fixture) as never,
    onFix: (rows) => {
      for (const written of rows.listings) {
        const entry = shopData.listings.find((l) => l.id === written.id)
        if (entry) Object.assign(entry, { price: written.price, revision: written.revision })
      }
    },
  })
  await server.install(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(shops)
  const marked = toggle(page, 'Anillo de la marea')
  await marked.click()
  const editor = row(page, 'Anillo de la marea')
  await expect(editor.getByRole('textbox', { name: /Precio/ }).first()).toHaveValue(/300/)
  await page.getByRole('button', { name: /^Corregir: Bajo para raro/ }).click()
  await sheetOf(page).getByRole('button', { name: 'Aplicar 2 cambios' }).click()
  await expect(sheetOf(page)).toBeHidden()
  // The editor took the server's price; nothing is left to save.
  await expect(editor.getByRole('textbox', { name: /Precio/ }).first()).toHaveValue(/4\s?000/)
  await expect(editor.getByRole('button', { name: 'Guardar cambios' })).toBeDisabled()
  await evidence(page, info.project.name, 'editor-after-fix')
  await marked.click()
  await expect(editor.getByText('Sin guardar')).toHaveCount(0)
})

test('RYT-260 price marks that cannot load leave the shops working, and come on the next visit', async ({
  page,
}) => {
  await open(page)
  let broken = true
  await page.route(/\/assets\/(listing-mark|resale-hint)-[^/]+\.js/, (route) =>
    broken ? route.abort() : route.fallback(),
  )
  await page.goto(shops)
  await expect(toggle(page, names.ring)).toBeVisible()
  await expect(page.locator('#main-content').getByRole('alert')).toHaveCount(0)
  await expect(page.locator('.fx-mark')).toHaveCount(0)
  await toggle(page, names.ring).click()
  await expect(row(page, names.ring).getByRole('textbox').first()).toBeVisible()
  broken = false
  const nav = page.locator('nav.bottom-nav, nav.nav-tabs').filter({ visible: true }).first()
  await nav.getByRole('link', { name: 'Grupo' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Grupo' })).toBeVisible()
  await page.goBack()
  await expect(toggle(page, names.ring).locator('.fx-mark')).toContainText('Bajo para raro')
})
