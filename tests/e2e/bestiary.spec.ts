import { test, expect, type Locator, type Page, type TestInfo } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import {
  capture,
  clippedLabels,
  expectNamesHoldText,
  expectTouchTargets,
  limitMatrix,
  placeholderRoom,
} from './fixtures/audit.ts'
import { combatServer } from './fixtures/combat.ts'

// ADR 028 / RYT-046..049: the DM Command Center bestiary (SRD 5.2.1 + campaign creatures).
const size = (project: string) =>
  project === 'identity-mobile' ? 'mobile' : project === 'identity-tablet' ? 'tablet' : null
const phone = (info: TestInfo) => info.project.name === 'identity-mobile'
async function evidence(page: Page, info: TestInfo, name: string, ticket = 'RYT-046') {
  const s = size(info.project.name)
  if (s && process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `docs/evidence/${ticket}/${name}-${s}.png` })
}
async function audit(page: Page, scope = 'body') {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    (
      await new AxeBuilder({ page })
        .include(scope)
        .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
        .analyze()
    ).violations,
  ).toEqual([])
}
/** RYT-227: the selected creature opens in one window over the list, full screen on phones. */
const detail = (page: Page): Locator => page.locator('.bst-sheet')

/** The phone and tablet sheet slides in: a box measured once it has stopped moving. */
async function settledBox(locator: Locator) {
  let last = Number.NaN
  await expect
    .poll(async () => {
      const y = (await locator.boundingBox())?.y ?? Number.NaN
      const still = Math.abs(y - last) < 0.5
      last = y
      return still
    })
    .toBe(true)
  return (await locator.boundingBox())!
}

/** Picks a source by name: from the list when the sources are one, else from the segments. */
async function chooseSource(page: Page, name: string) {
  const list = page.getByRole('combobox', { name: /^(Origen|Source)$/ })
  const segment = page.locator('.bst-source label', { hasText: name })
  // The toolbar measures its width before it picks segments or a list: wait for one of them.
  await expect(list.or(segment)).toBeVisible()
  if (await list.isVisible()) {
    await list.click()
    await page.getByRole('option', { name, exact: true }).click()
  } else {
    await segment.click()
  }
}

async function openBestiary(page: Page) {
  await page.goto(`./campaign/${campaignId}/members?panel=bestiary`)
  await expect(page.getByRole('heading', { level: 2, name: 'Bestiario' })).toBeVisible({
    timeout: 15_000,
  })
  await expect(page.getByText('330 criaturas', { exact: true })).toBeVisible({ timeout: 15_000 })
}

/** Rows far down the list are not mounted until reached: the jump strip brings a group in. */
async function jumpTo(page: Page, group: string) {
  await page
    .getByRole('navigation', { name: 'Saltar a un grupo' })
    .getByRole('button', { name: group, exact: true })
    .click()
}

async function pick(page: Page, name: RegExp) {
  await page.getByRole('button', { name }).first().click()
}

/** New creature: the "+" beside the search; without an importer it opens the form at once. */
async function newCreature(page: Page) {
  await page.getByRole('button', { name: 'Nueva criatura', exact: true }).click()
}

/** An entry of the stat block's `···` menu. */
async function fromMenu(pane: Locator, page: Page, name: string, creature: string) {
  await pane.getByRole('button', { name: `Más acciones para ${creature}` }).click()
  await page.getByRole('menuitem', { name }).click()
  // Until it has closed, Escape is the menu's and not the window's.
  await expect(page.getByRole('menu')).toHaveCount(0)
}

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-145 encounter bestiary keeps search and compares, adds and adjusts creatures (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    test.setTimeout(90_000)
    const es = language === 'es'
    const wolf = es ? 'Lobo' : 'Wolf'
    const zombie = es ? 'Zombi' : 'Zombie'
    const server = combatServer()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.addInitScript(
      ({ language, theme }) => {
        localStorage.setItem('rytta-language', language)
        localStorage.setItem('rytta-theme', theme)
      },
      { language, theme },
    )
    await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
    await server.install(page)
    const name = 'Cripta'
    const { encounter_id: encounterId } = server.act('create_encounter', {
      encounter_name: name,
    }) as { encounter_id: string }
    const fight = server.encounters.find((entry) => entry.id === encounterId)!
    const checkRetry = es && theme === 'default' && phone(info)
    if (checkRetry) {
      let firstRequest = ''
      let attempts = 0
      await page.route('**/rest/v1/rpc/add_combatants', async (route) => {
        attempts += 1
        const body = route.request().postDataJSON() as { request_id: string }
        if (attempts === 1) {
          firstRequest = body.request_id
          server.act('add_combatants', body)
          await route.abort('failed')
          return
        }
        if (attempts === 2) expect(body.request_id).toBe(firstRequest)
        await route.fallback()
      })
    }

    await page.goto(`./campaign/${campaignId}/combat/${encounterId}`)
    await page
      .getByRole('link', { name: es ? 'Añadir desde el bestiario' : 'Add from the bestiary' })
      .click()
    await expect(page).toHaveURL(new RegExp(`encounter=${encounterId}`))
    if (!es && theme === 'parchment') {
      await page.addStyleTag({ content: 'html { font-size: 150%; }' })
      // Five sources do not fit a row at 150% text: they are one list, inside the screen.
      const list = page.getByRole('combobox', { name: 'Source' })
      await expect(list).toBeVisible()
      const box = (await list.boundingBox())!
      expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    }
    const search = page.getByRole('searchbox', {
      name: es ? 'Buscar criatura' : 'Search creatures',
    })
    await search.fill('wolf')
    const wolfRow = page.locator('[data-row-key="srd:wolf"]')
    await wolfRow.getByRole('button', { name: es ? 'Comparar a Lobo' : 'Compare Wolf' }).click()
    await wolfRow.locator('.bst-row-main').click()
    const pane = detail(page)
    await expect(pane.getByRole('heading', { name: wolf, exact: true }).first()).toBeVisible()
    // The encounter's bestiary has the whole width: a tablet holds the pane there, a phone the sheet.
    const sheeted = (await page.locator('.bst-sheet').count()) > 0
    const dial = pane.getByRole('textbox', { name: es ? 'Cuántas' : 'How many' })
    await dial.fill('3')
    await capture(page, info.outputPath('contextual-bestiary.png'), { fullPage: false })
    await expectTouchTargets(pane, '.bst-actions button:visible', { height: 44, width: 44 })
    await audit(page, sheeted ? '[role="dialog"]' : 'body')
    const addThree = pane.getByRole('button', {
      name: es ? 'Añadir 3 a Cripta' : 'Add 3 to Cripta',
      exact: true,
    })
    // The request that succeeds is held open, so the test can move focus while it runs.
    let gate: Promise<void> = Promise.resolve()
    let open = () => {}
    await page.route('**/rest/v1/rpc/add_combatants', async (route) => {
      await gate
      await route.fallback()
    })
    if (checkRetry) {
      await addThree.click()
      await expect(pane.locator('.bst-add-status').getByRole('alert')).toBeInViewport()
      await expect(addThree).toBeFocused()
      expect(fight.combatants).toHaveLength(3)
    }
    gate = new Promise<void>((resolve) => (open = resolve))
    const requested = page.waitForRequest('**/rest/v1/rpc/add_combatants')
    if (checkRetry) await addThree.press('Enter')
    else await addThree.click()
    await requested
    // UI review: focus the user moved during the request is not pulled back to the button.
    await dial.focus()
    open()
    await expect(pane.getByRole('status').filter({ hasText: `3 × ${wolf}` })).toBeVisible()
    await expect(pane.getByRole('button', { name: es ? 'Deshacer' : 'Undo' })).toBeVisible()
    await expect(dial).toHaveValue('1')
    await page.waitForTimeout(1300)
    await expect(dial).toBeFocused()

    if (sheeted) {
      await page.keyboard.press('Escape')
      await expect(page.locator('.bst-sheet')).toHaveCount(0)
      await expect(wolfRow.locator('.bst-row-main')).toBeFocused()
    }
    await expect(search).toHaveValue('wolf')
    await search.fill('zombie')
    const zombieRow = page.locator('[data-row-key="srd:zombie"]')
    await zombieRow
      .getByRole('button', { name: es ? 'Comparar a Zombi' : 'Compare Zombie' })
      .click()
    const comparison = page.getByRole('region', {
      name: es ? /Comparar criaturas/ : /Compare creatures/,
    })
    await expect(comparison).toContainText(wolf)
    await expect(comparison).toContainText(zombie)
    await expect(comparison).toContainText(es ? 'VD 1/4' : 'CR 1/4')
    await expect(comparison).toContainText(es ? 'Enemigo' : 'Enemy')
    await capture(page, info.outputPath('creature-comparison.png'), { fullPage: false })
    await comparison.getByRole('button', { name: zombie, exact: true }).click()
    await pane
      .getByRole('button', { name: es ? 'Añadir a Cripta' : 'Add to Cripta', exact: true })
      .click()
    await expect(pane.getByRole('status').filter({ hasText: `1 × ${zombie}` })).toBeVisible()
    expect(fight.combatants.map((creature) => creature.srd_id)).toEqual([
      'wolf',
      'wolf',
      'wolf',
      'zombie',
    ])

    if (sheeted) await page.keyboard.press('Escape')
    await expect(search).toHaveValue('zombie')
    await page.getByRole('link', { name: es ? 'Volver al encuentro' : 'Back to encounter' }).click()
    await expect(page).toHaveURL(new RegExp(`/combat/${encounterId}`))
    await page
      .locator('.combat-rail:visible .combat-row', { hasText: `${wolf} 2` })
      .first()
      .click()
    await page
      .getByRole('button', { name: es ? 'Ajustar este ejemplar' : 'Adjust this instance' })
      .click()
    const stats = page.getByRole('dialog', {
      name: new RegExp(`${es ? 'Ajustar ejemplar' : 'Adjust instance'}.*${wolf} 2`),
    })
    const oldHp = fight.combatants[1]!.max_hp
    await stats.getByRole('textbox', { name: es ? 'PG máximos' : 'Max HP', exact: true }).fill('32')
    await expect(stats.getByText(`${oldHp} → 32`, { exact: false })).toBeVisible()
    await capture(page, info.outputPath('adjust-instance.png'), { fullPage: false })
    await audit(page, '[role="dialog"]')
    await stats.getByRole('button', { name: es ? 'Guardar valores' : 'Save stats' }).click()
    await expect(stats).toHaveCount(0)
    expect(fight.combatants.slice(0, 3).map((creature) => creature.max_hp)).toEqual([
      oldHp,
      32,
      oldHp,
    ])
    expect(server.templates).toHaveLength(0)
  })
}

test('RYT-145 the DM saves a separate campaign variant from an official reference', async ({
  page,
}, info) => {
  test.setTimeout(90_000)
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('wolf')
  const row = page.locator('[data-row-key="srd:wolf"]')
  // A row is one tab stop; the bookmark lives in the stat block's menu.
  await expect(row.getByRole('button')).toHaveCount(1)
  await row.locator('.bst-row-main').click()
  const pane = detail(page)
  await fromMenu(pane, page, 'Añadir Lobo a favoritas', 'Lobo')
  await expect(page.getByText('Lobo está en favoritas.')).toBeVisible()
  await pane.getByRole('button', { name: 'Más acciones para Lobo' }).click()
  // The entry names what it does: the bookmark is filled and the word is now "Quitar".
  await page.getByRole('menuitem', { name: 'Quitar Lobo de favoritas' }).click()
  await expect(page.getByText('Lobo se quitó de favoritas.')).toBeVisible()
  await pane.getByRole('button', { name: 'Más acciones para Lobo' }).click()
  await page.getByRole('menuitem', { name: 'Crear variante de campaña' }).click()
  const editor = page.getByRole('dialog', { name: 'Variante de campaña de Lobo' })
  await expect(
    editor.getByText('Nueva plantilla de campaña para usar en futuros encuentros.'),
  ).toBeVisible()
  await editor.getByRole('textbox', { name: 'Nombre', exact: true }).first().fill('Lobo del umbral')
  await editor.getByText(/cambio[s]? respecto a Lobo/).click()
  await expect(editor.getByText('Nombre · Lobo → Lobo del umbral')).toBeVisible()
  await capture(page, info.outputPath('campaign-variant.png'), { fullPage: false })
  await audit(page, '[role="dialog"]')
  await editor.getByRole('button', { name: 'Guardar criatura' }).click()
  await expect(
    pane.getByRole('heading', { name: 'Lobo del umbral', exact: true }).first(),
  ).toBeVisible()
  expect(server.templates).toHaveLength(1)
  expect(server.templates[0]).toMatchObject({
    name: 'Lobo del umbral',
    srd_id: 'wolf',
    challenge: '1/4',
  })
  expect(server.templates[0]?.srd_override).toBeFalsy()
  await page.keyboard.press('Escape')
  await expect(row).toBeVisible()
})

