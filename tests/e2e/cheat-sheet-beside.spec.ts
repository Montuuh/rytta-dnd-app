import { test, expect, type Locator, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import {
  beaId,
  campaignId,
  catoId,
  characterId,
  dmId,
  identityFixture,
} from './fixtures/identity.ts'
import { combatServer } from './fixtures/combat.ts'
import { expectTouchTargets } from './fixtures/audit.ts'
import { showingFixture } from './fixtures/showing.ts'
import { tabletopServer } from './fixtures/tabletop.ts'

// RYT-268 (D3): the DM's cheat sheet at the side of the fight and of the map, which go on, and whole,
// for a tablet that stands on the table. Over the page it is tested in cheat-sheet.spec.ts.
const base = `./campaign/${campaignId}`
const portrait = { width: 820, height: 1180 }
const landscape = { width: 1180, height: 820 }
const laptop = { width: 1440, height: 1000 }

/** The map once it is the page: the header, with its own key of the sheet, has made way. */
const openMap = async (page: Page, map: string) => {
  await page.goto(map)
  await expect(page.locator('.tt-editor')).toBeVisible()
}
const trigger = (page: Page) => page.locator('[data-cheat-trigger]:visible')
const side = (page: Page) => page.getByRole('complementary', { name: 'Chuleta', exact: true })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Chuleta', exact: true })
const title = (page: Page) => page.locator('[data-cheat-title]')
const tab = (page: Page, name: string) => side(page).getByRole('tab', { name, exact: true })
const line = (scope: Locator, id: string) => scope.locator(`[data-line="${id}"]`)
const whole = (page: Page) => page.locator('.chs-board')
const stand = (page: Page, key: string) => whole(page).locator(`[data-leaf="${key}"]`)
const key = (page: Page) => page.getByRole('button', { name: 'Entera', exact: true })
const close = (page: Page) => page.getByRole('button', { name: 'Cerrar la chuleta' })
const turnBar = (page: Page) => page.getByRole('region', { name: 'Controles de turno' })
const nextTurn = (page: Page) => turnBar(page).getByRole('button', { name: 'Siguiente turno' })

async function world(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, {
    party: true,
    linkedPlayer: true,
    sheet: 'complete',
    modules: ['party', 'combat', 'tabletop', 'glossary'],
  })
  const combat = combatServer()
  await combat.install(page)
  const table = tabletopServer()
  await table.install(page)
  const { encounter_id: fight } = combat.act('create_encounter', {
    encounter_name: 'La Puerta de Sal',
  }) as { encounter_id: string }
  combat.act('add_combatants', {
    target_encounter: fight,
    entries: [
      { kind: 'character', character_id: characterId },
      { kind: 'character', character_id: beaId },
      { kind: 'character', character_id: catoId },
      { kind: 'npc', name: 'Bandido', count: 4, max_hp: 11, armor_class: 12 },
    ],
  })
  const status = (new_status: string) =>
    combat.act('set_encounter_status', { target_encounter: fight, new_status })
  const start = () => {
    const { combatants } = combat.encounters.find(({ id }) => id === fight)!
    combatants.forEach((one, at) => (one.initiative = 20 - at))
    status('active')
  }
  const { id: scene } = table.act('save_tabletop_scene', {
    target_campaign: campaignId,
    target_scene: null,
    expected_revision: null,
    request_id: 'scene',
    fields: {
      name: 'El muelle',
      map_kind: 'blank',
      ground: 'grass',
      cols: 20,
      rows: 12,
      items: [{ kind: 'token', x: 4, y: 4, w: 1, h: 1, label: 'Olga', data: { color: 'crimson' } }],
    },
  }) as { id: string }
  return {
    combatants: () => combat.encounters.find(({ id }) => id === fight)!.combatants,
    start,
    status,
    fight: `${base}/combat/${fight}?view=console`,
    order: `${base}/combat/${fight}?view=table`,
    map: `${base}/tabletop/${scene}`,
  }
}
const letters = (page: Page, size: string) =>
  page.evaluate((size) => (document.documentElement.style.fontSize = size), size)

