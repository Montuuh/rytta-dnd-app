import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { economyServer } from './fixtures/economy.ts'

// RYT-208: the Treasury. Money machines and contradictions reach the command centre home; the
// panel shows findings as ledger slips with their evidence, "It is intended" with a note and its
// revoke, the charter sheet with a stale revision, and the purses, budget and allotment.
// The campaign is invented test data (fixtures/economy.ts); the rules are unit-tested in
// src/features/economy/domain.
const home = `./campaign/${campaignId}`
const panel = `${home}/members?panel=treasury`
const phone = (name: string) => name.endsWith('mobile')

async function audit(page: Page, scope = '#main-content') {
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

async function prefer(page: Page, language: string, theme: string) {
  await page.addInitScript(
    ({ language, theme }) => {
      localStorage.setItem('rytta-language', language)
      localStorage.setItem('rytta-theme', theme)
    },
    { language, theme },
  )
}

const region = (page: Page, es = true) =>
  page.getByRole('region', { name: es ? 'Tesorería' : 'Treasury' })

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-208 the DM sees the findings from the home to the slips (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(
      info,
      (language === 'es' && theme === 'default') || (language === 'en' && theme === 'parchment'),
    )
    const es = language === 'es'
    await prefer(page, language, theme)
    await identityFixture(page, { modules: ['party'] })
    const server = economyServer()
    await server.install(page)
    await page.goto(home)
    // RYT-255: Te esperan counts the money machine and the contradiction, not the notes.
    const row = page
      .getByRole('region', { name: es ? 'Te esperan' : 'Waiting for you' })
      .getByRole('link', { name: es ? '2 avisos de Tesorería' : '2 Treasury alerts' })
    await expect(row).toBeVisible()
    await row.click()
    await expect(page).toHaveURL(/panel=treasury/)
    const treasury = region(page, es)
    await expect(treasury).toBeVisible()
    await expect(
      treasury.getByRole('group', { name: /Carta económica|Economic charter/ }),
    ).toContainText(
      es ? 'Riqueza estándar, magia baja, precios ×1,2' : 'Standard wealth, low magic, prices ×1.2',
    )

    // One slip per class, with evidence and a fix written as a sentence.
    const money = treasury.getByRole('article', {
      name: es
        ? 'Bera gana 5 po por cada Poción de curación que compra y revende en El Yunque'
        : 'Bera earns 5 gp on every Poción de curación bought and resold at El Yunque',
    })
    await expect(money).toBeVisible()
    await expect(money).toContainText(
      es ? 'Máquina de dinero, sin vigilancia' : 'Money machine, unwatched',
    )
    await expect(money).toContainText(es ? 'recompra al 60 %: 30 po' : 'buys back at 60 %: 30 gp')
    // The slip's primary action is the fix; the sentence naming it lives in the fix sheet.
    const fix = money.getByRole('button', { name: es ? /^Corregir: / : /^Fix: / })
    await expect(fix).toBeVisible()
    await expect(
      money.getByRole('button', { name: es ? /^Es intencionado/ : /^It is intended/ }),
    ).toBeVisible()
    if (process.env.RYT_EVIDENCE)
      await page.screenshot({
        path: `docs/evidence/RYT-209/treasury-fix-${es ? 'es' : 'en'}-${theme}-${phone(info.project.name) ? 'mobile' : 'tablet'}.png`,
      })
    await fix.click()
    const sheet = page.getByRole('dialog').filter({ has: page.locator('.fx-sheet') })
    await expect(sheet).toContainText(
      es ? 'Baja la reventa de El Yunque al 50 %' : 'Lower El Yunque’s resale to 50 %',
    )
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    await expect(fix).toBeFocused()
    const contradiction = treasury.getByRole('article', {
      name: /Espada larga \+2: le corresponde rareza rara, no poco común|Espada larga \+2 should be rare, not uncommon/,
    })
    await expect(contradiction).toBeVisible()
    // Drift and tidying fold into one summary line; a purse's own findings sit on its row.
    await expect(
      treasury.locator('.tr-slips').getByRole('article', { name: /Arin (tiene|holds)/ }),
    ).toHaveCount(0)
    // The purse row holds one box per finding: D1 first, each with its headline and its own action.
    const purseBoxes = treasury.locator('.tr-purse-fix')
    await expect(purseBoxes.first()).toContainText(/Arin (tiene|holds)/)
    await expect(purseBoxes.nth(1)).toContainText(es ? /guarda el 78 %/ : /keeps 78 %/)
    const arinRow = treasury.getByRole('listitem').filter({ hasText: 'Arin' })
    await expect(
      arinRow.filter({ hasText: es ? /Reparte menos oro a Arin/ : /Give Arin less gold/ }),
    ).toBeVisible()
    await expect(arinRow.filter({ hasText: es ? /3\s000\spo/ : /3,000\sgp/ })).toBeVisible()
    const more = treasury.getByRole('button', { name: es ? /^Y \d+ derivas?/ : /^And \d+ drifts?/ })
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await more.click()
    await expect(more).toHaveAttribute('aria-expanded', 'true')
    await expect(
      treasury.getByRole('article', { name: /1 objeto sin precio|1 item without a price/ }),
    ).toContainText('Piedra de luna')

    // Purses on their band, the budget and the pips, each said in words.
    const arin = treasury.getByRole('meter', { name: es ? 'Bolsa de Arin' : 'Purse of Arin' })
    await expect(arin).toHaveAttribute(
      'aria-valuetext',
      es ? /Por encima: 3,8 veces/ : /Above: 3\.8 times/,
    )
    await expect(
      treasury.getByRole('meter', { name: es ? 'Bolsa de Bera' : 'Purse of Bera' }),
    ).toHaveAttribute('aria-valuetext', es ? /En su cauce/ : /On the band/)
    await expect(
      treasury.getByRole('meter', { name: es ? 'Bolsa de Tomás' : 'Purse of Tomás' }),
    ).toHaveAttribute('aria-valuetext', es ? /Por debajo/ : /Below/)
    await expect(
      treasury.getByText(es ? 'Presupuesto hasta el nivel 6' : 'Budget up to level 6'),
    ).toBeVisible()
    await expect(
      treasury.getByText(es ? /este nivel no necesita más oro/ : /this level needs no more gold/),
    ).toBeVisible()
    // The ruler only exists from 48em.
    const ruler = treasury.getByRole('img', { name: /Regla de precios|Price ruler/ })
    if (phone(info.project.name)) await expect(ruler).toBeHidden()
    else await expect(ruler).toBeVisible()
    await more.click()
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    // At rest: no hover or focus left on the toggle for the captures.
    await page.mouse.move(1, 1)
    await more.blur()
    await audit(page)
    await capture(page, info.outputPath(`treasury-${language}-${theme}.png`))
    if (process.env.RYT_EVIDENCE)
      await page.screenshot({
        fullPage: true,
        path: `docs/evidence/RYT-208/treasury-${page.viewportSize()!.width}-${theme}-${language}.png`,
      })
  })
}