test('RYT-046 the DM searches the SRD catalogue and reads a full stat block', async ({
  page,
}, info) => {
  test.setTimeout(120_000)
  const server = combatServer()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  // RYT-179: the open panel is marked (the switcher names it on phones).
  if (page.viewportSize()!.width < 768)
    await expect(page.getByRole('button', { name: 'Bestiario, cambiar de panel' })).toBeVisible()
  else
    await expect(
      page
        .getByRole('navigation', { name: 'Centro de mando DM' })
        .getByRole('link', { name: 'Bestiario', exact: true }),
    ).toHaveAttribute('aria-current', 'page')
  await audit(page)
  await expectTouchTargets(page, '.bst-row-main:visible')
  await evidence(page, info, 'list')

  // Search works in both languages and without accents; Enter opens the best match.
  const search = page.getByRole('searchbox', { name: 'Buscar criatura' })
  await search.fill('dragon rojo adulto')
  await expect(page.getByText('1 criatura', { exact: true })).toBeVisible()
  await search.press('Enter')
  const pane = detail(page)
  await expect(pane.getByRole('heading', { name: 'Dragón rojo adulto' }).first()).toBeVisible()
  await expect(page).toHaveURL(/creature=srd%3Aadult-red-dragon|creature=srd:adult-red-dragon/)
  for (const section of ['Atributos', 'Acciones', 'Acciones legendarias'])
    await expect(pane.getByRole('heading', { name: section, exact: true })).toBeVisible()
  // RYT-091: short wide sheets show a second copy at the top of the reading; one is always hidden.
  await expect(
    pane.locator('.sb-abilities:visible').getByText('Fuerza 27, modificador +8, salvación +8'),
  ).toBeAttached()
  await expect(pane.getByText(/SRD 5\.2\.1, p\. \d+/)).toBeVisible()
  // Rules terms in the stat block open the glossary.
  await expect(pane.locator('.glossary-term').first()).toBeVisible()
  await audit(page)
  await evidence(page, info, 'stat-block')
  // RYT-226: the parts index brings a heading up; the condensed head stays under the bar (the
  // pane's bar is pinned at its top) and never covers the heading.
  await pane
    .getByRole('navigation', { name: 'Ir a una parte de la ficha' })
    .getByRole('button', { name: 'Acciones legendarias' })
    .click()
  const legendary = pane.getByRole('heading', { name: 'Acciones legendarias', exact: true })
  await expect(legendary).toBeFocused()
  await expect(legendary).toBeInViewport()
  const condensed = pane.locator('.sb-condensed')
  await expect(condensed).toHaveAttribute('data-shown', 'true')
  await expect(condensed).toContainText('Dragón rojo adulto')
  const head = (await condensed.boundingBox())!
  expect((await legendary.boundingBox())!.y).toBeGreaterThanOrEqual(head.y + head.height - 1)
  await evidence(page, info, 'condensed', 'RYT-226')
  // The sheet closes with Escape and focus returns to the list.
  await page.keyboard.press('Escape')
  await expect(page.locator('.bst-sheet')).toHaveCount(0)

  // English names find Spanish rows; filters narrow the list and say how many remain.
  await search.fill('Wolf')
  await expect(page.locator('.bst-row-name').first()).toHaveText('Lobo')
  await search.fill('')
  await page.getByRole('button', { name: 'Filtros' }).click()
  const filters = phone(info)
    ? page.getByRole('dialog', { name: 'Filtros' })
    : page.locator('.mantine-Popover-dropdown')
  await filters.getByText('Muerto viviente', { exact: true }).click()
  await expect(page.getByRole('status').filter({ hasText: /^\d+ criaturas?$/ })).toHaveText(
    /^(1[0-9]|9) criaturas$/,
  )
  await evidence(page, info, 'filters')
  await filters.getByRole('button', { name: /^Ver \d+ criaturas?$/ }).click()
  await jumpTo(page, 'Z')
  await expect(page.getByRole('button', { name: /^Zombi/ }).first()).toBeVisible()
  // Favourites live on this device, in the stat block's menu.
  await page
    .getByRole('button', { name: /^Zombi/ })
    .first()
    .click()
  await fromMenu(detail(page), page, 'Añadir Zombi a favoritas', 'Zombi')
  await page.keyboard.press('Escape')
  await expect(page.locator('.bst-sheet')).toHaveCount(0)
  await chooseSource(page, 'Favoritas')
  await expect(page.getByText('1 criatura', { exact: true })).toBeVisible()
  expect(errors).toEqual([])
})

