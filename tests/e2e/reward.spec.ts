import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { expectTouchTargets, limitMatrix, handOff } from './fixtures/audit.ts'
import { combatServer } from './fixtures/combat.ts'
import { economyServer } from './fixtures/economy.ts'

// RYT-210: the reward sheet. It opens from the campaign search (`?do=reward`), the loot drawer and
// the end of a fight; it suggests a range from the gap to the next level, rolls the same mean with
// Rytta dice, names the magic still due and shows where each purse lands. The campaign is invented
// test data (fixtures/economy.ts); the arithmetic is unit-tested in src/features/economy/domain.
const home = `./campaign/${campaignId}`
const items = `${home}/items`

const size = (project: string) =>
  project === 'identity-mobile' ? 'mobile' : project === 'identity-tablet' ? 'tablet' : null
async function evidence(page: Page, project: string, name: string) {
  const s = size(project)
  if (s && process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `docs/evidence/RYT-210/${name}-${s}.png` })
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

async function audit(page: Page, name: string) {
  const dialog = page.getByRole('dialog', { name })
  await dialog.evaluate((node) =>
    Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
  )
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    await dialog.evaluate(
      (node) => node.querySelector('.eco-scroll')!.scrollWidth <= node.clientWidth,
    ),
  ).toBe(true)
  await expectTouchTargets(dialog, 'button:visible, a:visible, label.rw-moment, .eco-check label')
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('[role="dialog"]')
    .analyze()
  expect(axe.violations).toEqual([])
}

const digits = (text: string | null) => Number((text ?? '').replace(/[^\d]/g, ''))
const title = (es: boolean) => (es ? 'Recompensa' : 'Reward')
const sheet = (page: Page, es = true) => page.getByRole('dialog', { name: title(es) })

async function openFromSwitcher(page: Page, es: boolean) {
  await page.goto(home)
  await expect(
    page
      .locator('header')
      .getByRole('button', { name: es ? 'Buscar en la campaña' : 'Search the campaign' }),
  ).toBeVisible()
  await page.keyboard.press('Control+k')
  await page
    .getByRole('combobox', { name: es ? 'Buscar en la campaña' : 'Search the campaign' })
    .fill(es ? 'recompensa' : 'reward')
  await page
    .getByRole('option', { name: title(es) })
    .first()
    .click()
}

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-210 the DM opens the reward from the search, sees the range and rolls the dice (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(
      info,
      (language === 'es' && theme === 'default') || (language === 'en' && theme === 'parchment'),
    )
    const es = language === 'es'
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await prefer(page, language, theme)
    await identityFixture(page, { modules: ['party'], party: true })
    await economyServer({ below: true }).install(page)
    await openFromSwitcher(page, es)

    const dialog = sheet(page, es)
    await expect(dialog).toBeVisible()
    // The one-time `?do=reward` is consumed: reloading does not open it again.
    await expect(page).not.toHaveURL(/do=reward/)
    await expect(
      dialog.getByRole('radio', { name: es ? 'Combate medio' : 'Moderate fight' }),
    ).toBeChecked()
    const big = dialog.locator('.rw-big')
    await expect(big).toBeVisible()
    const middle = digits(await big.locator('span').first().textContent())
    expect(middle).toBeGreaterThan(0)
    await expect(dialog.locator('.rw-range')).toContainText(
      es ? /Entre [\d ]+ y [\d ]+ po/ : /Between [\d,]+ and [\d,]+ gp/,
    )
    await expect(dialog.locator('.rw-scale')).toHaveAttribute('aria-hidden', 'true')
    await expect(dialog.locator('.rw-caption')).toHaveText(es ? 'Lo sugerido' : 'Suggested')
    await expect(dialog.locator('.rw-basis')).toContainText(es ? /le faltan/ : /short of level 6/)
    // Magic: the lowest rarity with allotment left in the tier.
    await expect(dialog.locator('.rw-magic')).toContainText(
      es ? /Magia: quedan 2 objetos de rareza común/ : /Magic: 2 items of common rarity/,
    )
    await expect(dialog.locator('.rw-impact-row')).toHaveCount(3)
    await evidence(page, info.project.name, `reward-${language}-${theme}`)

    // A bigger moment grows the figure; unticking a character changes the split.
    await dialog.getByRole('radio', { name: es ? 'Misión mayor' : 'Major quest' }).check()
    await expect
      .poll(async () => digits(await big.locator('span').first().textContent()))
      .toBeGreaterThan(middle * 2)
    await dialog.getByRole('checkbox', { name: /Tomás/ }).uncheck()
    await expect(dialog.locator('.rw-impact-row')).toHaveCount(2)

    // The dice roll through Rytta dice (the server rolls) and the roll becomes the amount.
    await dialog.getByRole('button', { name: es ? 'Tirar' : 'Roll', exact: true }).click()
    await expect(dialog.locator('.rw-rolled')).toContainText(es ? /Tirada: / : /Rolled: /)
    await expect(dialog.locator('.rw-caption')).toHaveText(es ? 'Tirada' : 'Rolled')
    await evidence(page, info.project.name, `reward-rolled-${language}-${theme}`)
    await expect(big).toHaveAttribute('data-rolled', '')
    const rolled = digits(await big.locator('span').first().textContent())
    // The impact follows the amount being given: the roll, shared among the two ticked.
    expect(digits(await dialog.locator('.rw-impact-gain').first().textContent())).toBe(
      Math.floor(rolled / 2),
    )
    await expect(dialog.locator('.rw-range')).toContainText(es ? 'Sugerido' : 'Suggested')
    if (info.project.name.endsWith('mobile')) {
      // One row of closing actions, and a recipient still on screen with the roll showing.
      // A label may wrap with a wider system font; the buttons still share one row.
      const tops = await dialog
        .locator('.rw-buttons > *')
        .evaluateAll((nodes) => nodes.map((node) => Math.round(node.getBoundingClientRect().top)))
      expect(new Set(tops).size).toBe(1)
      const footer = (await dialog.locator('.eco-actions').boundingBox())!
      expect(footer.height).toBeLessThanOrEqual(104)
      // At least half of the first recipient, its name included, shows above the footer; the
      // list scrolls for the rest.
      const person = (await dialog.locator('.eco-check').first().boundingBox())!
      expect(person.y + person.height / 2).toBeLessThanOrEqual(footer.y + 1)
    }
    await dialog.getByRole('button', { name: es ? /^Copiar/ : /^Copy/ }).click()
    await expect(dialog.locator('.rw-copy-note')).toContainText(es ? 'Copiado' : 'Copied')
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(String(rolled))
    await dialog
      .getByRole('button', { name: es ? 'Volver a lo sugerido' : 'Back to the suggestion' })
      .click()
    await expect(big).not.toHaveAttribute('data-rolled', '')
    // The keyboard keeps its place: Enter on Roll leaves focus there, and going back lands on Roll.
    const rollButton = dialog.getByRole('button', { name: es ? 'Tirar' : 'Roll', exact: true })
    await rollButton.focus()
    await page.keyboard.press('Enter')
    const again = dialog.getByRole('button', { name: es ? 'Tirar otra vez' : 'Roll again' })
    await expect(dialog.locator('.rw-rolled')).toBeVisible()
    await expect(again).toBeFocused()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    await expect(rollButton).toBeFocused()

    await audit(page, title(es))
    // Keyboard: Escape closes the sheet and the page stays.
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    // The search is gone too: focus lands on the page, not on a vanished control.
    expect(await page.evaluate(() => document.activeElement?.tagName !== 'BODY')).toBe(true)
  })
}

