import { test, expect, type Locator, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, characterId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets, placeholderRoom } from './fixtures/audit.ts'

const glossaryUrl = `./campaign/${campaignId}/glossary`
const sheetUrl = `./campaign/${campaignId}/party/${characterId}`
/** Below 62em the reader replaces the index (phones and portrait tablets). */
const narrow = (page: Page) => page.viewportSize()!.width < 992
const size = (project: string) =>
  project === 'identity-mobile' ? 'mobile' : project === 'identity-tablet' ? 'tablet' : null

/** RYT-008 evidence: screenshots for 390px and tablet, opt-in with RYT_EVIDENCE. */
async function evidence(page: Page, project: string, name: string, ticket = 'RYT-008') {
  const s = size(project)
  if (s && process.env.RYT_EVIDENCE)
    await page.screenshot({
      path: `docs/evidence/${ticket}/${name}-${s}.png`,
      // Fixed sheets and drawers only make sense against the viewport.
      fullPage: (await page.getByRole('dialog').count()) === 0,
    })
}
/** Below 48em the bottom bar replaces the top row and entry actions fold into one menu. */
const phone = (page: Page) => page.viewportSize()!.width < 768
/** Edit and delete are icon buttons from 48em; on phones they live in the entry's menu. */
async function entryAction(page: Page, scope: Locator, name: string, action: 'edit' | 'delete') {
  if (phone(page)) {
    const trigger = scope.getByRole('button', { name: `Acciones de «${name}»` })
    const item = page.getByRole('menuitem', {
      name: action === 'edit' ? 'Editar entrada' : 'Eliminar entrada',
    })
    // Under load the menu can open without ever showing its items (the fake clock in some specs
    // starves its transition): close it and open it again instead of waiting on a hidden menu.
    await expect(async () => {
      await trigger.click()
      try {
        await item.click({ timeout: 4_000 })
      } catch (error) {
        await page.keyboard.press('Escape')
        await expect(page.getByRole('menu')).toHaveCount(0)
        throw error
      }
    }).toPass({ timeout: 30_000 })
  } else
    await scope
      .getByRole('button', { name: `${action === 'edit' ? 'Editar' : 'Eliminar'} «${name}»` })
      .click()
}
/** Where focus returns after an entry action's overlay closes. */
const actionTrigger = (page: Page, scope: Locator, name: string, action: 'edit' | 'delete') =>
  phone(page)
    ? scope.getByRole('button', { name: `Acciones de «${name}»` })
    : scope.getByRole('button', {
        name: `${action === 'edit' ? 'Editar' : 'Eliminar'} «${name}»`,
      })
/** A category's tab says how many entries it holds. */
const expectHeld = (page: Page, name: string, count: number) =>
  expect(page.getByRole('tab', { name: new RegExp(`^${name}`) })).toHaveText(`${name}${count}`)
const houseRuleId = '50000000-0000-4000-8000-000000000001'
async function audit(page: Page) {
  // A drawer still sliding in overflows for a frame under load: it must settle to no overflow.
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true)
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await expectTouchTargets(page, 'main button:visible, [role="dialog"] button:visible')
}

test('keyboard search finds a condition in either language and shows its quick facts', async ({
  page,
}, info) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await identityFixture(page, { player: true, modules: ['party', 'glossary'], sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(glossaryUrl)
  await expect(page.getByRole('heading', { level: 1, name: 'Glosario' })).toBeVisible()
  // It opens on its categories, not on 838 rows; the tabs would repeat them.
  const categories = page.getByRole('navigation', { name: 'Categorías' })
  await expect(categories.getByRole('link')).toHaveCount(6)
  await expect(page.getByRole('tablist')).toHaveCount(0)
  await expect(page.locator('.gl-row')).toHaveCount(0)
  await evidence(page, info.project.name, 'landing')
  await categories.getByRole('link', { name: /^Estados/ }).click()
  const tabs = page.getByRole('tablist', { name: 'Categorías' })
  // Inside a category, one with nothing in it is not offered (house rules, with none written).
  await expect(tabs.getByRole('tab', { name: /De la casa/ })).toHaveCount(0)
  await tabs.getByRole('tab', { name: /^Todo/ }).click()
  await expectHeld(page, 'Todo', 838)
  await evidence(page, info.project.name, 'index')
  await page.locator('body').press('/')
  const search = page.getByRole('searchbox', { name: 'Buscar en el glosario' })
  await expect(search).toBeFocused()
  // English name in a Spanish interface.
  // Real typing on the 838-entry "All" tab must keep every keystroke (UI review F1).
  await search.pressSequentially('grappled', { delay: 40 })
  await expect(search).toHaveValue('grappled')
  // The condition ranks first; feats and traits that mention it follow (RYT-102).
  await expect(page.getByText(/^\d+ entradas?$/)).toBeVisible()
  await search.press('Enter')
  await expect(page).toHaveURL(/glossary\/condition\.grappled/)
  const headword = page.getByRole('heading', { name: 'Agarrado', exact: true })
  await expect(headword).toBeVisible()
  // Enter moves focus to the opened headword (UI review F6).
  await expect(headword).toBeFocused()
  await expect(page.getByText('Inglés:')).toBeVisible()
  const facts = page.getByRole('region', { name: 'De un vistazo' })
  await expect(facts).toContainText('Escapar')
  await expect(facts).toContainText('Atletismo')
  await expect(facts).toContainText('CD 8 + modificador por Fuerza')
  // The 2014 rule is folded and opens on demand.
  await page.getByRole('button', { name: /Regla 2014/ }).click()
  await expect(page.getByText('no puede beneficiarse de ningún bonificador')).toBeVisible()
  await audit(page)
  await evidence(page, info.project.name, 'entry-grappled')
  // Search by alias, empty state and category tabs.
  if (narrow(page)) {
    // Back from the reader returns to the same row of the index (UI review F4).
    await page.getByRole('link', { name: 'Todas las entradas' }).click()
    await expect(page.getByRole('link', { name: /^Agarrado/ })).toBeFocused()
  }
  await search.fill('agotamiento')
  await expect(page.getByRole('link', { name: /Cansancio/ })).toBeVisible()
  // Arrow keys move between the search field and the results (UI review F5).
  await search.press('ArrowDown')
  await expect(page.getByRole('link', { name: /Cansancio/ })).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(search).toBeFocused()
  await search.fill('zzzz')
  await expect(page.getByText('Ninguna entrada coincide con «zzzz».')).toBeVisible()
  await search.press('Escape')
  await expect(search).toHaveValue('')
  await page.getByRole('tab', { name: /Conjuros/ }).click()
  await expectHeld(page, 'Conjuros', 339)
  await page.getByRole('button', { name: 'Filtros de conjuros' }).click()
  await page.getByLabel('Solo rituales').check()
  await expect(page.getByRole('button', { name: /Ver conjuros/ })).toBeVisible()
  await audit(page)
  await evidence(page, info.project.name, 'spell-filters')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: '1 filtro activo' })).toBeVisible()
  expect(errors).toEqual([])
})

