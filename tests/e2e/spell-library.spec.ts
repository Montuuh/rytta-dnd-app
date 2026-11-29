import { test, expect, devices, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, characterId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets } from './fixtures/audit.ts'

// RYT-189, owner report of 29 November 2026: on a phone a level 4 wizard could not see every spell to learn
// ("47 más, afina la búsqueda"), and on Android the sheet's library went wild after choosing a
// class. Android touch is emulated here (Pixel 7) so the select runs as it does on a phone.
test.use({ ...devices['Pixel 7'], viewport: { width: 390, height: 844 } })

const sheetUrl = `./campaign/${campaignId}/party/${characterId}`
const evidence = 'docs/evidence/ui-review/ryt-189'

/** The open drawer's top edge once a change has settled (it may grow once): it must not move. */
async function drawerTops(page: Page) {
  await page.waitForTimeout(500)
  const tops: number[] = []
  for (let i = 0; i < 10; i++) {
    tops.push(
      await page.evaluate(() => {
        const all = document.querySelectorAll('.mantine-Drawer-content')
        return Math.round((all[all.length - 1] as HTMLElement).getBoundingClientRect().top)
      }),
    )
    await page.waitForTimeout(100)
  }
  return tops
}

test('the sheet library keeps still on Android, filters by the class and shows every row', async ({
  page,
}) => {
  await identityFixture(page, {
    player: true,
    sheet: 'complete',
    sheetClass: 'wizard',
    sheetLevel: 4,
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sheetUrl)
  await page
    .getByRole('button', { name: /Conjuros/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'Añadir desde la biblioteca' }).click()
  const library = page.getByRole('dialog', { name: 'Biblioteca' })
  // On a phone the class filter is the system's own picker, never a list floating in the drawer.
  const classPick = library.getByRole('combobox', { name: 'Clase' })
  expect(await classPick.evaluate((node) => node.tagName)).toBe('SELECT')
  // The wizard's own class is the filter, even though the classes load after the sheet opens.
  await expect(classPick.locator('option:checked')).toHaveText('Mago')
  await library.getByRole('tab', { name: 'Rasgos de clase' }).tap()
  await capture(page, `${evidence}/class-select-${test.info().project.name}.png`)
  await classPick.selectOption({ label: 'Todas las clases' })
  expect(new Set(await drawerTops(page)).size).toBe(1)
  // Long lists end in a button that shows the next rows, never in "narrow the search".
  await library.getByRole('switch').tap()
  const rows = library.locator('.library-row')
  const total = Number(
    ((await library.getByText(/\d+ resultados/).textContent()) ?? '').match(/\d+/)![0],
  )
  expect(total).toBeGreaterThan(80)
  await expect(rows).toHaveCount(80)
  await expect(library.getByText(/Afina la búsqueda/)).toHaveCount(0)
  await library.getByRole('button', { name: /^Ver \d+ más$/ }).tap()
  await expect(rows).toHaveCount(Math.min(total, 160))
  // The rows it added take the focus, so it is not lost when the button leaves.
  await expect(rows.nth(80).locator('button').last()).toBeFocused()
  await expectTouchTargets(library, 'button:visible')
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('[role="dialog"]')
    .analyze()
  expect(result.violations).toEqual([])
})

test('the library class filter keeps a short drawer still', async ({ page }) => {
  await identityFixture(page, {
    player: true,
    sheet: 'complete',
    sheetClass: 'wizard',
    sheetLevel: 4,
  })
  // Motion stays on: the loop came from the drawer's and the list's transitions.
  await page.goto(sheetUrl)
  await page
    .getByRole('button', { name: /Conjuros/ })
    .first()
    .click()
  await page.getByRole('button', { name: 'Añadir desde la biblioteca' }).click()
  const library = page.getByRole('dialog', { name: 'Biblioteca' })
  await library.getByRole('tab', { name: 'Rasgos de clase' }).tap()
  // A search with one result keeps the drawer short, where the old list looped without end.
  await library.getByRole('textbox', { name: 'Buscar' }).fill('arcan')
  const classPick = library.getByRole('combobox', { name: 'Clase' })
  await classPick.selectOption({ label: 'Todas las clases' })
  expect(new Set(await drawerTops(page)).size).toBe(1)
  await classPick.selectOption({ label: 'Mago' })
  expect(new Set(await drawerTops(page)).size).toBe(1)
  await expect(classPick.locator('option:checked')).toHaveText('Mago')
})

test('a wizard reaching level 4 sees every spell to learn, by level', async ({ page }) => {
  await identityFixture(page, {
    player: true,
    sheet: 'complete',
    sheetClass: 'wizard',
    sheetLevel: 3,
    partyLevel: 4,
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sheetUrl)
  await page.getByRole('button', { name: 'Subir a nivel 4' }).click()
  const dialog = page.getByRole('dialog', { name: 'Subir a nivel 4' })
  const book = dialog.getByRole('group', { name: /^Libro de conjuros/ })
  for (let step = 0; step < 4 && !(await book.isVisible()); step++)
    await dialog.getByRole('button', { name: 'Siguiente' }).click()
  await expect(book).toBeVisible()
  const count = async () =>
    Number(((await book.getByText(/\d+ resultados/).textContent()) ?? '').match(/\d+/)![0])
  const all = await count()
  expect(all).toBeGreaterThan(40)
  await expect(book.locator('.levelup-spell-list > li')).toHaveCount(all)
  await expect(book.getByText(/Afina la búsqueda/)).toHaveCount(0)
  // The level filter narrows the list to one spell level.
  await book.getByText('Nivel 2', { exact: true }).tap()
  const second = await count()
  expect(second).toBeGreaterThan(0)
  expect(second).toBeLessThan(all)
  await expect(book.locator('.levelup-spell-list > li')).toHaveCount(second)
  await expect(book.locator('.levelup-spell-list').getByText('Nv 1', { exact: true })).toHaveCount(
    0,
  )
  await capture(page, `${evidence}/levelup-spells-${test.info().project.name}.png`)
  await book.getByText('Todos', { exact: true }).tap()
  expect(await count()).toBe(all)
  await expectTouchTargets(dialog, 'button:visible')
})

test.describe('on a tablet', () => {
  const desktop = devices['Desktop Chrome']
  test.use({
    userAgent: desktop.userAgent,
    isMobile: false,
    deviceScaleFactor: 1,
    viewport: { width: 820, height: 1180 },
    hasTouch: true,
  })

  test('the library class list opens inside the side drawer and fits the screen', async ({
    page,
  }) => {
    await identityFixture(page, {
      player: true,
      sheet: 'complete',
      sheetClass: 'wizard',
      sheetLevel: 4,
    })
    await page.goto(sheetUrl)
    await page
      .getByRole('button', { name: /Conjuros/ })
      .first()
      .click()
    await page.getByRole('button', { name: 'Añadir desde la biblioteca' }).click()
    const library = page.getByRole('dialog', { name: 'Biblioteca' })
    await library.getByRole('textbox', { name: 'Buscar' }).fill('zzzz')
    const classPick = library.locator('input[aria-haspopup="listbox"]')
    await expect(classPick).toHaveValue('Mago')
    await classPick.click()
    const list = page.getByRole('listbox')
    await expect(list).toBeVisible()
    // The list belongs to the drawer and stays on screen.
    expect(await list.evaluate((node) => Boolean(node.closest('.mantine-Drawer-content')))).toBe(
      true,
    )
    const box = (await list.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(1180)
    expect(new Set(await drawerTops(page)).size).toBe(1)
    await page.getByRole('option', { name: 'Todas las clases' }).click()
    await expect(classPick).toHaveValue('Todas las clases')
    await capture(page, `${evidence}/class-select-tablet.png`)
  })
})