test('the filters dropdown fits a short screen and keeps its results button in reach', async ({
  page,
}, info) => {
  test.skip(phone(info), 'Phones use the filters drawer')
  const server = combatServer()
  await page.setViewportSize({ width: info.project.use.viewport?.width ?? 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  await page.getByRole('button', { name: 'Filtros' }).click()
  const filters = page.locator('.mantine-Popover-dropdown')
  await expect(page.getByRole('button', { name: /^Filtros/ })).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  await expect(filters).toHaveRole('dialog')
  // The dropdown stays inside the viewport and scrolls inside instead of the page.
  const box = (await filters.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual(900)
  await filters.getByText('Muerto viviente', { exact: true }).click()
  await filters.getByRole('button', { name: /^Ver \d+ criaturas?$/ }).click()
  await expect(filters).toHaveCount(0)
  await jumpTo(page, 'Z')
  await expect(page.getByRole('button', { name: /^Zombi/ }).first()).toBeVisible()
})

test('with large text and little room, the filters open in a side sheet', async ({
  page,
}, info) => {
  test.skip(phone(info), 'Phones always use the bottom sheet')
  const server = combatServer()
  // Short enough that, at 150% text, the dropdown would not fit under the button.
  await page.setViewportSize({ width: info.project.use.viewport?.width ?? 1440, height: 640 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  await page.addStyleTag({ content: 'html { font-size: 150% }' })
  const open = page.getByRole('button', { name: /^Filtros/ })
  await open.click()
  const filters = page.getByRole('dialog', { name: 'Filtros' })
  await expect(filters).toBeVisible()
  await expect(open).toHaveAttribute('aria-expanded', 'true')
  await expect(page.locator('.bst-filter-dropdown')).toHaveCount(0)
  await filters.getByText('Muerto viviente', { exact: true }).click()
  await filters.getByRole('button', { name: /^Ver \d+ criaturas?$/ }).click()
  await expect(filters).toHaveCount(0)
  await expect(open).toBeFocused()
  await jumpTo(page, 'Z')
  await expect(page.getByRole('button', { name: /^Zombi/ }).first()).toBeVisible()
})

test('the list reads like an index and the filters in force are one muted line with Clear', async ({
  page,
}, info) => {
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  // Without a query the rows sit under letter rules; the challenge rating is a chip on the row.
  await expect(
    page.getByRole('heading', { level: 3, name: /^A \(\d+ en este grupo\)$/ }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: /^Aboleth .* VD 10$/ })).toBeVisible()
  // "/" jumps to the search from the list.
  await page.getByRole('button', { name: /^Aboleth/ }).focus()
  await page.keyboard.press('/')
  await expect(page.getByRole('searchbox', { name: 'Buscar criatura' })).toBeFocused()

  await page.getByRole('button', { name: 'Filtros' }).click()
  const filters = phone(info)
    ? page.getByRole('dialog', { name: 'Filtros' })
    : page.locator('.mantine-Popover-dropdown')
  await filters.getByText('Dragón', { exact: true }).click()
  await filters.getByRole('button', { name: /^Ver \d+ criaturas?$/ }).click()
  await expect(filters).toHaveCount(0)
  // RYT-205: the order comes from Sort, beside Filters, and is not a filter.
  await page.getByRole('button', { name: /^Ordenar: Nombre, de la A a la Z$/i }).click()
  const sorting = page.getByRole('dialog', { name: 'Ordenar por' })
  await sorting.getByText('Valor de desafío', { exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(sorting).toHaveCount(0)
  await expect(
    page.getByRole('button', { name: /^Ordenar: VD, valor de desafío, menor primero$/i }),
  ).toBeVisible()
  // RYT-231: sorting by CR is one list with no headings, each creature naming its CR; the
  // filters in force are one muted line of words, no chips.
  await expect(page.locator('.bst-group-head')).toHaveCount(0)
  await expect(page.locator('.bst-row-main').first()).toHaveAccessibleName(/VD\s1\/8$/)
  const line = page.locator('.bst-filter-line')
  await expect(line).toHaveText(/^Dragón/)
  await expect(line).not.toContainText('desafío')
  await expect(page.locator('.bst-active-chip')).toHaveCount(0)
  await expectTouchTargets(page, '.bst-filter-line button:visible')
  await audit(page)
  await evidence(page, info, 'active-filters', 'RYT-050')
  if (phone(info)) {
    // The head keeps its rows: the search, the view and the "+" side by side; the source, Sort
    // and Filters under them; the list starts right under the lines.
    const tops = (selectors: string[]) =>
      page.evaluate(
        (list) =>
          list.map((selector) => document.querySelector(selector)!.getBoundingClientRect().top),
        selectors,
      )
    const first = await tops(['#bestiary-search', '.bst-view', '.bst-add'])
    expect(Math.max(...first) - Math.min(...first)).toBeLessThan(12)
    const second = await tops(['.bst-source-select', '.bst-sort-button', '.bst-filter-button'])
    expect(Math.max(...second) - Math.min(...second)).toBeLessThan(12)
    const row = await page.locator('.bst-row-main').first().boundingBox()
    expect(row!.y).toBeLessThan(520)
  }
  // Clear takes every filter off at once and focus goes to the Filters button.
  await line.getByRole('button', { name: 'Quitar filtros' }).click()
  await expect(line).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Filtros/ })).toBeFocused()
  await expect(page.getByText('330 criaturas', { exact: true })).toBeVisible()
  // Clearing the filters keeps the order, and so does a reload.
  await expect(page.locator('.bst-row-main').first()).toHaveAccessibleName(/VD\s0$/)
  await page.reload()
  await expect(page.getByText(/^\d+ criaturas?$/)).toBeVisible({ timeout: 15_000 })
  await expect(
    page.getByRole('button', { name: /^Ordenar: VD, valor de desafío, menor primero$/i }),
  ).toBeVisible()
})

test('RYT-227 the creature opens in one centred window at every width and text size', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'identity-desktop', 'One project walks the widths')
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  for (const [width, text] of [
    [820, '100%'],
    [820, '150%'],
    [1280, '100%'],
    [1280, '150%'],
    [1440, '100%'],
  ] as const) {
    await page.setViewportSize({ width, height: 900 })
    await openBestiary(page)
    await page.addStyleTag({ content: `html { font-size: ${text} }` })
    await page.getByRole('button', { name: /^Aboleth/ }).click()
    const window = page.locator('.bst-sheet')
    await expect(window.getByRole('heading', { name: 'Aboleth' }).first()).toBeVisible()
    await expect(page.locator('.bst-detail')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    // Centred over the list, inside the screen, with room on both sides.
    await expect
      .poll(async () => {
        const box = (await window.boundingBox())!
        // The locked page keeps its scrollbar's gutter: centred within it.
        return box.x > 0 && Math.abs(box.x - (width - box.x - box.width)) < 24
      })
      .toBe(true)
    await window.getByRole('button', { name: 'Volver a la lista' }).click()
    await expect(window).toHaveCount(0)
    await expect(page.getByRole('button', { name: /^Aboleth/ })).toBeFocused()
  }
})

test('RYT-046/048 the DM adds SRD creatures to an encounter with an alias and rolled hit points', async ({
  page,
}, info) => {
  test.setTimeout(120_000)
  const server = combatServer()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  const created = server.act('create_encounter', {
    encounter_name: 'Cripta',
    request_id: 'crypt',
  }) as { encounter_id: string }
  await openBestiary(page)
  await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('dragon rojo joven')
  await pick(page, /^Dragón rojo joven/)
  await detail(page).getByRole('button', { name: 'Añadir a un encuentro' }).click()
  const dialog = page.getByRole('dialog', { name: 'Añadir Dragón rojo joven a un encuentro' })
  await expect(dialog).toBeVisible()
  // UI review F1: Escape closes only the dialog; the stat block sheet stays and gets focus back.
  await expect(dialog.getByRole('textbox', { name: 'Cuántas' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(detail(page).getByRole('button', { name: 'Añadir a un encuentro' })).toBeFocused()
  await detail(page).getByRole('button', { name: 'Añadir a un encuentro' }).click()
  await dialog.getByRole('textbox', { name: 'Cuántas' }).fill('2')
  // Table options fold under one summary line.
  await dialog.getByRole('button', { name: /^Opciones de mesa/ }).click()
  await dialog.getByLabel('Nombre para la mesa').fill('Sombra alada')
  await dialog.locator('label', { hasText: /^Tirar 17d10 \+ 85/ }).click()
  await expect(
    dialog.getByText('Se creará 1 contador: Aliento de fuego (recarga 5–6).'),
  ).toBeVisible()
  await audit(page, '[role="dialog"]')
  await expectTouchTargets(dialog, 'button:visible')
  await evidence(page, info, 'add-dialog', 'RYT-048')
  await dialog.getByRole('button', { name: 'Añadir 2 a Cripta' }).click()
  // The dialog closes and the stat block keeps one line that says what was added.
  await expect(dialog).toHaveCount(0)
  const done = detail(page)
  await expect(
    done.getByRole('status').filter({ hasText: '2 × Dragón rojo joven en Cripta' }),
  ).toBeVisible()
  const added = server.encounters.find((e) => e.id === created.encounter_id)!.combatants
  expect(added.map((c) => [c.name, c.public_name, c.srd_id])).toEqual([
    ['Dragón rojo joven 1', 'Sombra alada 1', 'young-red-dragon'],
    ['Dragón rojo joven 2', 'Sombra alada 2', 'young-red-dragon'],
  ])
  expect(added[0]!.trackers?.some((t) => t.kind === 'recharge' && t.min === 5)).toBe(true)

  // The console shows the alias, the trackers and the stat block of the creature.
  await done.getByRole('link', { name: 'Abrir el encuentro' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Cripta' })).toBeVisible({
    timeout: 15_000,
  })
  await page
    .locator('.combat-rail:visible .combat-row', { hasText: 'Dragón rojo joven 1' })
    .first()
    .click()
  const creature = page.locator('.combat-detail:visible').first()
  await expect(creature.getByText('La mesa ve: Sombra alada 1')).toBeVisible()
  await expect(creature.getByRole('heading', { name: 'Contadores' })).toBeVisible()
  // The toggle is named by its visible state; the ability and the effect describe it.
  const breath = creature.getByRole('button', { name: 'Disponible · recarga 5–6' })
  await expect(breath).toHaveAccessibleDescription(/Aliento de fuego .*Marcar .* como gastada/)
  await breath.click()
  await expect.poll(() => added[0]!.trackers?.find((t) => t.kind === 'recharge')?.spent).toBe(true)
  await creature.getByRole('button', { name: 'Ficha de Dragón rojo joven' }).click()
  await expect(creature.getByRole('heading', { name: 'Acciones', exact: true })).toBeVisible()
  await evidence(page, info, 'console-creature', 'RYT-048')
  await creature.getByRole('button', { name: 'Revelar que es Dragón rojo joven 1' }).click()
  await expect.poll(() => added[0]!.public_name).toBeUndefined()
  expect(errors).toEqual([])
})

test('RYT-047/049 the DM customises an SRD creature, builds one from an archetype and pastes one', async ({
  page,
}, info) => {
  test.setTimeout(150_000)
  const server = combatServer()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)

  // Edit (RYT-089): the SRD wolf gets a campaign version that keeps its origin; the official one
  // never changes.
  await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('lobo')
  await pick(page, /^Lobo/)
  await fromMenu(detail(page), page, 'Editar', 'Lobo')
  let editor = page.getByRole('dialog', { name: 'Editar Lobo en esta campaña' })
  await expect(editor).toBeVisible()
  await editor.getByRole('textbox', { name: 'Nombre', exact: true }).first().fill('Lobo de sombra')
  // UI review R2: tags and alignment come from the SRD type line ("Bestia Mediana, sin alineamiento").
  await expect(editor.getByRole('textbox', { name: 'Etiquetas' })).toHaveValue('')
  await expect(editor.getByRole('textbox', { name: 'Alineamiento' })).toHaveValue(
    'sin alineamiento',
  )
  // UI review F3: closing with changes asks first; keeping on editing keeps the draft.
  await page.keyboard.press('Escape')
  const discard = page.getByRole('dialog', { name: '¿Descartar los cambios?' })
  await expect(discard.getByRole('button', { name: 'Seguir editando' })).toBeFocused()
  await discard.getByRole('button', { name: 'Seguir editando' }).click()
  await expect(editor.getByRole('textbox', { name: 'Nombre', exact: true }).first()).toHaveValue(
    'Lobo de sombra',
  )
  await audit(page, '[role="dialog"]')
  await evidence(page, info, 'editor', 'RYT-047')
  if ((info.project.use.viewport?.width ?? 1440) < 992) {
    await editor.locator('.bst-editor-switch label', { hasText: 'Vista previa' }).click()
    await expect(editor.getByRole('heading', { name: 'Lobo de sombra' })).toBeVisible()
    await evidence(page, info, 'editor-preview', 'RYT-047')
    await editor.locator('.bst-editor-switch label', { hasText: 'Editar' }).click()
  } else await expect(editor.getByRole('heading', { name: 'Lobo de sombra' })).toBeVisible()
  await expect(editor.getByText(/Por sus números parece VD/)).toBeVisible()
  await editor.getByRole('button', { name: 'Guardar criatura' }).click()
  await expect(page.getByText('Guardado solo en esta campaña: Lobo de sombra.')).toBeVisible()
  const wolf = server.templates.find((t) => t.name === 'Lobo de sombra')!
  expect(wolf).toMatchObject({
    srd_id: 'wolf',
    srd_override: true,
    hp_formula: '2d8+2',
    challenge: '1/4',
    creature_type: 'beast',
  })
  expect((wolf.stat_block as { sections: unknown[] }).sections.length).toBeGreaterThan(0)
  await expect(detail(page).getByText('Modificada en esta campaña')).toBeVisible({
    timeout: 15_000,
  })
  // The saved creature opens in the sheet once the list knows it: close it only when it is there.
  await expect(page.locator('.bst-sheet')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.bst-sheet')).toHaveCount(0)

  // Archetype and CR: a leader draft with SRD-median numbers.
  await newCreature(page)
  const start = page.getByRole('dialog', { name: '¿Cómo quieres empezar?' })
  await audit(page, '[role="dialog"]')
  await evidence(page, info, 'start', 'RYT-049')
  await start.getByRole('button', { name: /Arquetipo y VD/ }).click()
  const arch = page.getByRole('dialog', { name: 'Arquetipo y valor de desafío' })
  await arch.getByRole('textbox', { name: 'Nombre' }).fill('Capitán orco')
  await arch.getByText('Líder', { exact: true }).click()
  await expect(arch.getByRole('radio', { name: /Líder/ })).toBeChecked()
  await evidence(page, info, 'archetype', 'RYT-049')
  await arch.getByRole('button', { name: 'Crear borrador' }).click()
  editor = page.getByRole('dialog', { name: 'Nueva criatura' })
  await expect(editor.getByRole('textbox', { name: 'Nombre', exact: true }).first()).toHaveValue(
    'Capitán orco',
  )
  await editor.getByRole('button', { name: 'Guardar criatura' }).click()
  await expect(page.getByText('Guardado en el bestiario: Capitán orco.')).toBeVisible()
  const captain = server.templates.find((t) => t.name === 'Capitán orco')!
  expect(captain).toMatchObject({ challenge: '2', creature_type: 'monstrosity' })
  // The saved creature opens in the sheet once the list knows it: close it only when it is there.
  await expect(page.locator('.bst-sheet')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.bst-sheet')).toHaveCount(0)

  // Paste: a 2014 block from a book becomes a draft to review.
  await newCreature(page)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Pegar texto/ })
    .click()
  const paste = page.getByRole('dialog', { name: 'Pegar una ficha' })
  await paste.getByRole('textbox', { name: 'Texto de la ficha' }).fill(`Bandit Captain
Medium humanoid (any race), any non-lawful alignment
Armor Class 15 (studded leather)
Hit Points 65 (10d8 + 20)
Speed 30 ft.
STR DEX CON INT WIS CHA
15 (+2) 16 (+3) 14 (+2) 14 (+2) 11 (+0) 14 (+2)
Challenge 2 (450 XP)
Actions
Scimitar. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) slashing damage.`)
  await paste.getByRole('button', { name: 'Leer la ficha' }).click()
  editor = page.getByRole('dialog', { name: 'Nueva criatura' })
  await expect(editor.getByRole('textbox', { name: 'Nombre', exact: true }).first()).toHaveValue(
    'Bandit Captain',
  )
  await editor.getByRole('button', { name: 'Guardar criatura' }).click()
  await expect(page.getByText('Guardado en el bestiario: Bandit Captain.')).toBeVisible()
  expect(server.templates.find((t) => t.name === 'Bandit Captain')).toMatchObject({
    armor_class: 15,
    max_hp: 65,
    hp_formula: '10d8+20',
    challenge: '2',
  })
  expect(errors).toEqual([])
})

test('RYT-051 bestiary instruments: CR bands, glyph tiles, size bases and dials', async ({
  page,
}, info) => {
  test.setTimeout(120_000)
  const server = combatServer()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)

  // Filters: a CR band is a toggle; type and size are native checkboxes painted as tiles.
  await page.getByRole('button', { name: 'Filtros' }).click()
  const filters = phone(info)
    ? page.getByRole('dialog', { name: 'Filtros' })
    : page.locator('.mantine-Popover-dropdown')
  const epic = filters.getByRole('button', { name: /^Épicas/ })
  await epic.click()
  await expect(epic).toHaveAttribute('aria-pressed', 'true')
  await expect(filters.getByText('Valor de desafío: 17 a 30')).toBeVisible()
  await filters.getByText('Dragón', { exact: true }).click()
  await expect(filters.getByRole('checkbox', { name: 'Dragón' })).toBeChecked()
  await filters.getByText('Gargantuesco', { exact: true }).click()
  await expect(filters.getByRole('checkbox', { name: 'Gargantuesco' })).toBeChecked()
  await audit(page, phone(info) ? '[role="dialog"]' : '.mantine-Popover-dropdown')
  await expectTouchTargets(filters, '.bst-tile:visible, .bst-tier:visible')
  await evidence(page, info, 'filters', 'RYT-051')
  await filters.getByRole('button', { name: /^Ver \d+ criaturas?$/ }).click()
  await expect(page.getByRole('button', { name: /^Dragón rojo anciano/ })).toBeVisible()

  // Archetype: the CR is a spin button, size and type are radio tiles.
  await newCreature(page)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Arquetipo y VD/ })
    .click()
  const arch = page.getByRole('dialog', { name: 'Arquetipo y valor de desafío' })
  await arch.getByRole('textbox', { name: 'Nombre' }).fill('Sierpe del pantano')
  const cr = arch.getByRole('spinbutton', { name: 'VD' })
  await expect(cr).toHaveAttribute('aria-valuetext', 'VD 2')
  await cr.focus()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await expect(cr).toHaveAttribute('aria-valuetext', 'VD 4')
  await arch.getByRole('button', { name: 'Restar a VD' }).click()
  await expect(cr).toHaveAttribute('aria-valuetext', 'VD 3')
  await expect(arch.getByText('700 PX · bonificador de competencia +2')).toBeVisible()
  await arch.getByText('Grande', { exact: true }).click()
  await expect(arch.getByRole('radio', { name: 'Grande' })).toBeChecked()
  await arch.getByText('Dragón', { exact: true }).click()
  await expect(arch.getByRole('radio', { name: 'Dragón' })).toBeChecked()
  await audit(page, '[role="dialog"]')
  await evidence(page, info, 'archetype', 'RYT-051')
  await arch.getByRole('button', { name: 'Crear borrador' }).click()
  const editor = page.getByRole('dialog', { name: 'Nueva criatura' })
  await expect(editor.getByRole('radio', { name: 'Grande' })).toBeChecked()
  await expect(editor.getByRole('spinbutton', { name: 'VD' })).toHaveAttribute(
    'aria-valuetext',
    'VD 3',
  )
  // Ability dials step by one; the saving throw is a seal checkbox.
  const strength = editor.getByRole('textbox', { name: 'Puntuación de Fuerza' })
  const before = Number(await strength.inputValue())
  await editor.getByRole('button', { name: 'Sumar a Puntuación de Fuerza' }).click()
  await expect(strength).toHaveValue(String(before + 1))
  await editor.locator('.bst-ability-field', { hasText: 'Fuerza' }).locator('.bst-seal').click()
  await editor.getByText('d10', { exact: true }).click()
  await expect(editor.getByRole('radio', { name: 'd10' })).toBeChecked()
  await audit(page, '[role="dialog"]')
  await evidence(page, info, 'editor', 'RYT-051')
  await editor.getByRole('button', { name: 'Guardar criatura' }).click()
  await expect(page.getByText('Guardado en el bestiario: Sierpe del pantano.')).toBeVisible()
  expect(server.templates.find((t) => t.name === 'Sierpe del pantano')).toMatchObject({
    challenge: '3',
    creature_type: 'dragon',
  })
  expect(errors).toEqual([])
})

test('RYT-052 rows reached by Shift+Tab stay clear of the sticky search and index rows', async ({
  page,
}) => {
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  await page.locator('.bst-row-main').nth(20).focus()
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Shift+Tab')
    const covered = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement
      if (!el.closest('.bst-list')) return 0
      const bar = document.querySelector('.bst-index-row')!.getBoundingClientRect()
      const r = el.getBoundingClientRect()
      return Math.max(0, Math.min(r.bottom, bar.bottom) - r.top)
    })
    expect(covered).toBe(0)
  }
})

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8UaHBgA0wYRUdtBIAHicBeAYWg8oAAAAASUVORK5CYII=',
  'base64',
)