test('the search takes focus only with a pointer, and wide screens keep the entries read lately', async ({
  page,
}) => {
  await identityFixture(page, { player: true, modules: ['party', 'glossary'], sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(glossaryUrl)
  const search = page.getByRole('searchbox', { name: 'Buscar en el glosario' })
  await expect(page.getByRole('navigation', { name: 'Categorías' })).toBeVisible()
  const finePointer = await page.evaluate(
    () => matchMedia('(hover: hover) and (pointer: fine)').matches,
  )
  if (finePointer) await expect(search).toBeFocused()
  else await expect(search).not.toBeFocused()
  await page.goto(`${glossaryUrl}/condition.grappled`)
  await expect(page.getByRole('heading', { name: 'Agarrado', exact: true })).toBeVisible()
  await page.goto(glossaryUrl)
  // Recents sit in the reader column, which phones and portrait tablets do not have.
  await expect(page.getByRole('navigation', { name: 'Categorías' })).toBeVisible()
  const recent = page.getByRole('region', { name: 'Consultadas hace poco' })
  if (narrow(page)) await expect(recent).toHaveCount(0)
  else await expect(recent.getByRole('link', { name: 'Agarrado' })).toBeVisible()
  await expect(page.locator('.gl-row')).toHaveCount(0)
  // A category, then "Todo", opens the list.
  await page.getByRole('link', { name: /^Conjuros/ }).click()
  await expectHeld(page, 'Conjuros', 339)
  await page.getByRole('tab', { name: /^Todo/ }).click()
  await expectHeld(page, 'Todo', 838)
})

test('a rules term on the character sheet opens its definition in place', async ({
  page,
}, info) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sheetUrl)
  // RYT-073: the stat cells beside the HP ring link their rules (skills live in their block).
  const term = page.getByRole('button', { name: 'Iniciativa: ver definición' })
  await term.click()
  const sheet = page.getByRole('dialog', { name: 'Iniciativa' })
  await expect(sheet).toBeVisible()
  await expect(sheet.locator('.gl-sheet-headword')).toHaveText('Iniciativa')
  await page.keyboard.press('Escape')
  await expect(term).toBeFocused()
  // Nested terms keep a history with a back control.
  const armor = page.getByRole('button', { name: /^Clase de armadura: ver definición$/i })
  await armor.click()
  await page
    .getByRole('dialog', { name: /Clase de armadura/i })
    .getByRole('button', { name: 'tirada de ataque: ver definición' })
    .click()
  const headword = page.locator('.gl-sheet-headword')
  await expect(headword).toHaveText('Tirada de ataque')
  await expect(headword).toBeFocused()
  await audit(page)
  await evidence(page, info.project.name, 'sheet-reference')
  await page.getByRole('button', { name: /^Volver a Clase de armadura$/i }).click()
  // Going back keeps keyboard focus on the restored headword (UI review F3).
  await expect(headword).toHaveText(/^Clase de armadura$/i)
  await expect(headword).toBeFocused()
  // With the module off for Players there is no page link, but definitions still work.
  await expect(page.getByRole('link', { name: 'Abrir en el glosario' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(armor).toBeFocused()
  await expect(page.getByRole('link', { name: 'Glosario' })).toHaveCount(0)
})

test('Players with the module off see a clear note instead of the glossary page', async ({
  page,
}) => {
  await identityFixture(page, { player: true })
  await page.goto(glossaryUrl)
  await expect(page.getByText('Tu DM aún no ha abierto el glosario a los jugadores.')).toBeVisible()
  await expect(page.getByRole('searchbox')).toHaveCount(0)
})

test('RYT-262 on a laptop a link to an entry moves the index to its row and not the page', async ({
  page,
}) => {
  test.skip(narrow(page), 'The index and the entry share the screen from 62em.')
  await identityFixture(page, { modules: ['party', 'glossary'] })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`${glossaryUrl}/rule.long-rest`)
  await expect(page.locator('article.gl-entry').getByRole('heading', { level: 2 })).toBeVisible()
  const row = page.locator('.gl-row[data-entry-id="rule.long-rest"]')
  await expect(row).toBeInViewport({ ratio: 1 })
  // The row keeps its place for a while as the sections around it are drawn.
  await page.waitForTimeout(900)
  await expect(row).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => scrollY)).toBe(0)
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport()
  // A letter moves the index too, under the strip of letters.
  await page.locator('.gl-thumbs').getByRole('button', { name: 'R', exact: true }).click()
  const letter = page.locator('.gl-letter').filter({ hasText: /^R$/ })
  await expect(letter).toBeFocused()
  await page.waitForTimeout(900)
  await expect(letter).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => scrollY)).toBe(0)
  const [strip, head] = [await page.locator('.gl-thumbs').boundingBox(), await letter.boundingBox()]
  expect(head!.y).toBeGreaterThanOrEqual(strip!.y + strip!.height - 1)
})

