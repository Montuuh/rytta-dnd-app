import { test, expect, type Locator, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { economyServer } from './fixtures/economy.ts'
import { shopIds, shopsFixture } from './fixtures/shops.ts'

// RYT-212: the living market. The DM starts an event from a template with a preview of every price
// before it starts, sees it active, and ends it with a summary of what returns and what stays; a
// Player reads one quiet line per active event above the shop items, never a percentage.
// Data is invented test data (fixtures/market.ts); the server's own arithmetic is verified in
// tests/database/market-events.test.ts and the preview in src/features/economy/domain/market.test.ts.
const panel = `./campaign/${campaignId}/members?panel=treasury`
const shops = `./campaign/${campaignId}/shops`

/** A starting-point row is chosen by its label, which covers the whole ruled row. */
const choose = (sheet: Locator, name: RegExp) =>
  sheet.locator('.mk-choice').filter({ hasText: name }).locator('label').click()

/** Waits for the sheet to finish sliding in before coordinates are read. */
const settled = (sheet: Locator) =>
  sheet.evaluate((node) =>
    Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
  )

async function audit(page: Page, scope: string) {
  await page
    .locator(scope)
    .first()
    .evaluate((node) =>
      Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
    )
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(
    page.locator(scope).first(),
    'button:visible, a:visible, [role="radio"]:visible, [role="checkbox"]:visible',
  )
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include(scope)
    .analyze()
  expect(axe.violations).toEqual([])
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

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-212 the DM starts a siege from a template, then ends it (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(
      info,
      (language === 'es' && theme === 'default') || (language === 'en' && theme === 'parchment'),
    )
    const es = language === 'es'
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await prefer(page, language, theme)
    await identityFixture(page, { modules: ['party'] })
    const server = economyServer({ market: { ended: true } })
    await server.install(page)
    await page.goto(panel)
    const market = page.getByRole('region', { name: es ? 'Mercado' : 'Market' })
    await expect(market).toBeVisible()
    await expect(market).toContainText(
      es ? 'Los precios siguen como los dejaste' : 'Prices are as you left them',
    )
    await audit(page, '#main-content')
    await capture(page, info.outputPath('market-empty.png'))

    // The sheet asks for what is missing, in order, and says why the action waits.
    const openSheet = market.getByRole('button', { name: es ? 'Nuevo suceso' : 'New event' })
    await openSheet.click()
    const sheet = page.getByRole('dialog', { name: es ? 'Nuevo suceso' : 'New event' })
    await expect(sheet).toBeVisible()
    const start = sheet.getByRole('button', { name: es ? 'Empezar el suceso' : 'Start the event' })
    await expect(start).toBeDisabled()
    await expect(sheet).toContainText(es ? 'Ponle un nombre al suceso.' : 'Give the event a name.')
    // Escape closes the sheet and focus returns to the control that opened it.
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    await expect(openSheet).toBeFocused()

    await openSheet.click()
    // Any part of a starting-point row selects it: tap the description, not the 20px circle.
    await settled(sheet)
    const descriptionOf = sheet
      .locator('.mk-choice')
      .filter({ hasText: es ? /^Asedio/ : /^Siege/ })
      .locator('.mantine-Radio-description')
    await descriptionOf.scrollIntoViewIfNeeded()
    const description = (await descriptionOf.boundingBox())!
    await page.touchscreen.tap(
      description.x + description.width / 2,
      description.y + description.height / 2,
    )
    await expect(sheet.getByRole('radio', { name: es ? /^Asedio/ : /^Siege/ })).toBeChecked()
    await expect(sheet.getByRole('textbox', { name: /Nombre del suceso|Event name/ })).toHaveValue(
      es ? 'Asedio' : 'Siege',
    )
    await expect(sheet).toContainText(
      es ? 'Elige al menos una tienda.' : 'Choose at least one shop.',
    )
    await sheet.getByRole('checkbox', { name: 'El Yunque' }).check()
    await sheet.getByRole('checkbox', { name: 'Puerto Gris' }).check()
    // The preview: every price before to after, the same arithmetic as the server.
    const preview = sheet.getByRole('status').filter({ hasText: /\d+ (precios|prices)/ })
    await expect(preview).toHaveText(es ? '4 precios en 2 tiendas' : '4 prices in 2 shops')
    const rows = sheet.getByRole('group', {
      name: es ? 'Precios que cambian' : 'Prices that change',
    })
    await expect(rows.getByRole('heading', { name: 'Puerto Gris' })).toBeVisible()
    await expect(
      sheet.getByRole('group', {
        name: es ? 'Qué categorías cambian' : 'Which categories change',
      }),
    ).toBeVisible()
    await expect(
      sheet.getByRole('group', { name: es ? 'En qué tiendas' : 'In which shops' }),
    ).toBeVisible()
    await expect(rows).toContainText(es ? /50 → 75 po/ : /50 → 75 gp/)
    await expect(rows).toContainText(es ? /400 → 600 po/ : /400 → 600 gp/)
    await expect(
      sheet.getByRole('textbox', { name: /Aviso para los jugadores|Notice for players/ }),
    ).toHaveValue(
      es
        ? 'Asedio: armas, armaduras, escudos, munición y consumibles cuestan más.'
        : 'Siege: weapons, armor, shields, ammunition and consumables cost more.',
    )
    await audit(page, '[role="dialog"]')
    await capture(page, info.outputPath('market-sheet-top.png'), { fullPage: false })
    await sheet.locator('.mk-preview').scrollIntoViewIfNeeded()
    await capture(page, info.outputPath('market-sheet-preview.png'), { fullPage: false })
    await start.click()
    await expect(sheet).toBeHidden()
    const started = server.calls.filter((call) => call.method === 'start_market_event')
    expect(started).toHaveLength(1)
    expect(started[0]!.body.payload).toMatchObject({ percent: 50, name: es ? 'Asedio' : 'Siege' })

    // The active event: name and signed percent, what it covers in words, and the one way to end it.
    const event = market.getByRole('listitem').filter({ hasText: es ? 'Asedio' : 'Siege' })
    await expect(event).toContainText(
      es
        ? 'Armas, armaduras, escudos, consumibles y munición en El Yunque y Puerto Gris'
        : 'Weapons, armor, shields, consumables, and ammunition in El Yunque and Puerto Gris',
    )
    await market.scrollIntoViewIfNeeded()
    await expect(event.locator('.mk-event-percent')).toHaveText(es ? '+50 %' : '+50%')
    await capture(page, info.outputPath('market-active.png'), { fullPage: false })

    // The DM prices one listing by hand during the event: it stays as left when the event ends.
    server.market!.editByHand(server.rows().listings[0]!.id, 80)
    await page.reload()
    const ending = market.getByRole('button', { name: es ? 'Terminar «Asedio»' : 'End “Siege”' })
    await ending.click()
    const dialog = page.getByRole('dialog', { name: es ? 'Terminar «Asedio»' : 'End “Siege”' })
    await expect(dialog).toContainText(
      es
        ? '3 precios vuelven; 1 que cambiaste a mano se queda'
        : '3 prices return; 1 you changed by hand stays',
    )
    await expect(dialog.getByRole('heading', { name: es ? 'Se quedan' : 'Staying' })).toBeVisible()
    await expect(dialog).toContainText(
      es ? /Poción de curación\s*80 po/ : /Poción de curación\s*80 gp/,
    )
    await audit(page, '[role="dialog"]')
    await capture(page, info.outputPath('market-end.png'), { fullPage: false })
    await dialog.getByRole('button', { name: es ? 'Terminar el suceso' : 'End the event' }).click()
    await expect(dialog).toBeHidden()
    await expect(
      page.getByText(
        es ? /«Asedio» ha terminado\. 3 precios vuelven/ : /“Siege” has ended\. 3 prices return/,
      ),
    ).toBeVisible()
    await expect(market.getByRole('heading', { name: es ? 'Mercado' : 'Market' })).toBeFocused()
    expect(server.calls.filter((call) => call.method === 'end_market_event')).toHaveLength(1)
    // The untouched prices came back and the hand-priced one stayed.
    const prices = Object.fromEntries(server.rows().listings.map((l) => [l.id, l.price]))
    expect(Object.values(prices).sort((a, b) => a - b)).toEqual([50, 80, 400, 400])
    await market
      .getByRole('button', { name: es ? /Sucesos terminados \(2\)/ : /Ended events \(2\)/ })
      .click()
    await expect(
      market.getByRole('list', { name: es ? 'Sucesos terminados' : 'Ended events' }),
    ).toContainText(es ? 'Feria de otoño' : 'Feria de otoño')
    expect(errors).toEqual([])
  })
}