test('RYT-053/088 every SRD creature has art: its thumbnail opens the picture, and the menu changes and restores it', async ({
  page,
}, info) => {
  test.setTimeout(120_000)
  const server = combatServer()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  // List rows show the bundled thumbnail.
  await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('lobo')
  const row = page.locator('.bst-row', { hasText: /^Lobo/ }).first()
  await expect(row.locator('.bst-row-art img')).toHaveAttribute(
    'src',
    /bestiary\/thumbs\/wolf\.webp$/,
  )
  await row.locator('.bst-row-main').click()
  const pane = detail(page)
  // RYT-227: the stat block leads with the picture as a plate across the window, shown whole
  // (never cropped), with the name under it; tapping it opens the picture.
  const thumb = pane.getByRole('button', { name: 'Ver la imagen de Lobo' })
  const picture = thumb.locator('img:not(.sb-plate-backdrop)')
  const more = pane.getByRole('button', { name: 'Más acciones para Lobo' })
  await expect(picture).toHaveAttribute('src', /bestiary\/art\/wolf\.webp$/)
  await expect(picture).toHaveCSS('object-fit', 'contain')
  const heading = pane.locator('.sb-name')
  const at = await settledBox(thumb)
  const name = (await heading.boundingBox())!
  const frame = (await pane.locator('.bst-detail-frame').boundingBox())!
  expect(at.width).toBeGreaterThanOrEqual(frame.width - 20)
  expect(name.y).toBeGreaterThanOrEqual(at.y + at.height - 1)
  await audit(page)
  await evidence(page, info, 'thumb', 'RYT-088')

  // RYT-226: tap, and the picture opens in a window over the page with the credit in one line.
  await thumb.click()
  // The phone and tablet sheet is a dialog named after the creature too.
  const viewer = page.locator('.art-window')
  await expect(viewer).toHaveAccessibleName(/^Lobo Bestia/)
  await expect(viewer.locator('.art-window-picture img')).toHaveAttribute(
    'src',
    /bestiary\/art\/wolf\.webp$/,
  )
  await expect(viewer.getByText('Imagen de Lobo', { exact: true })).toBeAttached()
  // Author and licence in one line; Details opens the source and the rest of the credit.
  await expect(viewer.locator('.art-window-credit-line')).toContainText('© Rytta')
  await expect(viewer.getByText('Autoría', { exact: true })).toBeHidden()
  const credit = viewer.getByRole('button', { name: 'Detalles' })
  await expect(credit).toHaveAttribute('aria-expanded', 'false')
  await credit.click()
  await expect(credit).toHaveAttribute('aria-expanded', 'true')
  for (const term of ['Autoría', 'Licencia', 'Fuente'])
    await expect(viewer.getByText(term, { exact: true })).toBeVisible()
  await expect(viewer.getByRole('link', { name: /Créditos de arte de Rytta/ })).toHaveAttribute(
    'href',
    /docs\/bestiary-art-credits\.md$/,
  )
  await audit(page, '.art-window')
  await expectTouchTargets(page, '.art-window button:visible, .art-window a:visible')
  if (info.project.name === 'identity-desktop') {
    // A short laptop window scrolls under its sticky actions: a focused link is never behind them.
    const room = page.viewportSize()!
    await page.setViewportSize({ width: 1280, height: 720 })
    const sourceLink = viewer.getByRole('link', { name: /Créditos de arte de Rytta/ })
    await sourceLink.focus()
    await expect(sourceLink).toBeInViewport()
    const link = (await sourceLink.boundingBox())!
    const actions = (await viewer.locator('.art-window-actions').boundingBox())!
    expect(link.y + link.height).toBeLessThanOrEqual(actions.y + 1)
    await page.setViewportSize(room)
  }
  await evidence(page, info, 'viewer', 'RYT-226')
  // View larger: the zoom viewer stacks above; Escape closes it alone, then the window.
  await viewer.getByRole('button', { name: 'Ver en grande' }).click()
  const zoom = page.locator('.image-viewer-content')
  await expect(zoom.getByRole('img', { name: 'Imagen de Lobo' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(zoom).toHaveCount(0)
  await expect(viewer).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(thumb).toBeFocused()

  // Change, from the same window: the file picker, and the DM's image for this campaign replaces
  // the bundled art.
  await thumb.click()
  const chooser = page.waitForEvent('filechooser')
  await viewer.getByRole('button', { name: 'Cambiar la imagen…' }).click()
  await (await chooser).setFiles({ name: 'wolf.png', mimeType: 'image/png', buffer: png })
  await expect(
    pane.getByRole('status').filter({ hasText: 'Imagen de Lobo guardada' }),
  ).toBeVisible()
  await evidence(page, info, 'saved', 'RYT-088')
  await expect
    .poll(() => server.srdImages.get('wolf'))
    .toMatch(new RegExp(`^pre/${campaignId}/srd-wolf/[0-9a-f-]{36}\\.webp$`))
  await expect(picture).toHaveAttribute('src', /public-test\/art\//)
  // Changed from the window: focus is back on the portrait.
  await expect(thumb).toBeFocused()
  // Its window says it is the campaign's own image, with no third-party credit, and offers the
  // bundled art back.
  await thumb.click()
  await expect(viewer).toContainText('Tu imagen para esta criatura en la campaña. Solo la ves tú.')
  await expect(viewer.getByText('Autoría')).toHaveCount(0)
  await expect(
    viewer.getByRole('button', { name: 'Recuperar la ilustración original' }),
  ).toBeVisible()
  await page.getByRole('button', { name: 'Cerrar la imagen' }).click()
  await expect(thumb).toBeFocused()

  // Restore: with the DM's own image the menu offers to bring the art back.
  await more.click()
  for (const entry of [
    'Cambiar la imagen…',
    'Copiar prompt de arte',
    'Recuperar la ilustración original',
  ])
    await expect(page.getByRole('menuitem', { name: entry })).toBeVisible()
  // RYT-154: the same menu copies a prompt for the DM's own image, in the house style.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.getByRole('menuitem', { name: 'Copiar prompt de arte' }).click()
  await expect(pane.getByRole('status').filter({ hasText: 'Prompt copiado' })).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(
    /^Creature portrait .*"Lobo", beast\./,
  )
  await more.click()
  await page.getByRole('menuitem', { name: 'Recuperar la ilustración original' }).click()
  await expect(
    pane.getByRole('status').filter({ hasText: 'Lobo vuelve a tener su ilustración original' }),
  ).toBeAttached()
  await expect.poll(() => server.srdImages.has('wolf')).toBe(false)
  await expect(picture).toHaveAttribute('src', /bestiary\/art\/wolf\.webp$/)
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(more).toBeFocused()
  await audit(page)

  // Keyboard: Enter on the thumbnail opens the viewer; Escape closes only the viewer (the phone
  // sheet stays) and focus returns to the thumbnail.
  await thumb.focus()
  await page.keyboard.press('Enter')
  await expect(viewer).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(thumb).toBeFocused()
  await expect(page.locator('.bst-sheet')).toBeVisible()

  // Art that cannot load: the thumbnail keeps its token with the creature type glyph, and the
  // viewer says so.
  await page.route('**/bestiary/{thumbs,art}/ogre.webp', (route) => route.fulfill({ status: 404 }))
  await page.keyboard.press('Escape')
  await expect(page.locator('.bst-sheet')).toHaveCount(0)
  await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('ogro')
  await page.locator('.bst-row-main', { hasText: /^Ogro/ }).first().click()
  const ogre = detail(page).getByRole('button', { name: 'Ver la imagen de Ogro' })
  await expect(ogre.locator('.combat-token-glyph')).toBeVisible()
  await ogre.click()
  await expect(viewer).toContainText('No se puede mostrar esta imagen ahora.')
  await page.keyboard.press('Escape')
  await expect(ogre).toBeFocused()
  expect(errors).toEqual([])
})

test('RYT-098 a creature row is one tab stop: its picture is not a control, the row opens the stat block', async ({
  page,
}, info) => {
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('lobo')
  const row = page.locator('.bst-row', { hasText: /^Lobo/ }).first()
  const main = row.locator('.bst-row-main')
  // One button per row: no picture button, no bookmark, no badge.
  await expect(row.getByRole('button')).toHaveCount(1)
  await expect(
    row.locator('.combat-token-open, .bst-fav, .bst-source-badge, .mantine-Badge-root'),
  ).toHaveCount(0)
  await expectTouchTargets(row, '.bst-row-main')
  // Arrow keys move between rows.
  await main.focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('.bst-row-main').nth(1)).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(main).toBeFocused()
  // A tap opens the stat block and marks the row.
  await main.click()
  await expect(main).toHaveAttribute('aria-current', 'true')
  await expect(detail(page).locator('.sb-name')).toHaveText('Lobo')
  await evidence(page, info, 'row-selected', 'RYT-098')
})

test('RYT-181 a campaign creature without a picture gets its thumbnail from the menu', async ({
  page,
}) => {
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  const score = { score: 20, mod: 5, save: 5 }
  server.act('save_combatant_template', {
    target_template: null,
    expected_revision: null,
    data: {
      name: 'Sierpe del pantano',
      side: 'enemy',
      max_hp: 256,
      armor_class: 19,
      initiative_bonus: 2,
      legendary_max: 0,
      notes: '',
      stat_block: {
        name: 'Sierpe del pantano',
        meta: 'Dragón Enorme, caótico malvado',
        ac: '19',
        initiative: '+12 (22)',
        hp: '256 (19d12 + 133)',
        speed: '12 m, nadar 12 m',
        abilities: { str: score, dex: score, con: score, int: score, wis: score, cha: score },
        details: { languages: 'común, dracónico' },
        cr: '17',
        sections: [
          {
            kind: 'actions',
            entries: [{ key: 'bite', name: 'Mordisco', text: ['Una dentellada muy larga.'] }],
          },
        ],
      },
    },
    request_id: crypto.randomUUID(),
  })
  await page.goto(`./campaign/${campaignId}/members?panel=bestiary`)
  await expect(page.getByText('1 criatura', { exact: true })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('sierpe')
  await page
    .locator('.bst-row', { has: page.getByText('Sierpe del pantano', { exact: true }) })
    .first()
    .locator('.bst-row-main')
    .click()
  const pane = detail(page)
  // No picture yet: a token beside the name that is not a control.
  await expect(pane.getByRole('button', { name: /^Ver la imagen/ })).toHaveCount(0)
  await expect(pane.locator('.bst-thumb')).toBeVisible()
  await pane.getByRole('button', { name: 'Más acciones para Sierpe del pantano' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('menuitem', { name: 'Añadir una imagen…' }).click()
  await (await chooser).setFiles({ name: 'sierpe.png', mimeType: 'image/png', buffer: png })
  await expect(pane.getByRole('status').filter({ hasText: 'guardada' })).toBeVisible({
    timeout: 15_000,
  })
  await expect(
    pane.getByRole('button', { name: 'Ver la imagen de Sierpe del pantano' }),
  ).toBeVisible()
  await expect(
    pane.getByRole('button', { name: 'Más acciones para Sierpe del pantano' }),
  ).toBeFocused()
})

test('RYT-046 Players never reach the bestiary', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const server = combatServer()
  await identityFixture(page, {
    player: true,
    party: true,
    sheet: 'complete',
    modules: ['party', 'combat'],
  })
  await server.install(page)
  const templateRequests: string[] = []
  page.on('request', (r) => {
    if (r.url().includes('list_combatant_templates')) templateRequests.push(r.url())
  })
  await page.goto(`./campaign/${campaignId}/members?panel=bestiary`)
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('navigation', { name: 'Centro de mando DM' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Bestiario' })).toHaveCount(0)
  expect(templateRequests).toEqual([])
})

// RYT-117: 330 creatures mount only the groups near the viewport.
test('RYT-117 the list mounts a bounded number of rows; jumps, search and keys reach the rest', async ({
  page,
}) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await combatServer().install(page)
  await openBestiary(page)
  expect(await page.locator('.bst-row').count()).toBeLessThan(120)
  // The jump strip reaches a group whose rows were not mounted; the heading keeps its count.
  await jumpTo(page, 'Z')
  await expect(page.getByRole('heading', { level: 3, name: /^Z/ })).toBeInViewport()
  await expect(page.getByRole('button', { name: /^Zombi/ }).first()).toBeVisible()
  expect(await page.locator('.bst-row').count()).toBeLessThan(120)
  // Search is complete: a creature from an unmounted group is found.
  const search = page.getByRole('searchbox', { name: 'Buscar criatura' })
  await search.fill('dragon rojo adulto')
  await expect(page.getByRole('button', { name: /^Dragón rojo adulto/ })).toBeVisible()
  await search.fill('')
  // Home and End walk the whole list, including groups that were not mounted yet.
  await page
    .getByRole('button', { name: /^Aboleth/ })
    .first()
    .focus()
  await page.keyboard.press('End')
  await expect(page.locator('.bst-row-main:focus')).toContainText('Zombi')
  await page.keyboard.press('Home')
  await expect(page.locator('.bst-row-main:focus')).toContainText('Aboleth')
  expect(errors).toEqual([])
})

test('RYT-117 a deep link to a late creature scrolls its row into view and opens it', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await combatServer().install(page)
  await page.goto(`./campaign/${campaignId}/members?panel=bestiary&creature=srd:zombie`)
  await expect(detail(page).getByRole('heading', { name: 'Zombi' }).first()).toBeVisible({
    timeout: 30_000,
  })
  expect(await page.locator('.bst-row').count()).toBeLessThan(120)
  await expect(page.locator('.bst-row[data-current]')).toHaveCount(1)
  await expect(page.locator('.bst-row[data-current]')).toBeInViewport()
})

test('RYT-117 clearing a search restores the exact alphabetical groups, without duplicate keys', async ({
  page,
}) => {
  test.setTimeout(120_000)
  const problems: string[] = []
  page.on('pageerror', (e) => problems.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('supabase')) problems.push(m.text())
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await combatServer().install(page)
  await openBestiary(page)
  const strip = () => page.locator('.bst-jump-item').allTextContents()
  const before = await strip()
  expect(new Set(before).size).toBe(before.length)
  expect(before).toEqual([...before].sort((a, b) => a.localeCompare(b, 'es')))
  const search = page.getByRole('searchbox', { name: 'Buscar criatura' })
  for (const word of ['dra', 'a']) {
    await search.pressSequentially(word)
    await expect(page.locator('.bst-jump-item')).toHaveCount(0)
    for (let i = 0; i < word.length; i++) await search.press('Backspace')
    await expect(search).toHaveValue('')
    await expect.poll(strip).toEqual(before)
    // The groups never repeat a letter, however the list was reached.
    const heads = await page.locator('.bst-group-head > span:first-child').allTextContents()
    expect(heads).toEqual(before.filter((letter) => heads.includes(letter)))
    expect(new Set(heads).size).toBe(heads.length)
  }
  expect(problems).toEqual([])
})

test('RYT-117 Back closes a creature like Escape: same row, scroll and focus', async ({ page }) => {
  test.setTimeout(120_000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await combatServer().install(page)
  await openBestiary(page)
  await jumpTo(page, 'M')
  const row = page.getByRole('button', { name: /^Momia/ }).first()
  await expect(row).toBeVisible()
  // Let the jump finish settling before measuring and clicking.
  await page.waitForTimeout(900)
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const topBefore = (await row.boundingBox())!.y
  // Dispatched on the row: Playwright's own click would scroll sticky bars out of the way first.
  await row.dispatchEvent('click')
  await expect(detail(page).getByRole('heading', { name: /Momia/ }).first()).toBeVisible()
  await page.goBack()
  await expect(page.locator('.bst-row[data-current]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Momia/ }).first()).toBeFocused()
  // The row is where it was on screen (not back at the top of a 330-row list).
  const back = (await page
    .getByRole('button', { name: /^Momia/ })
    .first()
    .boundingBox())!
  expect(Math.abs(back.y - topBefore)).toBeLessThan(120)
  // A second open and the close button end on the same row, with no extra history entry left.
  await page
    .getByRole('button', { name: /^Momia/ })
    .first()
    .click()
  await expect(page.locator('.bst-row[data-current]')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: /^Momia/ }).first()).toBeFocused()
})

test('RYT-117 jumps and keyboard walks release what they mounted', async ({ page }) => {
  test.setTimeout(120_000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await combatServer().install(page)
  await openBestiary(page)
  for (const letter of ['M', 'Z', 'D', 'S', 'B', 'V']) await jumpTo(page, letter)
  await jumpTo(page, 'A')
  await page
    .getByRole('button', { name: /^Aboleth/ })
    .first()
    .focus()
  await page.keyboard.press('End')
  await page.keyboard.press('Home')
  for (let i = 0; i < 120; i++) await page.keyboard.press('ArrowDown')
  await expect.poll(() => page.locator('.bst-row').count()).toBeLessThan(160)
  expect(await page.evaluate(() => document.querySelectorAll('.bst-list *').length)).toBeLessThan(
    2600,
  )
})

test('RYT-117 the jump strip stays pinned below the search row while the list scrolls', async ({
  page,
}) => {
  test.setTimeout(120_000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await combatServer().install(page)
  await openBestiary(page)
  await jumpTo(page, 'M')
  const strip = page.locator('.bst-jump')
  const searchRow = page.locator('.bst-toolbar-search')
  await expect(strip).toBeInViewport()
  const bar = (await searchRow.boundingBox())!
  const stripBox = (await strip.boundingBox())!
  // Under the pinned search row, not over it, and the jumped-to heading is clear of both.
  expect(stripBox.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1)
  const head = (await page.getByRole('heading', { level: 3, name: /^M/ }).boundingBox())!
  expect(head.y).toBeGreaterThanOrEqual(stripBox.y + stripBox.height - 1)
})

test('RYT-117 closing a creature opened by a deep link focuses its row', async ({ page }) => {
  test.setTimeout(120_000)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await combatServer().install(page)
  await page.goto(`./campaign/${campaignId}/members?panel=bestiary&creature=srd:zombie`)
  await expect(detail(page).getByRole('heading', { name: 'Zombi' }).first()).toBeVisible({
    timeout: 30_000,
  })
  await page.keyboard.press('Escape')
  await expect(page.locator('.bst-sheet')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Zombi/ }).first()).toBeFocused()
})

// RYT-181: the bestiary at the table: a list that fits a phone screen, the stat block in table
// order, a pane beside the list, and an add that takes two taps.
test('RYT-181 names that start with the query come first and Enter opens the first result', async ({
  page,
}) => {
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  const search = page.getByRole('searchbox', { name: 'Buscar criatura' })
  await search.fill('goblin')
  await expect(page.getByText('5 criaturas', { exact: true })).toBeVisible()
  const names = await page.locator('.bst-row-name').allTextContents()
  // A name or a word of it that starts with the query beats a match inside a word.
  expect(names.indexOf('Capitán hobgoblin')).toBeGreaterThan(names.indexOf('Guerrero goblin'))
  expect(names.indexOf('Capitán hobgoblin')).toBeGreaterThan(names.indexOf('Secuaz goblin'))
  expect(names[0]).toMatch(/goblin$/)
  expect(names[0]).not.toMatch(/hob/i)
  await search.press('Enter')
  await expect(detail(page).locator('.sb-name')).toHaveText(names[0]!)
  // Accents and case are ignored.
  await search.fill('CAPITAN')
  await expect
    .poll(async () => {
      const found = await page.locator('.bst-row-name').allTextContents()
      return found.length > 0 && found.every((name) => /^Capit/.test(name))
    })
    .toBe(true)
})

test('RYT-181 on a phone the first screen shows rows of one tab stop each', async ({
  page,
}, info) => {
  test.skip(!phone(info), 'The first screen of a phone')
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  const fit = await page.evaluate(() => {
    const rows = [...document.querySelectorAll<HTMLElement>('.bst-row')]
    const boxes = rows.map((row) => row.getBoundingClientRect())
    // The bottom navigation covers the last 65px of the screen.
    return {
      first: boxes[0]!.y,
      heights: boxes.slice(0, 8).map((box) => box.height),
      // A name may wrap at its spaces on a wider face (a second line of the name); RYT-205: the
      // meta line wraps too rather than cutting a word.
      nameLines: rows.slice(0, 8).map((row) => {
        const name = row.querySelector('.bst-row-name')!.getBoundingClientRect().height
        const line = parseFloat(getComputedStyle(row.querySelector('.bst-row-name')!).lineHeight)
        return Math.round(name / line)
      }),
      metaLines: rows.slice(0, 8).map((row) => {
        const meta = row.querySelector('.bst-row-meta')!
        return Math.round(
          meta.getBoundingClientRect().height / parseFloat(getComputedStyle(meta).lineHeight),
        )
      }),
      fully: boxes.filter((box) => box.bottom <= innerHeight - 65).length,
      badges: document.querySelectorAll('.bst-list .mantine-Badge-root, .bst-source-badge').length,
      stops: rows.slice(0, 8).map((row) => row.querySelectorAll('button, a, input').length),
    }
  })
  expect(fit.first).toBeLessThan(520)
  expect(fit.metaLines.every((lines) => lines <= 2)).toBe(true)
  fit.heights.forEach((height, index) => {
    // RYT-205: a 64px painting; each extra line of a long name or meta adds a line.
    expect(height).toBeGreaterThanOrEqual(72)
    expect(height).toBeLessThanOrEqual(
      100 + (fit.nameLines[index]! - 1) * 22 + (fit.metaLines[index]! - 1) * 18,
    )
  })
  expect(fit.nameLines.filter((lines) => lines > 1).length).toBeLessThanOrEqual(2)
  expect(fit.fully).toBeGreaterThanOrEqual(4)
  expect(fit.badges).toBe(0)
  expect(fit.stops.every((stops) => stops === 1)).toBe(true)
  // The count is text and the jump strip shares its line.
  const count = (await page.getByText('330 criaturas', { exact: true }).boundingBox())!
  const strip = (await page.locator('.bst-jump').boundingBox())!
  expect(strip.x).toBeGreaterThan(count.x + count.width - 1)
  expect(Math.abs(strip.y + strip.height / 2 - (count.y + count.height / 2))).toBeLessThan(20)
  await audit(page)
  await expectTouchTargets(
    page,
    '.bst-row-main:visible, .bst-head-menu, .bst-add, .bst-filter-button',
  )
  await evidence(page, info, 'first-screen', 'RYT-181')
})

test('RYT-181 the stat block reads in table order and a phone shows AC and HP on its first screen', async ({
  page,
}, info) => {
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  const search = page.getByRole('searchbox', { name: 'Buscar criatura' })
  await search.fill('dragon rojo adulto')
  await search.press('Enter')
  const pane = detail(page)
  await expect(pane.locator('.sb-name')).toHaveText('Dragón rojo adulto')
  // Actions, then traits, then the legendary actions, then the abilities and the details.
  const order = await pane.evaluate((root) => {
    const at = (node: Element | null) => node?.getBoundingClientRect().top ?? Number.NaN
    const title = (text: string) =>
      [...root.querySelectorAll('.sb-section-title')].find((node) => node.textContent === text) ??
      null
    return {
      core: at(root.querySelector('.sb-core')),
      actions: at(title('Acciones')),
      traits: at(title('Atributos')),
      legendary: at(title('Acciones legendarias')),
      abilities: at(root.querySelector('.sb-abilities')),
      details: at(root.querySelector('.sb-details')),
    }
  })
  expect(order.core).toBeLessThan(order.actions)
  expect(order.actions).toBeLessThan(order.traits)
  expect(order.traits).toBeLessThan(order.legendary)
  expect(order.legendary).toBeLessThan(order.abilities)
  expect(order.abilities).toBeLessThan(order.details)
  await expect(pane.locator('.sb-plate-cr')).toContainText('VD 17')
  await audit(page)
  await expectTouchTargets(page, '.bst-detail-inner button:visible')
  await evidence(page, info, 'stat-block-order', 'RYT-181')

  if (!phone(info)) return
  // A phone's first screen: the whole picture, then armor class and hit points above the bar
  // (RYT-227 P1 A: the attacks follow on the first scroll).
  await page.keyboard.press('Escape')
  await expect(page.locator('.bst-sheet')).toHaveCount(0)
  await search.fill('guerrero goblin')
  await search.press('Enter')
  await expect(pane.locator('.sb-name')).toHaveText('Guerrero goblin')
  await settledBox(pane.locator('.sb-core'))
  const view = await page.evaluate(() => {
    const sheet = document.querySelector('.bst-sheet')!
    const bar = sheet.querySelector('.bst-actions')!.getBoundingClientRect()
    const core = sheet.querySelector('.sb-core')!.getBoundingClientRect()
    const entries = [...sheet.querySelectorAll('.sb-entry')].map((node) =>
      node.getBoundingClientRect(),
    )
    return {
      core: core.bottom,
      entries: entries.length,
      barTop: bar.top,
      barHeight: bar.height,
      viewport: innerHeight,
    }
  })
  expect(view.core).toBeLessThanOrEqual(view.barTop)
  expect(view.entries).toBeGreaterThanOrEqual(2)
  expect(view.barHeight).toBeLessThan(80)
})

test('RYT-227 the window steps through the list as filtered: arrows, keys and the count', async ({
  page,
}, info) => {
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  // Nothing open: the list takes the panel's whole width.
  await expect(page.locator('.bst-sheet')).toHaveCount(0)
  const rows = page.locator('.bst-row-main')
  // P9/P10: each row names its origin in a few words.
  await expect(rows.first().locator('.bst-origin')).toHaveText('SRD')
  await rows.first().click()
  const window = page.locator('.bst-sheet')
  const name = window.locator('.sb-name')
  await expect(name).toHaveText('Aboleth')
  // The plate names the source in full under the kind.
  await expect(window.locator('.sb-plate .sb-origin')).toHaveText('SRD 5.2.1')
  const steps = window.locator('.bst-steps')
  const before = steps.getByRole('button', { name: 'Es la primera de la lista' })
  const after = steps.getByRole('button', { name: 'Siguiente: Acechador invisible' })
  await expect(before).toBeDisabled()
  await expect(steps.locator('.bst-steps-count')).toHaveText('1 de 330')
  await audit(page, '.bst-sheet')
  await expectTouchTargets(window, '.bst-window-head button:visible')
  await evidence(page, info, 'window', 'RYT-227')
  // The arrow buttons step and replace the history entry; the new creature starts at the top.
  await window.locator('.bst-detail-frame').evaluate((node) => (node.scrollTop = 400))
  await after.click()
  await expect(name).toHaveText('Acechador invisible')
  await expect(page).toHaveURL(/creature=srd(%3A|:)invisible-stalker/)
  await expect(steps.locator('.bst-steps-count')).toHaveText('2 de 330')
  expect(await window.locator('.bst-detail-frame').evaluate((node) => node.scrollTop)).toBe(0)
  await expect(
    page.getByRole('status').filter({ hasText: 'Acechador invisible, 2 de 330' }),
  ).toBeAttached()
  // The keys step too, but not while typing in a field of the window.
  await page.keyboard.press('ArrowRight')
  await expect(steps.locator('.bst-steps-count')).toHaveText('3 de 330')
  await page.keyboard.press('ArrowLeft')
  await expect(name).toHaveText('Acechador invisible')
  const dial = window.getByRole('textbox', { name: 'Cuántas' })
  if (await dial.count()) {
    await dial.focus()
    await page.keyboard.press('ArrowRight')
    await expect(name).toHaveText('Acechador invisible')
  }
  // Escape closes the window and focus lands on the row of the creature that was open.
  await page.keyboard.press('Escape')
  await expect(window).toHaveCount(0)
  await expect(rows.nth(1)).toBeFocused()
  // The steps follow the filtered list: a search leaves only its matches.
  await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('lobo')
  await page.locator('.bst-row-main', { hasText: /^Lobo/ }).first().click()
  await expect(window.locator('.bst-steps-count')).toHaveText(/^1 de [2-9]$/)
  // Two quick presses step twice.
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await expect(window.locator('.bst-steps-count')).toHaveText(/^3 de [3-9]$/)
  // At the end the arrow keeps focus, so the keys still work.
  await page.keyboard.press('Escape')
  await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('')
  await rows.first().click()
  await window.getByRole('button', { name: 'Siguiente: Acechador invisible' }).click()
  const back = window.getByRole('button', { name: 'Anterior: Aboleth' })
  await back.click()
  await expect(name).toHaveText('Aboleth')
  const first = window.getByRole('button', { name: 'Es la primera de la lista' })
  await expect(first).toBeFocused()
  await expect(first).toHaveAttribute('aria-disabled', 'true')
  // Back on the first creature, the step is still announced.
  await expect(page.getByRole('status').filter({ hasText: 'Aboleth, 1 de 330' })).toBeAttached()
  await page.keyboard.press('ArrowRight')
  await expect(name).toHaveText('Acechador invisible')
  // A sideways swipe on touch steps too; one on the parts index does not.
  const frame = window.locator('.bst-detail-frame')
  const box = (await frame.boundingBox())!
  const swipe = async (target: Locator, from: number, to: number) => {
    const y = box.y + 200
    await target.dispatchEvent('pointerdown', {
      pointerType: 'touch',
      isPrimary: true,
      clientX: from,
      clientY: y,
      bubbles: true,
    })
    await target.dispatchEvent('pointerup', {
      pointerType: 'touch',
      isPrimary: true,
      clientX: to,
      clientY: y + 4,
      bubbles: true,
    })
  }
  const middle = box.x + box.width / 2
  await swipe(frame, middle + 80, middle - 80)
  await expect(name).toHaveText('Acechador osgo')
  await swipe(frame, middle - 80, middle + 80)
  await expect(name).toHaveText('Acechador invisible')
  await swipe(window.locator('.sb-index').first(), middle + 80, middle - 80)
  await expect(name).toHaveText('Acechador invisible')
  // Alone in the list: no steps to show.
  await page.keyboard.press('Escape')
  await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('aboleth')
  await expect(rows).toHaveCount(1)
  await rows.first().click()
  await expect(name).toHaveText('Aboleth')
  await expect(window.locator('.bst-steps').getByRole('button')).toHaveCount(0)
})

/** A campaign with the fight "Cripta" that the DM opened last. */
async function withCrypt(page: Page, server: ReturnType<typeof combatServer>) {
  const { encounter_id: id } = server.act('create_encounter', {
    encounter_name: 'Cripta',
  }) as { encounter_id: string }
  await page.addInitScript(
    ({ id, campaign }) => sessionStorage.setItem(`rytta.combat.lastEncounter.${campaign}`, id),
    { id, campaign: campaignId },
  )
  return server.encounters.find((entry) => entry.id === id)!
}

test('RYT-181 a creature joins the encounter in two taps and Undo removes exactly those', async ({
  page,
}, info) => {
  test.setTimeout(90_000)
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  const fight = await withCrypt(page, server)
  await openBestiary(page)
  await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('lobo')
  // Tap 1: the row. Tap 2: the filled action, which names the encounter.
  await page.locator('.bst-row-main', { hasText: /^Lobo/ }).first().click()
  const pane = detail(page)
  const add = pane.getByRole('button', { name: 'Añadir a Cripta', exact: true })
  await expect(add).toBeVisible()
  await audit(page)
  await expectTouchTargets(pane, '.bst-actions button:visible, .bst-actions a:visible')
  // The label keeps its whole line box: no descender (p, y) is cut by the button's clip.
  expect(await clippedLabels(pane, '.bst-actions .bst-action-primary')).toEqual([])
  await evidence(page, info, 'add-bar', 'RYT-181')
  // One row at every width, about 60px: the stepper, the filled action on one line, and the menu.
  const bar = pane.locator('.bst-actions')
  const barBox = (await bar.boundingBox())!
  expect(barBox.height).toBeGreaterThanOrEqual(56)
  expect(barBox.height).toBeLessThanOrEqual(72)
  const addBox = (await add.boundingBox())!
  expect(addBox.height).toBeLessThanOrEqual(48)
  expect(addBox.width).toBeGreaterThanOrEqual(110)
  const tops = await bar
    .locator('.bst-bar > *')
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().top))
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(4)
  // Adding does not move what the user is reading: a phone's stat block keeps its scroll position.
  const frame = pane.locator('.bst-detail-frame')
  const before = phone(info)
    ? await frame.evaluate((node) => {
        node.scrollTop = 120
        return node.scrollTop
      })
    : 0
  await add.click()
  const status = pane.getByRole('status').filter({ hasText: '1 × Lobo en Cripta' })
  await expect(status).toBeVisible()
  await expect(add).toBeFocused()
  if (phone(info)) {
    expect(before).toBeGreaterThan(0)
    expect(await frame.evaluate((node) => node.scrollTop)).toBe(before)
  }
  expect(fight.combatants.map((c) => c.srd_id)).toEqual(['wolf'])
  await expect(pane.getByRole('link', { name: 'Abrir el encuentro' })).toBeVisible()
  await evidence(page, info, 'added', 'RYT-181')
  // The line stays; another add replaces it, and Undo removes only the last one.
  await pane.getByRole('textbox', { name: 'Cuántas' }).fill('2')
  await pane.getByRole('button', { name: 'Añadir 2 a Cripta' }).click()
  await expect(pane.getByRole('status').filter({ hasText: '2 × Lobo en Cripta' })).toBeVisible()
  expect(fight.combatants).toHaveLength(3)
  const first = fight.combatants[0]!.id
  await pane.getByRole('button', { name: 'Deshacer' }).click()
  await expect(pane.getByRole('status').filter({ hasText: 'Quitadas de Cripta' })).toBeVisible()
  expect(fight.combatants.map((c) => c.id)).toEqual([first])
  await expect(pane.getByRole('button', { name: 'Deshacer' })).toHaveCount(0)
  // Undo takes its own button with it: focus goes to the add button, not to the page.
  await expect(add).toBeFocused()

  // If the encounter moved on and a combatant is already gone, the line says so.
  await pane.getByRole('button', { name: 'Añadir a Cripta', exact: true }).click()
  await expect(pane.getByRole('status').filter({ hasText: '1 × Lobo en Cripta' })).toBeVisible()
  fight.combatants.splice(1, 1)
  await pane.getByRole('button', { name: 'Deshacer' }).click()
  await expect(
    pane.getByRole('status').filter({ hasText: 'No se pudo quitar 1 criatura' }),
  ).toBeVisible()
  expect(fight.combatants.map((c) => c.id)).toEqual([first])
})

test('RYT-181 another encounter or a new one opens the dialog, which leaves the same line', async ({
  page,
}, info) => {
  test.setTimeout(90_000)
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  const fight = await withCrypt(page, server)
  await openBestiary(page)
  await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('zombi')
  await page
    .locator('.bst-row-main', { hasText: /^Zombi/ })
    .first()
    .click()
  const pane = detail(page)
  await fromMenu(pane, page, 'Otro encuentro o uno nuevo', 'Zombi')
  const dialog = page.getByRole('dialog', { name: 'Añadir Zombi a un encuentro' })
  await expect(dialog).toBeVisible()
  await page.waitForTimeout(500)
  await audit(page, '[role="dialog"]')
  await expectTouchTargets(dialog, 'button:visible')
  await evidence(page, info, 'add-dialog', 'RYT-181')
  await dialog.getByRole('button', { name: 'Añadir a Cripta' }).click()
  // No result screen: the dialog closes and the stat block says it, with the way into the fight.
  await expect(dialog).toHaveCount(0)
  await expect(pane.getByRole('status').filter({ hasText: '1 × Zombi en Cripta' })).toBeVisible()
  await expect(pane.getByRole('link', { name: 'Abrir el encuentro' })).toHaveAttribute(
    'href',
    new RegExp(`/combat/${fight.id}`),
  )
  expect(fight.combatants.map((c) => c.srd_id)).toEqual(['zombie'])
  // After the dialog, focus is on the stat block's add button (never the list row behind a sheet).
  await expect(pane.getByRole('button', { name: 'Añadir a Cripta', exact: true })).toBeFocused()
  await pane.getByRole('button', { name: 'Deshacer' }).click()
  await expect(pane.getByRole('status').filter({ hasText: 'Quitada de Cripta' })).toBeVisible()
  expect(fight.combatants).toHaveLength(0)
})

test('RYT-181 with no encounter the filled action opens the dialog and names the new one', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('lobo')
  await page.locator('.bst-row-main', { hasText: /^Lobo/ }).first().click()
  const pane = detail(page)
  await pane.getByRole('button', { name: 'Más acciones para Lobo' }).click()
  // Escape closes the menu only once it is open: before that it would reach the sheet behind it.
  await expect(page.getByRole('menu')).toBeVisible()
  await expect(page.getByRole('menuitem', { name: 'Otro encuentro o uno nuevo' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await pane.getByRole('button', { name: 'Añadir a un encuentro' }).click()
  const dialog = page.getByRole('dialog', { name: 'Añadir Lobo a un encuentro' })
  await dialog.getByRole('textbox', { name: /Nuevo encuentro/ }).fill('Emboscada')
  await dialog.getByRole('button', { name: 'Añadir a Emboscada' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(pane.getByRole('status').filter({ hasText: '1 × Lobo en Emboscada' })).toBeVisible()
  // The fight just made is now the one the bar adds to.
  await expect(pane.getByRole('button', { name: 'Añadir a Emboscada', exact: true })).toBeVisible()
  expect(server.encounters.map((entry) => entry.name)).toEqual(['Emboscada'])
})

test('RYT-181 a quick creature with typed content asks before it is discarded', async ({
  page,
}) => {
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  await newCreature(page)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Rápida/ })
    .click()
  const quick = page.getByRole('dialog', { name: 'Criatura rápida' })
  // Untouched: Escape closes it without asking.
  await page.keyboard.press('Escape')
  await expect(quick).toHaveCount(0)
  await newCreature(page)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Rápida/ })
    .click()
  await quick.getByRole('textbox', { name: 'Nombre', exact: true }).fill('Rata gigante')
  await page.keyboard.press('Escape')
  const discard = page.getByRole('dialog', { name: '¿Descartar los cambios?' })
  await expect(discard.getByRole('button', { name: 'Seguir editando' })).toBeFocused()
  await audit(page, '[role="dialog"]')
  await discard.getByRole('button', { name: 'Seguir editando' }).click()
  await expect(quick.getByRole('textbox', { name: 'Nombre', exact: true })).toHaveValue(
    'Rata gigante',
  )
  // Cancel asks too; discarding leaves nothing saved.
  await quick.locator('form').getByRole('button', { name: 'Cancelar' }).click()
  await expect(discard).toBeVisible()
  await discard.getByRole('button', { name: 'Descartar cambios' }).click()
  await expect(quick).toHaveCount(0)
  expect(server.templates).toHaveLength(0)
})

test('RYT-231 a new creature takes its picture and the art prompt from the form; the picture goes up once it is saved', async ({
  page,
}, info) => {
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  await newCreature(page)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Rápida/ })
    .click()
  const quick = page.getByRole('dialog', { name: 'Criatura rápida' })
  const block = quick.getByRole('region', { name: 'Imagen' })
  await expect(block.getByRole('button', { name: 'Copiar prompt de arte' })).toBeVisible()
  await expect(block.getByRole('button', { name: /^Quitar|^Recuperar/ })).toHaveCount(0)
  await quick.getByRole('textbox', { name: 'Nombre', exact: true }).fill('Rata gigante')
  const chooser = page.waitForEvent('filechooser')
  await block.getByRole('button', { name: 'Elegir una imagen' }).click()
  await (await chooser).setFiles({ name: 'rat.png', mimeType: 'image/png', buffer: png })
  await expect(block.getByRole('img', { name: 'Imagen de Rata gigante' })).toBeVisible()
  await expect(block.getByRole('button', { name: 'Cambiar la imagen' })).toBeVisible()
  await audit(page, '[role="dialog"]')
  await evidence(page, info, 'quick-picture', 'RYT-231')
  // Nothing is uploaded before the creature exists.
  expect(server.templates).toHaveLength(0)
  await quick.getByRole('button', { name: 'Guardar criatura' }).click()
  await expect(quick).toHaveCount(0)
  await expect.poll(() => server.templates[0]?.image_path ?? null).toMatch(/\.webp$/)
  expect(server.templates[0]).toMatchObject({ name: 'Rata gigante', revision: 1 })
})

test('RYT-181 a favourite carries a bookmark beside its name, and the empty list says where to add one', async ({
  page,
}) => {
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  // Nothing in the head describes the screen to the DM.
  await expect(page.getByText('Solo los DM ven esta sección.')).toHaveCount(0)
  await chooseSource(page, 'Favoritas')
  await expect(
    page.getByText('Añade criaturas a favoritas desde el menú ··· de su ficha.'),
  ).toBeVisible()
  await chooseSource(page, 'Todas')
  await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('wolf')
  const row = page.locator('[data-row-key="srd:wolf"]')
  await row.locator('.bst-row-main').click()
  const pane = detail(page)
  await expect(pane.locator('.bst-fav-mark')).toHaveCount(0)
  await fromMenu(pane, page, 'Añadir Lobo a favoritas', 'Lobo')
  // A filled bookmark beside the name in the stat block and at the end of the row's name; both are
  // a mark with a visually hidden word, not a control.
  await expect(pane.locator('.sb-name-row .bst-fav-mark')).toBeVisible()
  await expect(pane.locator('.bst-fav-mark .visually-hidden')).toHaveText(/Favorita/)
  await expect(row.locator('.bst-row-name .bst-fav-mark')).toHaveCount(1)
  await expect(row.getByRole('button')).toHaveCount(1)
  // Saying it twice (add, remove, add) swaps the text of one status line that stays mounted.
  const status = page.locator('.bst-notice [role="status"]')
  await expect(status.first()).toHaveCount(1)
  await fromMenu(pane, page, 'Quitar Lobo de favoritas', 'Lobo')
  await expect(pane.locator('.bst-fav-mark')).toHaveCount(0)
  await expect(row.locator('.bst-fav-mark')).toHaveCount(0)
})

test('RYT-181 the filters sheet has one title, the common close, and marks choices by ink and underline', async ({
  page,
}, info) => {
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  await page.getByRole('button', { name: 'Filtros' }).click()
  const filters = phone(info)
    ? page.getByRole('dialog', { name: 'Filtros', exact: true })
    : page.locator('.mantine-Popover-dropdown')
  if (phone(info)) {
    await expect(filters.getByRole('button', { name: 'Cerrar', exact: true })).toBeVisible()
    await expect(filters.getByRole('button', { name: 'Cancelar' })).toHaveCount(0)
  }
  // The choices only say what they are: no help lines under them, and no order (RYT-205).
  await expect(filters.locator('.bst-choice-help')).toHaveCount(0)
  await expect(filters.getByText('Valor de desafío', { exact: true })).toHaveCount(0)
  const epic = filters.getByRole('button', { name: /^Épicas/ })
  await epic.click()
  await filters.getByText('Dragón', { exact: true }).click()
  // Selected tiles and bands: no check badge, and the underline instead of a border and fill.
  await expect(filters.locator('.bst-tile-seal:visible')).toHaveCount(0)
  const marks = await filters.evaluate((root) => {
    const underline = (node: Element | null | undefined) =>
      node ? getComputedStyle(node).boxShadow : ''
    const chosen = root.querySelector('.bst-type-tiles .bst-tile:has(input:checked)')
    const band = root.querySelector('.bst-tier[aria-pressed="true"]')
    const plain = root.querySelector('.bst-type-tiles .bst-tile:has(input:not(:checked))')
    return {
      chosen: underline(chosen),
      band: underline(band),
      border: [chosen, plain].map((node) => (node ? getComputedStyle(node).borderTopColor : '')),
      // RYT-272: the types are one plate, and only the chosen one is a key on it.
      body: [chosen, plain].map((node) => (node ? getComputedStyle(node).backgroundImage : '')),
    }
  })
  expect(marks.chosen).toContain('0px -3px 0px 0px')
  expect(marks.band).toContain('0px -3px 0px 0px')
  expect(marks.border[0]).toBe(marks.border[1])
  expect(marks.body[0]).toContain('gradient')
  expect(marks.body[1]).toBe('none')
  // The size comes before the long list of types.
  const top = async (name: string) =>
    (await filters.getByRole('group', { name, exact: true }).boundingBox())!.y
  expect(await top('Tamaño')).toBeLessThan(await top('Tipo'))
})

test('RYT-181 at 150% text the search row keeps its field, its controls share a height and no segment breaks a word', async ({
  page,
}) => {
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  await page.addStyleTag({ content: 'html { font-size: 150%; }' })
  const field = page.getByRole('searchbox', { name: 'Buscar criatura' })
  await expect(field).toBeVisible()
  expect((await field.boundingBox())!.width).toBeGreaterThanOrEqual(100)
  const heights = await page
    .locator('.bst-toolbar-search > *')
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height))
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThan(2)
  // The sources are one row of segments that never break a word, or one list: never two rows.
  const list = page.getByRole('combobox', { name: 'Origen' })
  if (await list.count()) {
    expect((await list.boundingBox())!.height).toBeLessThanOrEqual(56)
  } else {
    const segments = await page
      .locator('.bst-source .mantine-SegmentedControl-label')
      .evaluateAll((labels) =>
        labels.map((label) => {
          const style = getComputedStyle(label)
          return {
            text: label.textContent,
            hyphens: style.hyphens,
            wrap: style.overflowWrap,
            fits: label.scrollWidth <= label.clientWidth + 1,
            top: Math.round(label.getBoundingClientRect().top),
          }
        }),
      )
    expect(segments.length).toBeGreaterThanOrEqual(4)
    for (const segment of segments) {
      expect(segment.hyphens, segment.text ?? '').toBe('manual')
      expect(segment.wrap, segment.text ?? '').toBe('normal')
      expect(segment.fits, segment.text ?? '').toBe(true)
      expect(segment.top, 'one row').toBe(segments[0]!.top)
    }
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('RYT-181 the search placeholder fits its field at the default size', async ({
  page,
}, info) => {
  test.skip(!phone(info), 'The narrowest field')
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, {
    party: true,
    inventory: true,
    sheet: 'complete',
    modules: ['party', 'combat'],
  })
  await server.install(page)
  await openBestiary(page)
  // The accessible name stays the full one; the placeholder is the short word.
  const creatures = page.getByRole('searchbox', { name: 'Buscar criatura' })
  const room = await placeholderRoom(creatures)
  expect(room.placeholder.length).toBeGreaterThan(3)
  expect(room.text).toBeLessThanOrEqual(room.room)
  // The storeroom field is as narrow: same short placeholder, same room.
  await page.goto(`./campaign/${campaignId}/members?panel=items`)
  const items = page.getByRole('searchbox', { name: 'Buscar objetos' })
  await expect(items).toBeVisible()
  const itemRoom = await placeholderRoom(items)
  expect(itemRoom.placeholder.length).toBeGreaterThan(3)
  expect(itemRoom.text).toBeLessThanOrEqual(itemRoom.room)
})

for (const encounter of [true, false])
  test(`RYT-181 at 150% text the add bar keeps every word readable (${encounter ? 'with' : 'without'} an encounter)`, async ({
    page,
  }) => {
    test.setTimeout(90_000)
    const server = combatServer()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
    await server.install(page)
    if (encounter) await withCrypt(page, server)
    await openBestiary(page)
    await page.addStyleTag({ content: 'html { font-size: 150%; }' })
    await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('lobo')
    await page.locator('.bst-row-main', { hasText: /^Lobo/ }).first().click()
    const bar = page.locator('.bst-actions')
    const add = bar.getByRole('button', {
      name: encounter ? 'Añadir a Cripta' : 'Añadir a un encuentro',
      exact: true,
    })
    await expect(add).toBeVisible()
    await page.waitForTimeout(500)
    // Not cut sideways or at the descenders, and not an ellipsis of a word or two.
    expect(await clippedLabels(bar, '.bst-action-primary')).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const width = page.viewportSize()!.width
    if (encounter) {
      // The stepper's buttons stay inside its border.
      const inside = await page.locator('.bst-bar-dial').evaluate((dial) => {
        const outer = dial.getBoundingClientRect()
        return [...dial.querySelectorAll('.amount-step')].every((step) => {
          const box = step.getBoundingClientRect()
          return (
            box.left >= outer.left - 0.5 &&
            box.right <= outer.right + 0.5 &&
            box.top >= outer.top - 0.5 &&
            box.bottom <= outer.bottom + 0.5
          )
        })
      })
      expect(inside).toBe(true)
      if (width < 500) {
        // The label no longer fits beside the stepper: the filled action takes the row under it,
        // with the menu at its end, and the action keeps most of the width.
        const dial = (await page.locator('.bst-bar-dial').boundingBox())!
        const more = (await bar.locator('[data-bst-more]').boundingBox())!
        const addBox = (await add.boundingBox())!
        const barBox = (await bar.boundingBox())!
        expect(Math.abs(addBox.y + addBox.height / 2 - (more.y + more.height / 2))).toBeLessThan(8)
        expect(addBox.y).toBeGreaterThan(dial.y + dial.height - 1)
        expect(more.x).toBeGreaterThan(addBox.x + addBox.width - 1)
        expect(more.x + more.width).toBeLessThanOrEqual(barBox.x + barBox.width + 1)
        expect(addBox.width).toBeGreaterThan(barBox.width * 0.6)
      }
    }
  })

test('RYT-181 with no selection the laptop head lines up with the list', async ({ page }, info) => {
  test.skip(info.project.name !== 'identity-desktop', 'Laptop layout')
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  const measure = await page.evaluate(() => {
    const width = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
    return {
      row: width('.bst-toolbar-search').width,
      toolbar: width('.bst-toolbar').width,
      list: width('.bst-list').width,
    }
  })
  // RYT-205: the search row, the source row and the list share the panel's width.
  expect(Math.abs(measure.row - measure.list)).toBeLessThanOrEqual(4)
  expect(Math.abs(measure.toolbar - measure.list)).toBeLessThanOrEqual(4)
})

// RYT-184: the bestiary opens on what the campaign has made its own.
/** The source in force: the select's value, or the checked segment's label. */
async function currentSource(page: Page) {
  const select = page.getByRole('combobox', { name: 'Origen' })
  if (await select.count()) return select.inputValue()
  return page
    .getByRole('radiogroup', { name: 'Origen' })
    .locator('input:checked')
    .evaluate((input) => (input.closest('div')?.querySelector('label')?.textContent ?? '').trim())
}
const homebrew = (server: ReturnType<typeof combatServer>, name: string) => {
  const score = { score: 10, mod: 0, save: 0 }
  return server.act('save_combatant_template', {
    target_template: null,
    expected_revision: null,
    data: {
      name,
      side: 'enemy',
      max_hp: 12,
      armor_class: 11,
      initiative_bonus: 0,
      legendary_max: 0,
      notes: '',
      stat_block: {
        name,
        meta: 'Bestia Mediana, sin alineamiento',
        ac: '11',
        initiative: '+0 (10)',
        hp: '12 (3d8)',
        speed: '9 m',
        abilities: { str: score, dex: score, con: score, int: score, wis: score, cha: score },
        details: {},
        cr: '1/2',
        sections: [],
      },
    },
  }) as { id: string }
}
/** The whole bestiary's size in the placeholder; the phone field takes the short form or, on a
 *  wider font, the plain word, since the longest form that fits is chosen by measuring. */
// The field picks the longest form its width holds; font metrics differ between systems, so a
// tablet may get the short form. The room check after each use proves the chosen text fits.
const sizedPlaceholder = (info: TestInfo, total: number) =>
  phone(info)
    ? new RegExp(`^Buscar(?: en ${total})?$`)
    : new RegExp(`^Buscar (?:entre ${total} criaturas|en ${total})$`)
async function favouriting(page: Page, favorites: string[]) {
  await page.addInitScript(
    ([key, list]) => localStorage.setItem(key!, list!),
    [`rytta.bestiary.favorites.${campaignId}`, JSON.stringify(favorites)],
  )
}

test('RYT-184 the bestiary opens on De la campaña with a favourite, a used creature and a campaign one', async ({
  page,
}, info) => {
  test.setTimeout(90_000)
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await favouriting(page, ['srd:wolf'])
  homebrew(server, 'Sierpe del pantano')
  server.used.references.push('zombie')
  await server.install(page)
  await page.goto(`./campaign/${campaignId}/members?panel=bestiary`)
  await expect(page.getByText('3 criaturas', { exact: true })).toBeVisible({ timeout: 15_000 })
  // The search still says how large the whole bestiary is, where its field has room for that.
  const search = page.getByRole('searchbox', { name: 'Buscar criatura' })
  await expect(search).toHaveAttribute('placeholder', sizedPlaceholder(info, 331))
  const room = await placeholderRoom(search)
  expect(room.text).toBeLessThanOrEqual(room.room)
  expect(await currentSource(page)).toMatch(/campaña/i)
  await expect(page.locator('[data-row-key="srd:wolf"]')).toBeVisible()
  await expect(page.locator('[data-row-key="srd:zombie"]')).toContainText('en un encuentro')
  await expect(page.locator('[data-row-key="srd:wolf"]')).not.toContainText('en un encuentro')
  // RYT-205: the reason is part of the meta line, in whole words.
  await expect(page.locator('[data-row-key="srd:zombie"] .bst-row-meta')).toContainText(
    'en un encuentro',
  )
  await expect(page.locator('[data-row-key^="hb:"]')).toContainText('Sierpe del pantano')
  await expect(page.locator('[data-row-key="srd:goblin"]')).toHaveCount(0)
  // RYT-205: the reason costs at most one more line of the meta, and a long name one of its own
  // (a wider face on a phone wraps both).
  const heights = await page
    .locator('.bst-row')
    .evaluateAll((nodes) => nodes.map((n) => Math.round(n.getBoundingClientRect().height)))
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(48)
  await expectTouchTargets(page, '.bst-row-main')
  await audit(page)
  await evidence(page, info, 'landing', 'RYT-184')
})

test('RYT-184 the bestiary opens on Todas when the campaign has made nothing its own', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await combatServer().install(page)
  await openBestiary(page)
  expect(await currentSource(page)).toMatch(/^(all|Todas)$/)
  await expect(page.getByRole('searchbox', { name: 'Buscar criatura' })).toHaveAttribute(
    'placeholder',
    sizedPlaceholder(info, 330),
  )
  // At 150% text the placeholder gives way to a shorter form rather than being cut mid-word.
  await page.addStyleTag({ content: 'html { font-size: 150%; }' })
  const field = page.getByRole('searchbox', { name: 'Buscar criatura' })
  await expect
    .poll(async () => {
      const room = await placeholderRoom(field)
      return room.text <= room.room
    })
    .toBe(true)
  expect(await currentSource(page)).toMatch(/^(all|Todas)$/)
})

test('RYT-184 a search with no match in the campaign can look in every creature', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await favouriting(page, ['srd:wolf'])
  await combatServer().install(page)
  await page.goto(`./campaign/${campaignId}/members?panel=bestiary`)
  await expect(page.getByText('1 criatura', { exact: true })).toBeVisible({ timeout: 15_000 })
  const search = page.getByRole('searchbox', { name: 'Buscar criatura' })
  await search.fill('zombi')
  await expect(page.getByText('Ninguna criatura de la campaña coincide.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Ver todas las criaturas' })).toHaveCount(0)
  await evidence(page, info, 'no-match', 'RYT-184')
  await page.getByRole('button', { name: 'Buscar en todas' }).click()
  await expect(search).toHaveValue('zombi')
  await expect(search).toBeFocused()
  expect(await currentSource(page)).toMatch(/^(all|Todas)$/)
  await expect(page.locator('[data-row-key="srd:zombie"]')).toBeVisible()
  // The person's pick holds when the query is cleared.
  await search.fill('')
  expect(await currentSource(page)).toMatch(/^(all|Todas)$/)
})

