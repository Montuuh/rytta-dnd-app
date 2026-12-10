import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { andyId, celiaId, chronicleServer, elenorId, gobtaId } from './fixtures/chronicles.ts'
import { kindIds, mapServer, threadIds } from './fixtures/chronicles-map.ts'

// RYT-214 / RYT-215: Hilos, the map of threads. The map fills the page with a floating toolbar,
// a shared episode stepper, quiet lines that take colour and words when a person is touched,
// unsure threads marked "?", a legend that filters kinds, the open plots as a list, zones as
// cards from far away, a row of people off the map, Rearrange with Undo, a list view by zone for
// keyboards, and on the phone a map that opens on one person with long press and a peek sheet.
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

// `faded` leaves out the people the map dims on purpose while something else is open.
async function audit(page: Page, scope = '#main-content', faded = false) {
  await settle(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(
    page.locator(scope).first(),
    // Map marks are drawn at the map's zoom; their actions also live in the panel and the list.
    // A tag's × reaches 44px through its ::after (threads.css).
    'button:visible:not(.thr-label):not(.mantine-Pill-remove), a:visible',
  )
  const builder = new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include(scope)
  if (faded) builder.exclude('.thr-person[data-dimmed]')
  const axe = await builder.analyze()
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

// H1 D: a phone that fits the whole map sees its zones as cards; a tap goes into one.
async function closeIn(page: Page, zone = 'Eryndor') {
  // By the name it shows: a ring card also names the zones it shares threads with, for readers.
  const card = page
    .locator('.thr-zone-card, .thr-ring-card')
    .filter({ has: page.locator('.thr-zone-card-name', { hasText: zone }) })
  await expect(node(page, 'Celia').or(card)).toBeVisible()
  if (await card.isVisible()) {
    await card.click()
    await expect(page.locator('.thr-frame')).not.toHaveAttribute('data-far')
  }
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
    const wide = !phone(info.project.name)
    await open(page, { query: '?focus=all' })
    await closeIn(page)
    await expect(
      page
        .getByRole('navigation', { name: es ? 'Sitios de Crónicas' : 'Places in Chronicles' })
        .getByRole('link', { name: es ? 'Hilos' : 'Threads' }),
    ).toHaveAttribute('aria-current', 'page')
    await expect(node(page, 'Celia')).toBeVisible()
    // H1 D: at rest the lines carry no words.
    await expect(page.locator('.thr-label')).toHaveCount(0)
    // Players never see what names a DM-only person.
    await expect(node(page, 'Gobta')).toHaveCount(0)
    // H4 B: people with no spot wait at the foot of the map; on the phone behind one button.
    const place = page.getByRole('button', {
      name: es ? 'Poner a Vera Sinhierro en el mapa' : 'Place Vera Sinhierro on the map',
    })
    if (!wide)
      await page.getByRole('button', { name: es ? /fuera del mapa/ : /off the map/ }).click()
    await expect(place).toBeVisible()
    if (!wide) {
      await page.keyboard.press('Escape')
      await expect(place).toBeHidden()
    }
    await audit(page)
    await capture(page, info.outputPath(`chronicles-map-${language}-${theme}.png`))

    // H5: touching someone gives their threads words: a suspected one reads as a question, a
    // rumour as hearsay, both marked "?".
    await page.goto(`${threads}?focus=all&open=person%3A${celiaId}`)
    await expect(label(page, es ? '¿Built him?' : 'Built him?')).toBeVisible()
    await page.goto(`${threads}?focus=all&open=person%3A${andyId}`)
    await expect(label(page, es ? 'dicen que Treaty' : 'they say Treaty')).toBeVisible()
    await expect(label(page, 'Orvannis').locator('.thr-doubt')).toBeVisible()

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
  const map = await open(page, { query: `?focus=all&open=person%3A${celiaId}` })
  await label(page, 'Wants her crown').click()
  // m5: the thread is named in its own direction.
  const panel = page.getByRole('article', { name: 'Celia → Enmity → Elenor' })
  await expect(panel).toBeVisible()
  // The panel takes the focus.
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
})

test('RYT-214 a person connects to another from the panel', async ({ page }) => {
  const map = await open(page, { query: '?focus=all' })
  await page.goto(`${threads}?focus=all&open=person%3A${andyId}`)
  const panel = page.getByRole('article', { name: 'Andy' })
  await expect(panel).toBeVisible()
  // R4 A: a row reads in its thread's direction, from, motive, to.
  await expect(panel.getByRole('button', { name: /^Andy Goes after her Celia/ })).toBeVisible()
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

const writes = (map: Awaited<ReturnType<typeof open>>, method: string) =>
  map.calls.filter((c) => c.method === method)

// The red notices a refused or failed write shows.
const failure = (page: Page) =>
  page.getByText(/Alguien lo cambió|No se ha podido|No se pudo guardar|Revisa los valores/)

async function rearrange(page: Page, info: { project: { name: string } }) {
  if (phone(info.project.name)) {
    // R5 A: the phone keeps Rearrange in More tools, as one row.
    await page.getByRole('button', { name: 'Más herramientas' }).click()
    await page
      .getByRole('dialog', { name: 'Más herramientas' })
      .getByRole('button', { name: 'Reordenar', exact: true })
      .click()
  } else {
    // O3 A: no menu, one action.
    await page.getByRole('button', { name: 'Reordenar', exact: true }).click()
    await expect(page.getByRole('menuitem')).toHaveCount(0)
  }
}
const spots = (map: Awaited<ReturnType<typeof open>>) =>
  Object.fromEntries(map.data.positions.map((p) => [p.person_id, [p.x, p.y]]))

test('RYT-214 Rearrange is one button, one arrangement; Undo and Redo go by its id', async ({
  page,
}, info) => {
  // O4 B: a Player can rearrange too.
  const map = await open(page, { query: '?focus=all' })
  const start = spots(map)
  await rearrange(page, info)
  await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(1)
  expect(writes(map, 'move_chronicle_people')).toHaveLength(0)
  const sent = writes(map, 'arrange_chronicle_map')[0]!.body.payload as {
    people: { person_id: string }[]
    zones: { carry: string }[]
  }
  expect(sent.people.length).toBeGreaterThan(0)
  expect(sent.zones.every((z) => z.carry === 'scale')).toBe(true)
  await expect(page.getByText('Todos quedan colocados alrededor del grupo.')).toBeVisible()
  const arranged = spots(map)
  expect(arranged).not.toEqual(start)
  // Undo from the notice puts everyone back, with no error.
  await page.getByRole('button', { name: 'Deshacer', exact: true }).click()
  await expect.poll(() => writes(map, 'undo_chronicle_arrangement').length).toBe(1)
  const undone = writes(map, 'undo_chronicle_arrangement')[0]!.body
  expect(undone.target_arrangement).toEqual(expect.any(String))
  await expect.poll(() => spots(map)).toEqual(start)
  await expect(failure(page)).toHaveCount(0)
  // Redo reverts the revert, by the id the undo answered with.
  // The one node in the tab order holds the keyboard; on the phone, far away, a zone's card.
  await page
    .locator(
      phone(info.project.name)
        ? '.thr-ring-card'
        : '.react-flow__node[tabindex="0"]:not(.thr-zone-node)',
    )
    .first()
    .focus()
  await page.keyboard.press('Control+Shift+Z')
  await expect.poll(() => writes(map, 'undo_chronicle_arrangement').length).toBe(2)
  expect(writes(map, 'undo_chronicle_arrangement')[1]!.body.target_arrangement).not.toEqual(
    undone.target_arrangement,
  )
  await expect.poll(() => spots(map)).toEqual(arranged)
  await expect(failure(page)).toHaveCount(0)
})

test('RYT-214 Rearranging a map that is already in order moves nothing and offers no Undo', async ({
  page,
}, info) => {
  const map = await open(page, { query: '?focus=all' })
  await rearrange(page, info)
  await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(1)
  const done = spots(map)
  // Close the first notice, then ask again.
  await page.getByRole('button', { name: 'Cerrar' }).first().click()
  await expect(page.getByText('Todos quedan colocados alrededor del grupo.')).toBeHidden()
  await rearrange(page, info)
  await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(2)
  await expect(page.getByText('Todos quedan colocados alrededor del grupo.')).toBeHidden()
  await expect(failure(page)).toHaveCount(0)
  expect(spots(map)).toEqual(done)
  expect(writes(map, 'undo_chronicle_arrangement')).toHaveLength(0)
})

// UI review round thirteen, B1: on a phone the view never rests where names are too small to
// read: either far enough for the zone cards or close enough for the people.
test('RYT-215 a phone after Rearrange or Fit shows zone cards or legible names', async ({
  page,
}, info) => {
  test.skip(!phone(info.project.name), 'The phone framing.')
  await open(page)
  const readable = async () => {
    await expect
      .poll(async () => {
        const far = await page.locator('.thr-frame').getAttribute('data-far')
        const zoom = await page
          .locator('.react-flow__viewport')
          .evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a)
        return far !== null || zoom >= 0.45
      })
      .toBe(true)
  }
  await rearrange(page, info)
  await page.keyboard.press('Escape')
  await readable()
  await page.getByRole('button', { name: 'Encuadrar el mapa' }).click()
  await readable()
})

test('RYT-215 a phone fits the map as a ring of zone cards, and a card opens its zone', async ({
  page,
}, info) => {
  test.skip(!phone(info.project.name), 'The ring of zones is the phone’s far view.')
  const map = await open(page)
  // Four more places around Eryndor, so the ring has a side to each.
  const [first] = map.data.zones
  map.data.zones.push(
    ...(
      [
        ['Norte', -60, -700],
        ['Sur', -60, 500],
        ['Oeste', -900, -90],
        ['Este', 800, -90],
      ] as const
    ).map(([name, x, y], i) => ({
      ...first,
      id: `78000000-0000-4000-8000-00000000010${i}`,
      name,
      x,
      y,
    })),
  )
  await page.reload()
  await expect(page.locator('.thr-board')).toBeVisible()
  await rearrange(page, info)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Encuadrar el mapa' }).click()
  const ring = page.getByRole('list', { name: 'Zonas del mapa' })
  await expect(ring).toBeVisible()
  const cards = ring.getByRole('button')
  await expect(cards).toHaveCount(5)
  await settle(page)
  // Every card in the map's frame, none over another.
  const frame = (await page.locator('.thr-frame').boundingBox())!
  const boxes = await Promise.all(
    (await cards.all()).map(async (card) => (await card.boundingBox())!),
  )
  expect(boxes.length).toBeGreaterThan(1)
  for (const [i, a] of boxes.entries()) {
    expect(a.x).toBeGreaterThanOrEqual(frame.x)
    expect(a.x + a.width).toBeLessThanOrEqual(frame.x + frame.width + 0.5)
    expect(a.y).toBeGreaterThanOrEqual(frame.y)
    expect(a.y + a.height).toBeLessThanOrEqual(frame.y + frame.height + 0.5)
    expect(a.height).toBeGreaterThanOrEqual(44)
    for (const b of boxes.slice(i + 1))
      expect(
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height,
      ).toBe(false)
  }
  // The map beneath is out of reach while the ring stands for it.
  await expect(page.locator('.react-flow__node[tabindex="0"]')).toHaveCount(0)
  await cards.last().click()
  await expect(ring).toBeHidden()
  await expect(page.locator('.thr-frame')).not.toHaveAttribute('data-far', /.*/)
})

test('RYT-214 after Rearrange every zone card shows its people', async ({ page }, info) => {
  test.skip(
    phone(info.project.name),
    'The far view is checked on the tablet; the phone has no zoom out.',
  )
  const map = await open(page, { query: '?focus=all' })
  await page.getByRole('button', { name: 'Reordenar' }).click()
  await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(1)
  const frame = page.locator('.thr-frame')
  await expect(async () => {
    await page.getByRole('button', { name: 'Alejar' }).click()
    await settle(page)
    expect(await frame.getAttribute('data-far')).not.toBeNull()
  }).toPass()
  const cards = page.locator('.thr-zone-card')
  await expect(cards.first()).toBeVisible()
  for (const text of await page.locator('.thr-zone-card-counts').allTextContents())
    expect(text).not.toMatch(/^0 /)
})

test('RYT-214 dragging a zone carries its people and notes, with one Undo', async ({
  page,
}, info) => {
  test.skip(
    phone(info.project.name),
    'The drag is checked on the tablet; the phone opens on cards.',
  )
  const map = await open(page, { query: '?focus=all' })
  await expect(node(page, 'Celia')).toBeVisible()
  // The fit at opening glides for a moment; hold the zone only once the view stands still.
  const label = page.locator('.thr-zone-label', { hasText: 'Eryndor' })
  let last = ''
  await expect
    .poll(async () => {
      const now = JSON.stringify(await label.boundingBox())
      const still = now === last
      last = now
      return still
    })
    .toBe(true)
  const before = (await node(page, 'Celia').boundingBox())!
  const handle = (await label.boundingBox())!
  const x = handle.x + handle.width / 2
  const y = handle.y + handle.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 60, y + 40, { steps: 6 })
  // Live: Celia moves while the zone is held.
  await expect
    .poll(async () => (await node(page, 'Celia').boundingBox())!.x - before.x)
    .toBeGreaterThan(30)
  await page.mouse.move(x + 120, y + 80, { steps: 6 })
  await page.mouse.up()
  await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(1)
  const payload = writes(map, 'arrange_chronicle_map')[0]!.body.payload as Record<
    string,
    { carry?: string }[] | undefined
  >
  expect(payload.zones).toEqual([expect.objectContaining({ carry: 'shift' })])
  expect(payload.people ?? []).toHaveLength(0)
  expect(writes(map, 'move_chronicle_people')).toHaveLength(0)
  const after = (await node(page, 'Celia').boundingBox())!
  expect(after.x - before.x).toBeGreaterThan(60)
  await node(page, 'Celia').focus()
  await page.keyboard.press('Control+z')
  await expect.poll(() => writes(map, 'undo_chronicle_arrangement').length).toBe(1)
})

test('RYT-214 the map writes nothing when a Player opens it', async ({ page }) => {
  const map = await open(page, { empty: true, query: '?focus=all' })
  await closeIn(page)
  await expect(node(page, 'Celia')).toBeVisible()
  await page.waitForTimeout(800)
  const reads = ['get_chronicle_map', 'list_chronicle_history']
  expect(map.calls.filter((c) => !reads.includes(c.method))).toEqual([])
})

test('RYT-214 a tap places someone from the row; the DM saves the first spots once', async ({
  page,
}) => {
  const map = await open(page, { dm: true, empty: true, query: '?focus=all' })
  // H3: with nobody placed, the DM's first read saves the spots of people with threads, once, as
  // a plain move: no arrangement is recorded for it.
  await expect.poll(() => writes(map, 'move_chronicle_people').length).toBe(1)
  await closeIn(page)
  await expect(node(page, 'Celia')).toBeVisible()
  if (phone(test.info().project.name))
    await page.getByRole('button', { name: /fuera del mapa/ }).click()
  await page.getByRole('button', { name: 'Poner a Vera Sinhierro en el mapa' }).click()
  await expect.poll(() => writes(map, 'move_chronicle_people').length).toBe(2)
  await expect(node(page, 'Vera Sinhierro')).toBeVisible()
  expect(writes(map, 'arrange_chronicle_map')).toHaveLength(0)
})

test('RYT-214 the legend filters and edits a kind; the DM sees DM-only people', async ({
  page,
}, info) => {
  // The map draws only what is in view: the phone opens on Gobta.
  const wide = !phone(info.project.name)
  const map = await open(page, {
    dm: true,
    query: `${wide ? '?focus=all' : `?focus=${gobtaId}`}&open=person%3A${gobtaId}`,
  })
  await expect(node(page, 'Gobta')).toBeVisible()
  await expect(label(page, 'Owes her a life')).toBeVisible()
  if (!wide) {
    // The phone's sheet sits over the legend; it closes first.
    await page.keyboard.press('Escape')
    await expect(page.locator('.thr-sheet')).toBeHidden()
  }
  if (!(await page.locator('.thr-legend-list').isVisible()))
    await page.getByRole('button', { name: 'Tipos de hilo' }).click()
  // H3 A: a tap hides a kind and greys its row; another brings it back.
  const pact = page.getByRole('button', { name: /^Pact or debt/ })
  await expect(pact).toHaveAttribute('aria-pressed', 'true')
  if (wide) {
    await pact.click()
    await expect(pact).toHaveAttribute('aria-pressed', 'false')
    await expect(label(page, 'Owes her a life')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Tipos de hilo (1 oculto)' })).toBeVisible()
    await pact.click()
    await expect(label(page, 'Owes her a life')).toBeVisible()
  }
  await page.getByRole('button', { name: 'Más sobre Enmity' }).click()
  await page.getByRole('menuitem', { name: 'Editar' }).click()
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
  if (phone(test.info().project.name)) {
    await page.getByRole('button', { name: 'Más herramientas' }).click()
    await page.getByRole('dialog', { name: 'Más herramientas' }).getByText('Lista').click()
    await page.keyboard.press('Escape')
  } else await page.getByText('Lista', { exact: true }).click()
  const list = page.getByRole('region', { name: 'Hilos por persona' })
  // H5 A: grouped by zone; each person folded to their number of threads.
  await expect(list.getByRole('heading', { name: 'Eryndor' })).toBeVisible()
  await expect(list.getByRole('heading', { name: 'Celia' })).toBeVisible()
  const celia = list
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: 'Celia' }) })
  const fold = celia.getByRole('button', { name: /hilos?$/ })
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  await fold.click()
  const row = celia.getByRole('button', { name: /^Celia Wants her crown Elenor/ })
  await expect(row).toBeVisible()
  // The open plots follow the people.
  await expect(list.getByRole('heading', { name: 'Tramas abiertas' })).toBeVisible()
  await expect(list.getByRole('button', { name: /Who sank the Gull\?/ })).toBeVisible()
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
  await open(page, { stale: true, query: `?focus=all&open=person%3A${celiaId}` })
  const reads = page.waitForRequest(/get_chronicle_map/)
  await label(page, 'Wants her crown').click()
  await settle(page)
  await page.getByText('Rumor', { exact: true }).click()
  await reads
  await expect(page.getByRole('alert').or(page.getByRole('status')).first()).toBeVisible()
})