/** As on a slow device: what asks for a frame now gets it before the lists are drawn again. */
const framesAtOnce = (page: Page) =>
  page.evaluate(() => {
    const frame = window.requestAnimationFrame
    const { fetch } = window
    let early = 0
    window.fetch = async (input, init) => {
      const answer = await fetch(input, init)
      if (/revoke_acknowledgement/.test(input instanceof Request ? input.url : String(input)))
        window.requestAnimationFrame = (draw) => {
          // Ten and no more: a loop that waits for the lists would never let them be drawn.
          if (++early > 10) return frame(draw)
          queueMicrotask(() => draw(performance.now()))
          return 0
        }
      return answer
    }
  })

test('RYT-208 "It is intended" keeps a finding quiet with a note, and revoking brings it back', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party'] })
  const server = economyServer()
  await server.install(page)
  await page.goto(panel)
  const treasury = region(page)
  const slip = treasury.getByRole('article', { name: /Bera gana 5 po/ })
  const intended = slip.getByRole('button', { name: /Es intencionado/ })
  await intended.focus()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Aceptar como intencionado' })
  await expect(dialog).toBeVisible()
  // Escape closes the dialog and the keyboard lands back on the slip's button.
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(intended).toBeFocused()

  await intended.click()
  await dialog.getByLabel('Nota para ti (opcional)').fill('Bera es mercader en este pueblo')
  await dialog.getByRole('button', { name: 'Aceptar', exact: true }).click()
  await expect(slip).toHaveCount(0)
  // What was accepted lives in the folded summary line.
  await treasury.getByRole('button', { name: /aceptada/ }).click()
  const accepted = treasury.getByRole('region', { name: 'Aceptados · 1' })
  await expect(accepted).toContainText('Bera gana 5 po')
  await expect(accepted).toContainText('Bera es mercader en este pueblo')
  const sent = server.calls.find((call) => call.method === 'acknowledge_finding')!
  expect(sent.body).toMatchObject({
    payload: {
      rule: 'M1',
      subject: expect.stringContaining('shop:'),
      rules_version: 1,
      note: 'Bera es mercader en este pueblo',
    },
  })

  const revoke = accepted.getByRole('button', { name: /Revocar/ })
  // The way back is never squeezed to "Rev".
  expect(await revoke.evaluate((node) => node.scrollWidth <= node.clientWidth + 1)).toBe(true)
  await framesAtOnce(page)
  await revoke.click()
  // The keyboard goes to the finding that came back, not to another one nor to the hidden heading.
  await expect(slip.getByRole('button').first()).toBeFocused()
  await expect(slip).toBeVisible()
  await expect(treasury.getByRole('region', { name: /Aceptados/ })).toHaveCount(0)
  await expect(page.getByText('Aceptación revocada: el hallazgo vuelve a la lista.')).toBeAttached()
  expect(server.calls.some((call) => call.method === 'revoke_acknowledgement')).toBe(true)
})