test('RYT-184 a failed read of the used creatures never blocks the list', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  const server = combatServer()
  server.used.references.push('zombie')
  server.used.unavailable = true
  await server.install(page)
  await openBestiary(page)
  // Nothing else is the campaign's: the whole bestiary shows, without an error banner.
  expect(await currentSource(page)).toMatch(/^(all|Todas)$/)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('RYT-184 the source is reachable by keyboard and a picked source is kept', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await favouriting(page, ['srd:wolf'])
  const server = combatServer()
  server.used.references.push('zombie')
  await server.install(page)
  await page.goto(`./campaign/${campaignId}/members?panel=bestiary`)
  await expect(page.getByText('2 criaturas', { exact: true })).toBeVisible({ timeout: 15_000 })
  const select = page.getByRole('combobox', { name: 'Origen' })
  if (await select.count()) {
    await select.focus()
    await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('option', { name: 'De la campaña' })).toBeVisible()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
  } else {
    await page.getByRole('radiogroup', { name: 'Origen' }).locator('input:checked').focus()
    await page.keyboard.press('ArrowRight')
  }
  await expect(page.getByText('330 criaturas', { exact: true })).toBeVisible()
  expect(await currentSource(page)).toMatch(/^(all|Todas)$/)
  await expectTouchTargets(
    page,
    '.bst-source-select input, .bst-source .mantine-SegmentedControl-label',
  )
  await evidence(page, info, 'source', 'RYT-184')
})