test('RYT-215 the phone shows one person when asked and a long press offers the actions', async ({
  page,
}, info) => {
  test.skip(!phone(info.project.name), 'Phone layout')
  await open(page, { query: `?focus=${celiaId}` })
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
  await expect(page).not.toHaveURL(/focus=/)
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
  const map = await open(page, { query: `?focus=${celiaId}` })
  await longPress(page, 'Celia')
  const item = (await page.getByRole('menuitem', { name: 'Hilo', exact: true }).boundingBox())!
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
  const map = await open(page, { query: `?focus=${celiaId}` })
  const { mark, at, touch } = await longPress(page, 'Celia')
  await mark.dispatchEvent('pointerup', { ...touch, ...at })
  await page.getByRole('menuitem', { name: 'Hilo', exact: true }).click()
  // The pick replaces the focus notice, and its search lists everyone.
  await expect(page.getByText('Solo Celia y sus hilos')).toBeHidden()
  await page.getByRole('combobox', { name: 'Buscar persona' }).click()
  await page.getByRole('option', { name: 'Vera Sinhierro' }).click()
  await expect
    .poll(() => map.calls.find((c) => c.method === 'save_chronicle_thread')?.body)
    .toMatchObject({ payload: { from_person: celiaId } })
  // The new thread is open: the rest of the map is faded on purpose (H1 D).
  await audit(page, '#main-content', true)
})

