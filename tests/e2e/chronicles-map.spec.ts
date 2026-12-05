import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { andyId, celiaId, chronicleServer, elenorId, gobtaId } from './fixtures/chronicles.ts'
import { kindIds, mapServer, threadIds } from './fixtures/chronicles-map.ts'

// RYT-214 / RYT-215: Hilos, the map of threads. The map fills the page with a floating toolbar,
// a shared episode stepper, unsure threads marked "?", a legend that edits kinds, a row of people
// off the map, Rearrange with Undo, a list view for keyboards, and on the phone a map that opens
// on one person with long press and a bottom sheet.
const phone = (name: string) => name.endsWith('mobile')
const threads = `./campaign/${campaignId}/chronicles/threads`
const player = { player: true, modules: ['party', 'chronicles'] }
const dm = { modules: ['party', 'chronicles'] }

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
  await expectTouchTargets(
    page.locator(scope).first(),
    // Map marks are drawn at the map's zoom; their actions also live in the panel and the list.
    'button:visible:not(.thr-label), a:visible',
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

async function open(
  page: Page,
  options: { dm?: boolean; empty?: boolean; stale?: boolean; query?: string } = {},
) {
  await identityFixture(page, options.dm ? dm : player)
  await chronicleServer({ dm: options.dm, album: true }).install(page)
  const map = mapServer(options)
  await map.install(page)
  await page.goto(`${threads}${options.query ?? ''}`)
  await expect(page.locator('.thr-board')).toBeVisible()
  return map
}

const node = (page: Page, name: string) =>
  page.locator(`.react-flow__node-person[aria-label="${name}"]`)
const label = (page: Page, text: string) => page.locator('.thr-label', { hasText: text })

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-214 the map shows the threads after the chosen episode (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    await prefer(page, language, theme)
    await open(page, { query: '?focus=all' })
    await expect(
      page
        .getByRole('navigation', { name: es ? 'Sitios de Crónicas' : 'Places in Chronicles' })
        .getByRole('link', { name: es ? 'Hilos' : 'Threads' }),
    ).toHaveAttribute('aria-current', 'page')
    await expect(node(page, 'Celia')).toBeVisible()
    // H5: a suspected thread reads as a question, a rumour as hearsay, both marked "?".
    await expect(label(page, es ? '¿Built him?' : 'Built him?')).toBeVisible()
    await expect(label(page, es ? 'dicen que Treaty' : 'they say Treaty')).toBeVisible()
    await expect(label(page, 'Orvannis').locator('.thr-doubt')).toBeVisible()
    // Players never see what names a DM-only person.
    await expect(node(page, 'Gobta')).toHaveCount(0)
    // H4 B: people with no spot wait at the foot of the map.
    await expect(
      page.getByRole('button', {
        name: es ? 'Poner a Vera Sinhierro en el mapa' : 'Place Vera Sinhierro on the map',
      }),
    ).toBeVisible()
    await audit(page)
    await capture(page, info.outputPath(`chronicles-map-${language}-${theme}.png`))

    // H2: going back hides what starts later; an ended thread stays as a grey dotted line.
    const stepper = page.getByRole('button', {
      name: es ? 'Episodio anterior' : 'Previous episode',
    })
    for (let i = 0; i < 6; i++) await stepper.click()
    await expect(page.locator('.chr-stepper-value')).toContainText('3')
    await expect(label(page, 'Goes after her')).toHaveCount(0)
    await expect(label(page, 'Promised to marry her')).toBeVisible()
    await capture(page, info.outputPath(`chronicles-map-ep3-${language}-${theme}.png`))
  })
}

test('RYT-214 a thread opens in the panel and saves its certainty', async ({ page }, info) => {
  const map = await open(page, { query: '?focus=all' })
  await label(page, 'Wants her crown').click()
  const panel = page.getByRole('article', { name: 'Enmity: Celia y Elenor' })
  await expect(panel).toBeVisible()
  // The panel takes the focus, and gives it back to the label on close.
  const wide = !phone(info.project.name)
  if (wide) await expect(page.locator('.thr-panel')).toBeFocused()
  await expect(page).toHaveURL(new RegExp(`open=thread%3A${threadIds.celiaElenor}`))
  await settle(page)
  await panel.getByText('Sospecha', { exact: true }).click()
  await expect
    .poll(() => map.calls.find((c) => c.method === 'save_chronicle_thread')?.body)
    .toMatchObject({
      target_thread: threadIds.celiaElenor,
      expected_revision: 1,
      payload: { certainty: 'suspected', from_person: celiaId, to_person: elenorId },
    })
  await expect(label(page, '¿Wants her crown?')).toBeVisible()
  await audit(page)
  await capture(page, info.outputPath('chronicles-map-thread.png'))
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  if (wide) await expect(label(page, '¿Wants her crown?')).toBeFocused()
})