test('a Player creates, edits and deletes campaign homebrew; house rules join SRD entries', async ({
  page,
}, info) => {
  // Long flow (create, edit, delete) with axe audits.
  test.setTimeout(60_000)
  await identityFixture(page, { player: true, modules: ['party', 'glossary'], homebrew: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${glossaryUrl}/rule.long-rest`)
  const article = page.locator('article.gl-entry')
  await expect(article.getByRole('heading', { name: 'Descanso largo' })).toBeVisible()
  await expect(article.getByRole('complementary', { name: 'Regla de la casa' })).toContainText(
    'Un descanso largo dura una semana',
  )
  await evidence(page, info.project.name, 'house-rule')
  if (narrow(page)) await page.getByRole('link', { name: 'Todas las entradas' }).click()
  await page.getByRole('button', { name: 'Nueva entrada' }).click()
  const editor = page.getByRole('dialog', { name: 'Nueva entrada' })
  await editor.getByRole('textbox', { name: /^Nombre/ }).fill('Mano Hundida')
  // The category list opens above the editor drawer, not beneath it.
  const category = editor.getByRole('combobox', { name: 'Categoría' })
  await category.click()
  await page.getByRole('option', { name: 'Otro', exact: true }).click()
  await expect(category).toHaveValue('Otro')
  await editor.getByLabel('Otros nombres').fill('La fortaleza, la Mano')
  await editor.getByLabel('Resumen').fill('La fortaleza del grupo, hundida en la marisma.')
  await editor.getByLabel('Descripción').fill('Quien entra queda agarrado por el barro.')
  await editor.getByRole('button', { name: 'Añadir un dato' }).click()
  await editor.getByLabel('Etiqueta').fill('Ubicación')
  await editor.getByLabel('Valor').fill('Marisma de Rytta')
  await audit(page)
  await evidence(page, info.project.name, 'homebrew-editor')
  await editor.getByRole('button', { name: 'Guardar entrada' }).click()
  await expect(page.getByRole('heading', { name: 'Mano Hundida' })).toBeVisible()
  // Saving moves focus to the saved headword (UI review F6).
  await expect(page.getByRole('heading', { name: 'Mano Hundida' })).toBeFocused()
  // User text is plain and still links rules terms.
  await expect(
    page.locator('article.gl-entry').getByRole('button', { name: 'agarrado: ver definición' }),
  ).toBeVisible()
  await entryAction(page, article, 'Mano Hundida', 'edit')
  await page
    .getByRole('dialog', { name: 'Editar entrada' })
    .getByRole('textbox', { name: /^Nombre/ })
    .fill('Mano Hundida (fortaleza)')
  await page.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(page.getByRole('heading', { name: 'Mano Hundida (fortaleza)' })).toBeVisible()
  await entryAction(page, article, 'Mano Hundida (fortaleza)', 'delete')
  await page
    .getByRole('dialog', { name: '¿Eliminar «Mano Hundida (fortaleza)»?' })
    .getByRole('button', { name: 'Eliminar entrada' })
    .click()
  await expect(page).not.toHaveURL(/homebrew\./)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // Phones and tablets came through "Todas las entradas" and return to that list, not the landing.
  await page.getByRole(narrow(page) ? 'tab' : 'link', { name: /^De la casa/ }).click()
  await expect(page.getByRole('link', { name: /Descanso duro/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Mano Hundida/ })).toHaveCount(0)
})

test('the DM edits a house rule where it appears and recovers from a stale revision', async ({
  page,
}, info) => {
  test.setTimeout(90_000)
  const f = await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${glossaryUrl}/rule.long-rest`)
  const house = page.getByRole('complementary', { name: 'Regla de la casa' })
  await expect(house).toContainText('Un descanso largo dura una semana')
  await evidence(page, info.project.name, 'house-rule-actions', 'RYT-040')
  // The SRD entry itself only offers a new house rule; the house rule offers edit and delete.
  const addRule = page.getByRole('button', {
    name: 'Añadir una regla de la casa a «Descanso largo»',
  })
  await expect(addRule).toBeVisible()
  // A visible label, not a bare glyph (UI review F5).
  await expect(addRule).toContainText('Regla de la casa')
  await entryAction(page, house, 'Descanso duro', 'edit')
  const editor = page.getByRole('dialog', { name: 'Editar entrada' })
  await expect(editor.getByRole('textbox', { name: /^Nombre/ })).toHaveValue('Descanso duro')
  await editor.getByLabel('Resumen').fill('Una semana, y en un lugar seguro.')
  await audit(page)
  await evidence(page, info.project.name, 'editor-edit', 'RYT-040')
  // Another member saves first: the form explains it and offers both ways out.
  f.changeHomebrew(houseRuleId, { summary: 'Cambiado por otra persona.' })
  await editor.getByRole('button', { name: 'Guardar cambios' }).click()
  const conflict = editor.getByRole('alert')
  await expect(conflict).toContainText('Esta entrada ha cambiado')
  // The conflict takes focus so its recovery actions are reachable (UI review F2), not body or H1.
  await expect(conflict).toBeFocused()
  await audit(page)
  await evidence(page, info.project.name, 'edit-conflict', 'RYT-040')
  await conflict.getByRole('button', { name: 'Cargar la actual' }).click()
  await expect(editor.getByLabel('Resumen')).toHaveValue('Cambiado por otra persona.')
  await expect(editor.getByRole('alert')).toHaveCount(0)
  // After loading the current version focus continues in the form.
  await expect(editor.getByRole('textbox', { name: /^Nombre/ })).toBeFocused()
  // A second conflict, this time saving over the other version.
  await editor.getByLabel('Resumen').fill('Una semana, en un lugar seguro.')
  f.changeHomebrew(houseRuleId, { body: 'Otro cambio.' })
  await editor.getByRole('button', { name: 'Guardar cambios' }).click()
  await editor.getByRole('button', { name: 'Guardar la mía' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(house).toContainText('Una semana, en un lugar seguro.')
  // The edit stays on the SRD entry and focus moves to its headword.
  await expect(page).toHaveURL(/glossary\/rule\.long-rest/)
  await expect(page.getByRole('heading', { name: 'Descanso largo', exact: true })).toBeFocused()
  const saves = f.calls.filter((call) => call.method === 'save_glossary_entry')
  expect(saves.map((call) => call.body.expected_revision)).toEqual([1, 2, 3])
  // Deleted by someone else while editing: the form says so and offers a way out (F4).
  await entryAction(page, house, 'Descanso duro', 'edit')
  f.removeHomebrew(houseRuleId)
  await editor.getByLabel('Resumen').fill('Ya no existe.')
  await editor.getByRole('button', { name: 'Guardar cambios' }).click()
  const gone = editor.getByRole('alert')
  await expect(gone).toContainText('Alguien eliminó esta entrada mientras la editabas.')
  await expect(gone).toBeFocused()
  await expect(editor.getByRole('button', { name: 'Eliminar entrada' })).toHaveCount(0)
  await expect(editor.getByRole('button', { name: 'Guardar cambios' })).toHaveCount(0)
  await audit(page)
  await evidence(page, info.project.name, 'edit-gone', 'RYT-040')
  // Closing discards (after asking, the form is dirty); focus falls back to the headword (F6).
  await editor.getByRole('button', { name: 'Cancelar' }).click()
  await page.getByRole('dialog', { name: '¿Descartar los cambios?' }).waitFor()
  await page.getByRole('button', { name: 'Descartar cambios' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(house).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Descanso largo', exact: true })).toBeFocused()
})

test('a deleted entry being edited can be saved as a new one', async ({ page }) => {
  test.setTimeout(60_000)
  const f = await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${glossaryUrl}/rule.long-rest`)
  const house = page.getByRole('complementary', { name: 'Regla de la casa' })
  await entryAction(page, house, 'Descanso duro', 'edit')
  const editor = page.getByRole('dialog', { name: 'Editar entrada' })
  f.removeHomebrew(houseRuleId)
  await editor.getByLabel('Resumen').fill('Recuperada como nueva.')
  await editor.getByRole('button', { name: 'Guardar cambios' }).click()
  await editor.getByRole('button', { name: 'Guardar como nueva' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(house).toContainText('Recuperada como nueva.')
  const saves = f.calls.filter((call) => call.method === 'save_glossary_entry')
  expect(saves.at(-1)?.body.expected_revision).toBeNull()
  expect(saves.at(-1)?.body.entry_id).not.toBe(houseRuleId)
})

test('background refreshes keep focus and typed text in the open editor', async ({ page }) => {
  test.setTimeout(60_000)
  await page.clock.install()
  const f = await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${glossaryUrl}/rule.long-rest`)
  const house = page.getByRole('complementary', { name: 'Regla de la casa' })
  await entryAction(page, house, 'Descanso duro', 'edit')
  const editor = page.getByRole('dialog', { name: 'Editar entrada' })
  const summary = editor.getByLabel('Resumen')
  // The editor's own first focus comes from a timer: with the clock held it could arrive after typing.
  await expect(editor.locator('input').first()).toBeFocused()
  await summary.fill('')
  await summary.pressSequentially('abc')
  // Another member saves and the list refreshes when the tab regains focus after five minutes.
  const before = f.calls.filter((call) => call.method === 'glossary_entries').length
  f.changeHomebrew(houseRuleId, { body: 'Otro cambio.' })
  await page.clock.fastForward(5 * 60_000 + 1_000)
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await expect
    .poll(() => f.calls.filter((call) => call.method === 'glossary_entries').length)
    .toBeGreaterThan(before)
  await page.waitForTimeout(400)
  await expect(summary).toBeFocused()
  await summary.pressSequentially('def')
  await expect(summary).toHaveValue('abcdef')
})

test('the editor footer reflows at 150% text on a phone without clipping Save', async ({
  page,
}, info) => {
  await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${glossaryUrl}/rule.long-rest`)
  await page.addStyleTag({ content: 'html { font-size: 150% }' })
  const house = page.getByRole('complementary', { name: 'Regla de la casa' })
  await entryAction(page, house, 'Descanso duro', 'edit')
  const editor = page.getByRole('dialog', { name: 'Editar entrada' })
  const save = editor.getByRole('button', { name: 'Guardar cambios' })
  await expect(save).toBeVisible()
  const width = page.viewportSize()!.width
  // The drawer may still be sliding in; measure once it has settled inside the viewport.
  await expect
    .poll(async () => {
      const b = await save.boundingBox()
      return b ? b.x + b.width : Infinity
    })
    .toBeLessThanOrEqual(width)
  const box = (await save.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(width)
  expect(box.height).toBeGreaterThanOrEqual(44)
  const overflow = await editor
    .locator('.gl-editor-footer')
    .evaluate((el) => el.scrollWidth - el.clientWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  await expect(editor.getByRole('button', { name: 'Eliminar entrada' })).toBeVisible()
  await evidence(page, info.project.name, 'editor-150', 'RYT-040')
})

for (const scale of [100, 150]) {
  test(`focused fields stay clear of the sticky editor footer at ${scale}% text`, async ({
    page,
  }, info) => {
    test.setTimeout(90_000)
    await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`${glossaryUrl}/rule.long-rest`)
    if (scale !== 100) await page.addStyleTag({ content: `html { font-size: ${scale}% }` })
    const house = page.getByRole('complementary', { name: 'Regla de la casa' })
    await entryAction(page, house, 'Descanso duro', 'edit')
    const editor = page.getByRole('dialog', { name: 'Editar entrada' })
    await editor.getByRole('button', { name: 'Añadir un dato' }).click()
    await editor.getByRole('button', { name: 'Añadir un dato' }).click()
    // The footer keeps the trash beside Cancel: two rows at most, even at large text. Count rows
    // by button centre (the row centres its items) rather than pixels: system fonts differ per
    // platform and the Linux runner already wraps at 100%.
    const footerRows = await editor.locator('.gl-editor-footer').evaluate((el) => {
      const centres = [...el.querySelectorAll('button')].map((b) => {
        const r = b.getBoundingClientRect()
        return (r.top + r.bottom) / 2
      })
      return centres.filter((c, i) => centres.findIndex((o) => Math.abs(o - c) < 4) === i).length
    })
    expect(footerRows).toBeLessThanOrEqual(2)
    await editor.getByRole('textbox', { name: /^Nombre/ }).focus()
    let checked = 0
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab')
      const probe = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null
        const footer = document.querySelector('.gl-editor-footer')
        const drawer = document.querySelector('.gl-editor-drawer')
        if (!el || !footer || !drawer?.contains(el) || footer.contains(el)) return null
        const box = el.getBoundingClientRect()
        const visible = Math.min(box.bottom, footer.getBoundingClientRect().top) - box.top
        return {
          name: el.getAttribute('aria-label') || el.id || el.tagName,
          need: Math.min(box.height, 44),
          visible,
        }
      })
      if (!probe) continue
      checked++
      expect(probe.visible, `${probe.name} is under the footer`).toBeGreaterThanOrEqual(probe.need)
    }
    expect(checked).toBeGreaterThan(10)
    // Focus the last control above the footer, then audit that state.
    await editor.getByRole('button', { name: 'Añadir un dato' }).focus()
    await audit(page)
    await evidence(page, info.project.name, `editor-focus-${scale}`, 'RYT-040')
  })
}

test('a failed "Guardar como nueva" shows why instead of staying silent', async ({ page }) => {
  test.setTimeout(60_000)
  const f = await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${glossaryUrl}/rule.long-rest`)
  const house = page.getByRole('complementary', { name: 'Regla de la casa' })
  await entryAction(page, house, 'Descanso duro', 'edit')
  const editor = page.getByRole('dialog', { name: 'Editar entrada' })
  f.removeHomebrew(houseRuleId)
  await editor.getByLabel('Resumen').fill('Texto a rescatar.')
  await editor.getByRole('button', { name: 'Guardar cambios' }).click()
  const saveNew = editor.getByRole('button', { name: 'Guardar como nueva' })
  await expect(saveNew).toBeVisible()
  await page.context().setOffline(true)
  await saveNew.click()
  await expect(editor.getByRole('alert').filter({ hasText: 'No hay conexión' })).toBeVisible()
  // The deleted notice stays, and the edits are kept for another try.
  await expect(editor.getByText('Alguien eliminó esta entrada')).toBeVisible()
  await expect(editor.getByLabel('Resumen')).toHaveValue('Texto a rescatar.')
  await page.context().setOffline(false)
  await saveNew.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(house).toContainText('Texto a rescatar.')
})

test('closing a dirty editor asks before discarding the edits', async ({ page }) => {
  await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${glossaryUrl}/homebrew.${houseRuleId}`)
  const article = page.locator('article.gl-entry')
  await entryAction(page, article, 'Descanso duro', 'edit')
  const editor = page.getByRole('dialog', { name: 'Editar entrada' })
  // Untouched: closes at once. Escape belongs to the editor once its focus trap has moved in.
  await expect(editor.getByRole('textbox', { name: /^Nombre/ })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await entryAction(page, article, 'Descanso duro', 'edit')
  await editor.getByLabel('Resumen').fill('Cambio sin guardar.')
  await editor.getByRole('button', { name: 'Cancelar' }).click()
  const ask = page.getByRole('dialog', { name: '¿Descartar los cambios?' })
  await expect(ask.getByRole('button', { name: 'Seguir editando' })).toBeFocused()
  // Escape closes only the question; the typed text is still there.
  await page.keyboard.press('Escape')
  await expect(ask).toHaveCount(0)
  await expect(editor.getByLabel('Resumen')).toHaveValue('Cambio sin guardar.')
  await page.keyboard.press('Escape')
  await expect(ask).toBeVisible()
  await expect(ask.getByRole('button', { name: 'Seguir editando' })).toBeFocused()
  if (phone(page)) {
    // Phones share the delete confirmation's layout: two full-width rows (UI review N3).
    const keep = (await ask.getByRole('button', { name: 'Seguir editando' }).boundingBox())!
    const drop = (await ask.getByRole('button', { name: 'Descartar cambios' }).boundingBox())!
    expect(Math.abs(keep.x - drop.x)).toBeLessThan(1)
    expect(Math.abs(keep.width - drop.width)).toBeLessThan(1)
    await evidence(page, 'identity-mobile', 'discard-confirm', 'RYT-040')
  }
  await ask.getByRole('button', { name: 'Descartar cambios' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(
    phone(page)
      ? article.getByRole('button', { name: 'Acciones de «Descanso duro»' })
      : article.getByRole('button', { name: 'Editar «Descanso duro»' }),
  ).toBeFocused()
})

test('deleting homebrew asks first, names the entry and removes it from the glossary', async ({
  page,
}, info) => {
  test.setTimeout(90_000)
  const f = await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${glossaryUrl}/homebrew.${houseRuleId}`)
  const article = page.locator('article.gl-entry')
  await expect(article.getByRole('heading', { name: 'Descanso duro' })).toBeVisible()
  await evidence(page, info.project.name, 'entry-homebrew', 'RYT-040')
  await entryAction(page, article, 'Descanso duro', 'delete')
  const dialog = page.getByRole('dialog', { name: '¿Eliminar «Descanso duro»?' })
  await expect(dialog).toContainText('No se puede deshacer')
  // Cancel holds the initial focus: Enter never deletes by accident.
  await expect(dialog.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  // On phones the ⋯ menu closes behind the dialog; audit once it is gone.
  await expect(page.getByRole('menu')).toHaveCount(0)
  await audit(page)
  await evidence(page, info.project.name, 'delete-confirm', 'RYT-040')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(f.calls.some((call) => call.method === 'delete_glossary_entry')).toBe(false)
  await expect(actionTrigger(page, article, 'Descanso duro', 'delete')).toBeFocused()
  // Confirming deletes the revision on screen and leaves the entry.
  await entryAction(page, article, 'Descanso duro', 'delete')
  await page.getByRole('dialog').getByRole('button', { name: 'Eliminar entrada' }).click()
  await expect(page).not.toHaveURL(/homebrew\./)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Entrada eliminada')).toBeVisible()
  expect(
    f.calls.find((call) => call.method === 'delete_glossary_entry')?.body.expected_revision,
  ).toBe(1)
  // Gone from the index, from search and from the SRD entry it was attached to.
  await page.getByRole('searchbox').fill('descanso duro')
  await expect(page.getByRole('link', { name: /Descanso duro/ })).toHaveCount(0)
  await page.getByRole('searchbox').press('Escape')
  // The last homebrew entry is gone: its category stays, without a count, for whoever may write.
  const house = page.getByRole('link', { name: /^De la casa/ })
  await expect(house).toHaveText('De la casa')
  await expect(page.getByRole('button', { name: 'Nueva entrada' })).toBeVisible()
  await house.click()
  await expect(page.getByText('Aún no hay nada de la casa')).toBeVisible()
  await page.goto(`${glossaryUrl}/rule.long-rest`)
  await expect(page.getByRole('heading', { name: 'Descanso largo', exact: true })).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Regla de la casa' })).toHaveCount(0)
})

test('a homebrew definition opened in place edits and deletes above the reference sheet', async ({
  page,
}, info) => {
  test.setTimeout(90_000)
  await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${glossaryUrl}/rule.long-rest`)
  // The house rule's title links to its own definition.
  const term = page
    .getByRole('complementary', { name: 'Regla de la casa' })
    .getByRole('button', { name: 'Descanso duro: ver definición' })
    .first()
  await term.click()
  const sheet = page.getByRole('dialog', { name: 'Descanso duro' })
  await expect(sheet).toBeVisible()
  await evidence(page, info.project.name, 'sheet-actions', 'RYT-040')
  await entryAction(page, sheet, 'Descanso duro', 'edit')
  const editor = page.getByRole('dialog', { name: 'Editar entrada' })
  await expect(editor).toBeVisible()
  // The editor sits above the sheet: Escape closes only the editor.
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  await expect(sheet).toBeVisible()
  // Deleting from the definition leaves the sheet and the entry behind.
  await entryAction(page, sheet, 'Descanso duro', 'delete')
  await page
    .getByRole('dialog', { name: '¿Eliminar «Descanso duro»?' })
    .getByRole('button', { name: 'Eliminar entrada' })
    .click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('complementary', { name: 'Regla de la casa' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Descanso largo', exact: true })).toBeFocused()
})

test('the edit and delete overlays read well in English and the light theme', async ({
  page,
}, info) => {
  test.setTimeout(60_000)
  await page.addInitScript(() => {
    localStorage.setItem('rytta-color-scheme', 'light')
    localStorage.setItem('rytta-language', 'en')
  })
  await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${glossaryUrl}/homebrew.${houseRuleId}`)
  const article = page.locator('article.gl-entry')
  const act = async (action: 'Edit' | 'Delete') => {
    if (phone(page)) {
      await article.getByRole('button', { name: 'Actions for “Descanso duro”' }).click()
      await page.getByRole('menuitem', { name: `${action} entry` }).click()
      await expect(page.getByRole('menu')).toHaveCount(0)
    } else await article.getByRole('button', { name: `${action} “Descanso duro”` }).click()
  }
  await act('Edit')
  const editor = page.getByRole('dialog', { name: 'Edit entry' })
  await expect(editor.getByRole('button', { name: 'Save changes' })).toBeVisible()
  await audit(page)
  await evidence(page, info.project.name, 'editor-edit-light-en', 'RYT-040')
  await editor.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await act('Delete')
  const dialog = page.getByRole('dialog', { name: 'Delete “Descanso duro”?' })
  await expect(dialog).toContainText('This can’t be undone')
  await audit(page)
  await evidence(page, info.project.name, 'delete-confirm-light-en', 'RYT-040')
})

test('deleting from the editor replaces the form with the confirmation', async ({ page }) => {
  await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${glossaryUrl}/homebrew.${houseRuleId}`)
  const article = page.locator('article.gl-entry')
  await entryAction(page, article, 'Descanso duro', 'edit')
  await page
    .getByRole('dialog', { name: 'Editar entrada' })
    .getByRole('button', { name: 'Eliminar entrada' })
    .click()
  const dialog = page.getByRole('dialog', { name: '¿Eliminar «Descanso duro»?' })
  await expect(dialog).toBeVisible()
  await expect(page.getByRole('dialog', { name: 'Editar entrada' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Eliminar entrada' }).click()
  await expect(page).not.toHaveURL(/homebrew\./)
})

test('the DM reaches the glossary from navigation and the module switch lists it', async ({
  page,
}, info) => {
  await identityFixture(page, { modules: ['party'] })
  await page.goto(`./campaign/${campaignId}/members?panel=modules`)
  await expect(page.getByRole('switch', { name: /Glosario/ })).toBeVisible()
  await page.goto(glossaryUrl)
  await expect(page.getByRole('heading', { level: 1, name: 'Glosario' })).toBeVisible()
  await page.locator('html').evaluate((el) => el.setAttribute('data-mantine-color-scheme', 'light'))
  await page.getByRole('searchbox').fill('bola de fuego')
  await page.getByRole('searchbox').press('Enter')
  await expect(page.getByText('Conjuro de evocación de nivel 3')).toBeVisible()
  await expect(page.locator('.gl-spell-traits')).toContainText('Salvación de Destreza')
  await audit(page)
  await evidence(page, info.project.name, 'spell-light')
})

test('Escape closes a definition opened from an item card before the card itself', async ({
  page,
}) => {
  await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/inventory`)
  await page.getByRole('button', { name: /Espada larga, (cantidad|quantity) 1/ }).click()
  const card = page.getByRole('dialog', { name: /Espada larga|Objeto/ }).first()
  await expect(card).toBeVisible()
  const term = page.getByRole('button', { name: 'cortante: ver definición' })
  await term.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.gl-sheet-headword')).toHaveText('Cortante')
  // First Escape closes only the definition and returns focus to the term (UI review R2-1).
  await page.keyboard.press('Escape')
  await expect(page.locator('.gl-sheet-headword')).toHaveCount(0)
  await expect(term).toBeVisible()
  await expect(term).toBeFocused()
  // The next Escape closes the card.
  await page.keyboard.press('Escape')
  await expect(term).toHaveCount(0)
})

test('a definition closed before its focus trap moves in still returns focus to the term', async ({
  page,
}) => {
  await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/inventory`)
  await page.getByRole('button', { name: /Espada larga, (cantidad|quantity) 1/ }).click()
  const term = page.getByRole('button', { name: 'cortante: ver definición' })
  await term.click()
  await expect(page.locator('.gl-sheet-headword')).toHaveText('Cortante')
  // The order seen on a slow runner: Escape while focus is still on the term, then the sheet's
  // focus trap lands inside the closing sheet.
  await page.evaluate(() => {
    document.querySelector<HTMLElement>('[aria-label="cortante: ver definición"]')!.focus()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    setTimeout(() => document.querySelector<HTMLElement>('.gl-sheet-content button')?.focus(), 30)
  })
  await expect(page.locator('.gl-sheet-headword')).toHaveCount(0)
  await expect(term).toBeFocused()
})

test('a search change from outside the field (the nav item) resets the field', async ({ page }) => {
  await identityFixture(page, { player: true, modules: ['party', 'glossary'] })
  await page.goto(glossaryUrl)
  const search = page.getByRole('searchbox', { name: 'Buscar en el glosario' })
  await search.pressSequentially('fire', { delay: 20 })
  await expect(page).toHaveURL(/q=fire/)
  // Tapping the active Glosario destination drops ?q= (UI review R2-2).
  await page.goto(glossaryUrl)
  await expect(search).toHaveValue('')
  await page.waitForTimeout(500)
  await expect(page).not.toHaveURL(/q=fire/)
})

// CI (slow renders) showed the delayed ?q= write dropping ?cat= while the tab change was still
// rendering; the write now reads the live URL. Locally the race is rarely hit, so this test
// pins the intended outcome rather than reproducing the timing.
test('a category chosen right after typing survives the delayed ?q= update', async ({ page }) => {
  await identityFixture(page, { player: true, modules: ['party', 'glossary'] })
  await page.goto(`${glossaryUrl}?cat=all`)
  const search = page.getByRole('searchbox', { name: 'Buscar en el glosario' })
  await expectHeld(page, 'Todo', 838)
  await search.fill('a')
  await page.waitForTimeout(250)
  // Choose a tab just before the 300 ms search mirror writes ?q= (it used to drop ?cat=).
  await page.getByRole('tab', { name: /Conjuros/ }).click()
  await page.waitForTimeout(1000)
  await expect(page).toHaveURL(/cat=spell/)
  await expect(page).toHaveURL(/q=a/)
  await expect(page.getByRole('tab', { name: /Conjuros/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('button', { name: 'Filtros de conjuros' })).toBeVisible()
})

// RYT-117: 838 entries mount only the sections near the viewport.
test('RYT-117 the index mounts a bounded number of rows and still reaches every entry', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await identityFixture(page, { player: true, modules: ['party', 'glossary'], sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${glossaryUrl}?cat=all`)
  await expectHeld(page, 'Todo', 838)
  await expect(page.locator('.gl-row').first()).toBeVisible()
  expect(await page.locator('.gl-row').count()).toBeLessThan(250)
  // A letter far down the alphabet is one tap away: its heading takes focus and its rows mount.
  const letters = page.getByRole('navigation', { name: 'Saltar a la letra' })
  await letters.getByRole('button', { name: 'Z', exact: true }).click()
  await expect(page.locator('#gl-letter-Z')).toBeFocused()
  await expect(page.getByRole('link', { name: /^Zona de la verdad/ })).toBeVisible()
  expect(await page.locator('.gl-row').count()).toBeLessThan(250)
  // Search covers the whole catalogue, not just what is mounted; results list in ranked chunks.
  const search = page.getByRole('searchbox', { name: 'Buscar en el glosario' })
  await search.fill('de')
  const total = Number((await page.getByText(/^\d+ entradas$/).textContent())!.split(' ')[0])
  expect(total).toBeGreaterThan(200)
  expect(await page.locator('.gl-row').count()).toBeLessThan(total)
  await search.press('ArrowDown')
  await expect(page.locator('.gl-row:focus')).toBeVisible()
  // Arrow keys walk past the mounted rows into chunks that were not rendered yet.
  for (let i = 0; i < 90; i++) await page.keyboard.press('ArrowDown')
  await expect(page.locator('.gl-row:focus')).toBeVisible()
  await expect(page.getByRole('list', { name: /^Entradas 81 a 120 de / })).toBeVisible()
  await search.fill('zona de la verdad')
  await expect(page.getByRole('link', { name: /^Zona de la verdad/ })).toBeVisible()
  expect(errors).toEqual([])
})