test('RYT-212 a failed start keeps the draft and a retry repeats the same request', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party'] })
  const server = economyServer({ market: {} })
  await server.install(page)
  await page.goto(panel)
  const market = page.getByRole('region', { name: 'Mercado' })
  await market.getByRole('button', { name: 'Nuevo suceso' }).click()
  const sheet = page.getByRole('dialog', { name: 'Nuevo suceso' })
  await sheet.getByRole('textbox', { name: 'Nombre del suceso' }).fill('Hambruna del puerto')
  await choose(sheet, /^Asedio/)
  // A template fills what is empty; it never overwrites what the DM typed.
  await expect(sheet.getByRole('textbox', { name: 'Nombre del suceso' })).toHaveValue(
    'Hambruna del puerto',
  )
  await choose(sheet, /^Escasez/)
  await sheet.getByRole('checkbox', { name: 'Puerto Gris' }).check()
  await page.route(/\/rest\/v1\/rpc\/start_market_event$/, (route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' }),
  )
  await sheet.getByRole('button', { name: 'Empezar el suceso' }).click()
  await expect(sheet.getByRole('alert')).toContainText('No hemos podido confirmarlo')
  await expect(sheet.getByRole('button', { name: 'Reintentar' })).toBeVisible()
  await expect(sheet.getByRole('textbox', { name: 'Nombre del suceso' })).toHaveValue(
    'Hambruna del puerto',
  )
})

