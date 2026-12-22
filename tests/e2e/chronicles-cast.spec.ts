import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { andyId, celiaId, chronicleServer } from './fixtures/chronicles.ts'
import { coverCampaign } from './fixtures/chronicles-cover.ts'

// RYT-213: Crónicas and its cast. The whole table writes people, statuses and milestones by
// episode, with history and restore; DM-only rows and the DM note never reach a Player.
const phone = (name: string) => name.endsWith('mobile')

async function settle(page: Page) {
  await page
    .locator('body')
    .evaluate((node) =>
      Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
    )
}

async function audit(page: Page, scope = '#main-content') {
  await settle(page)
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

const chronicles = `./campaign/${campaignId}/chronicles`
const player = { player: true, modules: ['party', 'chronicles'] }

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-213 a Player finds the cast at any episode and writes a life line (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    await prefer(page, language, theme)
    await identityFixture(page, player)
    const server = chronicleServer()
    await server.install(page)
    await page.goto(`${chronicles}/cast`)
    const places = page.getByRole('navigation', {
      name: es ? 'Sitios de Crónicas' : 'Places in Chronicles',
    })
    await expect(places.getByRole('link', { name: es ? 'Reparto' : 'Cast' })).toHaveAttribute(
      'aria-current',
      'page',
    )
    const cast = page.getByRole('navigation', { name: es ? 'Reparto' : 'Cast' })
    await expect(cast.getByRole('heading', { name: /Eryndor/ })).toBeVisible()
    // DM-only people never reach a Player; archived people wait at the end.
    await expect(page.getByText('Gobta')).toHaveCount(0)
    await expect(cast.getByRole('button', { name: 'Mara' })).toHaveCount(0)
    await expect(
      cast.getByRole('button', { name: es ? 'Archivados (1)' : 'Archived (1)' }),
    ).toHaveAttribute('aria-expanded', 'false')
    // Statuses follow the chosen moment of the story.
    const andy = cast.getByRole('button', { name: /^Andy/ })
    await expect(andy).toContainText(es ? 'Ha muerto' : 'Dead')
    await audit(page)
    await capture(page, info.outputPath(`chronicles-cast-${language}-${theme}.png`))

    await page.getByRole('button', { name: es ? 'Episodio anterior' : 'Previous episode' }).click()
    await expect(
      page.getByRole('group', { name: es ? 'Momento de la historia' : 'Moment in the story' }),
    ).toContainText(es ? 'Cómo estaba todo tras el episodio 8' : 'How things stood after episode 8')
    await expect(andy).toContainText(es ? 'Con vida' : 'Alive')
    // A status from 3 until 8 holds at 7, not at 8.
    const elenor = cast.getByRole('button', { name: /^Elenor/ })
    await expect(elenor).toContainText(es ? 'Con vida' : 'Alive')
    await page.getByRole('button', { name: es ? 'Episodio anterior' : 'Previous episode' }).click()
    await expect(elenor).toContainText('In a crystal egg')

    // Search finds aliases and says which one matched.
    await page
      .getByRole('searchbox', { name: es ? 'Buscar en el reparto' : 'Search the cast' })
      .fill('isol')
    await expect(cast.getByRole('button', { name: /^Celia/ })).toContainText(
      es ? 'También «Isolde»' : 'Also “Isolde”',
    )
    await page.getByRole('searchbox').fill('')

    // The card: the moment, the fields written in place, and the life line.
    await andy.click()
    const card = page.getByRole('article', { name: 'Andy' })
    await expect(card).toBeVisible()
    await expect(
      card.getByText(es ? 'Tras el episodio 7' : 'After episode 7', { exact: true }),
    ).toBeVisible()
    // The DM-only milestone and the DM note are not there.
    await expect(card.getByText('Was cursed by the nobles')).toHaveCount(0)
    await expect(card.getByText(es ? 'Nota del DM' : 'DM note')).toHaveCount(0)
    await card
      .getByRole('button', { name: es ? /^Quién es: Prince/ : /^Who they are: Prince/ })
      .click()
    const role = card.getByRole('textbox', { name: es ? 'Quién es' : 'Who they are' })
    await role.fill('Prince of Orvannis, brave')
    await role.press('Enter')
    await expect(card.getByRole('button', { name: /Prince of Orvannis, brave/ })).toBeFocused()
    // The card shows the new words before the write answers.
    await expect
      .poll(() => server.people().find((p) => p.id === andyId)?.role)
      .toBe('Prince of Orvannis, brave')

    // RYT-219: the description takes several lines; Ctrl+Enter or leaving it saves.
    const describe = es ? /^Descripción: Añadir una descripción/ : /^Description: Add a description/
    await card.getByRole('button', { name: describe }).click()
    const description = card.getByRole('textbox', { name: es ? 'Descripción' : 'Description' })
    await expect(description).toHaveAttribute(
      'placeholder',
      es ? 'Añadir una descripción' : 'Add a description',
    )
    await description.fill('Heir to Orvannis.')
    await description.press('Enter')
    await description.pressSequentially('Went after Celia.')
    await description.press('Control+Enter')
    await expect(card.getByRole('button', { name: /Heir to Orvannis\./ })).toBeFocused()
    expect(server.people().find((p) => p.id === andyId)?.description).toBe(
      'Heir to Orvannis.\nWent after Celia.',
    )
    // Opened again, the caret waits at the end of the text; Escape leaves it as it was.
    await card.getByRole('button', { name: /Heir to Orvannis\./ }).press('Enter')
    await expect(description).toBeFocused()
    expect(await description.evaluate((node: HTMLTextAreaElement) => node.selectionStart)).toBe(
      'Heir to Orvannis.\nWent after Celia.'.length,
    )
    await description.press('Escape')

    // A milestone in one line at the end of the life line, at the episode on screen (M1 A).
    const quick = card.getByRole('textbox', {
      name: es ? 'Nuevo hito en el episodio 7' : 'New milestone in episode 7',
    })
    await quick.fill('Swears revenge')
    await quick.press('Enter')
    await expect(card.getByText('Swears revenge')).toBeVisible()
    await expect(quick).toHaveValue('')
    const added = server.calls.find((c) => c.method === 'save_chronicle_fact')
    expect(added?.body.payload).toMatchObject({
      kind: 'milestone',
      from_episode: 7,
      dm_only: false,
    })
    await audit(page, phone(info.project.name) ? '.chr-sheet' : '#main-content')
    await capture(page, info.outputPath(`chronicles-card-${language}-${theme}.png`))

    // History: who changed what, and restore.
    await card.getByRole('button', { name: es ? 'Más de Andy' : 'More for Andy' }).click()
    await page.getByRole('menuitem', { name: es ? 'Historial' : 'History' }).click()
    const history = page.getByRole('dialog', { name: es ? 'Historial de Andy' : 'History of Andy' })
    await expect(
      history.getByText(es ? 'Añadió «Swears revenge»' : 'Added “Swears revenge”'),
    ).toBeVisible()
    await expect(history.getByText(es ? 'Editó a Andy' : 'Edited Andy')).toHaveCount(2)
    await history
      .getByRole('button', { name: es ? 'Restaurar' : 'Restore' })
      .first()
      .click()
    await expect(
      page
        .locator('.mantine-Notification-root')
        .getByText(es ? 'Restaurado' : 'Restored', { exact: true }),
    ).toBeVisible()
    expect(server.calls.some((c) => c.method === 'restore_chronicle_revision')).toBe(true)
    await page.keyboard.press('Escape')
    await expect(history).toBeHidden()
    // Focus comes back to the menu that opened the history, inside the card.
    await expect(
      card.getByRole('button', { name: es ? 'Más de Andy' : 'More for Andy' }),
    ).toBeFocused()
    await expect(card).toBeVisible()
  })
}