test('RYT-210 above the curve there is no coin: the sheet says so and offers other rewards', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { modules: ['party'], party: true })
  await economyServer().install(page)
  await openFromSwitcher(page, true)
  const dialog = sheet(page)
  await expect(dialog.getByRole('heading', { name: /sin oro/i })).toBeVisible()
  await expect(dialog.locator('.rw-ideas li')).toHaveCount(3)
  await expect(dialog.locator('.rw-big')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Tirar' })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: /^Copiar/ })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Añadir objetos' })).toBeVisible()
  // With nothing to give, the loot is the one primary action.
  await expect(dialog.getByRole('button', { name: 'Añadir objetos' })).toHaveAttribute(
    'data-variant',
    'filled',
  )
  await evidence(page, info.project.name, 'reward-above-curve')
  await audit(page, 'Recompensa')
})

test('RYT-210 the loot drawer opens the sheet over itself; Escape closes only the sheet', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { inventory: true, party: true })
  await economyServer({ below: true }).install(page)
  await page.goto(items)
  await page.getByRole('button', { name: 'Repartir botín', exact: true }).click()
  const loot = page.getByRole('dialog', { name: 'Repartir botín' })
  // It is beside "Añadir oro", past the picker the view opens with.
  // Back stands on a phone where the key that opened the view was.
  await handOff(page)
  await loot.getByRole('button', { name: 'Volver', exact: true }).click()
  await loot.getByRole('button', { name: '¿Cuánto oro doy?' }).click()
  const dialog = sheet(page)
  await expect(dialog.locator('.rw-big')).toBeVisible()
  await evidence(page, info.project.name, 'reward-over-loot')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(loot).toBeVisible()
  // Focus returns to the button that opened the sheet.
  await expect(loot.getByRole('button', { name: '¿Cuánto oro doy?' })).toBeFocused()
  // From the loot the closing action goes back to it.
  await loot.getByRole('button', { name: '¿Cuánto oro doy?' }).click()
  await sheet(page).getByRole('button', { name: 'Volver al botín' }).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(loot).toBeVisible()
})