test('RYT-117 a deep link to a late entry opens it and back returns to its row', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await identityFixture(page, { player: true, modules: ['party', 'glossary'], sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${glossaryUrl}/spell.zone-of-truth`)
  const headword = page.getByRole('heading', { name: 'Zona de la verdad', exact: true })
  await expect(headword).toBeVisible()
  expect(await page.locator('.gl-row').count()).toBeLessThan(250)
  if (narrow(page)) {
    await expect(headword).toBeFocused()
    await page.getByRole('link', { name: 'Todas las entradas' }).click()
    await expect(page.getByRole('link', { name: /^Zona de la verdad/ })).toBeFocused()
    await expect(page.getByRole('link', { name: /^Zona de la verdad/ })).toBeInViewport()
  } else {
    // Beside the reader, the index scrolls to the open entry.
    const row = page.getByRole('link', { name: /^Zona de la verdad/ })
    await expect(row).toHaveAttribute('aria-current', 'true')
    await expect(row).toBeInViewport()
  }
})

test('RYT-117 Home and End move row focus across the whole list and the DOM stays bounded', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await identityFixture(page, { player: true, modules: ['party', 'glossary'], sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`${glossaryUrl}?cat=all`)
  await expectHeld(page, 'Todo', 838)
  const letters = page.getByRole('navigation', { name: 'Saltar a la letra' })
  for (const letter of ['M', 'Z', 'D', 'S', 'B', 'V'])
    await letters.getByRole('button', { name: letter, exact: true }).click()
  await page.locator('.gl-row').first().focus()
  await page.keyboard.press('End')
  await expect(page.locator('.gl-row:focus')).toContainText(/Zona de la verdad/)
  await page.keyboard.press('Home')
  await expect(page.locator('.gl-row:focus')).toBeVisible()
  expect(await page.evaluate(() => scrollY)).toBeLessThan(2000)
  for (let i = 0; i < 100; i++) await page.keyboard.press('ArrowDown')
  await expect.poll(() => page.locator('.gl-row').count()).toBeLessThan(260)
})

test('RYT-174 the source line follows the entry origin in the base pack', async ({
  page,
}, info) => {
  await identityFixture(page, {
    player: true,
    modules: ['party', 'glossary'],
    packOrigins: [
      {
        id: '70000000-0000-4000-8000-000000000002',
        title_en: 'Rytta',
        title_es: 'Rytta',
        entries: [{ kind: 'rule', key: 'long-rest', origin: 'changed' }],
      },
    ],
  })
  // An entry the base pack changed cites the SRD page and says who changed it.
  await page.goto(`${glossaryUrl}/rule.long-rest`)
  await expect(page.locator('.gl-source').last()).toHaveText(
    /^SRD 5\.2\.1, página \d+ · modificado por Rytta$/,
  )
  await capture(page, `docs/evidence/ui-review/ryt-174/source-changed-${info.project.name}.png`)
  // Any other entry of the pack still cites the SRD alone.
  await page.goto(`${glossaryUrl}/rule.short-rest`)
  await expect(page.locator('.gl-source').last()).toHaveText(/^SRD 5\.2\.1, página \d+$/)
})

test('RYT-257 the categories lead to their lists, and back to the category left', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(glossaryUrl)
  const categories = page.getByRole('navigation', { name: 'Categorías' })
  await expect(categories.getByRole('link')).toHaveText([
    /^Estados15.*Agarrado, Derribado, Envenenado…$/,
    /^Acciones12.*Atacar, Esquivar, Destrabarse…$/,
    /^Reglas.*Cobertura, Descanso corto, Concentración…$/,
    /^Conjuros339.*Bola de fuego, Escudo, Luz…$/,
    /^Rasgos de clase288.*Furia, Ataque furtivo, Tomar aliento…$/,
    /^De la casa1.*Descanso duro$/,
  ])
  await expect(page.getByRole('button', { name: 'Nueva entrada' })).toBeVisible()
  await audit(page)
  await expectTouchTargets(page, '.gl-cat:visible, .gl-license-line:visible')

  const actions = categories.getByRole('link', { name: /^Acciones/ })
  await actions.click()
  await expect(page).toHaveURL(/glossary\?cat=action$/)
  // The page takes the category's name; only a search or a filter needs a count.
  await expect(page.getByRole('heading', { level: 1, name: 'Acciones' })).toBeVisible()
  await expectHeld(page, 'Acciones', 12)
  await expect(page.locator('.gl-result-count')).toBeEmpty()
  await expect(page.locator('.gl-row')).toHaveCount(12)
  const tab = page.getByRole('tab', { name: /^Acciones/ })
  await expect(tab).toHaveAttribute('aria-selected', 'true')
  await expect(tab).toBeFocused()
  await audit(page)
  // The browser's Back and the page's own link both return to the category that was open.
  await page.goBack()
  await expect(actions).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(tab).toBeFocused()
  // Another tab chosen meanwhile replaces the entry, so one step still leads back.
  await page.getByRole('tab', { name: /^De la casa/ }).click()
  await expect(page.getByRole('link', { name: /^Descanso duro/ })).toBeVisible()
  await page.getByRole('link', { name: 'Volver a las categorías' }).click()
  await expect(page).toHaveURL(/glossary$/)
  await expect(categories.getByRole('link', { name: /^De la casa/ })).toBeFocused()
  // A category opened from its address has no landing behind it: the link still leads there.
  await page.goto(`${glossaryUrl}?cat=spell`)
  await page.getByRole('link', { name: 'Volver a las categorías' }).click()
  await expect(categories).toBeVisible()
  // Typing leaves the categories and clearing brings them back, without moving focus.
  const search = page.getByRole('searchbox', { name: 'Buscar en el glosario' })
  await search.pressSequentially('luz', { delay: 20 })
  await expect(categories).toHaveCount(0)
  await expect(page.locator('.gl-row').first()).toBeVisible()
  await search.press('Escape')
  await expect(categories).toBeVisible()
  await expect(search).toBeFocused()
})

test('RYT-257 the licence is one line at the foot that unfolds the attribution in place', async ({
  page,
}) => {
  await identityFixture(page, { player: true, modules: ['party', 'glossary'] })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(glossaryUrl)
  const line = page.getByRole('button', { name: 'Reglas del SRD 5.2.1 y 5.1 · CC BY 4.0' })
  const text = page.locator('.gl-license-text')
  await expect(line).toHaveAttribute('aria-expanded', 'false')
  // Folded, the whole attribution is still on the page (ADR 025).
  await expect(text).toBeHidden()
  await expect(text).toContainText('SRD 5.2.1')
  await expect(text).toContainText('https://creativecommons.org/licenses/by/4.0/legalcode')
  await expect(text).toContainText('SRD 5.1')
  expect((await line.boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await line.focus()
  await page.keyboard.press('Enter')
  await expect(line).toHaveAttribute('aria-expanded', 'true')
  await expect(line).toBeFocused()
  await expect(text).toBeVisible()
  const region = await line.getAttribute('aria-controls')
  await expect(page.locator(`[id="${region}"]`)).toContainText('Wizards of the Coast LLC')
  await expect(page).toHaveURL(/glossary$/)
  await audit(page)
  await page.keyboard.press('Space')
  await expect(line).toHaveAttribute('aria-expanded', 'false')
  await expect(text).toBeHidden()
})

test('RYT-257 the categories and the licence hold at 150% text in English', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('rytta-language', 'en'))
  await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(glossaryUrl)
  await page.addStyleTag({ content: 'html { font-size: 150% }' })
  const categories = page.getByRole('navigation', { name: 'Categories' })
  await expect(categories.getByRole('link', { name: /^House rules/ })).toBeVisible()
  await page.getByRole('button', { name: 'SRD 5.2.1 and 5.1 rules · CC BY 4.0' }).click()
  await expect(page.locator('.gl-license-text')).toBeVisible()
  await audit(page)
})

test('RYT-257 a category shows its first entries high on a phone, and letters only on long lists', async ({
  page,
}, info) => {
  test.slow() // Several full page loads in a row.
  await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const letters = page.getByRole('navigation', { name: 'Saltar a la letra' })
  for (const [cat, title, long] of [
    ['condition', 'Estados', false],
    ['action', 'Acciones', false],
    ['rule', 'Reglas', true],
    ['spell', 'Conjuros', true],
    ['feature', 'Rasgos de clase', true],
    ['homebrew', 'De la casa', false],
    ['all', 'Todas las entradas', true],
  ] as const) {
    await page.goto(`${glossaryUrl}?cat=${cat}`)
    await expect(page.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible()
    const first = page.locator('.gl-row').first()
    await expect(first).toBeVisible()
    await expect(page.locator('[role="tab"][aria-selected="true"]')).toBeInViewport({ ratio: 1 })
    await expect(letters).toHaveCount(long ? 1 : 0)
    await expect(page.locator('.gl-letter').first()).toBeAttached({ attached: long })
    if (info.project.name === 'identity-mobile')
      expect((await first.boundingBox())!.y, title).toBeLessThan(400)
  }
  // Still a jump target on phones, where the strip stands in for the first letter's heading.
  await letters.getByRole('button', { name: 'Z', exact: true }).click()
  await expect(page.locator('#gl-letter-Z')).toBeFocused()
  await letters.getByRole('button', { name: 'A', exact: true }).click()
  await expect(page.locator('#gl-letter-A')).toBeFocused()
  await expect(page.locator('.gl-row').first()).toBeInViewport()
  await audit(page)
  // A filter that shortens the list says how many are left and drops the letters.
  await page.goto(`${glossaryUrl}?cat=spell`)
  await page.getByRole('button', { name: 'Filtros de conjuros' }).click()
  await page.getByLabel('Solo rituales').check()
  await page.keyboard.press('Escape')
  await expect(page.locator('.gl-result-count')).toHaveText(/^\d+ entradas$/)
  await expect(letters).toHaveCount(0)
})

test('RYT-257 the list comes back from an entry where it was, with focus on its row', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await identityFixture(page, { player: true, modules: ['party', 'glossary'] })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  for (const [cat, title, id] of [
    ['condition', 'Estados', 'condition.invisible'],
    ['spell', 'Conjuros', 'spell.fireball'],
  ] as const) {
    for (const way of ['link', 'browser'] as const) {
      await page.goto(`${glossaryUrl}?cat=${cat}`)
      const row = page.locator(`.gl-row[data-entry-id="${id}"]`)
      if (cat === 'spell')
        await page
          .getByRole('navigation', { name: 'Saltar a la letra' })
          .getByRole('button', { name: 'B', exact: true })
          .click()
      await expect(row).toBeVisible()
      // The jump holds its place for a moment, until the reader scrolls.
      await page.waitForTimeout(800)
      await row.evaluate((node) => node.scrollIntoView({ block: 'end' }))
      if (narrow(page)) await page.evaluate(() => window.scrollBy(0, 160))
      const top = () => row.evaluate((node) => Math.round(node.getBoundingClientRect().top))
      const column = () => page.locator('.gl-index-col').evaluate((node) => node.scrollTop)
      const before = { top: await top(), column: await column() }
      await row.click()
      await expect(page.locator('.gl-headword')).toBeVisible()
      if (!narrow(page)) {
        // Beside the reader the list never leaves: it stays put while an entry opens and closes.
        expect(await column()).toBe(before.column)
        await page.goBack()
        await expect(page).toHaveURL(new RegExp(`cat=${cat}$`))
        expect(await column()).toBe(before.column)
        continue
      }
      if (way === 'browser') await page.goBack()
      else await page.getByRole('link', { name: title, exact: true }).click()
      await expect(row).toBeFocused()
      await page.waitForTimeout(800)
      await expect(row).toBeFocused()
      expect(Math.abs((await top()) - before.top), `${title}, ${way}`).toBeLessThanOrEqual(2)
    }
  }
})

for (const [language, label] of [
  ['es', 'Buscar en el glosario'],
  ['en', 'Search the glossary'],
] as const)
  test(`RYT-257 the examples in the search field fit, also at 150% text (${language})`, async ({
    page,
  }) => {
    await page.addInitScript((to) => localStorage.setItem('rytta-language', to), language)
    await identityFixture(page, { player: true, modules: ['party', 'glossary'] })
    await page.goto(glossaryUrl)
    const search = page.getByRole('searchbox', { name: label })
    const normal = await placeholderRoom(search)
    expect(normal.text).toBeLessThanOrEqual(normal.room)
    await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
    await expect.poll(async () => (await placeholderRoom(search)).text).toBeGreaterThan(normal.text)
    const large = await placeholderRoom(search)
    expect(large.text).toBeLessThanOrEqual(large.room)
  })