test('RYT-214 a person connects to another from the panel', async ({ page }) => {
  const map = await open(page, { query: '?focus=all' })
  await page.goto(`${threads}?focus=all&open=person%3A${andyId}`)
  const panel = page.getByRole('article', { name: 'Andy' })
  await expect(panel).toBeVisible()
  await expect(panel.getByText('Enmity con Celia')).toBeVisible()
  await panel.getByRole('button', { name: 'Unir con…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Unir a Andy con…' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('combobox', { name: 'Persona' }).click()
  await page.getByRole('option', { name: 'R0B3R' }).click()
  await dialog.getByRole('radio', { name: 'Alliance' }).click()
  await dialog.getByRole('button', { name: 'Trazar el hilo' }).click()
  await expect
    .poll(() => map.calls.find((c) => c.method === 'save_chronicle_thread')?.body)
    .toMatchObject({
      expected_revision: null,
      payload: {
        from_person: andyId,
        to_person: '70000000-0000-4000-8000-000000000004',
        kind_id: kindIds.alliance,
      },
    })
  await expect(dialog).toBeHidden()
})

test('RYT-214 Rearrange moves everyone and Undo puts them back', async ({ page }) => {
  const map = await open(page, { query: '?focus=all' })
  await page.getByRole('button', { name: 'Reordenar' }).click()
  await page.getByRole('menuitem', { name: /^Por fuerzas/ }).click()
  await expect
    .poll(() => map.calls.filter((c) => c.method === 'move_chronicle_people').length)
    .toBe(1)
  await expect(page.getByText('Todos se han recolocado.')).toBeVisible()
  await page.getByRole('button', { name: 'Deshacer', exact: true }).click()
  await expect
    .poll(() => map.calls.filter((c) => c.method === 'move_chronicle_people').length)
    .toBe(2)
  const undo = map.calls.filter((c) => c.method === 'move_chronicle_people')[1]!.body
  expect(undo.payload).toEqual(
    expect.arrayContaining([expect.objectContaining({ person_id: celiaId, x: 0, y: 0 })]),
  )
})

test('RYT-214 a tap places someone from the row and the first map is grouped by place', async ({
  page,
}) => {
  const map = await open(page, { empty: true, query: '?focus=all' })
  // H3: with nobody placed, the first read places everyone with threads, once.
  await expect
    .poll(() => map.calls.filter((c) => c.method === 'move_chronicle_people').length)
    .toBe(1)
  await expect(node(page, 'Celia')).toBeVisible()
  await page.getByRole('button', { name: 'Poner a Vera Sinhierro en el mapa' }).click()
  await expect
    .poll(() => map.calls.filter((c) => c.method === 'move_chronicle_people').length)
    .toBe(2)
  await expect(node(page, 'Vera Sinhierro')).toBeVisible()
})

test('RYT-214 the legend edits a kind and the DM sees DM-only people', async ({ page }, info) => {
  // The map draws only what is in view: the phone opens on Gobta.
  const map = await open(page, {
    dm: true,
    query: phone(info.project.name) ? `?focus=${gobtaId}` : '?focus=all',
  })
  await expect(node(page, 'Gobta')).toBeVisible()
  await expect(label(page, 'Owes her a life')).toBeVisible()
  if (!(await page.locator('.thr-legend-list').isVisible()))
    await page.getByRole('button', { name: 'Tipos de hilo' }).click()
  await page.getByRole('button', { name: 'Editar el tipo Enmity' }).click()
  const panel = page.getByRole('article', { name: 'Enmity' })
  await expect(panel).toBeVisible()
  await panel.getByText('Discontinua', { exact: true }).click()
  await expect
    .poll(() => map.calls.find((c) => c.method === 'save_chronicle_kind')?.body)
    .toMatchObject({ target_kind: kindIds.enmity, payload: { stroke: 'dashed' } })
  await audit(page)
})

test('RYT-214 the list view lists every person with their threads', async ({ page }) => {
  await open(page)
  await page.getByText('Lista', { exact: true }).click()
  const list = page.getByRole('region', { name: 'Hilos por persona' })
  await expect(list.getByRole('heading', { name: 'Celia' })).toBeVisible()
  await expect(list.getByText('Enmity con Elenor')).toBeVisible()
  const row = list.getByRole('button', { name: /Enmity con Elenor/ })
  await row.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/open=thread/)
  await audit(page)
  if (!phone(test.info().project.name)) {
    await expect(page.locator('.thr-side')).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(page).not.toHaveURL(/open=thread/)
    await expect(row).toBeFocused()
  }
})

test('RYT-214 a refused write reloads the map and says so', async ({ page }) => {
  await open(page, { stale: true, query: '?focus=all' })
  const reads = page.waitForRequest(/get_chronicle_map/)
  await label(page, 'Wants her crown').click()
  await settle(page)
  await page.getByText('Rumor', { exact: true }).click()
  await reads
  await expect(page.getByRole('alert').or(page.getByRole('status')).first()).toBeVisible()
})

test('RYT-215 the phone opens on one person and a long press offers the actions', async ({
  page,
}, info) => {
  test.skip(!phone(info.project.name), 'Phone layout')
  await open(page)
  await expect(page.getByText('Solo Celia y sus hilos')).toBeVisible()
  await expect(node(page, 'Vera Sinhierro')).toHaveCount(0)
  const mark = node(page, 'Celia').locator('.thr-person-mark')
  const box = (await mark.boundingBox())!
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }
  await mark.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true, ...at })
  await page.waitForTimeout(650)
  await mark.dispatchEvent('pointerup', { pointerType: 'touch', isPrimary: true, ...at })
  const menu = page.getByRole('menu', { name: 'Acciones de Celia' })
  await expect(menu.getByRole('menuitem')).toHaveCount(5)
  await menu.getByRole('menuitem', { name: 'Editar' }).click()
  const sheet = page.getByRole('article', { name: 'Celia' })
  await expect(sheet).toBeVisible()
  await audit(page)
  await capture(page, info.outputPath('chronicles-map-phone-sheet.png'))
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Ver a todos' }).first().click()
  await expect(page).toHaveURL(/focus=all/)
  await expect(node(page, 'R0B3R')).toBeVisible()
})