test('RYT-204 the cards show each creature as a plate, open it in a window and stay after a reload', async ({
  page,
}, info) => {
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  const view = page.getByRole('radiogroup', { name: 'Vista' })
  await expect(view.getByRole('radio', { name: 'Listado' })).toBeChecked()
  await page.locator('.bst-view label', { hasText: 'Cartas' }).click()
  await expect(view.getByRole('radio', { name: 'Cartas' })).toBeChecked()
  const card = page.locator('.bst-card-main', { hasText: /^Aboleth/ })
  await expect(card).toBeVisible()
  await expect(card).toContainText('VD 10')
  await expect(card).toContainText('CA 17')
  await expect(card.locator('.bst-origin')).toHaveText('SRD')
  // The same index: letter headings and the jump strip.
  await expect(page.getByRole('heading', { level: 3, name: /^A/ })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Saltar a un grupo' })).toBeVisible()
  // Phones hold two cards a row; no card is ever wider than the screen.
  if (phone(info)) {
    const tops = await page
      .locator('.bst-card')
      .evaluateAll((nodes) => nodes.slice(0, 2).map((node) => node.getBoundingClientRect().top))
    expect(Math.abs(tops[0]! - tops[1]!)).toBeLessThan(1)
  }
  await audit(page)
  await expectTouchTargets(page, '.bst-card-main:visible')
  await evidence(page, info, 'cards', 'RYT-204')

  // RYT-227: a card opens the same window, at every width; Escape returns to the card.
  await card.click()
  const sheetBox = page.locator('.bst-sheet')
  await expect(sheetBox.getByRole('heading', { name: 'Aboleth' }).first()).toBeVisible()
  await expect(page.locator('.bst-detail')).toHaveCount(0)
  await evidence(page, info, 'cards-open', 'RYT-204')
  await page.keyboard.press('Escape')
  await expect(sheetBox).toHaveCount(0)
  await expect(card).toBeFocused()

  // The arrows walk the grid; the view is remembered on this device.
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.bst-card-main', { hasText: /^Acechador invisible/ })).toBeFocused()
  await page.reload()
  await expect(page.locator('.bst-count-line')).toHaveText('330 criaturas', { timeout: 15_000 })
  await expect(page.getByRole('radio', { name: 'Cartas' })).toBeChecked()
  await expect(page.locator('.bst-cards').first()).toBeVisible()
})

test('RYT-205 the column headings sort the list and are named by what they show', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'identity-desktop', 'The wide list has headings')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await combatServer().install(page)
  await openBestiary(page)
  const hp = page.getByRole('button', { name: /^PG: / })
  await expect(hp).toHaveAccessibleName('PG: ordenar por puntos de golpe')
  await hp.click()
  await expect(hp).toHaveAccessibleName(/^PG: ordenado por puntos de golpe, menor primero/)
  await hp.click()
  await expect(hp).toHaveAccessibleName(/^PG: ordenado por puntos de golpe, mayor primero/)
  await expect(
    page.getByRole('button', { name: /^Ordenar: PG, puntos de golpe, mayor primero$/ }),
  ).toBeVisible()
  // Numbers read as one list: no group headings, the largest first.
  await expect(page.locator('.bst-group-head')).toHaveCount(0)
  const values = await page
    .locator('.bst-row-stat[data-sort="hp"]')
    .evaluateAll((nodes) =>
      nodes.slice(0, 10).map((node) => Number(node.textContent!.replace(/\D/g, ''))),
    )
  expect(values).toEqual([...values].sort((a, b) => b - a))
  await audit(page)
})