test('RYT-213 archiving takes a person out of the lists, with Undo', async ({ page }) => {
  await identityFixture(page, player)
  const server = chronicleServer()
  await server.install(page)
  await page.goto(`${chronicles}/cast?person=${celiaId}`)
  const card = page.getByRole('article', { name: 'Celia' })
  await card.getByRole('button', { name: 'Más de Celia' }).click()
  await page.getByRole('menuitem', { name: 'Archivar' }).click()
  await expect(card.getByText(/Archivado: fuera de las listas/)).toBeVisible()
  const cast = page.getByRole('navigation', { name: 'Reparto' })
  await expect(cast.getByRole('button', { name: 'Archivados (2)' })).toBeVisible()
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(cast.getByRole('button', { name: 'Archivados (1)' })).toBeVisible()
  expect(server.people().find((p) => p.id === celiaId)?.archived).toBe(false)
})

test('RYT-213 the DM sees DM-only people, facts and the note, and keeps a note', async ({
  page,
}, info) => {
  await identityFixture(page)
  const server = chronicleServer({ dm: true })
  await server.install(page)
  await page.goto(`${chronicles}/cast?person=${andyId}`)
  const card = page.getByRole('article', { name: 'Andy' })
  await expect(card.getByText('Was cursed by the nobles')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Reparto' }).getByText('Gobta')).toBeVisible()
  const note = card.getByRole('textbox', { name: 'Nota del DM' })
  await note.fill('The nobles fear him.')
  await note.blur()
  await expect(card.getByText('Guardada')).toBeVisible()
  expect(server.calls.find((c) => c.method === 'save_chronicle_note')?.body.body).toBe(
    'The nobles fear him.',
  )
  // A DM-only status is marked as such, from the full composer behind «Más».
  await card.getByRole('button', { name: 'Más detalles del hito' }).click()
  await card.locator('label', { hasText: 'Estado' }).first().click()
  await card.getByRole('checkbox', { name: 'Solo DM' }).check()
  await card.getByRole('button', { name: 'Añadir', exact: true }).click()
  await expect
    .poll(() => server.calls.filter((c) => c.method === 'save_chronicle_fact').at(-1)?.body.payload)
    .toMatchObject({ kind: 'status', dm_only: true })
  if (!phone(info.project.name)) await audit(page)
})

test('RYT-213 the DM previewing as a Player sees exactly what a Player would', async ({ page }) => {
  await identityFixture(page, { modules: ['party', 'chronicles'] })
  await chronicleServer({ dm: true }).install(page)
  await page.goto(`${chronicles}/cast`)
  const cast = page.getByRole('navigation', { name: 'Reparto' })
  await expect(cast.getByText('Gobta')).toBeVisible()
  await page.getByRole('switch', { name: 'Vista jugador', exact: true }).click()
  await cast.getByRole('button', { name: /^Andy/ }).click()
  const card = page.getByRole('article', { name: 'Andy' })
  await expect(card.getByText('Was cursed by the nobles')).toHaveCount(0)
  await expect(card.getByRole('textbox', { name: 'Nota del DM' })).toHaveCount(0)
  await expect(cast.getByText('Gobta')).toHaveCount(0)
  await card.getByRole('button', { name: 'Más de Andy' }).click()
  await page.getByRole('menuitem', { name: 'Historial' }).click()
  const history = page.getByRole('dialog', { name: 'Historial de Andy' })
  await expect(history.getByText(/Prince of Orvannis|Creó a Andy/).first()).toBeVisible()
  await expect(history.getByText(/Was cursed/)).toHaveCount(0)
})

test('RYT-213 the DM previewing as a Player sees the module closed while Players cannot open it', async ({
  page,
}) => {
  await identityFixture(page)
  await chronicleServer({ dm: true }).install(page)
  await page.goto(`${chronicles}/cast`)
  await expect(page.getByRole('navigation', { name: 'Reparto' })).toBeVisible()
  await page.getByRole('switch', { name: 'Vista jugador', exact: true }).click()
  await expect(page.getByText('El DM todavía no ha abierto las Crónicas.')).toBeVisible()
})

test('RYT-213 a stale write says so and shows the newer version', async ({ page }) => {
  await identityFixture(page, player)
  const server = chronicleServer({ stale: true })
  await server.install(page)
  await page.goto(`${chronicles}/cast?person=${celiaId}`)
  const card = page.getByRole('article', { name: 'Celia' })
  await card.getByRole('button', { name: /^Lugar: Eryndor/ }).click()
  await card.getByRole('combobox', { name: 'Lugar' }).fill('Orvannis')
  await card.getByRole('combobox', { name: 'Lugar' }).press('Enter')
  await expect(page.getByText('Alguien lo cambió a la vez.', { exact: false })).toBeVisible()
  expect(server.calls.filter((c) => c.method === 'get_chronicles').length).toBeGreaterThan(1)
})

test('RYT-213 focus follows editing and removing a life line entry', async ({ page }) => {
  await identityFixture(page, player)
  await chronicleServer().install(page)
  await page.goto(`${chronicles}/cast?person=${andyId}`)
  const card = page.getByRole('article', { name: 'Andy' })
  const menu = card.getByRole('button', { name: 'Más de: Ha muerto' })
  // Escape leaves the menu on its button.
  await menu.click()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await menu.click()
  await page.getByRole('menuitem', { name: 'Editar' }).click()
  await expect(card.getByRole('textbox', { name: 'Desde el episodio' })).toBeFocused()
  await card.getByRole('button', { name: 'Cancelar' }).click()
  // Cancel gives the focus back to the line it opened from (F1 A).
  await expect(card.getByRole('button', { name: /^Editar: Ha muerto/ })).toBeFocused()
  await menu.click()
  await page.getByRole('menuitem', { name: 'Quitar' }).click()
  await expect(card.getByRole('heading', { name: 'Hilo de vida', exact: true })).toBeFocused()
})

test('RYT-213 Escape closes the history alone when the focus has fallen to the page', async ({
  page,
}, info) => {
  test.skip(!phone(info.project.name), 'The history covers the card as a sheet on phones only')
  await identityFixture(page, player)
  await chronicleServer().install(page)
  await page.goto(`${chronicles}/cast?person=${andyId}`)
  const card = page.getByRole('article', { name: 'Andy' })
  await card.getByRole('button', { name: 'Más de Andy' }).click()
  await page.getByRole('menuitem', { name: 'Historial' }).click()
  const history = page.getByRole('dialog', { name: 'Historial de Andy' })
  await expect(history).toBeVisible()
  // A restored row loses its button: until the history takes the focus back, it sits on the page.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.keyboard.press('Escape')
  await expect(history).toBeHidden()
  await expect(card).toBeVisible()
  await expect(card.getByRole('button', { name: 'Más de Andy' })).toBeFocused()
})

test('RYT-213 a refused restore keeps the focus on its button', async ({ page }) => {
  await identityFixture(page, player)
  await chronicleServer().install(page)
  await page.route(/\/rest\/v1\/rpc\/restore_chronicle_revision$/, (route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"down"}' }),
  )
  await page.goto(`${chronicles}/cast?person=${andyId}`)
  const card = page.getByRole('article', { name: 'Andy' })
  // An edit gives the history a version to go back to.
  await card.getByRole('button', { name: /^Quién es: Prince/ }).click()
  const role = card.getByRole('textbox', { name: 'Quién es' })
  await role.fill('Prince of Orvannis, brave')
  await role.press('Enter')
  await card.getByRole('button', { name: 'Más de Andy' }).click()
  await page.getByRole('menuitem', { name: 'Historial' }).click()
  const history = page.getByRole('dialog', { name: 'Historial de Andy' })
  const restore = history.getByRole('button', { name: 'Restaurar' }).first()
  await restore.click()
  await expect(page.locator('.mantine-Notification-root').last()).toBeVisible()
  await expect(restore).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(history).toBeHidden()
  await expect(card.getByRole('button', { name: 'Más de Andy' })).toBeFocused()
})

test('RYT-213 Escape before the focus reaches an open menu closes the menu alone', async ({
  page,
}, info) => {
  test.skip(!phone(info.project.name), 'The card is a sheet on phones only')
  await identityFixture(page, player)
  await chronicleServer().install(page)
  await page.goto(`${chronicles}/cast?person=${andyId}`)
  const card = page.getByRole('article', { name: 'Andy' })
  for (const name of ['Más de Andy', 'Más de: Ha muerto']) {
    const menu = card.getByRole('button', { name })
    // Escape right after Enter, before the menu has taken the focus.
    await menu.focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu')).toBeHidden()
    await expect(card).toBeVisible()
    await expect(menu).toBeFocused()
  }
})

test('People who would share letters get distinct monograms; the phone keeps add beside search', async ({
  page,
}, info) => {
  await identityFixture(page, player)
  const server = chronicleServer()
  await server.install(page)
  await page.goto(`${chronicles}/cast`)
  const cast = page.getByRole('navigation', { name: 'Reparto' })
  const search = page.getByRole('searchbox', { name: 'Buscar en el reparto' })
  // Round ten, C2 A: on the phone the add button is an icon in the search row. The moment and the
  // grouping follow, one row each (RYT-258 H8): three rows in all.
  const add = page.getByRole('button', { name: 'Nueva persona' })
  if (phone(info.project.name)) {
    const a = (await add.boundingBox())!
    const s = (await search.boundingBox())!
    expect(Math.abs(a.y + a.height / 2 - (s.y + s.height / 2))).toBeLessThan(4)
    const bar = (await page.locator('.chr-toolbar').boundingBox())!
    expect(bar.height).toBeLessThan(170)
  }
  await add.click()
  const dialog = page.getByRole('dialog', { name: 'Nueva persona' })
  await dialog.getByRole('textbox', { name: 'Nombre' }).fill('Celina')
  await dialog.getByRole('button', { name: 'Crear' }).click()
  await expect(dialog).toBeHidden()
  // Round ten, C1 A: Celia and Celina would both be CE.
  const letters = async (name: string) =>
    cast
      .getByRole('button', { name: new RegExp(`^${name}`) })
      .locator('.chr-mono')
      .getAttribute('data-letters')
  const celia = await letters('Celia')
  const celina = await letters('Celina')
  expect(celia).toBeTruthy()
  expect(celia).not.toBe(celina)
  expect(server.people().some((p) => p.name === 'Celina')).toBe(true)
  await audit(page)
})

test('RYT-258 the moment of the story waits for the second episode and says what it does', async ({
  page,
  browser,
}, info) => {
  await identityFixture(page, player)
  const { chronicle } = await coverCampaign(page, { campaign: { summaries: 1 } })
  const moment = page.getByRole('group', { name: 'Momento de la historia' })
  await page.goto(`${chronicles}/cast`)
  await expect(page.getByText('Todavía no hay nadie en el reparto.')).toBeVisible()
  await expect(moment).toHaveCount(0)
  chronicle.nameEpisode(2, 'El relojero sordo', null)
  await page.goto(`${chronicles}/cast`)
  await expect(moment).toBeVisible()

  const other = await browser.newContext({
    baseURL: info.project.use.baseURL,
    viewport: info.project.use.viewport,
    serviceWorkers: 'block',
  })
  try {
    const nine = await other.newPage()
    await identityFixture(nine, player)
    await coverCampaign(nine)
    const name = 'Cómo estaba todo tras el episodio 9. Ver los episodios'
    const group = nine.getByRole('group', { name: 'Momento de la historia' })
    // Reparto writes the whole sentence; Hilos the short one, and both are heard in full.
    await nine.goto(`${chronicles}/cast`)
    await expect(group.getByRole('button', { name })).toHaveText(
      'Cómo estaba todo tras el episodio 9',
    )
    await audit(nine)
    await nine.goto(`${chronicles}/threads`)
    await expect(group.getByRole('button', { name })).toHaveText('Tras el episodio 9')
    await group.getByRole('button', { name: 'Episodio anterior' }).click()
    await expect(group.getByRole('status')).toHaveText('Cómo estaba todo tras el episodio 8')
  } finally {
    await other.close()
  }
})