async function longPress(page: Page, name: string) {
  const mark = node(page, name).locator('.thr-person-mark')
  const box = (await mark.boundingBox())!
  const at = { clientX: box.x + box.width / 2, clientY: box.y + box.height / 2 }
  const touch = { pointerType: 'touch', isPrimary: true, pointerId: 7, bubbles: true }
  await mark.dispatchEvent('pointerdown', { ...touch, ...at })
  await page.waitForTimeout(650)
  return { mark, at, touch }
}

async function slideTo(page: Page, type: string, x: number, y: number) {
  await page.evaluate(
    ({ type, x, y }) =>
      document.elementFromPoint(x, y)!.dispatchEvent(
        new PointerEvent(type, {
          pointerType: 'touch',
          isPrimary: true,
          pointerId: 7,
          bubbles: true,
          clientX: x,
          clientY: y,
        }),
      ),
    { type, x, y },
  )
}

test('RYT-215 a long press and one slide draw a thread', async ({ page }, info) => {
  test.skip(!phone(info.project.name), 'Phone layout')
  const map = await open(page)
  await longPress(page, 'Celia')
  const item = (await page.getByRole('menuitem', { name: 'Hilo' }).boundingBox())!
  await slideTo(page, 'pointermove', item.x + item.width / 2, item.y + item.height / 2)
  await expect(page.getByRole('menu')).toHaveCount(0)
  await expect(page.getByText('Toca a quién se une Celia')).toBeVisible()
  const elenor = (await node(page, 'Elenor').locator('.thr-person-mark').boundingBox())!
  await slideTo(page, 'pointermove', elenor.x + elenor.width / 2, elenor.y + elenor.height / 2)
  await slideTo(page, 'pointerup', elenor.x + elenor.width / 2, elenor.y + elenor.height / 2)
  await expect
    .poll(() => map.calls.find((c) => c.method === 'save_chronicle_thread')?.body)
    .toMatchObject({ payload: { from_person: celiaId, to_person: elenorId } })
})

test('RYT-215 picking a partner can reach people the focused map hides', async ({ page }, info) => {
  test.skip(!phone(info.project.name), 'Phone layout')
  const map = await open(page)
  const { mark, at, touch } = await longPress(page, 'Celia')
  await mark.dispatchEvent('pointerup', { ...touch, ...at })
  await page.getByRole('menuitem', { name: 'Hilo' }).click()
  // The pick replaces the focus notice, and its search lists everyone.
  await expect(page.getByText('Solo Celia y sus hilos')).toBeHidden()
  await page.getByRole('combobox', { name: 'Buscar persona' }).click()
  await page.getByRole('option', { name: 'Vera Sinhierro' }).click()
  await expect
    .poll(() => map.calls.find((c) => c.method === 'save_chronicle_thread')?.body)
    .toMatchObject({ payload: { from_person: celiaId } })
  await audit(page)
})