test('RYT-260 a press on a creature that closes an open menu does not open the creature', async ({
  page,
  hasTouch,
}) => {
  const press = (x: number, y: number) =>
    hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y)
  const server = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await openBestiary(page)
  await page.locator('.bst-head-menu').click()
  await expect(page.getByRole('menu')).toBeVisible()
  const spot = (await page.locator('.bst-row-main, .bst-card-main').nth(1).boundingBox())!
  await press(spot.x + 30, spot.y + spot.height / 2)
  await expect(page.getByRole('menu')).toHaveCount(0)
  await page.waitForTimeout(400)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await press(spot.x + 30, spot.y + spot.height / 2)
  await expect(page.getByRole('dialog')).toBeVisible()
})

test('RYT-260 a row keeps two lines under its name and no dot starts or ends one', async ({
  page,
}, info) => {
  const server = combatServer()
  server.official.north = true
  server.used.references.push('zombie', 'abcdef12--yeti', 'adult-blue-dragon')
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  await page.goto(`./campaign/${campaignId}/members?panel=bestiary`)
  await expect(page.locator('.bst-row').first()).toBeVisible({ timeout: 15_000 })
  for (const source of ['De la campaña', 'Todas']) {
    if (source === 'Todas') {
      await chooseSource(page, source)
      await expect(page.locator('.bst-row').nth(10)).toBeVisible()
    }
    for (const size of ['100%', '150%']) {
      await page.evaluate((to) => (document.documentElement.style.fontSize = to), size)
      const lines = await page.locator('.bst-row-meta, .bst-row-numbers').evaluateAll((nodes) =>
        nodes
          .filter((node) => node.getBoundingClientRect().height > 0)
          .map((node) => {
            const box = node.getBoundingClientRect()
            // What the row shows of the line: the characters that stand inside it.
            const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
            const range = document.createRange()
            let text = ''
            while (walker.nextNode()) {
              const value = walker.currentNode.nodeValue ?? ''
              for (let at = 0; at < value.length; at++) {
                range.setStart(walker.currentNode, at)
                range.setEnd(walker.currentNode, at + 1)
                const spot = range.getBoundingClientRect()
                if (spot.width > 0 && spot.top < box.bottom - 2) text += value[at]
              }
            }
            text = text.replace(/\s+/g, ' ')
            return {
              text,
              tall: box.height / parseFloat(getComputedStyle(node).lineHeight),
              wide: node.scrollWidth - node.clientWidth,
            }
          }),
      )
      expect(lines.length).toBeGreaterThan(0)
      expect(lines.filter(({ text }) => !text || /^\s*·|·\s*$/.test(text))).toEqual([])
      expect(lines.filter(({ tall, wide }) => tall > 1.1 || wide > 0)).toEqual([])
      // Armour class and hit points are never the ones to give way.
      if (phone(info))
        expect(
          lines
            .filter(({ text }) => /^CA/.test(text))
            .every(({ text }) => /^CA \d+ · PG \d+/.test(text)),
        ).toBe(true)
    }
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))
  await expectNamesHoldText(page, '#main-content')
})

