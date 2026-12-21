import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, characterId, identityFixture, rulePackState } from './fixtures/identity.ts'

// RYT-164, RYT-165 (ADR 051): spells, class features and rules come from the campaign's packs.
// A hidden entry is no longer offered but stays where a character has it; without the library the
// sheet keeps working and rule texts offer a retry.
const sheetUrl = `./campaign/${campaignId}/party/${characterId}`
async function audit(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze()
  expect(result.violations).toEqual([])
}

test.beforeEach(() => {
  rulePackState.hidden = []
  rulePackState.unreachable = false
})
test.afterEach(() => {
  rulePackState.hidden = []
  rulePackState.unreachable = false
})

test('RYT-164 a hidden spell stays on the sheet that has it and is no longer offered', async ({
  page,
}) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sheetUrl)
  await expect(page.locator('.hp-current')).toHaveText('30')
  await page.getByRole('button', { name: /^Conjuros/ }).click()
  await page.getByRole('button', { name: 'Añadir desde la biblioteca' }).click()
  const library = page.getByRole('dialog', { name: 'Biblioteca' })
  await library.getByLabel('Buscar').fill('curar heridas')
  await library.getByRole('button', { name: 'Añadir Curar heridas', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Conjuros' })).toContainText('Curar heridas')

  // The DM hides it: the sheet keeps it, the library no longer offers it.
  rulePackState.hidden = ['spell.cure-wounds']
  await page.reload()
  await expect(page.locator('.hp-current')).toHaveText('30')
  await page.getByRole('button', { name: /^Conjuros/ }).click()
  const spells = page.getByRole('dialog', { name: 'Conjuros' })
  await expect(spells).toContainText('Curar heridas')
  await spells.getByRole('button', { name: 'Añadir desde la biblioteca' }).click()
  await library.getByLabel('Buscar').fill('curar heridas')
  await expect(library.getByRole('button', { name: /Curar heridas/ })).toHaveCount(0)
  // Other spells are still offered.
  await library.getByLabel('Buscar').fill('')
  await expect(library.getByRole('button', { name: /^Añadir / }).first()).toBeVisible()
  await audit(page)
})