test('RYT-210 the end of a fight offers the reward and "Add items" opens the loot drawer', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const server = combatServer()
  await identityFixture(page, {
    party: true,
    inventory: true,
    sheet: 'complete',
    modules: ['party', 'combat'],
  })
  await server.install(page)
  await economyServer({ below: true }).install(page)
  server.seedActive()
  const id = server.encounters[0]!.id
  server.act('set_encounter_status', { target_encounter: id, new_status: 'ended' })
  await page.goto(`${home}/combat/${id}?view=console`)
  await expect(page.getByRole('region', { name: 'Resumen del combate' })).toBeVisible({
    timeout: 20_000,
  })
  await page.getByRole('button', { name: '¿Cuánto oro doy?' }).click()
  const dialog = sheet(page)
  await expect(dialog.locator('.rw-big')).toBeVisible()
  // The fight's own difficulty seeds the moment: one of the three fight choices is on.
  await expect(dialog.locator('.rw-moment input:checked')).toHaveCount(1)
  await expect(
    dialog.getByRole('radio', { name: /Combate (fácil|medio|duro)/, checked: true }),
  ).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('button', { name: '¿Cuánto oro doy?' })).toBeFocused()
  await page.getByRole('button', { name: '¿Cuánto oro doy?' }).click()
  await sheet(page).getByRole('button', { name: 'Añadir objetos' }).click()
  await expect(page.getByRole('dialog', { name: 'Repartir botín' })).toBeVisible()
})

test('RYT-210 states: the economy cannot be read, retry, and a party with nobody to pay', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { modules: ['party'], party: true })
  const server = economyServer({ failing: true, below: true })
  await server.install(page)
  await openFromSwitcher(page, true)
  const dialog = sheet(page)
  await expect(dialog.getByRole('alert')).toContainText('No se pudo leer la economía')
  await expect(dialog.getByRole('alert')).not.toContainText('No se ha cambiado nada')
  await evidence(page, info.project.name, 'reward-error')
  server.recover()
  await dialog.getByRole('button', { name: 'Reintentar' }).click()
  await expect(dialog.locator('.rw-big')).toBeVisible()
  // Nobody ticked: the figure waits for someone to receive it.
  for (const name of ['Arin', 'Bera', 'Tomás'])
    await dialog.getByRole('checkbox', { name }).uncheck()
  await expect(dialog.locator('.rw-note')).toContainText('Marca a quien la recibe')
  await expect(dialog.locator('.rw-big')).toHaveCount(0)
  await evidence(page, info.project.name, 'reward-nobody')
})

test('RYT-210 while the economy loads the sheet shows a skeleton and announces it', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { modules: ['party'], party: true })
  await economyServer({ below: true }).install(page)
  // The read never answers: the loading state stays on screen.
  await page.route('**/rpc/get_economy_snapshot', () => new Promise(() => undefined))
  await openFromSwitcher(page, true)
  const dialog = sheet(page)
  await expect(dialog.getByRole('status')).toContainText('Calculando la recompensa')
  await expect(dialog.locator('.rw-big')).toHaveCount(0)
  await evidence(page, info.project.name, 'reward-loading')
})

test('RYT-210 a campaign with no characters says so and links to the party', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { modules: ['party'], party: true })
  await economyServer({ empty: true }).install(page)
  await openFromSwitcher(page, true)
  const dialog = sheet(page)
  await expect(dialog.getByText('No hay personajes activos')).toBeVisible()
  await expect(dialog.getByText(/La recompensa se calcula/)).toHaveCount(0)
  await evidence(page, info.project.name, 'reward-no-characters')
  await dialog.getByRole('link', { name: 'Ir al grupo' }).click()
  await expect(page).toHaveURL(/\/members/)
  await expect(sheet(page)).toHaveCount(0)
})

test('RYT-210 a partial reading keeps its whole notice while the sheet scrolls', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { modules: ['party'], party: true })
  await economyServer({ below: true, partial: ['history'] }).install(page)
  await openFromSwitcher(page, true)
  const dialog = sheet(page)
  const notice = dialog.locator('.mantine-Alert-root')
  await expect(notice).toContainText('Falta leer el historial de niveles')
  const fits = await notice.evaluate((node) => node.scrollHeight <= node.clientHeight + 1)
  expect(fits).toBe(true)
  await evidence(page, info.project.name, 'reward-partial')
})

test('RYT-210 at 150% text the figure stays on one line and the formula clears its button', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { modules: ['party'], party: true })
  await economyServer({ below: true }).install(page)
  await openFromSwitcher(page, true)
  const dialog = sheet(page)
  await expect(dialog.locator('.rw-big')).toBeVisible()
  await page.addStyleTag({ content: 'html { font-size: 150% !important; }' })
  const check = async () => {
    const big = (await dialog.locator('.rw-big').boundingBox())!
    // One line: as tall as one line of the figure, never a number split over two.
    const line = await dialog
      .locator('.rw-big > span')
      .first()
      .evaluate((node) => parseFloat(getComputedStyle(node).lineHeight))
    expect(big.height).toBeLessThanOrEqual(line * 1.3)
    const formula = (await dialog.locator('.rw-dice-line').boundingBox())!
    const button = (await dialog.locator('.rw-dice > button').boundingBox())!
    const apart =
      formula.x + formula.width <= button.x + 1 ||
      formula.y + formula.height <= button.y + 1 ||
      button.y + button.height <= formula.y + 1
    expect(apart).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await check()
  await dialog.getByRole('button', { name: 'Tirar', exact: true }).click()
  await expect(dialog.locator('.rw-rolled')).toBeVisible()
  await check()
  await evidence(page, info.project.name, 'reward-rolled-150')
})