/** The page and the column, one beside the other: nothing of the page is under it nor out of reach. */
async function apart(page: Page) {
  // WebKit gives the page its new width a frame later.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))))
  const found = await page.evaluate(() => {
    const root = document.documentElement
    const column = document.querySelector('.chs-beside')!.getBoundingClientRect()
    const seen = (el: Element) => {
      const box = el.getBoundingClientRect()
      return box.width > 1 && box.height > 1 && getComputedStyle(el).visibility !== 'hidden'
    }
    const name = (el: Element) =>
      el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 30)
    // What scrolls sideways inside its own strip is reached there.
    const strips = '.tt-strip'
    const controls = [
      ...document.querySelectorAll('main :is(button, a[href], [role="radio"], [role="tab"])'),
    ].filter(seen)
    return {
      sideways: root.scrollWidth > root.clientWidth,
      under: controls
        .filter((el) => !el.closest(strips))
        .filter((el) => {
          const { left, right } = el.getBoundingClientRect()
          return left < -0.5 || right > column.left + 0.5
        })
        .map(name),
      small: controls
        .filter((el) => el.getBoundingClientRect().height < 43.5)
        // The map scales its tokens, and a field with steps is typed in.
        .filter((el) => !el.closest('.glossary-term, .tt-viewport, .mantine-NumberInput-controls'))
        .map(name),
      count: controls.length,
      edge: [
        // The map has no header over it (RYT-281): the window's own edge stands for it.
        Math.round(
          column.right -
            (document.querySelector('.app-header')!.getBoundingClientRect().right ||
              root.clientWidth),
        ),
        Math.round(column.bottom - innerHeight),
      ],
    }
  })
  expect(found).toMatchObject({ sideways: false, under: [], small: [], edge: [0, 0] })
  expect(found.count).toBeGreaterThan(2)
}
const boxOf = async (what: Locator) => (await what.boundingBox())!

for (const size of [portrait, landscape, laptop])
  test(`the fight goes on beside it at ${size.width} × ${size.height}`, async ({ page }) => {
    const { fight, order, start } = await world(page, size)
    start()
    await page.goto(fight)
    await expect(turnBar(page)).toBeVisible()
    const alone = await boxOf(turnBar(page))
    await trigger(page).click()
    await expect(side(page)).toBeVisible()
    await expect(title(page)).toBeFocused()
    await expect(line(side(page), 'action.dodge')).toBeVisible()
    await apart(page)
    const [bar, column] = [await boxOf(turnBar(page)), await boxOf(side(page))]
    expect(bar.x).toBeGreaterThanOrEqual(0)
    expect(bar.x + bar.width).toBeLessThanOrEqual(column.x)
    // The detail has its own column only where there is room for it beside this one.
    await expect(page.locator('.combat-columns')).toHaveCount(size === laptop ? 1 : 0)
    // The fight is played, and the sheet neither goes nor moves.
    await tab(page, 'Estados').click()
    await expect(line(side(page), 'condition.blinded')).toBeInViewport()
    await nextTurn(page).click()
    await expect(turnBar(page)).toContainText('Bea')
    await expect(line(side(page), 'condition.blinded')).toBeInViewport()
    await expectTouchTargets(side(page), 'button:visible')
    // It holds under the top of the window as the page scrolls, and so does the bar at the foot.
    await page.evaluate(() => window.scrollTo(0, 5000))
    await expect.poll(async () => (await boxOf(side(page))).y).toBeLessThan(column.y)
    expect((await boxOf(turnBar(page))).y).toBeCloseTo(bar.y, 0)
    await page.goto(order)
    await expect(page.locator('.combat-table-now:visible')).toBeVisible()
    await expect(side(page)).toBeVisible()
    await apart(page)
    // Closed, everything is where it was.
    await page.goto(fight)
    await expect(side(page)).toBeVisible()
    await close(page).click()
    await expect(side(page)).toHaveCount(0)
    await expect(trigger(page)).toBeFocused()
    expect(await boxOf(turnBar(page))).toEqual(alone)
  })