test('RYT-165 a hidden rule leaves the glossary search but keeps its definition where it is linked', async ({
  page,
}) => {
  rulePackState.hidden = ['condition.grappled']
  await identityFixture(page, { player: true, modules: ['party', 'glossary'], sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/glossary?cat=all`)
  // One entry fewer than the 838 of the SRD.
  await expect(page.getByRole('tab', { name: /^Todo/ })).toHaveText('Todo837', { timeout: 15_000 })
  const search = page.getByRole('searchbox').first()
  await expect(search).toBeVisible({ timeout: 15_000 })
  await search.fill('agarrado')
  await expect(page.getByRole('link', { name: /^Agarrado/ })).toHaveCount(0)
  await search.fill('cegado')
  await expect(page.getByRole('link', { name: /^Cegado/ }).first()).toBeVisible()
  await audit(page)
})

test('with more than one pack the DM reads the pack of each glossary row, with one pack not', async ({
  page,
}) => {
  rulePackState.books = true
  try {
    await identityFixture(page, { modules: ['party', 'glossary'], sheet: 'complete' })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`./campaign/${campaignId}/glossary?cat=feature&q=pendenciero`)
    const own = page.locator('.gl-row', { hasText: 'Pendenciero' })
    await expect(own.locator('.gl-row-pack')).toHaveText('Libros del dueño', { timeout: 15_000 })
    // The entry name is still whole next to the mark.
    await expect(own.locator('.gl-row-name')).toContainText('Pendenciero')
    // The SRD's own entries name the base pack.
    await page.goto(`./campaign/${campaignId}/glossary?cat=condition`)
    await expect(page.locator('.gl-row-pack').filter({ hasText: 'SRD' }).first()).toBeVisible()
    await audit(page)
    rulePackState.books = false
    await page.reload()
    await expect(page.locator('.gl-row').first()).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('.gl-row-pack')).toHaveCount(0)
  } finally {
    rulePackState.books = false
  }
})

test('RYT-197 Players read glossary rows without pack names unless two share a name', async ({
  page,
}) => {
  rulePackState.books = true
  rulePackState.twin = true
  try {
    await identityFixture(page, { player: true, modules: ['party', 'glossary'], sheet: 'complete' })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`./campaign/${campaignId}/glossary?cat=feature&q=pendenciero`)
    await expect(page.locator('.gl-row', { hasText: 'Pendenciero' }).first()).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.locator('.gl-row-pack')).toHaveCount(0)
    // Features of one pack with the same name (each class's Spellcasting) are told apart by class.
    await page.goto(`./campaign/${campaignId}/glossary?cat=feature&q=lanzamiento de conjuros`)
    await expect(page.locator('.gl-row').nth(1)).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('.gl-row-pack')).toHaveCount(0)
    // Two packs with the same feature: each row names its pack.
    await page.goto(`./campaign/${campaignId}/glossary?cat=feature&q=poder del gigante`)
    await expect(page.locator('.gl-row-pack')).toHaveText(['Libros del dueño', 'Reimpresiones'], {
      timeout: 15_000,
    })
    await audit(page)
  } finally {
    rulePackState.books = false
    rulePackState.twin = false
  }
})

test('RYT-197 an entry of another pack cites that pack and not the SRD', async ({ page }) => {
  rulePackState.tarot = true
  try {
    await identityFixture(page, { player: true, modules: ['party', 'glossary'], sheet: 'complete' })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(
      `./campaign/${campaignId}/glossary/feature.e9712236--tarot-master-major-the-sun`,
    )
    // A pack without a book cites the pack alone; the SRD licence is not its source.
    await expect(page.locator('.gl-source')).toHaveText('Rytta Homebrew', { timeout: 15_000 })
    // Read alone (phone, tablet), the entry has no SRD licence under it; wide, the list keeps it.
    if ((page.viewportSize()?.width ?? 0) < 992)
      await expect(page.locator('.gl-license')).toHaveCount(0)
    await page.goto(`./campaign/${campaignId}/glossary/rule.long-rest`)
    await expect(page.locator('.gl-source').last()).toHaveText(/^SRD 5\.2\.1, página \d+$/)
    // The attribution is folded to its line; the full text is on the page.
    await expect(page.getByRole('button', { name: /^Reglas del SRD 5\.2\.1/ })).toBeVisible()
    await expect(page.locator('.gl-license-text')).toContainText('Wizards of the Coast LLC')
    await audit(page)
  } finally {
    rulePackState.tarot = false
  }
})

test('RYT-164 without the library the sheet keeps working and rule texts offer a retry', async ({
  page,
}) => {
  rulePackState.unreachable = true
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sheetUrl)
  // Hit points, stored choices and rolls come from the character itself.
  await expect(page.locator('.hp-current')).toHaveText('30', { timeout: 15_000 })
  await page.getByRole('button', { name: 'Iniciativa: ver definición' }).click()
  const retry = page
    .getByRole('dialog', { name: 'Glosario' })
    .getByRole('button', { name: 'Reintentar' })
  await expect(retry).toBeVisible()
  await audit(page)
  if (process.env.RYT_EVIDENCE)
    await page.screenshot({
      path: `docs/evidence/ui-review/ryt-164/offline-definition-${test.info().project.name}.png`,
    })
  // The library returns: the definition loads.
  rulePackState.unreachable = false
  await retry.click()
  await expect(page.locator('.gl-sheet-headword')).toHaveText('Iniciativa')
  await expect(page.locator('.gl-sheet-headword')).toBeFocused()
})

test('RYT-164 a blank sheet waits for the library with a retry, then creates the character', async ({
  page,
}) => {
  rulePackState.unreachable = true
  await identityFixture(page, { player: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/party`)
  await page.getByRole('button', { name: 'Terminar ficha' }).click()
  await page.getByRole('dialog').getByText('En blanco', { exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Empezar' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ficha en blanco')
  // RYT-167: the classes come from the library too, so none is offered until it answers.
  const wait = page.getByRole('alert').filter({ hasText: 'No se pudieron cargar las reglas' })
  await expect(wait).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: 'Crear ficha' })).toBeDisabled()
  await audit(page)
  if (process.env.RYT_EVIDENCE)
    await page.screenshot({
      path: `docs/evidence/ui-review/ryt-164/blank-wait-${test.info().project.name}.png`,
    })
  rulePackState.unreachable = false
  await wait.getByRole('button', { name: 'Reintentar' }).click()
  await expect(wait).toHaveCount(0)
  await page.getByRole('combobox', { name: 'Clase' }).click()
  await page.getByRole('option', { name: 'Paladín' }).click()
  await page.getByRole('button', { name: 'Crear ficha' }).click()
  await expect(page.getByText('Paladín de nivel 1', { exact: false })).toBeVisible()
})

test('RYT-167 the class step says the classes are loading and retries when the library fails', async ({
  page,
}, info) => {
  rulePackState.unreachable = true
  try {
    await identityFixture(page, { player: true })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`./campaign/${campaignId}/party`)
    await page.getByRole('button', { name: 'Terminar ficha' }).click()
    await page.getByRole('dialog').getByText('Completa', { exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Empezar' }).click()
    const wait = page
      .getByRole('alert')
      .filter({ hasText: 'No se pudieron cargar las clases de la campaña.' })
    await expect(wait).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('radio', { name: /Guerrero/ })).toHaveCount(0)
    await audit(page)
    if (process.env.RYT_CAPTURE)
      await page.screenshot({
        path: `docs/evidence/ui-review/ryt-167/classes-wait-${info.project.name}.png`,
      })
    rulePackState.unreachable = false
    await wait.getByRole('button', { name: 'Reintentar' }).click()
    await expect(wait).toHaveCount(0)
    await expect(page.getByRole('radio', { name: /Guerrero/ })).toBeAttached()
  } finally {
    rulePackState.unreachable = false
  }
})