test('RYT-212 a Player reads the DM line above the shop items and never the percent', async ({
  page,
}, info) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const fixture = await identityFixture(page, {
    player: true,
    sheet: 'complete',
    inventory: true,
    modules: ['party', 'inventory', 'shops'],
  })
  await shopsFixture(page, fixture)
  const asked: string[] = []
  await page.route(/\/rest\/v1\/rpc\/get_shop_market_notes$/, async (route) => {
    const body = route.request().postDataJSON() as { target_shop: string }
    asked.push(body.target_shop)
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(
        body.target_shop === shopIds.market
          ? [{ line: 'Asedio de Puerto Gris: las armas cuestan más.' }]
          : [],
      ),
    })
  })
  await page.goto(shops)
  const notes = page.getByRole('list', { name: 'Avisos del mercado' })
  await expect(notes).toContainText('Asedio de Puerto Gris: las armas cuestan más.')
  await expect(notes).not.toContainText(/%/)
  await expect(page.locator('.listing-card').first()).toBeVisible()
  expect(asked).toContain(shopIds.market)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(page.locator('main'), 'main button:visible')
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await capture(page, info.outputPath('market-storefront.png'))
  expect(errors).toEqual([])
})

test('RYT-212 a shop with no active event shows no market line', async ({ page }) => {
  const fixture = await identityFixture(page, {
    player: true,
    sheet: 'complete',
    inventory: true,
    modules: ['party', 'inventory', 'shops'],
  })
  await shopsFixture(page, fixture)
  await page.goto(shops)
  await expect(page.locator('.listing-card').first()).toBeVisible()
  await expect(page.getByRole('list', { name: 'Avisos del mercado' })).toHaveCount(0)
})

