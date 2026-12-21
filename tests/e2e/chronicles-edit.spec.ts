import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets } from './fixtures/audit.ts'
import { andyId, chronicleServer } from './fixtures/chronicles.ts'
import { mapServer } from './fixtures/chronicles-map.ts'
import { bookServer, firstChapterId, secondChapterId } from './fixtures/chronicles-book.ts'

// Everything in Crónicas is created and changed where it is read: episodes from the stepper,
// places and factions for everyone at once, a new person with what the screen already knows, and
// people and threads from the map's Add menu.
const chronicles = `./campaign/${campaignId}/chronicles`
const dm = { modules: ['party', 'chronicles'] }

async function settle(page: Page) {
  await page
    .locator('body')
    .evaluate((node) =>
      Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
    )
}

async function audit(page: Page, scope: string) {
  await settle(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(page.locator(scope).first(), 'button:visible, a:visible')
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include(scope)
    .analyze()
  expect(axe.violations).toEqual([])
}

test('E1 the stepper opens every episode to rename, date, add and remove', async ({
  page,
}, info) => {
  await identityFixture(page, dm)
  const server = chronicleServer({ dm: true, album: true })
  await server.install(page)
  // The DM's remove reads the Book and the map too, as the server does.
  await bookServer({ dm: true, pictures: () => server.pictures() }).install(page)
  await mapServer({ dm: true }).install(page)
  await page.goto(`${chronicles}/cast`)
  await page.getByRole('button', { name: /^Cómo estaba todo tras el episodio/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Episodios' })
  await expect(sheet).toBeVisible()
  const title = sheet.getByRole('textbox', { name: 'Título del episodio 8' })
  await expect(title).toHaveValue('The Leviathan')
  await title.fill('El Leviatán')
  await title.press('Enter')
  await expect
    .poll(() => server.calls.filter((c) => c.method === 'save_chronicle_episode').at(-1)?.body)
    .toMatchObject({ payload: { number: 8, title: 'El Leviatán' } })

  // A new episode comes after the last one, dated today, with its title ready to type.
  await sheet.getByRole('button', { name: 'Nuevo episodio' }).click()
  const fresh = sheet.getByRole('textbox', { name: 'Título del episodio 10' })
  await expect(fresh).toBeFocused()
  await audit(page, '[role="dialog"]')
  await capture(page, info.outputPath('edit-episodes.png'))
  // Nothing names it yet, so the DM removes it, and Undo brings it back.
  await sheet.getByRole('button', { name: 'Quitar el episodio 10' }).click()
  await expect(fresh).toBeHidden()
  await page
    .locator('.mantine-Notification-root')
    .filter({ hasText: 'Episodio 10 quitado.' })
    .getByRole('button', { name: 'Deshacer' })
    .click()
  await expect(sheet.getByRole('textbox', { name: 'Título del episodio 10' })).toBeVisible()

  // Picking a number moves the story there.
  await sheet.getByRole('button', { name: 'Ir al episodio 8' }).click()
  await expect(sheet).toBeHidden()
  await expect(
    page.getByRole('button', { name: 'Cómo estaba todo tras el episodio 8. Ver los episodios' }),
  ).toBeVisible()
})

test('G1 the DM renames a place for everyone, and Undo moves them back', async ({ page }) => {
  await identityFixture(page, dm)
  const server = chronicleServer({ dm: true })
  await server.install(page)
  await page.goto(`${chronicles}/cast`)
  await page.getByRole('button', { name: 'Opciones del lugar The sea' }).click()
  await page.getByRole('menuitem', { name: 'Renombrar' }).click()
  const dialog = page.getByRole('dialog', { name: 'Renombrar «The sea»' })
  await dialog.getByRole('textbox', { name: 'Nuevo nombre' }).fill('The open sea')
  await dialog.getByRole('button', { name: 'Renombrar' }).click()
  await expect(dialog).toBeHidden()
  const cast = page.getByRole('navigation', { name: 'Reparto' })
  await expect(cast.getByRole('heading', { name: /The open sea/ })).toBeVisible()
  await expect(cast.getByRole('heading', { name: /^The sea/ })).toHaveCount(0)
  const moved = server.people().filter((p) => p.place === 'The open sea')
  expect(moved.map((p) => p.name).sort()).toEqual(['R0B3R', 'Vera Sinhierro'])

  await page
    .locator('.mantine-Notification-root')
    .filter({ hasText: '2 personas pasan de The sea a The open sea.' })
    .getByRole('button', { name: 'Deshacer' })
    .click()
  await expect(cast.getByRole('heading', { name: /^The sea/ })).toBeVisible()
  const undo = server.calls.filter((c) => c.method === 'rename_chronicle_group').at(-1)!
  expect(undo.body).toMatchObject({ from_name: 'The open sea', to_name: 'The sea' })
  expect((undo.body.only_people as string[]).length).toBe(2)
})

test('A Player sees no group menu', async ({ page }) => {
  await identityFixture(page, { player: true, modules: ['party', 'chronicles'] })
  await chronicleServer().install(page)
  await page.goto(`${chronicles}/cast`)
  await expect(page.getByRole('heading', { name: /Eryndor/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Opciones del lugar/ })).toHaveCount(0)
})

test('N1 a new person starts with the open person’s place and the episode on screen', async ({
  page,
}, info) => {
  await identityFixture(page, dm)
  const server = chronicleServer({ dm: true })
  await server.install(page)
  await page.goto(`${chronicles}/cast?person=${andyId}`)
  await expect(page.getByRole('article', { name: 'Andy' })).toBeVisible()
  if (info.project.name.endsWith('mobile')) {
    // On the phone the open card covers the list: its menu offers a new person in its place.
    await page.getByRole('button', { name: 'Más de Andy' }).click()
    await page.getByRole('menuitem', { name: 'Nueva persona en Orvannis' }).click()
    await expect(page.getByRole('article', { name: 'Andy' })).toBeHidden()
  } else await page.getByRole('button', { name: 'Nueva persona' }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Nueva persona' })
  await expect(dialog.getByRole('textbox', { name: 'Nombre' })).toBeFocused()
  await expect(dialog.getByRole('combobox', { name: 'Lugar' })).toHaveValue('Orvannis')
  await expect(dialog.getByRole('combobox', { name: 'Facción' })).toHaveValue('')
  const first = dialog.getByRole('textbox', { name: 'Aparece en el episodio' })
  const episode = await first.inputValue()
  expect(Number(episode)).toBeGreaterThan(0)
  await dialog.getByRole('textbox', { name: 'Nombre' }).fill('Maren')
  await dialog.getByRole('button', { name: 'Crear' }).click()
  await expect(dialog).toBeHidden()
  // Creating opens the new card.
  await expect(page.getByRole('article', { name: 'Maren' })).toBeVisible()
  expect(
    server.calls.filter((c) => c.method === 'save_chronicle_person').at(-1)?.body.payload,
  ).toMatchObject({ name: 'Maren', place: 'Orvannis', faction: '', first_episode: Number(episode) })
})

test('N1 on the phone, cancelling a new person from the card opens the card again', async ({
  page,
}, info) => {
  test.skip(!info.project.name.endsWith('mobile'), 'the phone card menu')
  await identityFixture(page, dm)
  await chronicleServer({ dm: true }).install(page)
  await page.goto(`${chronicles}/cast?person=${andyId}`)
  await page.getByRole('button', { name: 'Más de Andy' }).click()
  await page.getByRole('menuitem', { name: 'Nueva persona en Orvannis' }).click()
  const dialog = page.getByRole('dialog', { name: 'Nueva persona' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  const card = page.getByRole('article', { name: 'Andy' })
  await expect(card).toBeVisible()
  // The keyboard is back on the card, not on the page under it.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const now = document.activeElement
        return !!now && now !== document.body && !!now.closest('[role="dialog"], article')
      }),
    )
    .toBe(true)
})

test('H1 the map adds a person and a thread between any two people', async ({ page }) => {
  await identityFixture(page, dm)
  const server = chronicleServer({ dm: true, album: true })
  await server.install(page)
  const map = mapServer({ dm: true })
  await map.install(page)
  await page.goto(`${chronicles}/threads?focus=all`)
  await expect(page.locator('.thr-board')).toBeVisible()
  const add = page.getByRole('button', { name: 'Añadir', exact: true })

  await add.click()
  await page.getByRole('menuitem', { name: 'Persona' }).click()
  const person = page.getByRole('dialog', { name: 'Nueva persona' })
  await person.getByRole('textbox', { name: 'Nombre' }).fill('Maren')
  await person.getByRole('button', { name: 'Crear' }).click()
  await expect(person).toBeHidden()
  // The new person is placed on the map, with their card open.
  await expect(page.getByRole('article', { name: 'Maren' })).toBeVisible()
  const created = server.calls.find((c) => c.method === 'save_chronicle_person')!
  await expect
    .poll(() => map.calls.find((c) => c.method === 'move_chronicle_people')?.body)
    .toMatchObject({ payload: [{ person_id: created.body.target_person }] })

  await page.keyboard.press('Escape')
  await add.click()
  await page.getByRole('menuitem', { name: 'Hilo' }).click()
  const thread = page.getByRole('dialog', { name: 'Nuevo hilo' })
  await thread.getByRole('combobox', { name: 'De' }).click()
  await page.getByRole('option', { name: 'Celia' }).click()
  await thread.getByRole('combobox', { name: 'A', exact: true }).click()
  await page.getByRole('option', { name: 'Andy' }).click()
  await thread.getByRole('radio').first().click()
  await thread.getByRole('button', { name: 'Trazar el hilo' }).click()
  await expect(thread).toBeHidden()
  expect(map.calls.find((c) => c.method === 'save_chronicle_thread')?.body.payload).toMatchObject({
    to_person: andyId,
  })
})

test('P1 leaving keeps a typed alias, Enter keeps the highlighted place, Escape stays in place', async ({
  page,
}) => {
  await identityFixture(page, dm)
  const server = chronicleServer({ dm: true, album: true })
  await server.install(page)
  await page.goto(`${chronicles}/cast?person=${andyId}`)
  const card = page.getByRole('article', { name: 'Andy' })
  const saved = () => server.calls.filter((c) => c.method === 'save_chronicle_person').at(-1)

  // An alias typed and left without Enter is kept, as on a phone.
  await card.getByRole('button', { name: /^Alias: Añadir/ }).click()
  await card.getByRole('combobox', { name: 'Alias' }).fill('Pequeño')
  await card.getByRole('heading', { name: /Hilo de vida/ }).click()
  await expect.poll(() => saved()?.body.payload).toMatchObject({ aliases: ['Pequeño'] })

  // A suggestion picked with the arrows and Enter is saved whole, not the letters typed.
  await card.getByRole('button', { name: /^Lugar: Orvannis/ }).click()
  const place = card.getByRole('combobox', { name: 'Lugar' })
  await place.fill('The')
  await place.press('ArrowDown')
  await place.press('Enter')
  await expect
    .poll(() => (saved()?.body.payload as { place?: string } | undefined)?.place)
    .toMatch(/^The (sea|port)$/)

  // Escape clears the quick line and leaves the card open, on the phone's sheet as well.
  const quick = card.getByRole('textbox', { name: /^Nuevo hito en el episodio/ })
  await quick.fill('algo')
  await quick.press('Escape')
  await expect(quick).toHaveValue('')
  await expect(card).toBeVisible()

  // In the episodes sheet Escape puts a title back; a second Escape closes the sheet.
  await page.goto(`${chronicles}/cast`)
  await page
    .getByRole('button', { name: /^Cómo estaba todo tras el episodio/ })
    .first()
    .click()
  const sheet = page.getByRole('dialog', { name: 'Episodios' })
  const title = sheet.getByRole('textbox', { name: 'Título del episodio 8' })
  await title.fill('Otro')
  await title.press('Escape')
  await expect(title).toHaveValue('The Leviathan')
  await expect(sheet).toBeVisible()
  await title.press('Escape')
  await expect(sheet).toBeHidden()
})

test('E1 a chapter whose episode has no row gets one, and a pick turns the Book with focus', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('rytta.book.notes', 'off'))
  await identityFixture(page, dm)
  const server = chronicleServer({ dm: true, album: true })
  await server.install(page)
  await bookServer({ dm: true, pictures: () => server.pictures() }).install(page)
  await page.goto(`${chronicles}/book?c=${firstChapterId}`)
  await mapServer({ dm: true }).install(page)
  // A double tap makes the episode once.
  await page.getByRole('button', { name: 'Sin fecha: poner la fecha del episodio 7' }).dblclick()
  const saves = () => server.calls.filter((c) => c.method === 'save_chronicle_episode')
  await expect
    .poll(() => saves().at(-1)?.body)
    .toMatchObject({ payload: { number: 7, title: 'El puerto gris', played_on: null } })
  const sheet = page.getByRole('dialog', { name: 'Episodios' })
  await expect(sheet.getByRole('textbox', { name: 'Fecha del episodio 7' })).toBeVisible()
  expect(saves()).toHaveLength(1)
  // Its chapter names it, so the DM is not offered a remove the server would refuse.
  await expect(sheet.getByRole('button', { name: 'Quitar el episodio 7' })).toHaveCount(0)

  await sheet.getByRole('button', { name: 'Ir al episodio 8' }).click()
  await expect(sheet).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`c=${secondChapterId}`))
  await expect(page.locator(`[data-chapter-date="${secondChapterId}"]`)).toBeFocused()
})

test('P1 at 150% text the look of a person fits the card', async ({ page }) => {
  await identityFixture(page, dm)
  await chronicleServer({ dm: true }).install(page)
  await page.goto(`${chronicles}/cast?person=${andyId}`)
  await expect(page.getByRole('article', { name: 'Andy' })).toBeVisible()
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  await page.getByRole('button', { name: 'Más de Andy' }).click()
  await page.getByRole('menuitem', { name: 'Aspecto en el mapa' }).click()
  await expect(page.locator('.chr-look')).toBeVisible()
  // Measured once the modal has finished growing in: mid-animation its labels are scaled down.
  await page
    .locator('body')
    .evaluate((node) =>
      Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
    )
  const overflow = await page
    .locator('.chr-look .mantine-SegmentedControl-root')
    .evaluateAll((roots) => roots.map((root) => root.scrollWidth - root.clientWidth))
  expect(overflow).toEqual([0, 0])
  await expectTouchTargets(page.locator('.chr-look'), 'label:visible')
})