test('Hilos round ten: zones read as cards far away; the plots list rings who is in a plot', async ({
  page,
}, info) => {
  await open(page, { query: '?focus=all' })
  const wide = !phone(info.project.name)
  if (!wide) {
    // R5 A: stepper, search, More tools and Add in one row.
    const bar = (await page.getByRole('toolbar', { name: 'Herramientas del mapa' }).boundingBox())!
    expect(bar.height).toBeLessThan(64)
    await page.getByRole('button', { name: 'Más herramientas' }).click()
    const more = page.getByRole('dialog', { name: 'Más herramientas' })
    await expect(more.getByRole('checkbox', { name: 'Notas' })).toBeChecked()
    await audit(page, '.thr-more')
    // Each layer is a whole 44px row.
    const row = (await more.locator('.mantine-Checkbox-body').first().boundingBox())!
    expect(row.height).toBeGreaterThanOrEqual(44)
    await page.keyboard.press('Escape')
    await expect(more).toBeHidden()
    // At 150% text the tools wrap instead of leaving the screen.
    await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const add = (await page.getByRole('button', { name: 'Añadir' }).boundingBox())!
    expect(add.x + add.width).toBeLessThanOrEqual(390)
    await page.evaluate(() => (document.documentElement.style.fontSize = ''))
  } else {
    // H1 D: far away each zone is a card with what it holds; a tap goes back into it.
    const frame = page.locator('.thr-frame')
    const out = page.getByRole('button', { name: 'Alejar' })
    await expect(async () => {
      await out.click()
      await settle(page)
      expect(await frame.getAttribute('data-far')).not.toBeNull()
    }).toPass()
    const card = page.locator('.thr-zone-card', { hasText: 'Eryndor' })
    await expect(card).toBeVisible()
    await expect(card).toContainText('personas')
    await expect(node(page, 'Celia')).toBeHidden()
    await capture(page, info.outputPath('chronicles-map-far.png'))
    await card.click()
    await expect(frame).not.toHaveAttribute('data-far')
    await expect(node(page, 'Celia')).toBeVisible()
  }
  // H2 A: plots live in a list; picking one draws it and rings its people.
  await expect(page.locator('.thr-plot-node')).toHaveCount(0)
  await page.getByRole('button', { name: 'Tramas abiertas (1)' }).click()
  await page.getByRole('button', { name: /Who sank the Gull\?/ }).click()
  await expect(page).toHaveURL(/open=plot/)
  await expect(page.locator('.thr-plot-node', { hasText: 'Who sank the Gull?' })).toBeVisible()
  await expect(node(page, 'Andy').locator('.thr-person')).toHaveAttribute('data-ringed', 'true')
  await audit(page)
})