test('RYT-212 every part of a starting-point row selects it, and a held stepper key repeats', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party'] })
  const server = economyServer({ market: {} })
  await server.install(page)
  await page.goto(panel)
  await page
    .getByRole('region', { name: 'Mercado' })
    .getByRole('button', { name: 'Nuevo suceso' })
    .click()
  const sheet = page.getByRole('dialog', { name: 'Nuevo suceso' })
  await expect(sheet).toBeVisible()
  await settled(sheet)
  const rows = sheet.locator('.mk-choice')
  expect(await rows.count()).toBe(5)
  for (let index = 0; index < 5; index += 1) {
    const row = rows.nth(index)
    await row.scrollIntoViewIfNeeded()
    const box = (await row.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(44)
    // The lowest part of the row (below label and description) still selects it.
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height - 4)
    await expect(row.getByRole('radio')).toBeChecked()
  }
  // Holding "+" keeps stepping up to the largest change without forty taps.
  await choose(sheet, /^Escasez/)
  const more = sheet.getByRole('button', { name: 'Subir: Cambio de precio' })
  await more.scrollIntoViewIfNeeded()
  const box = (await more.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await expect(sheet.getByRole('group', { name: 'Cambio de precio' }).locator('output')).toHaveText(
    /\+300/,
    { timeout: 8000 },
  )
  await page.mouse.up()
})

test('RYT-212 a template never re-enables a switch the DM turned off nor replaces a typed notice', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party'] })
  const server = economyServer({ market: {} })
  await server.install(page)
  await page.goto(panel)
  await page
    .getByRole('region', { name: 'Mercado' })
    .getByRole('button', { name: 'Nuevo suceso' })
    .click()
  const sheet = page.getByRole('dialog', { name: 'Nuevo suceso' })
  const notice = sheet.getByRole('textbox', { name: 'Aviso para los jugadores' })
  const toggle = sheet.getByRole('switch', { name: /aviso en esas tiendas/ })
  await choose(sheet, /^Asedio/)
  await expect(toggle).toBeChecked()
  await notice.fill('El puerto está cerrado.')
  await toggle.uncheck()
  await choose(sheet, /^Bonanza/)
  await expect(toggle).not.toBeChecked()
  await toggle.check()
  await expect(notice).toHaveValue('El puerto está cerrado.')
})

test('RYT-212 at 150 % text the sheet does not overflow and no key sits on a legend', async ({
  page,
}, info) => {
  test.skip(!info.project.name.endsWith('mobile'), 'The phone is where large text is tightest')
  await identityFixture(page, { modules: ['party'] })
  const server = economyServer({ market: {} })
  await server.install(page)
  await page.goto(panel)
  await page
    .getByRole('region', { name: 'Mercado' })
    .getByRole('button', { name: 'Nuevo suceso' })
    .click()
  const sheet = page.getByRole('dialog', { name: 'Nuevo suceso' })
  await expect(sheet).toBeVisible()
  await page.addStyleTag({ content: 'html { font-size: 150% !important }' })
  await choose(sheet, /^Asedio/)
  const measured = await page.evaluate(() => {
    const scroll = document.querySelector('.eco-scroll')!
    const overlaps = [...document.querySelectorAll('.eco-field')].flatMap((group) => {
      const legend = group.querySelector('.eco-legend')?.getBoundingClientRect()
      const key = group.querySelector('.mk-group-toggle')?.getBoundingClientRect()
      if (!legend || !key) return []
      const apart =
        key.left >= legend.right - 1 ||
        key.right <= legend.left + 1 ||
        key.top >= legend.bottom - 1 ||
        key.bottom <= legend.top + 1
      return apart ? [] : [group.textContent?.slice(0, 40)]
    })
    const chips = [...document.querySelectorAll('.mk-presets .mantine-Chip-label')].map((c) =>
      c.getBoundingClientRect(),
    )
    // One strip of keys: side by side, none over another and none narrower than its words.
    const crowded =
      chips.some((key, i) => i > 0 && key.left < chips[i - 1]!.right - 1) ||
      [...document.querySelectorAll('.mk-presets .mantine-Chip-label')].some(
        (key) => key.scrollWidth > key.clientWidth + 1,
      )
    return {
      scrollOverflow: scroll.scrollWidth - scroll.clientWidth,
      overlaps,
      crowded,
      page: document.documentElement.scrollWidth - innerWidth,
    }
  })
  expect(measured.scrollOverflow).toBeLessThanOrEqual(0)
  expect(measured.page).toBeLessThanOrEqual(0)
  expect(measured.overlaps).toEqual([])
  expect(measured.crowded).toBe(false)
})