for (const size of [portrait, landscape, laptop])
  test(`and the map at ${size.width} × ${size.height}`, async ({ page }) => {
    const { map } = await world(page, size)
    await openMap(page, map)
    const board = page.getByRole('application')
    await expect(board).toBeVisible()
    const alone = await boxOf(board)
    const tokens = page.getByRole('region', { name: 'Fichas' })
    await expect(tokens).toHaveCount(size === laptop ? 1 : 0)
    await trigger(page).click()
    await expect(side(page)).toBeVisible()
    await apart(page)
    // The panel that opened by itself left its room; asked for, it opens over the board.
    await expect(tokens).toHaveCount(0)
    const column = await boxOf(side(page))
    const beside = await boxOf(board)
    expect(beside.x + beside.width).toBeLessThanOrEqual(column.x)
    expect(beside.width).toBeGreaterThan(size === portrait ? 400 : 700)
    // RYT-281: with a phone's width left the panels open as on a phone, over both (tabletop.spec.ts).
    if (size !== portrait) {
      await page.getByRole('button', { name: 'Fichas', exact: true }).click()
      await expect(tokens).toBeVisible()
      await apart(page)
      const panel = await boxOf(tokens)
      expect(panel.x).toBeGreaterThanOrEqual(0)
      expect(panel.x + panel.width).toBeLessThanOrEqual(column.x)
      await page.getByRole('button', { name: 'Fichas', exact: true }).click()
    }
    // Every tool is at hand, one of them behind "Más" where there is a phone's width.
    if (size === portrait) await page.getByRole('button', { name: 'Más herramientas' }).click()
    await page
      .getByRole(size === portrait ? 'menuitem' : 'radio', { name: 'Objeto', exact: true })
      .click()
    await expect(page.locator('.tt-strip')).toBeVisible()
    // As on a phone, the panel of the things to place is a drawer over both.
    if (size === portrait) {
      await page.getByRole('dialog').getByRole('button', { name: 'Cerrar', exact: true }).click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
    }
    await apart(page)
    await close(page).click()
    await expect(side(page)).toHaveCount(0)
    if (size !== portrait) await page.locator('.tt-tab[aria-expanded="true"]').click()
    await page.getByRole('radio', { name: 'Elegir', exact: true }).click()
    if (size === laptop) await page.getByRole('button', { name: 'Fichas', exact: true }).click()
    await expect.poll(() => boxOf(board)).toEqual(alone)
  })

test('the panel of the map that opened by itself comes back with its room', async ({ page }) => {
  const { map } = await world(page, laptop)
  await openMap(page, map)
  const tokens = page.getByRole('region', { name: 'Fichas' })
  await expect(tokens).toBeVisible()
  await trigger(page).click()
  await expect(tokens).toHaveCount(0)
  await trigger(page).click()
  await expect(tokens).toBeVisible()
})

test('a draft, the roll for initiative and the recap fit beside it on a portrait tablet', async ({
  page,
}) => {
  const { fight, order, status, start } = await world(page, portrait)
  await page.goto(fight)
  await trigger(page).click()
  await page.getByRole('button', { name: 'Grupo y criaturas' }).click()
  await expect(page.locator('.bld-ledgers')).toBeVisible()
  await apart(page)
  status('initiative')
  await page.goto(fight)
  await expect(page.getByRole('button', { name: 'Tirar por las criaturas' })).toBeVisible()
  await expect(side(page)).toBeVisible()
  await apart(page)
  await page.goto(order)
  await expect(page.locator('.combat-table-now.is-rolling')).toBeVisible()
  await apart(page)
  start()
  status('ended')
  await page.goto(fight)
  await expect(page.locator('.combat-recap:visible')).toBeVisible()
  await expect(side(page)).toBeVisible()
  await apart(page)
  // The whole table fits: nothing of it has to be slid to be read.
  const recap = page.locator('.combat-recap:visible .ledger-frame')
  await expect(recap.first()).toBeInViewport()
  for (const table of await recap.all()) await expect(table).not.toHaveAttribute('data-slides')
})

test('what floats over the fight keeps to it, and drawers and dialogs go over both', async ({
  page,
}) => {
  const { fight, start } = await world(page, portrait)
  start()
  await page.route(/\/rest\/v1\/rpc\/advance_turn$/, (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: JSON.stringify({ message: 'Service unavailable' }),
    }),
  )
  await page.goto(fight)
  await trigger(page).click()
  await expect(side(page)).toBeVisible()
  const column = await boxOf(side(page))
  await nextTurn(page).click()
  const failure = await boxOf(page.locator('.combat-toast'))
  expect(failure.x).toBeGreaterThanOrEqual(0)
  expect(failure.x + failure.width).toBeLessThanOrEqual(column.x)
  // The same rule for the ones other screens leave on the way.
  const others = await page.evaluate(() =>
    ['undo-fuse', 'stash-notice', 'update-notice', 'save-pill-region', 'show-notice'].map(
      (name) => {
        const notice = document.createElement('div')
        notice.className = name
        notice.textContent = 'Has cogido dos antorchas y una cuerda de quince metros del alijo'
        document.querySelector('main')!.append(notice)
        const { left, right } = notice.getBoundingClientRect()
        notice.remove()
        return { name, left, right }
      },
    ),
  )
  for (const { name, left, right } of others) {
    expect(left, name).toBeGreaterThanOrEqual(0)
    expect(right, name).toBeLessThanOrEqual(column.x)
  }
  const over = () =>
    page.evaluate(
      ({ x, y }) => {
        const at = document.elementFromPoint(x, y)
        return at?.closest('.chs-beside') ? 'sheet' : 'over'
      },
      { x: column.x + 60, y: column.y + 200 },
    )
  expect(await over()).toBe('sheet')
  await page.getByRole('button', { name: 'Detalle de Arin' }).click()
  await expect(page.getByRole('dialog', { name: 'Arin' })).toBeVisible()
  expect(await over()).toBe('over')
  // It keeps its focus and its Escape.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(side(page)).toBeVisible()
  expect(await over()).toBe('sheet')
})

