import { test, expect, type Locator, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { capture, clippedLabels, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { enterPlayerView, playerChoice, settlePlayerView } from './fixtures/player-view.ts'

// RYT-246: a new campaign is ready to play. Runs at 390px and 820px on the identity fixture.
const evidence = 'docs/evidence/ui-review/ryt-246'
const newCampaign = '20000000-0000-4000-8000-000000000004'

const createButton = (page: Page, es = true) =>
  page
    .locator('main')
    .getByRole('button', { name: es ? 'Crear campaña' : 'Create campaign', exact: true })
const dialogOf = (page: Page, es = true) =>
  page.getByRole('dialog', { name: es ? 'Nueva campaña' : 'New campaign' })

async function settle(dialog: Locator) {
  await dialog.evaluate((node) =>
    Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
  )
}

/** Axe on the dialog, no sideways scroll, 44px targets and one filled action. */
async function audit(page: Page) {
  const dialog = page.getByRole('dialog')
  await settle(dialog)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(
    dialog,
    'button:visible, [role="radio"]:visible, .mantine-Switch-body:visible',
  )
  const filled = await dialog
    .locator('.mantine-Button-root:visible')
    .evaluateAll(
      (buttons) =>
        buttons.filter((button) => (button.getAttribute('data-variant') ?? 'filled') === 'filled')
          .length,
    )
  expect(filled).toBe(1)
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('[role="dialog"]')
    .analyze()
  expect(axe.violations).toEqual([])
}

async function openCreate(page: Page, es = true) {
  await page.goto('./')
  await createButton(page, es).click()
  const dialog = dialogOf(page, es)
  await expect(dialog).toBeVisible()
  const name = dialog.getByLabel(es ? 'Nombre de la campaña' : 'Campaign name')
  await expect(name).toBeFocused()
  return { dialog, name }
}

const createCalls = (f: Awaited<ReturnType<typeof identityFixture>>) =>
  f.calls.filter((call) => call.method === 'create_campaign_with_content')

// ---------------------------------------------------------------------------------------------
// Creating a campaign (slice S3): two steps, presets, content, basic gear, landing inside.
// ---------------------------------------------------------------------------------------------

test('RYT-246 creates in two steps by touch; Esencial shows Players three modules', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const f = await identityFixture(page, { empty: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { dialog, name } = await openCreate(page)
  await expect(dialog.getByText('1 de 2', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Tu campaña', level: 3 })).toBeVisible()
  await name.fill('La Torre de Ceniza')
  await dialog.getByLabel('Descripción (opcional)').fill('Una torre que arde sin consumirse.')

  // Eight painted covers, one already chosen; each radio is named by its place.
  const covers = dialog.getByRole('radiogroup', { name: 'Portada' })
  await expect(covers.getByRole('radio')).toHaveCount(8)
  await expect(covers.locator('[role="radio"][aria-checked="true"]')).toHaveCount(1)
  await covers.getByRole('radio', { name: 'Costa', exact: true }).tap()
  await expect(covers.getByRole('radio', { name: 'Costa', exact: true })).toBeChecked()
  await audit(page)
  // Only the first step's action is filled: Next, never Create.
  await expect(dialog.getByRole('button', { name: 'Crear campaña', exact: true })).toHaveCount(0)

  await dialog.getByRole('button', { name: 'Siguiente', exact: true }).tap()
  await expect(dialog.getByText('2 de 2', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Tu mesa', level: 3 })).toBeFocused()
  const players = dialog.getByRole('radiogroup', { name: 'Lo que verán tus jugadores' })
  await expect(players.getByRole('radio', { name: /Mesa completa/ })).toBeChecked()
  await expect(players.getByRole('radio', { name: /Mesa completa/ })).toContainText(
    'Los ocho módulos',
  )
  await players.getByRole('radio', { name: /Esencial/ }).tap()
  await expect(players.getByRole('radio', { name: /Esencial/ })).toContainText(
    'Grupo, Inventario y Combate',
  )
  await expect(dialog.getByRole('group', { name: 'A medida' })).toHaveCount(0)
  // The basic gear is on; the number of items the chosen packs bring is its own muted line.
  const basic = dialog.getByRole('switch', { name: 'Empezar con el equipo básico', exact: true })
  await expect(basic).toHaveAccessibleDescription(
    /^\d+ objetos comunes de tus paquetes, sin tesoros$/,
  )
  await expect(basic).toBeChecked()
  await audit(page)

  await dialog.getByRole('button', { name: 'Crear campaña', exact: true }).tap()
  // Inside the new campaign, not back on the hub.
  await expect(page).toHaveURL(new RegExp(`/campaign/${newCampaign}$`))
  await expect(
    page.locator('header').getByText('La Torre de Ceniza', { exact: true }),
  ).toBeVisible()
  const sent = createCalls(f)
  expect(sent).toHaveLength(1)
  expect(sent[0]!.body).toMatchObject({
    campaign_name: 'La Torre de Ceniza',
    campaign_description: 'Una torre que arde sin consumirse.',
    modules: ['party', 'inventory', 'combat'],
    cover: 'coast',
    basic_items: true,
    item_language: 'es',
  })
  expect(String(sent[0]!.body.request_id)).toMatch(/^[0-9a-f-]{36}$/)
  expect(f.campaignStart.startOf(newCampaign)?.starter_count).toBeGreaterThan(0)

  // The Player view of the new campaign shows exactly the three modules of Esencial.
  await enterPlayerView(page, null)
  const nav = page.getByRole('navigation', { name: 'Navegación principal' })
  for (const module of ['Grupo', 'Inventario', 'Combate'])
    await expect(nav.getByText(module, { exact: true })).toBeVisible()
  for (const module of ['Tiendas', 'Misiones', 'Crónicas', 'Mesa', 'Glosario'])
    await expect(nav.getByText(module, { exact: true })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('RYT-246 keyboard: both steps, A medida, the basic gear off', async ({ page }) => {
  const f = await identityFixture(page, { empty: true })
  await page.goto('./')
  await createButton(page).focus()
  await page.keyboard.press('Enter')
  const dialog = dialogOf(page)
  const name = dialog.getByLabel('Nombre de la campaña')
  await expect(name).toBeFocused()
  // Enter on an empty name stays on the first step and says why, in Spanish.
  await page.keyboard.press('Enter')
  await expect(dialog.getByText('Escribe un nombre de entre 1 y 100 caracteres.')).toBeVisible()
  await expect(dialog.getByText('1 de 2', { exact: true })).toBeVisible()
  await page.keyboard.type('Mesa de pruebas')
  // Name, description, then the covers as one stop; the arrows move the choice.
  await page.keyboard.press('Tab')
  await expect(dialog.getByLabel('Descripción (opcional)')).toBeFocused()
  await page.keyboard.press('Tab')
  const covers = dialog.getByRole('radiogroup', { name: 'Portada' })
  const checked = covers.locator('[role="radio"][aria-checked="true"]')
  await expect(checked).toBeFocused()
  // Every cover is reached with the arrows: each press moves focus and choice together.
  const seen = new Set<string | null>()
  for (let press = 0; press < 8; press++) {
    await page.keyboard.press('ArrowRight')
    await expect(checked).toBeFocused()
    seen.add(await checked.getAttribute('aria-label'))
  }
  expect(seen.size).toBe(8)
  await page.keyboard.press('ArrowLeft')
  const cover = await checked.getAttribute('aria-label')
  // Back out and in again: Tab lands on the chosen cover, not the first one.
  await page.keyboard.press('Shift+Tab')
  await expect(dialog.getByLabel('Descripción (opcional)')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(checked).toBeFocused()
  expect(await checked.getAttribute('aria-label')).toBe(cover)
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: 'Siguiente', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')

  // Step 2 starts at its heading; the presets are one stop and the arrows choose.
  await expect(dialog.getByRole('heading', { name: 'Tu mesa', level: 3 })).toBeFocused()
  await page.keyboard.press('Tab')
  const players = dialog.getByRole('radiogroup', { name: 'Lo que verán tus jugadores' })
  await expect(players.getByRole('radio', { name: /Mesa completa/ })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(players.getByRole('radio', { name: /Esencial/ })).toBeChecked()
  await page.keyboard.press('ArrowDown')
  const custom = players.getByRole('radio', { name: /A medida/ })
  await expect(custom).toBeChecked()
  // A medida opens the eight switches in place, starting from what Esencial turned on.
  const switches = dialog.getByRole('group', { name: 'A medida' })
  await expect(switches.getByRole('switch')).toHaveCount(8)
  await expect(custom).toContainText('3 de 8 módulos')
  // Grouped by moment as in Settings: En la mesa first (Grupo, Combate, Mesa).
  await expect(switches.getByRole('group', { name: 'En la mesa' }).getByRole('switch')).toHaveCount(
    3,
  )
  await page.keyboard.press('Tab')
  await expect(switches.getByRole('switch', { name: 'Grupo' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(switches.getByRole('switch', { name: 'Combate' })).toBeFocused()
  await page.keyboard.press('Tab')
  const table = switches.getByRole('switch', { name: 'Mesa' })
  await expect(table).toBeFocused()
  await page.keyboard.press('Space')
  await expect(table).toBeChecked()
  await expect(custom).toContainText('4 de 8 módulos')
  await audit(page)
  // The basic gear goes off from the keyboard.
  const basic = dialog.getByRole('switch', { name: /^Empezar con el equipo básico/ })
  await basic.focus()
  await page.keyboard.press('Space')
  await expect(basic).not.toBeChecked()
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: 'Atrás', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: 'Crear campaña', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(page).toHaveURL(new RegExp(`/campaign/${newCampaign}$`))
  const body = createCalls(f)[0]!.body
  expect(body.modules).toEqual(['party', 'inventory', 'combat', 'tabletop'])
  expect(body.basic_items).toBe(false)
  const coverKey = {
    Ciudad: 'city',
    Costa: 'coast',
    Desierto: 'desert',
    Bosque: 'forest',
    Hielo: 'frost',
    Montañas: 'mountains',
    Pantano: 'swamp',
    Subsuelo: 'underdark',
  }[cover!]
  expect(body.cover).toBe(coverKey)
  // Without the basic gear the storeroom starts empty and there is nothing to undo.
  expect(f.campaignStart.startOf(newCampaign)).toMatchObject({
    starter_count: 0,
    starter_notice: 'closed',
  })
})

test('RYT-246 Escape and Back at each step', async ({ page }) => {
  await identityFixture(page, { empty: true })
  const { dialog, name } = await openCreate(page)
  const hub = page.url()
  const create = createButton(page)
  // Step 1: Back closes the dialog and the page stays.
  await page.goBack()
  await expect(dialog).toHaveCount(0)
  expect(page.url()).toBe(hub)
  // Step 1: Escape closes it and gives focus back.
  await create.click()
  await expect(name).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(create).toBeFocused()

  // Step 2: Back returns to step 1 with everything typed; Back again closes.
  await create.click()
  await name.fill('Las Minas de Fandel')
  await dialog.getByRole('button', { name: 'Siguiente', exact: true }).click()
  await expect(dialog.getByText('2 de 2', { exact: true })).toBeVisible()
  await dialog.getByRole('radio', { name: /Esencial/ }).click()
  await page.goBack()
  await expect(dialog.getByText('1 de 2', { exact: true })).toBeVisible()
  await expect(name).toHaveValue('Las Minas de Fandel')
  await dialog.getByRole('button', { name: 'Siguiente', exact: true }).click()
  // The choice made on step 2 is still there.
  await expect(dialog.getByRole('radio', { name: /Esencial/ })).toBeChecked()
  // The Atrás button does the same as Back.
  await dialog.getByRole('button', { name: 'Atrás', exact: true }).click()
  await expect(dialog.getByRole('heading', { name: 'Tu campaña', level: 3 })).toBeFocused()
  await dialog.getByRole('button', { name: 'Siguiente', exact: true }).click()
  // Step 2: Escape closes the dialog and leaves no history entry behind.
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(create).toBeFocused()
  expect(page.url()).toBe(hub)
  await expect
    .poll(() => page.evaluate(() => JSON.stringify(history.state)))
    .not.toContain('ryttaOverlays')
  // Opening again starts afresh.
  await create.click()
  await expect(name).toHaveValue('')
  await expect(dialog.getByText('1 de 2', { exact: true })).toBeVisible()
  await name.fill('Otra mesa')
  await dialog.getByRole('button', { name: 'Siguiente', exact: true }).click()
  await page.goBack()
  await expect(dialog.getByText('1 de 2', { exact: true })).toBeVisible()
  await page.goBack()
  await expect(dialog).toHaveCount(0)
  expect(page.url()).toBe(hub)
  await expect(page.getByRole('heading', { name: 'Mis campañas', level: 1 })).toBeVisible()
})

test('RYT-246 a failed create keeps everything; the retry and a double tap create once', async ({
  page,
}) => {
  const f = await identityFixture(page, { empty: true })
  let fail = true
  await page.route('**/rest/v1/rpc/create_campaign_with_content', async (route) => {
    if (fail) return route.fulfill({ status: 500, body: '{}' })
    // A slow answer: the second tap lands while the first request is in flight.
    await new Promise((resolve) => setTimeout(resolve, 600))
    return route.fallback()
  })
  const sent: { request_id?: string }[] = []
  page.on('request', (request) => {
    if (request.url().includes('/rpc/create_campaign_with_content'))
      sent.push(request.postDataJSON() as { request_id?: string })
  })
  const { dialog, name } = await openCreate(page)
  await name.fill('La Costa Hundida')
  await dialog.getByRole('button', { name: 'Siguiente', exact: true }).click()
  await dialog.getByRole('radio', { name: /A medida/ }).click()
  await dialog
    .getByRole('group', { name: 'A medida' })
    .getByRole('switch', { name: 'Glosario' })
    .click()
  const submit = dialog.getByRole('button', { name: 'Crear campaña', exact: true })
  await submit.click()
  const alert = dialog.getByRole('alert')
  // Creating is one transaction: the line says nothing was created, not that something may exist.
  await expect(alert).toHaveText(
    'No se creó la campaña. Comprueba la conexión y vuelve a intentarlo.',
  )
  // Nothing typed or chosen is lost.
  await expect(dialog.getByText('2 de 2', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('radio', { name: /A medida/ })).toBeChecked()
  await expect(dialog.getByRole('radio', { name: /A medida/ })).toContainText('7 de 8 módulos')
  await audit(page)
  await capture(page, `${evidence}/create-failed-${test.info().project.name}.png`)
  fail = false
  await submit.dblclick()
  await expect(page).toHaveURL(new RegExp(`/campaign/${newCampaign}$`))
  await expect(page.locator('header').getByText('La Costa Hundida', { exact: true })).toBeVisible()
  // One failed request and one more for the retry, with the same request id: one campaign.
  expect(sent).toHaveLength(2)
  expect(sent[1]!.request_id).toBe(sent[0]!.request_id)
  expect(createCalls(f)).toHaveLength(1)
  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'La Costa Hundida' })).toHaveCount(1)
})

for (const language of ['es', 'en'] as const)
  test(`RYT-246 the name is checked in the app's language (${language})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es')
    const es = language === 'es'
    await page.addInitScript((value) => localStorage.setItem('rytta-language', value), language)
    await identityFixture(page, { empty: true })
    const { dialog } = await openCreate(page, es)
    await dialog.getByRole('button', { name: es ? 'Siguiente' : 'Next', exact: true }).click()
    await expect(
      dialog.getByText(
        es ? 'Escribe un nombre de entre 1 y 100 caracteres.' : 'Enter a name of 1–100 characters.',
      ),
    ).toBeVisible()
    await expect(dialog.getByText(es ? '1 de 2' : '1 of 2', { exact: true })).toBeVisible()
  })

test('RYT-246 the content row opens the packs in place; no items means no switch', async ({
  page,
}) => {
  const f = await identityFixture(page, { empty: true })
  const { dialog, name } = await openCreate(page)
  await name.fill('Sin objetos')
  await dialog.getByRole('button', { name: 'Siguiente', exact: true }).click()
  // One quiet line; its toggle reads Cerrar while the packs are open.
  await expect(dialog.getByRole('status').filter({ hasText: 'Contenido:' })).toHaveText(
    'Contenido: SRD y Rytta · Objetos básicos',
  )
  const change = dialog.getByRole('button', { name: 'Cambiar', exact: true })
  await expect(change).toHaveAttribute('aria-expanded', 'false')
  await change.click()
  const close = dialog.getByRole('button', { name: 'Cerrar', exact: true })
  await expect(close).toHaveAttribute('aria-expanded', 'true')
  const items = dialog.getByRole('group', { name: 'Objetos' })
  // The packs are read when the row opens: without them there is nothing to untick.
  await expect(items.getByRole('checkbox')).toHaveCount(2)
  for (const box of await items.getByRole('checkbox').all()) await box.uncheck()
  // The chosen packs bring no items: one line replaces the switch.
  await expect(dialog.getByText('Tus paquetes no traen objetos')).toBeVisible()
  await expect(dialog.getByRole('switch', { name: /equipo básico/ })).toHaveCount(0)
  await audit(page)
  await dialog.getByRole('button', { name: 'Crear campaña', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/campaign/${newCampaign}$`))
  const body = createCalls(f)[0]!.body
  expect(body.basic_items).toBe(false)
  expect((body.chosen as { category: string }[]).some((c) => c.category === 'items')).toBe(false)
})

test('RYT-246 a refused create says so in its own words', async ({ page }) => {
  await identityFixture(page, { empty: true })
  await page.route('**/rest/v1/rpc/create_campaign_with_content', (route) =>
    route.fulfill({ status: 400, json: { message: 'Invalid request' } }),
  )
  const { dialog, name } = await openCreate(page)
  await name.fill('La Costa Hundida')
  await dialog.getByRole('button', { name: 'Siguiente', exact: true }).click()
  // From the keyboard: Enter on Crear campaña; the message takes focus and Enter retries.
  const submit = dialog.getByRole('button', { name: 'Crear campaña', exact: true })
  await submit.focus()
  await page.keyboard.press('Enter')
  const alert = dialog.getByRole('alert')
  await expect(alert).toHaveText(
    'No se creó la campaña: el servidor no aceptó estos datos. Revisa el nombre y lo elegido.',
  )
  await expect(alert).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(dialog.getByRole('button', { name: 'Atrás', exact: true })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(submit).toBeFocused()
  await capture(page, `${evidence}/create-refused-${test.info().project.name}.png`)
  await dialog.getByRole('button', { name: 'Atrás', exact: true }).click()
  await expect(name).toHaveValue('La Costa Hundida')
})

test('RYT-246 A medida with all eight on reads as Mesa completa', async ({ page }) => {
  await identityFixture(page, { empty: true })
  const { dialog, name } = await openCreate(page)
  await name.fill('La Costa Hundida')
  await dialog.getByRole('button', { name: 'Siguiente', exact: true }).click()
  const players = dialog.getByRole('radiogroup', { name: 'Lo que verán tus jugadores' })
  await players.getByRole('radio', { name: /A medida/ }).click()
  // Tapped over Mesa completa: A medida is chosen, with the eight on.
  await expect(players.getByRole('radio', { name: /A medida/ })).toBeChecked()
  await expect(players.getByRole('radio', { name: /A medida/ })).toContainText('8 de 8 módulos')
  const switches = dialog.getByRole('group', { name: 'A medida' })
  const glossary = switches.getByRole('switch', { name: 'Glosario' })
  await glossary.click()
  await expect(players.getByRole('radio', { name: /A medida/ })).toContainText('7 de 8 módulos')
  // Back to all eight: the switches add up to Mesa completa, and they stay open.
  await glossary.click()
  await expect(players.getByRole('radio', { name: /Mesa completa/ })).toBeChecked()
  await expect(glossary).toBeVisible()
  await players.getByRole('radio', { name: /Esencial/ }).click()
  await expect(switches).toHaveCount(0)
})

test('RYT-246 at 150% text no label of either step is cut', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('mobile'), '150% text is checked at 390px')
  await identityFixture(page, { empty: true })
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '150%'
    })
  })
  const { dialog, name } = await openCreate(page)
  const check = async () => {
    await settle(dialog)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(await clippedLabels(dialog, 'button:visible')).toEqual([])
    // Every visible text of the dialog fits its box sideways.
    const cut = await dialog.evaluate((node) =>
      [...node.querySelectorAll<HTMLElement>('label, span, p, h2, h3')]
        .filter((el) => el.offsetParent && el.textContent?.trim())
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .filter((el) => getComputedStyle(el).overflow !== 'visible')
        .map((el) => el.textContent?.trim()),
    )
    expect(cut).toEqual([])
  }
  await name.fill('Las Crónicas de la Marca del Este')
  await check()
  await capture(page, `${evidence}/text150-step1-${info.project.name}.png`)
  await dialog.getByRole('button', { name: 'Siguiente', exact: true }).click()
  await dialog.getByRole('radio', { name: /A medida/ }).click()
  await check()
  await capture(page, `${evidence}/text150-step2-${info.project.name}.png`)
})

// The hub card shows the cover chosen at creation (older campaigns keep a derived one).
test('RYT-246 the cover chosen at creation shows on the hub card', async ({ page }) => {
  await identityFixture(page, { empty: true })
  const { dialog, name } = await openCreate(page)
  await name.fill('La Torre de Ceniza')
  await dialog.getByRole('radio', { name: 'Pantano', exact: true }).click()
  await dialog.getByRole('button', { name: 'Siguiente', exact: true }).click()
  await dialog.getByRole('button', { name: 'Crear campaña', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/campaign/${newCampaign}$`))
  await page.goto('./')
  const card = page.locator('.campaign-card').filter({ hasText: 'La Torre de Ceniza' })
  await expect(card.locator('.hub-cover img')).toHaveAttribute('src', /covers\/swamp\.webp$/)
})

/** Thumb against track of each switch: colours and their contrast ratio. */
async function switchInks(scope: Locator) {
  return scope.locator('.mantine-Switch-root').evaluateAll((roots) => {
    const rgb = (value: string) =>
      value
        .match(/[\d.]+/g)!
        .slice(0, 3)
        .map(Number)
    const luminance = (value: string) => {
      const [r, g, b] = rgb(value).map((c) => {
        const v = c / 255
        return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
    }
    return roots.map((root) => {
      const input = root.querySelector<HTMLInputElement>('input')!
      const thumb = getComputedStyle(root.querySelector('.mantine-Switch-thumb')!).backgroundColor
      const track = getComputedStyle(root.querySelector('.mantine-Switch-track')!).backgroundColor
      const [a, b] = [luminance(thumb), luminance(track)].sort((x, y) => y - x)
      return { on: input.checked, thumb, track, ratio: (a! + 0.05) / (b! + 0.05) }
    })
  })
}

for (const theme of ['default', 'parchment'] as const)
  test(`RYT-246 module switches read the same in create and Settings, 3:1 on and off (${theme})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
    await identityFixture(page, { empty: true })
    const { dialog, name } = await openCreate(page)
    await name.fill('La Torre de Ceniza')
    await dialog.getByRole('button', { name: 'Siguiente', exact: true }).click()
    await dialog.getByRole('radio', { name: /Esencial/ }).click()
    await dialog.getByRole('radio', { name: /A medida/ }).click()
    const created = await switchInks(dialog.getByRole('group', { name: 'A medida' }))
    expect(created.filter((one) => one.on)).toHaveLength(3)
    for (const one of created) expect(one.ratio, JSON.stringify(one)).toBeGreaterThanOrEqual(3)
    // The basic-set switch has the same size and inks.
    const basic = await switchInks(dialog.locator('.create-basic'))
    expect(basic[0]!.ratio).toBeGreaterThanOrEqual(3)
    const inks = (list: typeof created, on: boolean) => {
      const one = list.find((item) => item.on === on)!
      return { thumb: one.thumb, track: one.track }
    }
    expect(inks(basic, true)).toEqual(inks(created, true))
    const sizes = await dialog
      .locator('.mantine-Switch-track')
      .evaluateAll((tracks) => tracks.map((track) => `${track.clientWidth}x${track.clientHeight}`))
    expect(new Set(sizes), sizes.join(' ')).toHaveProperty('size', 1)

    // The campaign it creates (Esencial) has the same switches in Settings.
    await dialog.getByRole('radio', { name: /Esencial/ }).click()
    await dialog.getByRole('button', { name: 'Crear campaña', exact: true }).click()
    await expect(page).toHaveURL(new RegExp(`/campaign/${newCampaign}$`))
    await page.goto(`./campaign/${newCampaign}/members?panel=modules`)
    const panel = page.getByRole('region', { name: 'Módulos activos', exact: true })
    await expect(panel.getByRole('switch').first()).toBeVisible()
    const settings = await switchInks(panel)
    expect(settings).toHaveLength(8)
    for (const one of settings) expect(one.ratio, JSON.stringify(one)).toBeGreaterThanOrEqual(3)
    expect(inks(settings, true)).toEqual(inks(created, true))
    expect(inks(settings, false)).toEqual(inks(created, false))
  })

// Evidence for the design review: both steps, each preset, A medida open and the content row
// open, in Hearth (dark) and Parchment (light).
for (const theme of ['default', 'parchment'] as const)
  test(`RYT-246 create captures (${theme})`, async ({ page }, info) => {
    test.skip(!process.env.RYT_CAPTURE, 'Captures only')
    await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
    await identityFixture(page, { empty: true })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const shot = async (label: string) => {
      await settle(page.getByRole('dialog'))
      await expect
        .poll(() =>
          page
            .getByRole('dialog')
            .locator('img')
            .evaluateAll((images) => images.every((image) => (image as HTMLImageElement).complete)),
        )
        .toBe(true)
      await page.screenshot({
        path: `${evidence}/create-${label}-${theme}-${info.project.name}.png`,
      })
    }
    const { dialog, name } = await openCreate(page)
    await name.fill('La Torre de Ceniza')
    await dialog.getByRole('radio', { name: 'Montañas', exact: true }).click()
    await shot('step1')
    await dialog.getByRole('button', { name: 'Siguiente', exact: true }).click()
    await shot('step2-full')
    await dialog.getByRole('radio', { name: /Esencial/ }).click()
    await shot('step2-essential')
    await dialog.getByRole('radio', { name: /A medida/ }).click()
    await shot('step2-custom')
    await dialog.getByRole('radio', { name: /Mesa completa/ }).click()
    await dialog.getByRole('button', { name: 'Cambiar', exact: true }).click()
    await shot('step2-content')
  })

// ---------------------------------------------------------------------------------------------
// Settings › Módulos activos, "Prepara tu mesa" and the storeroom notice (slices S4–S6).
// ---------------------------------------------------------------------------------------------

type Fixture = Awaited<ReturnType<typeof identityFixture>>

/**
 * RYT-255 (M9): the landing reads the preparation facts from get_dm_home for every campaign. Here
 * they come from the start record the campaign-start fixture keeps, as the server works them out;
 * `players` and `encounters` are what the spec's members and encounters hold.
 */
async function prepFacts(page: Page, f: Fixture, facts: { players: number; encounters?: number }) {
  const state = { encounters: facts.encounters ?? 0 }
  await page.route('**/rest/v1/rpc/get_dm_home', (route) => {
    const body = route.request().postDataJSON() as { target_campaign: string }
    const start = f.campaignStart.startOf(body.target_campaign)
    const invitations = f.calls.filter(
      (call) =>
        call.method === 'invite_campaign_member' || call.method === 'invite_character_player',
    ).length
    return route.fulfill({
      json: {
        orders: [],
        orders_pending: 0,
        proposals_pending: 0,
        invitations_pending: invitations,
        unlinked_players: 0,
        prep: {
          recorded: start !== null,
          hidden: start?.prep_hidden ?? false,
          players: facts.players,
          storeroom_live: start?.storeroom_live ?? 0,
          encounters: state.encounters,
          session_started: start?.session_started ?? false,
        },
      },
    })
  })
  return state
}

/** A campaign created ready to play, straight in the fixture (the create screen has its own tests). */
function seedCampaign(
  f: Fixture,
  options: { modules?: string[]; basic?: boolean; name?: string } = {},
) {
  const reply = f.campaignStart.handle(
    'create_campaign_with_content',
    {
      campaign_name: options.name ?? 'La Torre de Ceniza',
      campaign_description: '',
      chosen: [
        { pack: 'srd', category: 'items' },
        { pack: 'srd', category: 'spells' },
      ],
      modules: options.modules ?? [
        'party',
        'inventory',
        'shops',
        'quests',
        'chronicles',
        'combat',
        'tabletop',
        'glossary',
      ],
      cover: 'mountains',
      basic_items: options.basic ?? true,
      item_language: 'es',
      request_id: crypto.randomUUID(),
    },
    true,
    () => null,
  )
  if (!reply || 'error' in reply) throw new Error('seed failed')
  return String(reply.data)
}

/** Axe on the page, no sideways scroll and 44px targets in the main content. */
async function auditMain(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(
    page,
    'main button:visible, main [role="switch"]:visible, main a:visible, main .mantine-SegmentedControl-label:visible',
  )
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(axe.violations).toEqual([])
}

/** The filled accent controls in the main content (one per view at most). */
const filledInMain = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('i')
    probe.style.color = 'var(--app-accent)'
    document.body.append(probe)
    const accent = getComputedStyle(probe).color
    probe.remove()
    return [...document.querySelectorAll<HTMLElement>('main a, main button')]
      .filter((el) => el.offsetParent && getComputedStyle(el).backgroundColor === accent)
      .map((el) => el.textContent?.trim())
  })

const modulesPanel = (page: Page) =>
  page.getByRole('region', { name: 'Módulos activos', exact: true })
const prepCard = (page: Page) => page.getByRole('region', { name: 'Prepara tu mesa', exact: true })
const encounterRow = (id: string, status: 'draft' | 'active') => ({
  id,
  name: 'Emboscada en el puente',
  status,
  round: status === 'draft' ? 0 : 1,
  updated_at: '2026-12-20T10:00:00Z',
  started_at: status === 'draft' ? null : '2026-12-20T10:00:00Z',
  ended_at: null,
  combatants: 3,
  needs_initiative: false,
})
const draftId = '70000000-0000-4000-8000-000000000001'

test('RYT-246 Módulos activos: three presets on top, the switches grouped, one tap saves', async ({
  page,
}) => {
  const f = await identityFixture(page)
  await page.goto(`./campaign/${campaignId}/members?panel=modules`)
  const panel = modulesPanel(page)
  // An existing campaign keeps Party only: it reads as A medida.
  await expect(panel.getByText('Los jugadores ven 1 de 8', { exact: true })).toBeVisible()
  const presets = panel.getByRole('radiogroup', { name: 'Lo que ven tus jugadores' })
  await expect(presets.getByRole('radio', { name: 'A medida' })).toBeChecked()
  for (const [group, modules] of [
    ['En la mesa', ['Grupo', 'Combate', 'Mesa']],
    ['Entre sesiones', ['Inventario', 'Tiendas', 'Misiones', 'Crónicas']],
    ['Consulta', ['Glosario']],
  ] as const) {
    const list = panel.getByRole('list', { name: group })
    await expect(list.getByRole('switch')).toHaveCount(modules.length)
    for (const module of modules)
      await expect(
        list.getByRole('switch', { name: `${module}: visible para jugadores` }),
      ).toBeVisible()
  }
  await auditMain(page)
  expect(await filledInMain(page)).toEqual([])

  // Mesa completa (the create screen's name) saves the eight.
  await presets.getByText('Mesa completa', { exact: true }).click()
  await expect(panel.getByText('Los jugadores ven 8 de 8', { exact: true })).toBeVisible()
  await expect(presets.getByRole('radio', { name: 'Mesa completa' })).toBeChecked()
  const saved = () => f.calls.filter((call) => call.method === 'set_campaign_modules')
  expect(saved().at(-1)!.body.modules).toHaveLength(8)
  // A switch makes it A medida.
  const glossary = panel.getByRole('switch', { name: 'Glosario: visible para jugadores' })
  // A press while a save is on the way is dropped: wait until the switch is free before each one.
  const pressWhenFree = async () => {
    await expect(glossary).not.toHaveAttribute('aria-disabled', 'true')
    await page.keyboard.press('Space')
  }
  await glossary.focus()
  await pressWhenFree()
  await expect(panel.getByText('Los jugadores ven 7 de 8', { exact: true })).toBeVisible()
  await expect(presets.getByRole('radio', { name: 'A medida' })).toBeChecked()
  expect(saved()).toHaveLength(2)
  // All eight on again reads as Mesa completa, not A medida.
  await pressWhenFree()
  await expect(presets.getByRole('radio', { name: 'Mesa completa' })).toBeChecked()
  await expect.poll(() => saved().length).toBe(3)
  await pressWhenFree()
  await expect(presets.getByRole('radio', { name: 'A medida' })).toBeChecked()
  await expect.poll(() => saved().length).toBe(4)
  // Esencial from the keyboard: the arrows move inside the group, and A medida saves nothing.
  await presets.getByRole('radio', { name: 'A medida' }).focus()
  await page.keyboard.press('ArrowLeft')
  await expect(presets.getByRole('radio', { name: 'Esencial' })).toBeChecked()
  await expect(panel.getByText('Los jugadores ven 3 de 8', { exact: true })).toBeVisible()
  expect(saved().at(-1)!.body.modules).toEqual(['party', 'inventory', 'combat'])
  await page.keyboard.press('ArrowRight')
  await expect(presets.getByRole('radio', { name: 'A medida' })).toBeChecked()
  expect(saved()).toHaveLength(5)
  await expect(panel.getByText('Los jugadores ven 3 de 8', { exact: true })).toBeVisible()

  // Ver como jugador with one Player: that Player's view, where a Player lands, three modules.
  const preview = panel.getByRole('button', { name: 'Ver como jugador', exact: true })
  await preview.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(new RegExp(`/campaign/${campaignId}/party$`))
  await settlePlayerView(page)
  const nav = page.getByRole('navigation', { name: 'Navegación principal' })
  for (const module of ['Grupo', 'Inventario', 'Combate'])
    await expect(nav.getByText(module, { exact: true })).toBeVisible()
  for (const module of ['Tiendas', 'Misiones', 'Crónicas', 'Mesa', 'Glosario'])
    await expect(nav.getByText(module, { exact: true })).toHaveCount(0)
})

test('RYT-246 Ver como jugador: the anonymous view with no Player, the picker with several', async ({
  page,
}) => {
  await identityFixture(page, { twoDms: true })
  await page.goto(`./campaign/${campaignId}/members?panel=modules`)
  await modulesPanel(page).getByRole('button', { name: 'Ver como jugador', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/campaign/${campaignId}/party$`))
  await expect(page.getByText('Ves lo que ve un jugador', { exact: true })).toBeVisible()
})

test('RYT-246 Ver como jugador with several Players opens the picker', async ({ page }) => {
  await identityFixture(page, { party: true })
  await page.goto(`./campaign/${campaignId}/members?panel=modules`)
  await modulesPanel(page).getByRole('button', { name: 'Ver como jugador', exact: true }).click()
  const picker = playerChoice(page)
  await expect(picker).toBeVisible()
  await picker.getByRole('button', { name: 'Bea P.', exact: true }).click()
  await expect(page).toHaveURL(new RegExp(`/campaign/${campaignId}/party$`))
  await settlePlayerView(page, 'Bea P.')
})

test('RYT-246 Prepara tu mesa at 2 de 5; a line ticks; the next one is the only filled action', async ({
  page,
}) => {
  const f = await identityFixture(page, { twoDms: true })
  const id = seedCampaign(f)
  await prepFacts(page, f, { players: 0 })
  await page.goto(`./campaign/${id}`)
  const card = prepCard(page)
  await expect(card.getByText('2 de 5', { exact: true })).toBeVisible()
  const items = card.getByRole('listitem')
  await expect(items).toHaveCount(5)
  const line = (name: RegExp) => card.getByRole('link', { name })
  await expect(line(/^Lo que ven tus jugadores, Mesa completa, Hecho$/)).toHaveAttribute(
    'href',
    new RegExp(`/campaign/${id}/members\\?panel=modules$`),
  )
  await expect(line(/^Almacén, \d+ objetos, Hecho$/)).toHaveAttribute(
    'href',
    new RegExp(`/campaign/${id}/members\\?panel=items$`),
  )
  await expect(line(/^Invita a tus jugadores$/)).toHaveAttribute(
    'href',
    new RegExp(`/campaign/${id}/members\\?do=invite$`),
  )
  await expect(line(/^Crea tu primer encuentro$/)).toHaveAttribute(
    'href',
    new RegExp(`/campaign/${id}/combat$`),
  )
  await expect(line(/^Abre la primera sesión$/)).toHaveAttribute(
    'href',
    new RegExp(`/campaign/${id}/combat$`),
  )
  expect(await filledInMain(page)).toEqual(['Invita a tus jugadores'])
  // RYT-255: the card is the first session's filled action; Empezar sesión stays quiet.
  await expect(page.getByRole('link', { name: 'Invitar al primer jugador' })).toHaveCount(0)
  await auditMain(page)

  // Keyboard: the heading's Ocultar, then the five lines in order.
  await card.getByRole('button', { name: 'Ocultar', exact: true }).focus()
  for (const name of [
    /^Lo que ven tus jugadores/,
    /^Almacén/,
    /^Invita a tus jugadores/,
    /^Crea tu primer encuentro/,
  ]) {
    await page.keyboard.press('Tab')
    await expect(line(name)).toBeFocused()
  }
  // Inviting from the line ticks it: Enter on Invita opens the invitation in Settings.
  await line(/^Crea tu primer encuentro/).focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Enter')
  const invitation = page.getByRole('dialog', { name: 'Invitar a la mesa' })
  await expect(invitation).toBeVisible()
  await invitation.getByRole('button', { name: 'Invitar por correo' }).click()
  const dialog = page.getByRole('dialog', { name: 'Invitar por correo' })
  await dialog.getByRole('textbox', { name: 'Correos' }).fill('nueva@example.com')
  await dialog.getByRole('button', { name: 'Invitar', exact: true }).click()
  await expect(dialog.getByText('Invitado', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.goto(`./campaign/${id}`)
  await expect(card.getByText('3 de 5', { exact: true })).toBeVisible()
  await expect(line(/^Invita a tus jugadores, 1 invitación por aceptar, Hecho$/)).toBeVisible()
  expect(await filledInMain(page)).toEqual(['Crea tu primer encuentro'])
})

test('RYT-246 Ocultar hides the card for good; focus goes to what comes next', async ({ page }) => {
  const f = await identityFixture(page, { twoDms: true })
  const id = seedCampaign(f)
  await prepFacts(page, f, { players: 0 })
  await page.goto(`./campaign/${id}`)
  const card = prepCard(page)
  await expect(card).toBeVisible()
  await card.getByRole('button', { name: 'Ocultar', exact: true }).click()
  await expect(card).toHaveCount(0)
  // Nothing waits for the DM here: the shortcuts are next (RYT-255).
  await expect(page.getByRole('heading', { name: 'En la mesa', level: 2 })).toBeFocused()
  expect(
    f.calls.filter(
      (call) => call.method === 'update_campaign_start' && call.body.change === 'hide_prep',
    ),
  ).toHaveLength(1)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'En la mesa', level: 2 })).toBeVisible()
  await expect(prepCard(page)).toHaveCount(0)
})

test('RYT-246 with the five done the card leaves by itself', async ({ page }) => {
  const f = await identityFixture(page)
  const id = seedCampaign(f)
  await prepFacts(page, f, { players: 1, encounters: 1 })
  await page.route('**/rest/v1/rpc/list_encounters', (route) =>
    route.fulfill({ json: [encounterRow(draftId, 'draft')] }),
  )
  await page.goto(`./campaign/${id}`)
  const card = prepCard(page)
  // A Player at the table and a draft encounter: only the first session is left.
  await expect(card.getByText('4 de 5', { exact: true })).toBeVisible()
  const session = card.getByRole('link', { name: /^Abre la primera sesión$/ })
  await expect(session).toHaveAttribute('href', new RegExp(`/campaign/${id}/combat/${draftId}$`))
  expect(await filledInMain(page)).toEqual(['Abre la primera sesión'])
  await expect(
    card.getByRole('link', { name: /^Invita a tus jugadores, 1 jugador en la mesa, Hecho$/ }),
  ).toBeVisible()
  // The first live note or encounter started: the card leaves without a tap.
  f.campaignStart.startSession(id)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'En la mesa', level: 2 })).toBeVisible()
  await expect(prepCard(page)).toHaveCount(0)
})

test('RYT-255 a campaign from before gets the card from what it has', async ({ page }) => {
  const f = await identityFixture(page, { twoDms: true })
  await prepFacts(page, f, { players: 0 })
  await page.goto(`./campaign/${campaignId}`)
  const card = prepCard(page)
  // No start record: Party alone is not a choice yet, and no Player is at the table.
  await expect(card.getByText('0 de 5', { exact: true })).toBeVisible()
  await expect(card.getByRole('link', { name: /^Lo que ven tus jugadores$/ })).toHaveAttribute(
    'href',
    new RegExp(`/campaign/${campaignId}/members\\?panel=modules$`),
  )
  await expect(card.getByRole('link', { name: /^Invita a tus jugadores$/ })).toBeVisible()
  expect(await filledInMain(page)).toEqual(['Elige lo que ven tus jugadores'])
  // The landing no longer reads the start record; the facts come in get_dm_home.
  expect(f.calls.some((call) => call.method === 'get_campaign_start')).toBe(false)
})

test('RYT-246 storeroom notice: stays across reloads, Deshacer archives the basic set', async ({
  page,
}) => {
  const f = await identityFixture(page)
  const id = seedCampaign(f)
  const count = f.campaignStart.startOf(id)!.starter_count
  await page.goto(`./campaign/${id}/members?panel=items`)
  const notice = page.getByText(`Han entrado ${count} objetos básicos de tus paquetes`, {
    exact: true,
  })
  await expect(notice).toBeVisible()
  // A screen reader hears it once, politely.
  await expect(
    page.getByRole('status').filter({ hasText: `Han entrado ${count} objetos básicos` }),
  ).toHaveCount(1)
  await auditMain(page)
  // The storeroom's own filled action stays the only one.
  expect(await filledInMain(page)).not.toContain('Deshacer')
  await page.reload()
  await expect(notice).toBeVisible()
  // An open shop order refuses it, with the message for that case; nothing is archived.
  f.campaignStart.setOpenOrders(true)
  const undo = page.getByRole('button', { name: 'Deshacer', exact: true })
  await undo.click()
  await expect(page.getByRole('alert')).toHaveText(
    'Hay compras abiertas con estos objetos. Resuélvelas y vuelve a intentarlo.',
  )
  await expect(notice).toBeVisible()
  expect(f.campaignStart.startOf(id)!.starter_live).toBe(count)
  f.campaignStart.setOpenOrders(false)
  await undo.focus()
  await page.keyboard.press('Enter')
  await expect(
    page.getByRole('status').filter({ hasText: `Se han quitado ${count} objetos del almacén` }),
  ).toBeVisible()
  await expect(notice).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Almacén de objetos', level: 2 })).toBeFocused()
  expect(f.campaignStart.startOf(id)).toMatchObject({ starter_notice: 'undone', starter_live: 0 })
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Almacén de objetos', level: 2 })).toBeVisible()
  await expect(page.getByText(/objetos básicos de tus paquetes/)).toHaveCount(0)
})

test('RYT-246 storeroom notice: closing it is for good; without the basic set there is none', async ({
  page,
}) => {
  const f = await identityFixture(page)
  const id = seedCampaign(f)
  const empty = seedCampaign(f, { basic: false, name: 'Sin equipo' })
  await prepFacts(page, f, { players: 1 })
  await page.goto(`./campaign/${id}/members?panel=items`)
  const notice = page.getByText(/objetos básicos de tus paquetes/)
  await expect(notice).toBeVisible()
  await page.getByRole('button', { name: 'Cerrar aviso', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(notice).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Almacén de objetos', level: 2 })).toBeFocused()
  expect(f.campaignStart.startOf(id)!.starter_notice).toBe('closed')
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Almacén de objetos', level: 2 })).toBeVisible()
  await expect(notice).toHaveCount(0)
  // A campaign created with the switch off: no notice, and the storeroom line is still to do.
  await page.goto(`./campaign/${empty}/members?panel=items`)
  await expect(page.getByRole('heading', { name: 'Almacén de objetos', level: 2 })).toBeVisible()
  await expect(notice).toHaveCount(0)
  await page.goto(`./campaign/${empty}`)
  await expect(prepCard(page).getByRole('link', { name: /^Almacén$/ })).toBeVisible()
})

test('RYT-246 at 150% text the panel, the card and the notice keep their words', async ({
  page,
}, info) => {
  test.skip(!info.project.name.endsWith('mobile'), '150% text is checked at 390px')
  const f = await identityFixture(page, { twoDms: true })
  const id = seedCampaign(f)
  await prepFacts(page, f, { players: 0 })
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '150%'
    })
  })
  const check = async () => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    expect(await clippedLabels(page.locator('main'), 'button:visible')).toEqual([])
    // The presets keep the create screen's names whole: they wrap, never cut.
    expect(
      await clippedLabels(page.locator('main'), '.mantine-SegmentedControl-label:visible'),
    ).toEqual([])
  }
  await page.goto(`./campaign/${id}/members?panel=modules`)
  await expect(modulesPanel(page)).toBeVisible()
  await check()
  await capture(page, `${evidence}/text150-modules-${info.project.name}.png`)
  await page.goto(`./campaign/${id}`)
  await expect(prepCard(page)).toBeVisible()
  await check()
  await capture(page, `${evidence}/text150-prep-${info.project.name}.png`)
  await page.goto(`./campaign/${id}/members?panel=items`)
  await expect(page.getByText(/objetos básicos de tus paquetes/)).toBeVisible()
  await check()
  await capture(page, `${evidence}/text150-notice-${info.project.name}.png`)
})

// Evidence for the design review: the panel, the card at three moments and the notice, in Hearth
// (dark) and Parchment (light).
for (const theme of ['default', 'parchment'] as const)
  test(`RYT-246 ready captures (${theme})`, async ({ page }, info) => {
    test.skip(!process.env.RYT_CAPTURE, 'Captures only')
    await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const f = await identityFixture(page, { twoDms: true })
    const id = seedCampaign(f, { modules: ['party', 'inventory', 'shops', 'quests', 'combat'] })
    const facts = await prepFacts(page, f, { players: 0 })
    // The storeroom lists 200 items: its capture is the first screen only.
    const shot = (label: string, fullPage = true) =>
      page.screenshot({
        path: `${evidence}/ready-${label}-${theme}-${info.project.name}.png`,
        fullPage,
      })
    await page.goto(`./campaign/${id}/members?panel=modules`)
    await expect(modulesPanel(page).getByText('Los jugadores ven 5 de 8')).toBeVisible()
    await shot('modules')
    await page.goto(`./campaign/${id}`)
    await expect(prepCard(page).getByText('2 de 5', { exact: true })).toBeVisible()
    await shot('prep-2')
    await page.route('**/rest/v1/rpc/list_encounters', (route) =>
      route.fulfill({ json: [encounterRow(draftId, 'draft')] }),
    )
    facts.encounters = 1
    await page.reload()
    await expect(prepCard(page).getByText('3 de 5', { exact: true })).toBeVisible()
    await shot('prep-3')
    await page.goto(`./campaign/${id}/members?panel=items`)
    await expect(page.getByText(/objetos básicos de tus paquetes/)).toBeVisible()
    await shot('notice', false)
    await page.goto(`./campaign/${id}`)
    await prepCard(page).getByRole('button', { name: 'Ocultar', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'En la mesa', level: 2 })).toBeVisible()
    await shot('prep-hidden')
  })