test('RYT-208 a finding of a purse goes back to its purse, and the keyboard with it', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party'] })
  await economyServer().install(page)
  await page.goto(panel)
  const treasury = region(page)
  const purse = treasury.locator('.tr-purse').filter({ hasText: 'Arin' })
  const name = (await purse.getByRole('article').first().getAttribute('aria-label'))!
  const finding = purse.getByRole('article', { name, exact: true })
  const intended = finding.getByRole('button', { name: /Es intencionado/ })
  await intended.click()
  const dialog = page.getByRole('dialog', { name: 'Aceptar como intencionado' })
  await dialog.getByRole('button', { name: 'Aceptar', exact: true }).click()
  await expect(finding).toHaveCount(0)
  await treasury.getByRole('button', { name: /aceptada/ }).click()
  await framesAtOnce(page)
  await treasury.getByRole('button', { name: /Revocar/ }).click()
  await expect(intended).toBeFocused()
})

/** One finding accepted and its "Revocar" in sight. */
async function acceptMoneyMachine(
  page: Page,
  onRevoke: () => Promise<boolean | void>,
  alone = false,
) {
  await identityFixture(page, { modules: ['party'] })
  const server = economyServer({ onRevoke })
  if (alone) {
    // One new Player with little gold and nothing to tidy: no other line in the fold.
    const world = server.rows()
    world.campaign = { ...world.campaign, party_level: 1, suggested_level: 1 }
    world.characters = world.characters
      .filter(({ name }) => name === 'Bera')
      .map((bera) => ({ ...bera, level: 1, gold: 100 }))
    world.definitions = world.definitions.filter(({ value_gp }) => value_gp !== null)
  }
  await server.install(page)
  await page.goto(panel)
  const treasury = region(page)
  const slip = treasury.getByRole('article', { name: /Bera gana 5 po/ })
  await slip.getByRole('button', { name: /Es intencionado/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Aceptar como intencionado' })
  await dialog.getByRole('button', { name: 'Aceptar', exact: true }).click()
  await expect(slip).toHaveCount(0)
  await treasury.locator('.tr-more-toggle').click()
  const revoke = treasury.getByRole('button', { name: /Revocar.*Bera gana 5 po/ })
  return { treasury, slip, dialog, revoke }
}

test('RYT-208 a slow revoke never takes the keyboard from whoever has gone on', async ({
  page,
}) => {
  let answer = () => {}
  const asked = new Promise<void>((resolve) => (answer = resolve))
  const { treasury, slip, dialog, revoke } = await acceptMoneyMachine(page, () => asked)
  await revoke.click()
  await treasury
    .getByRole('article', { name: /Espada larga \+2/ })
    .getByRole('button', { name: /Es intencionado/ })
    .click()
  const note = dialog.getByLabel('Nota para ti (opcional)')
  await expect(note).toBeFocused()
  await page.keyboard.type('Arin heredó ')
  answer()
  await expect(slip).toBeAttached()
  await page.waitForTimeout(500)
  await page.keyboard.type('la espada')
  await expect(note).toHaveValue('Arin heredó la espada')
})

test('RYT-208 a revoke that fails gives the keyboard back to what retries', async ({ page }) => {
  let refused = 0
  const { treasury, slip, revoke } = await acceptMoneyMachine(page, async () => {
    await new Promise((later) => setTimeout(later, 300))
    return ++refused > 1
  })
  await revoke.focus()
  await page.keyboard.press('Enter')
  await expect(treasury.getByRole('alert')).toBeVisible()
  await expect(revoke).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(slip.getByRole('button').first()).toBeFocused()
  await expect(treasury.getByRole('alert')).toHaveCount(0)
})

test('RYT-208 revoking what no rule raises any more stays at the fold and says only that', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party'] })
  await economyServer({ orphan: true }).install(page)
  await page.goto(panel)
  const treasury = region(page)
  const fold = treasury.locator('.tr-more-toggle')
  await fold.click()
  await treasury.getByRole('button', { name: /Revocar/ }).click()
  await expect(treasury.getByRole('region', { name: /Aceptados/ })).toHaveCount(0)
  await expect(fold).toBeFocused()
  await expect(treasury.locator('.tr-live')).toHaveText('Aceptación revocada.')
})

test('RYT-208 a fold closed during the revoke leaves with the keyboard in the finding', async ({
  page,
}) => {
  let answer = () => {}
  const asked = new Promise<void>((resolve) => (answer = resolve))
  const { treasury, slip, revoke } = await acceptMoneyMachine(page, () => asked, true)
  await revoke.click()
  const fold = treasury.locator('.tr-more-toggle')
  await fold.focus()
  await page.keyboard.press('Enter')
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  answer()
  await expect(slip).toBeVisible()
  await expect(fold).toHaveCount(0)
  await expect(slip.getByRole('button').first()).toBeFocused()
})

test('RYT-208 an accepted finding whose inputs moved comes back saying so', async ({ page }) => {
  await identityFixture(page, { modules: ['party'] })
  await economyServer({ changedAck: true }).install(page)
  await page.goto(panel)
  const slip = region(page).getByRole('article', { name: /Bera gana 5 po/ })
  await expect(slip).toContainText('Ha cambiado desde que lo aceptaste.')
  await expect(slip.getByRole('button', { name: /Aceptar de nuevo/ })).toBeVisible()
})

test('RYT-208 the charter sheet saves with its revision and recovers from a stale one', async ({
  page,
}, info) => {
  await identityFixture(page, { modules: ['party'] })
  const server = economyServer({ stale: true })
  await server.install(page)
  await page.goto(panel)
  const treasury = region(page)
  await treasury.getByRole('button', { name: 'Cambiar la carta económica' }).click()
  const sheet = page.getByRole('dialog', { name: 'Carta económica' })
  await expect(sheet).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Guardar la carta' })).toBeDisabled()
  await sheet.getByRole('radiogroup', { name: 'Riqueza' }).getByText('Tesoro').click()
  await sheet.getByRole('button', { name: 'Subir: Precios locales' }).click()
  await audit(page, '[role="dialog"]')
  await capture(page, info.outputPath('treasury-charter-sheet.png'))
  await sheet.getByRole('button', { name: 'Guardar la carta' }).click()
  // Another screen saved first: the sheet says so, and the DM's edits stay applied on top.
  await expect(sheet.getByRole('alert')).toContainText('Otra pantalla guardó la carta')
  await expect(
    sheet.getByRole('radiogroup', { name: 'Riqueza' }).getByRole('radio', { name: 'Tesoro' }),
  ).toBeChecked()
  await expect(sheet.getByRole('button', { name: 'Guardar la carta' })).toBeEnabled()
  await sheet.getByRole('button', { name: 'Guardar la carta' }).click()
  await expect(sheet).toHaveCount(0)
  const saves = server.calls.filter((call) => call.method === 'save_economy_charter')
  expect(saves[0]!.body).toMatchObject({
    expected_revision: 2,
    payload: { wealth_factor: 4, price_index: 1.3 },
  })
  expect(saves[1]!.body).toMatchObject({
    expected_revision: 3,
    payload: { wealth_factor: 4, price_index: 1.3 },
  })
  await expect(treasury.getByRole('group', { name: /Carta económica/ })).toContainText(
    'Riqueza de tesoro',
  )
  await expect(page.getByText('Carta guardada: los hallazgos se han recalculado.')).toBeAttached()
  // Focus returns to the control that opened the sheet.
  await expect(treasury.getByRole('button', { name: 'Cambiar la carta económica' })).toBeFocused()
})

test('RYT-208 slips that leave after a charter save keep focus on the charter control', async ({
  page,
  context,
}) => {
  await identityFixture(page, { modules: ['party'] })
  // After the charter is saved, the next read has no listings, so the shop slips leave with it.
  const server: ReturnType<typeof economyServer> = economyServer({
    extra: () =>
      server.calls.some((call) => call.method === 'save_economy_charter') ? { listings: [] } : {},
  })
  await server.install(page)
  await page.goto(panel)
  const treasury = region(page)
  const slips = treasury.locator('.tr-slip')
  await expect(slips.first()).toBeVisible()
  const before = await slips.count()
  // The DM was on a slip before going to the charter.
  await treasury.getByRole('button', { name: /^Corregir: Bera gana/ }).focus()
  const trigger = treasury.getByRole('button', { name: 'Cambiar la carta económica' })
  await trigger.focus()
  await page.keyboard.press('Enter')
  const sheet = page.getByRole('dialog', { name: 'Carta económica' })
  await sheet.getByRole('radiogroup', { name: 'Riqueza' }).getByText('Tesoro').click()
  await sheet.getByRole('button', { name: 'Guardar la carta' }).click()
  await expect(sheet).toHaveCount(0)
  await expect(trigger).toBeFocused()
  // A reconnection refetches the snapshot: the money machine leaves while focus is on the charter.
  await context.setOffline(true)
  await context.setOffline(false)
  await expect.poll(() => slips.count()).toBeLessThan(before)
  await page.waitForTimeout(1200)
  await expect(trigger).toBeFocused()
})

test('RYT-208 a sheet closed the instant it opens gives focus back to its control', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party'] })
  await economyServer().install(page)
  await page.goto(panel)
  const treasury = region(page)
  await expect(treasury.locator('.tr-slip').first()).toBeVisible()
  // Escape before the sheet's focus trap has run: in WebKit the trap could land late and the
  // sheet's removal then dropped focus on the page.
  for (const name of ['Cambiar la carta económica', 'Nuevo suceso']) {
    const trigger = treasury.getByRole('button', { name, exact: true })
    await trigger.focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await page.waitForTimeout(800)
    await expect(trigger).toBeFocused()
  }
})