test('RYT-262 the "+" beside the search makes or imports a creature, and the packs sit by the title', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await combatServer().install(page)
  await page.route(/\/rest\/v1\/rpc\/ai_my_status$/, (route) =>
    route.fulfill({
      json: { assistants: ['importer'], campaign_spent_usd: 0, campaign_cap_usd: 30 },
    }),
  )
  await openBestiary(page)
  const add = page.getByRole('button', { name: 'Añadir una criatura', exact: true })
  await add.focus()
  await page.keyboard.press('Enter')
  const menu = page.getByRole('menu', { name: 'Añadir una criatura' })
  await expect(menu.getByRole('menuitem')).toHaveCount(2)
  await expect(menu.getByRole('menuitem', { name: /^Nueva criatura/ })).toContainText(
    'Rápida, desde el SRD o por arquetipo',
  )
  await expectTouchTargets(menu, '[role="menuitem"]')
  await menu.getByRole('menuitem', { name: /^Nueva criatura/ }).click()
  const dialog = page.getByRole('dialog', { name: '¿Cómo quieres empezar?' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(add).toBeFocused()
  await add.click()
  await menu.getByRole('menuitem', { name: /^Importar/ }).click()
  await expect(page.getByRole('dialog', { name: 'Importar' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // One "···", on the title's row and out of the search's, with the packs alone.
  const more = page.getByRole('button', { name: 'Más acciones del bestiario' })
  await expect(more).toHaveCount(1)
  const title = phone(info)
    ? page.locator('.dm-switcher')
    : page.getByRole('heading', { name: 'Bestiario', exact: true })
  for (const size of ['100%', '150%']) {
    await page.evaluate((to) => (document.documentElement.style.fontSize = to), size)
    const [dots, name, search] = await Promise.all(
      [more, title, page.locator('#bestiary-search')].map(async (el) => (await el.boundingBox())!),
    )
    expect(Math.abs(dots!.y + dots!.height / 2 - name!.y - name!.height / 2), size).toBeLessThan(12)
    expect(dots!.y + dots!.height, size).toBeLessThanOrEqual(search!.y)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await more.click()
  await expect(page.getByRole('menuitem')).toHaveText(['Paquetes de criaturas'])
})