test('what the DM is showing stays above it, whole, and the column holds under it', async ({
  page,
}) => {
  const { fight, map, start } = await world(page, landscape)
  const shows = await showingFixture(page)
  shows.put({ kind: 'letter' })
  start()
  await page.goto(fight)
  const strip = page.getByRole('region', { name: 'Mostrando' })
  await expect(strip).toBeVisible()
  await expect(turnBar(page)).toBeVisible()
  await trigger(page).click()
  await expect(side(page)).toBeVisible()
  const notices = page.locator('.top-notices')
  const under = async () => {
    const above = await boxOf(notices)
    expect(above.width).toBeGreaterThanOrEqual(1160)
    return Math.abs(Math.round((await boxOf(side(page))).y - above.y - above.height))
  }
  await expect.poll(under).toBe(0)
  await page.evaluate(() => window.scrollTo(0, 5000))
  await expect.poll(async () => Math.round((await boxOf(notices)).y)).toBe(0)
  await expect.poll(under).toBe(0)
  // Over a map they lie on its board, and the column begins with the page.
  await openMap(page, map)
  await expect(page.getByRole('application')).toBeVisible()
  await expect(side(page)).toBeVisible()
  await expect(strip).toBeVisible()
  const [lying, column] = [await boxOf(notices), await boxOf(side(page))]
  expect(lying.x + lying.width).toBeLessThanOrEqual(column.x)
  expect(column.y).toBeLessThan(lying.y)
})