test('RYT-208 a custom curve needs distinct levels', async ({ page }) => {
  await identityFixture(page, { modules: ['party'] })
  await economyServer().install(page)
  await page.goto(panel)
  await region(page).getByRole('button', { name: 'Cambiar la carta económica' }).click()
  const sheet = page.getByRole('dialog', { name: 'Carta económica' })
  // By keyboard: the switch sits at the bottom edge of the phone sheet.
  await sheet.getByRole('switch', { name: 'Usar mi propia curva' }).focus()
  await page.keyboard.press('Space')
  await expect(sheet.getByRole('group', { name: 'Punto 1 de la curva' })).toBeVisible()
  // The remove button names the point's level, not its row.
  const second = sheet.getByRole('group', { name: 'Punto 2 de la curva' })
  const level = await second.getByLabel('Nivel', { exact: true }).inputValue()
  await expect(
    second.getByRole('button', { name: `Quitar el nivel ${level} de la curva` }),
  ).toBeVisible()
  await sheet
    .getByRole('group', { name: 'Punto 2 de la curva' })
    .getByLabel('Nivel', { exact: true })
    .fill('1')
  await expect(sheet.getByText('Cada nivel solo puede aparecer una vez.')).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Guardar la carta' })).toBeDisabled()
})

test('RYT-208 an empty campaign invites the DM to act', async ({ page }, info) => {
  await identityFixture(page, { modules: ['party'] })
  await economyServer({ empty: true }).install(page)
  await page.goto(home)
  await expect(page.getByRole('link', { name: /Dinero que no cuadra/ })).toHaveCount(0)
  // Nothing pending: the Treasury is still in the campaign settings.
  await expect(page.getByRole('region', { name: 'Te esperan' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Ajustes de la campaña' }).click()
  await expect(
    page
      .getByRole('dialog', { name: 'Ajustes de la campaña' })
      .getByRole('link', { name: /Tesorería/ }),
  ).toBeVisible()
  await page.goto(panel)
  const treasury = region(page)
  await expect(treasury.getByText('Aún no hay bolsas ni precios que revisar')).toBeVisible()
  await expect(treasury.getByRole('link', { name: 'Abrir las tiendas' })).toBeVisible()
  await expect(treasury.getByRole('link', { name: 'Ir al grupo' })).toBeVisible()
  await audit(page)
  await capture(page, info.outputPath('treasury-empty.png'))
})

test('RYT-208 a failing snapshot hides the home row and offers a retry in the panel', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party'] })
  const server = economyServer({ failing: true })
  await server.install(page)
  await page.goto(home)
  await expect(page.getByRole('heading', { name: 'En la mesa' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Te esperan' })).toHaveCount(0)
  await page.goto(panel)
  const alert = region(page).getByRole('alert')
  await expect(alert).toContainText('No se pudo leer la tesorería')
  server.recover()
  await alert.getByRole('button', { name: 'Reintentar' }).click()
  await expect(region(page).getByRole('article', { name: /Bera gana 5 po/ })).toBeVisible()
})

test('RYT-208 a partial analysis says what was cut', async ({ page }) => {
  await identityFixture(page, { modules: ['party'] })
  await economyServer({ partial: ['characters', 'listings'] }).install(page)
  await page.goto(panel)
  await expect(
    region(page).getByRole('status').filter({ hasText: 'Análisis parcial' }),
  ).toContainText('los personajes y los listados de las tiendas superan el límite')
})

test('RYT-208 the charter sheet writes numbers in the interface language', async ({ page }) => {
  await prefer(page, 'en', 'default')
  await identityFixture(page, { modules: ['party'] })
  await economyServer().install(page)
  await page.goto(panel)
  await region(page, false)
    .getByRole('button', { name: /Change the economic charter/ })
    .click()
  const sheet = page.getByRole('dialog', { name: 'Economic charter' })
  await expect(sheet.getByText('×1.2')).toBeVisible()
  await expect(sheet.getByText('×1,2')).toHaveCount(0)
  await sheet.getByRole('switch', { name: /Use my own curve/ }).focus()
  await page.keyboard.press('Space')
  await expect(sheet.getByLabel('Expected gold per character').first()).toHaveValue(/^[\d,.]+$/)
  const switchBox = await sheet
    .getByRole('switch', { name: /Use my own curve/ })
    .evaluate((node) => node.closest('.mantine-Switch-root')!.getBoundingClientRect().height)
  expect(switchBox).toBeGreaterThanOrEqual(44)
})

test('RYT-208 a stale save keeps what the other screen changed and only adds the DM edits', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party'] })
  const server = economyServer({ staleOther: true })
  await server.install(page)
  await page.goto(panel)
  const treasury = region(page)
  await treasury.getByRole('button', { name: 'Cambiar la carta económica' }).click()
  const sheet = page.getByRole('dialog', { name: 'Carta económica' })
  await sheet.getByRole('button', { name: 'Subir: Precios locales' }).click()
  await sheet.getByRole('button', { name: 'Guardar la carta' }).click()
  await expect(sheet.getByRole('alert')).toContainText('Otra pantalla guardó la carta')
  // The form shows the merge: their tolerance and rewards, the DM's price index.
  await expect(
    sheet.getByRole('radiogroup', { name: 'Tolerancia' }).getByRole('radio', { name: 'Estricta' }),
  ).toBeChecked()
  await expect(sheet.getByRole('group', { name: 'Recompensas por nivel' })).toContainText('9')
  await expect(sheet.getByRole('group', { name: 'Precios locales' })).toContainText('×1,3')
  await sheet.getByRole('button', { name: 'Guardar la carta' }).click()
  await expect(sheet).toHaveCount(0)
  const saves = server.calls.filter((call) => call.method === 'save_economy_charter')
  expect(saves[1]!.body).toMatchObject({
    expected_revision: 3,
    payload: { tolerance: 'strict', rewards_per_level: 9, price_index: 1.3 },
  })
})

test('RYT-211 the Treasury gold desk opens the give, charge, reward and journal sheets', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party'], party: true })
  await economyServer().install(page)
  await page.goto(panel)
  const desk = region(page).getByRole('region', { name: 'Oro del grupo' })
  await expect(desk).toBeVisible()
  const sheets = [
    // RYT-273: giving gold is the loot cart, open on it.
    ['Dar oro', /^(Oro|Repartir botín)$/],
    ['Cobrar oro', 'Cobrar oro'],
    ['¿Cuánto oro doy?', 'Recompensa'],
    ['Diario de oro', 'Diario de oro'],
  ] as const
  for (const [action, dialog] of sheets) {
    const trigger = desk.getByRole('button', { name: action })
    await trigger.click()
    await expect(page.getByRole('dialog', { name: dialog })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: dialog })).toHaveCount(0)
  }
  await audit(page, '.tr-panel')
})