test('it is a part of the page: it holds neither focus nor Escape', async ({ page }) => {
  const { fight, start } = await world(page, landscape)
  start()
  await page.goto(fight)
  const url = page.url()
  await trigger(page).click()
  await expect(title(page)).toBeFocused()
  await expect(dialog(page)).toHaveCount(0)
  // Header, page and sheet, in this order; from its last control the keyboard goes on.
  await nextTurn(page).focus()
  await page.keyboard.press('Tab')
  await expect(side(page).locator(':focus')).toHaveCount(1)
  await page.keyboard.press('Shift+Tab')
  await expect(nextTurn(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(side(page)).toBeVisible()

  // A rule read whole is the only thing Escape and Back leave.
  await tab(page, 'Estados').click()
  const prone = line(side(page), 'condition.prone')
  const rule = side(page).locator('.chs-rule')
  for (const leave of [() => page.keyboard.press('Escape'), () => page.goBack()]) {
    await prone.click()
    await expect(rule.getByRole('heading', { name: 'Derribado' })).toBeFocused()
    await leave()
    await expect(rule).toHaveCount(0)
    await expect(prone).toBeFocused()
    await expect(side(page)).toBeVisible()
  }
  expect(page.url()).toBe(url)
  // Escape from the fight is the fight's, also with a rule open.
  await prone.click()
  await expect(rule).toBeVisible()
  await nextTurn(page).focus()
  await page.keyboard.press('Escape')
  await expect(rule).toBeVisible()
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
})

test('kept at the side it comes back to the fight and the map, and nowhere else', async ({
  page,
}) => {
  const { fight, map, start } = await world(page, landscape)
  start()
  await page.goto(fight)
  await trigger(page).click()
  await tab(page, 'Estados').click()
  const leaf = side(page).getByRole('tabpanel', { name: 'Estados' })
  await leaf.evaluate((el) => (el.scrollTop = 300))
  const nav = page.getByRole('navigation').first()

  // The rest of the campaign has the whole window, and there it opens over.
  await nav.getByRole('link', { name: 'Grupo' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Grupo' })).toBeVisible()
  await expect(side(page)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.hasAttribute('data-aside'))).toBe(false)

  // Back in the fight it is at the side as it was left, and takes no focus.
  await page.goBack()
  await expect(side(page)).toBeVisible()
  await expect(leaf).toBeInViewport()
  expect(await leaf.evaluate((el) => el.scrollTop)).toBe(300)
  await expect(page.locator('.chs-beside :focus')).toHaveCount(0)
  await page.reload()
  await expect(side(page)).toBeVisible()
  await expect(tab(page, 'Estados')).toHaveAttribute('aria-selected', 'true')
  await openMap(page, map)
  await expect(side(page)).toBeVisible()
  // On the list of scenes, no; in the scene again, yes.
  await page
    .getByRole('link', { name: 'Volver a las escenas' })
    .or(page.locator('.tt-back'))
    .first()
    .click()
  await expect(page.locator('.tt-library')).toBeVisible()
  await expect(side(page)).toHaveCount(0)
  // Closing the one that opens over does not take it from the side.
  await trigger(page).click()
  await expect(dialog(page)).toBeVisible()
  await close(page).click()
  await expect(dialog(page)).toHaveCount(0)
  await page.goBack()
  await expect(side(page)).toBeVisible()

  // A link of the sheet goes there, as any other of the page.
  await tab(page, 'Estados').click()
  await line(side(page), 'condition.prone').click()
  await side(page).getByRole('link', { name: 'Abrir en el glosario' }).click()
  await expect(page).toHaveURL(/\/glossary\/condition\.prone$/)
  await expect(side(page)).toHaveCount(0)
  await page.goBack()
  await expect(side(page)).toBeVisible()
  await expect(side(page).locator('.chs-rule')).toHaveCount(0)

  // Closed there, it is not kept any more, neither here nor after a reload.
  await close(page).click()
  await expect(side(page)).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('application')).toBeVisible()
  await expect(trigger(page)).toBeVisible()
  await expect(side(page)).toHaveCount(0)
  expect(
    await page.evaluate((id) => JSON.parse(localStorage.getItem(`rytta-cheat:${id}`)!), dmId),
  ).toEqual({ v: 1, kept: false, leaf: 'conditions' })
})

test('whole, its four leaves stand open at once, each rule in the place of its leaf', async ({
  page,
}) => {
  const { fight, start } = await world(page, landscape)
  start()
  await page.goto(fight)
  await trigger(page).click()
  await tab(page, 'Camino').click()
  await key(page).click()
  await expect(dialog(page)).toBeVisible()
  await expect(title(page)).toBeFocused()
  await expect(side(page)).toHaveCount(0)
  await expect(page.locator('.chs-tab')).toHaveCount(0)
  await expect(whole(page).getByRole('heading', { level: 3 })).toHaveText([
    'Combate',
    'Estados',
    'Pruebas',
    'Camino',
  ])
  const boxes = await Promise.all(
    ['combat', 'conditions', 'checks', 'road'].map((leaf) => boxOf(stand(page, leaf))),
  )
  expect(new Set(boxes.map(({ y }) => Math.round(y))).size).toBe(1)
  expect(boxes.every(({ x }, at) => at === 0 || x > boxes[at - 1]!.x)).toBe(true)
  expect(
    await stand(page, 'combat')
      .locator('.chs-text')
      .first()
      .evaluate((el) => getComputedStyle(el).fontSize),
  ).toBe('14px')
  // The one exception to 44 px (docs/design-system.md): four leaves at once have rows of 24, the least
  // WCAG 2.5.8 asks for. They touch each other and all of each is the target, so a finger that slips
  // opens the rule beside it, which is left at a touch.
  await expectTouchTargets(whole(page), '[data-line]', { height: 24 })
  await expectTouchTargets(dialog(page), '.chs-head button')
  const cut = await whole(page).evaluate((board) =>
    [...board.querySelectorAll<HTMLElement>('.chs-scroll, .chs-line, .chs-line > *, table, dd')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0)
      .map((el) => el.textContent!.slice(0, 40)),
  )
  expect(cut).toEqual([])

  const prone = line(stand(page, 'conditions'), 'condition.prone')
  const rule = whole(page).locator('.chs-rule')
  for (const leave of [
    () => rule.getByRole('button', { name: 'Estados' }).click(),
    () => page.keyboard.press('Escape'),
    () => page.goBack(),
  ]) {
    await prone.click()
    await expect(rule.getByRole('heading', { name: 'Derribado' })).toBeFocused()
    await expect(stand(page, 'conditions').locator('.chs-rule')).toHaveCount(1)
    await expect(line(stand(page, 'combat'), 'action.dodge')).toBeInViewport()
    await leave()
    await expect(rule).toHaveCount(0)
    await expect(prone).toBeFocused()
  }
  // Another leaf's rule takes the place of this one.
  await prone.click()
  await expect(rule).toHaveCount(1)
  await line(stand(page, 'combat'), 'action.dodge').click()
  await expect(stand(page, 'combat').locator('.chs-rule')).toBeVisible()
  await expect(rule).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(rule).toHaveCount(0)
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
})

test('from whole back to the side by its button, Escape and Back; the cross closes it', async ({
  page,
}) => {
  const { map } = await world(page, portrait)
  await openMap(page, map)
  await expect(page.getByRole('application')).toBeVisible()
  const url = page.url()
  await trigger(page).click()
  for (const leave of [
    () => page.getByRole('button', { name: 'Dejarla al lado' }).click(),
    () => page.keyboard.press('Escape'),
    () => page.goBack(),
  ]) {
    await key(page).click()
    await expect(whole(page)).toBeVisible()
    await leave()
    await expect(side(page)).toBeVisible()
    await expect(whole(page)).toHaveCount(0)
    await expect(title(page)).toBeFocused()
    expect(page.url()).toBe(url)
  }
  await key(page).click()
  // On a portrait tablet two by two.
  const [combat, conditions, checks] = await Promise.all(
    ['combat', 'conditions', 'checks'].map((leaf) => boxOf(stand(page, leaf))),
  )
  expect(conditions!.y).toBe(combat!.y)
  expect(checks!.x).toBe(combat!.x)
  expect(checks!.y).toBeGreaterThan(combat!.y + 300)
  await close(page).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(side(page)).toHaveCount(0)
  await expect(trigger(page)).toBeFocused()
  await page.reload()
  await expect(page.getByRole('application')).toBeVisible()
  await expect(side(page)).toHaveCount(0)

  // On any other page whole goes back to being over it, and there is no side to leave it at.
  await page.goto(`${base}/party`)
  await trigger(page).click()
  await key(page).click()
  await expect(whole(page)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Dejarla al lado' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(whole(page)).toHaveCount(0)
  await expect(dialog(page).locator('.chs-tab')).toHaveCount(5)
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await expect(trigger(page)).toBeFocused()
})

test('"Lo tuyo" opens over the four leaves and goes away without them', async ({ page }) => {
  const { fight, start } = await world(page, landscape)
  start()
  await page.goto(fight)
  await trigger(page).click()
  await key(page).click()
  const mine = page.getByRole('button', { name: 'Lo tuyo', exact: true })
  const leaf = dialog(page).getByRole('region', { name: 'Lo tuyo' })
  await expect(mine).toHaveAttribute('aria-expanded', 'false')
  for (const leave of [
    () => page.getByRole('button', { name: 'Las cuatro hojas' }).click(),
    () => page.keyboard.press('Escape'),
    () => page.goBack(),
  ]) {
    await mine.click()
    await expect(leaf).toBeVisible()
    await expect(page.getByRole('button', { name: 'Las cuatro hojas' })).toBeFocused()
    await expect(whole(page)).toHaveAttribute('inert', '')
    await leave()
    await expect(leaf).toHaveCount(0)
    await expect(whole(page)).toBeVisible()
    await expect(mine).toBeFocused()
  }
  await mine.click()
  await page.getByRole('button', { name: 'Dejarla al lado' }).click()
  await expect(tab(page, 'Lo tuyo')).toHaveAttribute('aria-selected', 'true')
})

test('a window that loses the room gives it back to the fight, and the sheet with it', async ({
  page,
}) => {
  const { fight, start } = await world(page, portrait)
  start()
  await page.goto(fight)
  await trigger(page).click()
  await tab(page, 'Pruebas').click()
  await nextTurn(page).focus()
  // A smaller tablet turned, or half a window: the fight has it whole, without a word.
  await page.setViewportSize({ width: 744, height: 1100 })
  await expect(side(page)).toHaveCount(0)
  await expect(dialog(page)).toHaveCount(0)
  await expect(nextTurn(page)).toBeFocused()
  await page.setViewportSize({ width: 1100, height: 744 })
  await expect(side(page)).toBeVisible()
  await expect(tab(page, 'Pruebas')).toHaveAttribute('aria-selected', 'true')
  // Whoever is in the sheet goes on in it, over the page.
  await tab(page, 'Camino').click()
  await page.setViewportSize({ width: 744, height: 1100 })
  await expect(dialog(page)).toBeVisible()
  await expect(dialog(page).getByRole('tab', { name: 'Camino' })).toHaveAttribute(
    'aria-selected',
    'true',
  )
  await page.setViewportSize(landscape)
  await expect(side(page)).toBeVisible()
  await expect(dialog(page)).toHaveCount(0)
  await key(page).click()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(whole(page)).toHaveCount(0)
  await expect(dialog(page).locator('.chs-tab')).toHaveCount(5)
  await expect(key(page)).toHaveCount(0)
})

test('whoever writes at the side does not lose it to a keyboard that lowers the window', async ({
  page,
}) => {
  const { map } = await world(page, landscape)
  await openMap(page, map)
  await trigger(page).click()
  await tab(page, 'Lo tuyo').click()
  const paper = side(page).getByRole('textbox')
  await paper.click()
  await page.keyboard.type('El barquero ')
  await page.setViewportSize({ width: 1180, height: 440 })
  await page.keyboard.type('debe tres favores')
  await expect(paper).toBeFocused()
  await expect(paper).toHaveValue('El barquero debe tres favores')
  await expect(dialog(page)).toHaveCount(0)
  // The keyboard goes and the window grows back, a moment later.
  await paper.evaluate((el) => (el as HTMLElement).blur())
  await page.waitForTimeout(300)
  await expect(side(page)).toBeVisible()
  await page.setViewportSize(landscape)
  await page.waitForTimeout(1200)
  await expect(side(page)).toBeVisible()
  // Low for good, and nobody writing: the map has it whole.
  await page.setViewportSize({ width: 1180, height: 440 })
  await expect(side(page)).toHaveCount(0)
  await page.setViewportSize(landscape)
  await expect(side(page)).toBeVisible()
  // Narrower is another window, whoever writes in it.
  await paper.click()
  await page.setViewportSize({ width: 700, height: 820 })
  await expect(side(page)).toHaveCount(0)
})

test('the DM’s own paper does not come back by itself to a screen the table may see', async ({
  page,
}) => {
  const { fight, order, map, start } = await world(page, landscape)
  start()
  await page.goto(fight)
  await trigger(page).click()
  await tab(page, 'Lo tuyo').click()
  // The DM changes the view with it open: it stays as it is.
  await page.locator('.combat-view-switch label', { hasText: 'Orden' }).click()
  await expect(page.locator('.combat-table-now:visible')).toBeVisible()
  await expect(tab(page, 'Lo tuyo')).toHaveAttribute('aria-selected', 'true')
  // At the console and on the map it comes back at the leaf it was left at.
  for (const address of [fight, map]) {
    await page.goto(address)
    await expect(tab(page, 'Lo tuyo')).toHaveAttribute('aria-selected', 'true')
  }
  for (const address of [order, order.replace('?view=table', '')]) {
    await page.goto(address)
    await expect(tab(page, 'Combate')).toHaveAttribute('aria-selected', 'true')
    await expect(side(page).getByRole('textbox')).not.toBeInViewport()
    // Asked for, it opens.
    await tab(page, 'Lo tuyo').click()
    await expect(side(page).getByRole('textbox')).toBeInViewport()
  }
})

test('the room is counted in the reader’s letters', async ({ page }) => {
  const { fight, start } = await world(page, portrait)
  start()
  await page.goto(fight)
  await expect(turnBar(page)).toBeVisible()
  await letters(page, '150%')
  await trigger(page).click()
  await expect(dialog(page)).toBeVisible()
  await expect(key(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await page.setViewportSize(landscape)
  await trigger(page).click()
  await expect(side(page)).toBeVisible()
  await apart(page)
  const cut = () =>
    page
      .locator('.chs-content')
      .evaluate((sheet) =>
        [...sheet.querySelectorAll<HTMLElement>('.chs-tab, .chs-title, .chs-line, .chs-line > *')]
          .filter((el) => !el.closest('[inert]') && el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.textContent),
      )
  expect(await cut()).toEqual([])
  await key(page).click()
  await expect(whole(page)).toBeVisible()
  expect(await cut()).toEqual([])
  // Larger letters with it already at the side: the page notices.
  await page.keyboard.press('Escape')
  await letters(page, '')
  await page.setViewportSize(portrait)
  await expect(side(page)).toBeVisible()
  await nextTurn(page).focus()
  await letters(page, '150%')
  await expect(side(page)).toHaveCount(0)
})

for (const language of ['es', 'en'])
  test(`no word is broken at the side nor whole (${language})`, async ({ page }) => {
    await page.addInitScript((to) => localStorage.setItem('rytta-language', to), language)
    const { fight, start } = await world(page, landscape)
    start()
    await page.goto(fight)
    await trigger(page).click()
    await expect(page.locator('.chs-strip')).toBeVisible()
    /** Words that take two lines, and texts wider than their place. */
    const broken = () =>
      page.locator('.chs-content').evaluate((sheet) => {
        const found: string[] = []
        for (const el of sheet.querySelectorAll(
          '.chs-name, .chs-text, .chs-tab, .chs-pace span, th, td, dt, dd',
        )) {
          const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
          for (let node = texts.nextNode(); node; node = texts.nextNode()) {
            // One that says where it may be divided.
            if (node.textContent!.includes('\u00ad')) continue
            for (const { index, 0: word } of node.textContent!.matchAll(/[\p{L}\d]+/gu)) {
              const range = document.createRange()
              range.setStart(node, index)
              range.setEnd(node, index + word.length)
              const lines = new Set([...range.getClientRects()].map(({ top }) => Math.round(top)))
              if (lines.size > 1) found.push(word)
            }
          }
          if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 1) found.push(el.textContent!)
        }
        for (const table of sheet.querySelectorAll<HTMLElement>('table'))
          if (table.offsetWidth > table.closest('.chs-scroll')!.clientWidth) found.push('table')
        return found
      })
    expect(await broken()).toEqual([])
    await page.locator('.chs-whole-key').click()
    for (const size of [
      landscape,
      portrait,
      laptop,
      { width: 1040, height: 780 },
      { width: 1136, height: 744 },
    ]) {
      await page.setViewportSize(size)
      await expect(whole(page)).toBeVisible()
      expect(await broken(), String(size.width)).toEqual([])
    }
  })

for (const language of ['es', 'en'])
  test(`on a tablet that stands on the table nothing has to be scrolled (${language})`, async ({
    page,
  }) => {
    await page.addInitScript((to) => localStorage.setItem('rytta-language', to), language)
    // From the map: nobody has a turn, so nothing stands over the actions.
    const { map } = await world(page, landscape)
    await openMap(page, map)
    await trigger(page).click()
    await page.locator('.chs-whole-key').click()
    await expect(whole(page)).toBeVisible()
    const below = () =>
      whole(page)
        .locator('.chs-stand')
        .evaluateAll((leaves) =>
          Object.fromEntries(
            leaves.map((leaf) => {
              const { scrollHeight, clientHeight } = leaf.querySelector('.chs-scroll')!
              return [leaf.getAttribute('data-leaf'), scrollHeight - clientHeight]
            }),
          ),
        )
    // An iPad with Rytta installed, and a laptop. The checks hold the party, as many as they are.
    await page.setViewportSize({ width: 1180, height: 796 })
    await expect.poll(below).toMatchObject({ combat: 0, conditions: 0, road: 0 })
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect.poll(below).toEqual({ combat: 0, conditions: 0, checks: 0, road: 0 })
    // The letters did not get smaller for it, and each line is still what is touched.
    await expect(whole(page).locator('.chs-text').first()).toHaveCSS('font-size', '14px')
    await expectTouchTargets(whole(page), '[data-line]', { height: 24 })
  })

for (const language of ['es', 'en'])
  test(`with two people in "Ahora", what a fight asks for is still in sight (${language})`, async ({
    page,
  }) => {
    await page.addInitScript((to) => localStorage.setItem('rytta-language', to), language)
    const { fight, start, combatants } = await world(page, landscape)
    start()
    const [first, second] = combatants()
    first!.conditions = ['prone']
    second!.conditions = ['poisoned']
    await page.goto(fight)
    await trigger(page).click()
    await page.locator('.chs-whole-key').click()
    const combat = stand(page, 'combat')
    await expect(combat.locator('.chs-one')).toHaveCount(2)
    const edge = await combat
      .locator('.chs-scroll')
      .evaluate((el) => el.getBoundingClientRect().bottom)
    for (const id of ['cover.half', 'cover.total', 'rule.concentration', 'rule.death-saving-throw'])
      expect(
        await line(combat, id).evaluate((el) => el.getBoundingClientRect().bottom),
        id,
      ).toBeLessThanOrEqual(edge)
  })
