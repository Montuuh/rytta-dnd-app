import { test, expect, type Locator, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { capture, expectNamesHoldText, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { andyId, celiaId, chronicleServer, elenorId, gobtaId } from './fixtures/chronicles.ts'
import { kindIds, mapServer, ownerStory, threadIds } from './fixtures/chronicles-map.ts'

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

// What the dock holds: the zoom buttons and the kinds. Its box also spans an empty corner.
const dockControls = '.thr-zoom, .thr-dock-stack > *'

// R24-N5: however narrow the notice, Undo shows its whole label inside it.
const undoWhole = (page: Page) =>
  page.evaluate(() => {
    const lines = [...document.querySelectorAll('.chr-notice')]
    return (
      lines.length > 0 &&
      lines.every((line) => {
        const edge = line.getBoundingClientRect().right + 1
        return [...line.querySelectorAll<HTMLElement>('button, .mantine-Button-label')].every(
          (part) =>
            part.getBoundingClientRect().right <= edge && part.scrollWidth <= part.clientWidth + 1,
        )
      })
    )
  })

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
  options: {
    dm?: boolean
    empty?: boolean
    stale?: boolean
    query?: string
    spread?: number
    grid?: boolean
    /** The owner's story (fixtures/chronicles-map.ts `ownerStory`). */
    story?: boolean
    /** The campaign's name in the header, which sets the map's height on a tablet. */
    campaign?: string
    /** How many of the story's people wait off the map (the last ones placed). */
    offMap?: number
  } = {},
) {
  await identityFixture(page, {
    ...(options.dm ? dm : player),
    ...(options.campaign ? { campaignName: options.campaign } : {}),
  })
  await chronicleServer({ dm: options.dm, album: true }).install(page)
  const map = mapServer(options)
  // A larger story: the same map with its people and zones spread `spread` times further apart.
  const spread = options.spread
  if (spread) {
    for (const at of map.data.positions as unknown as Record<string, number>[])
      Object.assign(at, { x: at.x! * spread, y: at.y! * spread })
    for (const zone of map.data.zones as Record<string, number>[])
      Object.assign(zone, {
        x: zone.x! * spread,
        y: zone.y! * spread,
        width: zone.width! * spread,
        height: zone.height! * spread,
      })
  }
  // A story as the owner's: six zones in two rows of three, the people spread over them.
  if (options.grid) {
    const names = [
      'Eryndor',
      'Orvannis',
      'El grupo',
      'La Mano Hundida y el puerto',
      'El mar',
      'Misterios',
    ]
    const first = map.data.zones[0]!
    map.data.zones = names.map((name, i) => ({
      ...first,
      id: `78000000-0000-4000-8000-00000000000${i + 1}`,
      name,
      x: (i % 3) * 880,
      y: Math.floor(i / 3) * 720,
      width: 760,
      height: 600,
    }))
    ;(map.data.positions as unknown as Record<string, number>[]).forEach((at, i) =>
      Object.assign(at, { x: (i % 3) * 880 + 60, y: Math.floor(i / 3) * 720 + 80 }),
    )
  }
  if (options.story) {
    const story = ownerStory(map.data.kinds.map((kind) => kind.id))
    const { zones, positions, threads: lines, plots } = story
    Object.assign(map.data, { zones, positions, threads: lines, plots, stickies: [] })
    await page.route(/\/rest\/v1\/rpc\/get_chronicles$/, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ dm: true, revision: 1, episodes: [], people: story.people }),
      }),
    )
  }
  // People with threads are placed by the DM's first read: these have none.
  if (options.offMap) {
    const off = new Set(map.data.positions.slice(-options.offMap).map((at) => at.person_id))
    map.data.positions = map.data.positions.filter((at) => !off.has(at.person_id))
    map.data.threads = map.data.threads.filter(
      (line) => !off.has(line.from_person) && !off.has(line.to_person),
    )
    map.data.plots = map.data.plots.map((plot) => ({
      ...plot,
      people: (plot.people as string[]).filter((id) => !off.has(id)),
    }))
  }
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
  // The thread is open: the people outside it are faded on purpose (H1 D). Whether one of them
  // is in sight beside the phone's sheet depends on the face's width (CI's DejaVu).
  await audit(page, '#main-content', true)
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

// Whether the keyboard is somewhere on the map's board, not dropped on the page's body.
const keyboardOnBoard = (page: Page) =>
  page.evaluate(() => !!document.activeElement?.closest('.thr-board'))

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

// Four more places around Eryndor, so the ring has a side to each, and one only the DM knows.
function moreZones(map: Awaited<ReturnType<typeof open>>) {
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
    // A place only the DM knows: the ring shows it to the DM alone.
    {
      ...first,
      id: '78000000-0000-4000-8000-000000000109',
      name: 'Cripta',
      x: 900,
      y: 600,
      dm_only: true,
    },
  )
}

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
  await expect(page.getByText('Mapa reordenado.')).toBeVisible()
  const arranged = spots(map)
  expect(arranged).not.toEqual(start)
  // Undo from the notice, by the keyboard, puts everyone back, with no error: once it is seen,
  // its buttons take the keyboard (R34-N1).
  await expect(page.getByRole('button', { name: 'Deshacer', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Deshacer', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => writes(map, 'undo_chronicle_arrangement').length).toBe(1)
  const undone = writes(map, 'undo_chronicle_arrangement')[0]!.body
  expect(undone.target_arrangement).toEqual(expect.any(String))
  await expect.poll(() => spots(map)).toEqual(start)
  await expect(failure(page)).toHaveCount(0)
  // The notice goes, the keyboard stays on the map's board.
  await expect.poll(() => keyboardOnBoard(page)).toBe(true)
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
  await expect.poll(() => keyboardOnBoard(page)).toBe(true)
  if (phone(info.project.name)) {
    // n1: in More tools, what Undo did is said under its buttons, not in a notice over them;
    // the notice Redo left is put away as it opens.
    const redone = page.locator('.mantine-Notifications-root').getByText('Rehecho: Reordenar')
    await expect(redone).toBeVisible()
    await page.getByRole('button', { name: 'Más herramientas' }).click()
    // Well before it would close by itself.
    await expect(redone).toHaveCount(0, { timeout: 1000 })
    const more = page.getByRole('dialog', { name: 'Más herramientas' })
    await more.getByRole('button', { name: /^Deshacer/ }).click()
    await expect(more.getByRole('status')).toHaveText('Deshecho: Reordenar')
    await expect(
      page.locator('.mantine-Notifications-root').getByText('Deshecho: Reordenar'),
    ).toHaveCount(0)
    await expect.poll(() => spots(map)).toEqual(start)
    // Closed and opened again, it no longer says an old step.
    await page.keyboard.press('Escape')
    await expect(more).toBeHidden()
    await page.getByRole('button', { name: 'Más herramientas' }).click()
    await expect(more.getByRole('status')).toHaveText('')
  }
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
  await expect(page.getByText('Mapa reordenado.')).toBeHidden()
  await rearrange(page, info)
  await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(2)
  await expect(page.getByText('Mapa reordenado.')).toBeHidden()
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

for (const [name, options] of [
  ['a Player', {}],
  ['the DM', { dm: true }],
  ['one person', { dm: true, query: `?focus=${andyId}` }],
  ['the owner’s story', { dm: true, story: true }],
  ['a story with people off the map', { dm: true, story: true, offMap: 3 }],
] as const)
  test(`RYT-272 the map opens with nobody under its keys: ${name}`, async ({ page }, info) => {
    test.skip(info.project.name.endsWith('desktop'), 'Under 62em the keys are only their icons.')
    await open(page, options)
    const dock = page.locator('.thr-legend-dock')
    // The words stay in the name; the key shows its icon and its count.
    await expect(dock.getByRole('button', { name: 'Tipos de hilo' })).toBeVisible()
    await expect(dock.getByRole('button', { name: /^Tramas abiertas/ })).toHaveText(/\d$/)
    for (const key of await dock.getByRole('button').all()) {
      const box = (await key.boundingBox())!
      expect(box.width).toBeGreaterThanOrEqual(44)
      expect(box.width).toBeLessThan(80)
      expect(box.height).toBeGreaterThanOrEqual(44)
    }
    // A tablet shows a large story as the cards of its zones.
    const shown = '.thr-person-mark, .thr-person-labels, .thr-zone-card'
    await expect(page.locator(shown).first()).toBeAttached()
    await expect
      .poll(() =>
        page.evaluate(
          ([tools, shown]) => {
            const boxes = [...document.querySelectorAll(tools!)].map((x) =>
              x.getBoundingClientRect(),
            )
            return [...document.querySelectorAll(shown!)]
              .filter((part) => {
                const a = part.getBoundingClientRect()
                return boxes.some(
                  (b) =>
                    a.width > 0 &&
                    b.width > 0 &&
                    a.left < b.right &&
                    b.left < a.right &&
                    a.top < b.bottom &&
                    b.top < a.bottom,
                )
              })
              .map((part) => part.textContent)
          },
          [dockControls, shown],
        ),
      )
      .toEqual([])
  })

for (const dm of [false, true])
  test(`RYT-215 a phone fits the map as a ring of zone cards, and a card opens its zone (${dm ? 'DM' : 'Player'})`, async ({
    page,
  }, info) => {
    test.skip(!phone(info.project.name), 'The ring of zones is the phone’s far view.')
    const map = await open(page, { dm })
    moreZones(map)
    await page.reload()
    await expect(page.locator('.thr-board')).toBeVisible()
    await rearrange(page, info)
    // The ring is checked alone; how it stands with a notice is checked elsewhere.
    await page
      .locator('.mantine-Notifications-root')
      .getByRole('button', { name: 'Cerrar' })
      .click()
    await page.getByRole('button', { name: 'Encuadrar el mapa' }).click()
    const ring = page.getByRole('list', { name: 'Zonas del mapa' })
    await expect(ring).toBeVisible()
    const cards = ring.getByRole('button')
    await expect(cards).toHaveCount(dm ? 6 : 5)
    await expect(ring.locator('.thr-zone-card-name', { hasText: 'Cripta' })).toHaveCount(dm ? 1 : 0)
    await settle(page)
    // Every card in the map's frame, none over another. With a wider face (Linux's DejaVu) the
    // controls take more of the frame and the ring scrolls above them, as it does with larger
    // text: then the cards stand in its scrolling room, and the party's is in sight.
    const frame = (await page.locator('.thr-frame').boundingBox())!
    const scrolls = (await page.locator('.thr-ring').getAttribute('data-scrolls')) !== null
    const view = scrolls ? (await page.locator('.thr-ring').boundingBox())! : frame
    if (scrolls) {
      const party = (await ring.locator('.thr-ring-card[data-party]').boundingBox())!
      expect(party.y).toBeGreaterThanOrEqual(view.y)
      expect(party.y + party.height).toBeLessThanOrEqual(view.y + view.height + 0.5)
    }
    const boxes = await Promise.all(
      (await cards.all()).map(async (card) => (await card.boundingBox())!),
    )
    expect(boxes.length).toBeGreaterThan(1)
    const room = scrolls
      ? await page.locator('.thr-ring').evaluate((el) => el.scrollHeight)
      : frame.height
    const top = scrolls
      ? view.y - (await page.locator('.thr-ring').evaluate((el) => el.scrollTop))
      : frame.y
    for (const [i, a] of boxes.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(frame.x)
      expect(a.x + a.width).toBeLessThanOrEqual(frame.x + frame.width + 0.5)
      expect(a.y).toBeGreaterThanOrEqual(top)
      expect(a.y + a.height).toBeLessThanOrEqual(top + room + 0.5)
      expect(a.height).toBeGreaterThanOrEqual(44)
      for (const b of boxes.slice(i + 1))
        expect(
          a.x < b.x + b.width &&
            b.x < a.x + a.width &&
            a.y < b.y + b.height &&
            b.y < a.y + a.height,
        ).toBe(false)
    }
    // The map beneath is out of reach while the ring stands for it.
    await expect(page.locator('.react-flow__node[tabindex="0"]')).toHaveCount(0)
    // At 150% text the ring scrolls above the map's controls: no card can rest under them.
    await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
    await expect(page.locator('.thr-ring')).toHaveAttribute('data-scrolls', 'true')
    await expect
      .poll(async () => {
        const ring = (await page.locator('.thr-ring').boundingBox())!
        const dock = (await page.locator('.thr-legend-dock').boundingBox())!
        return ring.y + ring.height <= dock.y + 1
      })
      .toBe(true)
    // Ctrl and the wheel over the scrolling ring zoom the map beneath (a little: the ring stays).
    const scale = () =>
      page
        .locator('.react-flow__viewport')
        .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)
    const before = await scale()
    await cards.first().hover()
    await page.keyboard.down('Control')
    await page.mouse.wheel(0, -10)
    await page.keyboard.up('Control')
    await expect.poll(scale).toBeGreaterThan(before)
    await expect(ring).toBeVisible()
    await page.evaluate(() => (document.documentElement.style.fontSize = ''))
    // Back to the text it opened with, the ring stands as it did then.
    if (scrolls) await expect(page.locator('.thr-ring')).toHaveAttribute('data-scrolls', 'true')
    else await expect(page.locator('.thr-ring')).not.toHaveAttribute('data-scrolls', /.*/)
    // With reduced motion the cards do not slide.
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const longest = await cards.first().evaluate((el) =>
      Math.max(
        ...getComputedStyle(el)
          .transitionDuration.split(',')
          .map((d) => parseFloat(d)),
      ),
    )
    expect(longest).toBeLessThan(0.01)
    await page.emulateMedia({ reducedMotion: null })
    // Enter on a card opens its zone, and the keyboard goes to its first person.
    await ring.getByRole('button', { name: /^Eryndor/ }).focus()
    await page.keyboard.press('Enter')
    await expect(ring).toBeHidden()
    await expect(page.locator('.thr-frame')).not.toHaveAttribute('data-far', /.*/)
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            !!document.activeElement?.closest('.react-flow__node-person, .react-flow__node-sticky'),
        ),
      )
      .toBe(true)
  })

// Round fifteen: the toolbar's Undo turns itself off after the last step and the keyboard stays
// on the map; at 150% text the notice still leaves Fit in reach once the page has scrolled.
test('RYT-214 the keyboard survives the last Undo, and the notice clears Fit at 150%', async ({
  page,
}, info) => {
  const map = await open(page, { query: '?focus=all' })
  if (phone(info.project.name))
    await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  await rearrange(page, info)
  await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(1)
  const notice = page.getByText('Mapa reordenado.')
  await expect(notice).toBeVisible()
  const fit = page.getByRole('button', { name: 'Encuadrar el mapa' })
  if (phone(info.project.name)) {
    // At 150% the page scrolls, and the controls with it: the notice follows them.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  }
  await expect
    .poll(async () => {
      const a = (await page
        .locator(
          '.mantine-Notifications-root[data-position="bottom-center"] .mantine-Notification-root',
        )
        .first()
        .boundingBox())!
      const b = (await page.locator('.thr-legend-dock').boundingBox())!
      return (
        a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
      )
    })
    .toBe(false)
  await expect
    .poll(async () => {
      const box = (await fit.boundingBox())!
      return page.evaluate(
        ({ x, y }) =>
          !!document.elementFromPoint(x, y)?.closest('[aria-label="Encuadrar el mapa"]'),
        { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      )
    })
    .toBe(true)
  if (phone(info.project.name)) {
    // Far away the notice lies over the ring's lower cards: the card the keyboard is on is never
    // under it, and Tab carries on to the notice's own Undo.
    await fit.focus()
    await page.keyboard.press('Enter')
    await tabToUndo(page)
    await expect(notice).toBeVisible()
    await page.keyboard.press('Enter')
    await expect.poll(() => writes(map, 'undo_chronicle_arrangement').length).toBe(1)
    return
  }
  const undo = page.getByRole('toolbar', { name: 'Herramientas del mapa' }).getByRole('button', {
    name: /^Deshacer/,
  })
  await undo.focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => writes(map, 'undo_chronicle_arrangement').length).toBe(1)
  await expect(undo).toBeDisabled()
  // Undone from the toolbar, the Rearrange notice has nothing left to offer.
  await expect(notice).toBeHidden()
  await expect.poll(() => keyboardOnBoard(page)).toBe(true)
  // And Redo by the keyboard still works from there.
  await page.keyboard.press('Control+Shift+Z')
  await expect.poll(() => writes(map, 'undo_chronicle_arrangement').length).toBe(2)
  // "Undone" and "Redone" take each other's place: never two notices over the controls.
  await expect(page.getByText('Rehecho: Reordenar')).toBeVisible()
  await expect(page.locator('.mantine-Notification-root')).toHaveCount(1)
})

/**
 * From the ring's first card, Tab on to the notice's Undo: neither what has the keyboard nor the
 * map's controls are ever under the notice on the way.
 */
async function tabToUndo(page: Page) {
  const cards = page.locator('.thr-ring-card')
  await expect(cards.first()).toBeVisible()
  await cards.first().focus()
  let reached = false
  for (let step = 0; step < 80 && !reached; step++) {
    await expect.poll(() => focusUnderNotice(page)).toBe(false)
    await expect.poll(() => noticeOver(page, '.thr-legend-dock')).toBe(false)
    reached = await page.evaluate(
      () => !!document.activeElement?.closest('.mantine-Notification-root'),
    )
    if (!reached) await page.keyboard.press('Tab')
  }
  expect(reached).toBe(true)
  await expect(page.getByRole('button', { name: 'Deshacer' }).last()).toBeFocused()
}

// R20-N1 at the phone's own text size: the ring fits whole and its lower cards lie under the
// notice; the keyboard still passes them and reaches Undo.
test('RYT-215 on the phone the keyboard passes the ring and reaches the notice’s Undo', async ({
  page,
}, info) => {
  test.skip(!phone(info.project.name), 'The ring of zones is the phone’s far view.')
  const map = await open(page, { query: '?focus=all' })
  await rearrange(page, info)
  await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(1)
  await expect(page.getByText('Mapa reordenado.')).toBeVisible()
  await page.getByRole('button', { name: 'Encuadrar el mapa' }).focus()
  await page.keyboard.press('Enter')
  await tabToUndo(page)
  await page.keyboard.press('Enter')
  await expect.poll(() => writes(map, 'undo_chronicle_arrangement').length).toBe(1)
})

/** Whether a notice in sight covers part of an element. */
const noticeOver = (page: Page, selector: string) =>
  page.evaluate((selector) => {
    const target = document.querySelector(selector)
    if (!target) return false
    const a = target.getBoundingClientRect()
    return [...document.querySelectorAll('.mantine-Notification-root')].some((card) => {
      if (getComputedStyle(card).visibility === 'hidden') return false
      const b = card.getBoundingClientRect()
      return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    })
  }, selector)

/** Whether a notice covers part of what has the keyboard on the map. */
const focusUnderNotice = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement
    if (!active?.closest('.thr-frame')) return false
    const a = active.getBoundingClientRect()
    return [...document.querySelectorAll('.mantine-Notification-root')].some((card) => {
      if (getComputedStyle(card).visibility === 'hidden') return false
      const b = card.getBoundingClientRect()
      return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    })
  })

// A refused Rearrange says so at the foot, like the map's other notices, clear of its controls.
test('RYT-214 a refused Rearrange reports at the foot and leaves the controls in reach', async ({
  page,
}, info) => {
  await open(page, { stale: true, query: '?focus=all' })
  await rearrange(page, info)
  await expect(failure(page)).toBeVisible()
  await expect(page.getByText('Mapa reordenado.')).toHaveCount(0)
  await expect(
    page.locator('.mantine-Notifications-root[data-position="bottom-center"]').filter({
      has: failure(page),
    }),
  ).toHaveCount(1)
  // Fit stays reachable under the notice.
  const fit = page.getByRole('button', { name: 'Encuadrar el mapa' })
  await expect
    .poll(async () => {
      const box = (await fit.boundingBox())!
      return page.evaluate(
        ({ x, y }) =>
          !!document.elementFromPoint(x, y)?.closest('[aria-label="Encuadrar el mapa"]'),
        { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      )
    })
    .toBe(true)
})

// The plots column moves the controls without resizing them: the notice moves along.
test('RYT-214 with the plots column open the notice clears the controls and the column', async ({
  page,
}, info) => {
  test.skip(phone(info.project.name), 'The plots column is the tablet and desktop view.')
  // A laptop's screen: at 150 % it is too short for the notice above the controls.
  if (info.project.name.endsWith('desktop'))
    await page.setViewportSize({ width: 1280, height: 800 })
  const map = await open(page, { query: '?focus=all' })
  await page.getByRole('button', { name: 'Tramas abiertas (1)' }).click()
  await expect(page.locator('.thr-frame')).toHaveAttribute('data-plots', 'true')
  await rearrange(page, info)
  await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(1)
  await expect(page.getByText('Mapa reordenado.')).toBeVisible()
  // At 100 %, and at 150 % where a laptop is too short for it above the controls.
  for (const size of ['', '150%']) {
    await page.evaluate((size) => (document.documentElement.style.fontSize = size), size)
    await expect
      .poll(async () => {
        const a = (await page
          .locator(
            '.mantine-Notifications-root[data-position="bottom-center"] .mantine-Notification-root',
          )
          .first()
          .boundingBox())!
        const over = async (target: Locator) => {
          const b = (await target.boundingBox())!
          return (
            a.x < b.x + b.width &&
            b.x < a.x + a.width &&
            a.y < b.y + b.height &&
            b.y < a.y + a.height
          )
        }
        // Clear of the controls (the dock's empty corner may hold it), the plots column beside
        // them and the toolbar.
        for (const control of await page.locator(dockControls).all())
          if (await over(control)) return true
        return (
          (await over(page.locator('.thr-plots-col'))) ||
          (await over(page.getByRole('toolbar', { name: 'Herramientas del mapa' })))
        )
      })
      .toBe(false)
    // Larger text makes the map taller rather than the toolbar sit on its controls.
    const bar = (await page.getByRole('toolbar', { name: 'Herramientas del mapa' }).boundingBox())!
    const dock = (await page.locator('.thr-legend-dock').boundingBox())!
    expect(bar.y + bar.height).toBeLessThanOrEqual(dock.y)
  }
  // Escape on the column's button closes the notice, and only it.
  await page.getByRole('button', { name: 'Tramas abiertas (1)' }).focus()
  await page.keyboard.press('Escape')
  await expect(page.getByText('Mapa reordenado.')).toBeHidden()
  await expect(page.locator('.thr-frame')).toHaveAttribute('data-plots', 'true')
})

// R20-S1: on wide screens the toolbar floats over the map; nothing that floats with it, nor the
// fitted map, starts underneath it, at any text size.
test('RYT-214 the plots column, a panel and the fitted map start below the toolbar', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'identity-desktop', 'The toolbar floats from 62em.')
  await page.setViewportSize({ width: 1280, height: 800 })
  await open(page, { query: '?focus=all' })
  const bar = page.getByRole('toolbar', { name: 'Herramientas del mapa' })
  const below = async (target: Locator) => {
    const a = (await bar.boundingBox())!
    const b = (await target.boundingBox())!
    return b.y >= a.y + a.height
  }
  const plots = page.getByRole('button', { name: /^Tramas abiertas/ })
  for (const size of ['', '150%']) {
    await page.evaluate((size) => (document.documentElement.style.fontSize = size), size)
    await page.getByRole('button', { name: 'Encuadrar el mapa' }).click()
    await expect
      .poll(async () => {
        for (const zone of await page.locator('.react-flow__node-zone').all())
          if (!(await below(zone))) return false
        return true
      })
      .toBe(true)
    await plots.click()
    await expect.poll(() => below(page.locator('.thr-plots-head'))).toBe(true)
    await page.locator('.thr-plots-col .thr-plot-row').first().click()
    await expect.poll(() => below(page.locator('.thr-panel'))).toBe(true)
    await page.keyboard.press('Escape')
    await expect(page.locator('.thr-panel')).toHaveCount(0)
    if ((await plots.getAttribute('aria-expanded')) === 'true') await plots.click()
  }
})

// A plot picked from the column opens its panel; closing it puts the keyboard back on the map.
test('RYT-214 closing a plot picked from the column keeps the keyboard on the map', async ({
  page,
}, info) => {
  test.skip(phone(info.project.name), 'The plots column is the tablet and desktop view.')
  await open(page, { query: '?focus=all' })
  await page.getByRole('button', { name: 'Tramas abiertas (1)' }).click()
  await page.getByRole('button', { name: /Who sank the Gull\?/ }).focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/open=plot/)
  // The panel takes the keyboard; Escape closes it.
  await expect
    .poll(() => page.evaluate(() => !!document.activeElement?.closest('.thr-panel')))
    .toBe(true)
  await page.keyboard.press('Escape')
  await expect(page).not.toHaveURL(/open=plot/)
  await expect
    .poll(() =>
      page.evaluate(() => {
        const now = document.activeElement
        return !!now && now !== document.body && !!now.closest('.thr-board')
      }),
    )
    .toBe(true)
})

/** Whether two boxes on screen share any part. */
// Only what is shown overlaps: far away the minimap keeps its place out of sight.
const overlap = async (one: Locator, other: Locator) => {
  const a = (await one.first().isVisible()) ? await one.first().boundingBox() : null
  const b = (await other.first().isVisible()) ? await other.first().boundingBox() : null
  if (!a || !b) return false
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

// R21: what floats over a wide map keeps clear of the plots column and of an open side panel.
test('RYT-214 the notice, the banner and Fit keep clear of the plots column and a panel', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'identity-desktop', 'The column and a panel side by side.')
  await page.setViewportSize({ width: 1180, height: 820 })
  const plots = page.getByRole('button', { name: /^Tramas abiertas/ })
  const column = page.locator('.thr-plots-col')
  // The focus banner beside the column, at both text sizes.
  const map = await open(page, { query: `?focus=${celiaId}` })
  await plots.click()
  for (const size of ['', '150%']) {
    await page.evaluate((size) => (document.documentElement.style.fontSize = size), size)
    await expect.poll(() => overlap(page.locator('.thr-banner'), column)).toBe(false)
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))
  await page.getByRole('button', { name: 'Ver a todos' }).first().click()
  await expect(page).not.toHaveURL(/focus=/)
  // Fit beside the open column leaves every zone clear of it and of the zoom buttons beside it.
  for (const size of ['', '150%']) {
    await page.evaluate((size) => (document.documentElement.style.fontSize = size), size)
    await page.getByRole('button', { name: 'Encuadrar el mapa' }).click()
    await expect
      .poll(async () => {
        for (const zone of await page.locator('.react-flow__node-zone').all())
          if ((await overlap(zone, column)) || (await overlap(zone, page.locator('.thr-zoom'))))
            return false
        return true
      })
      .toBe(true)
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))
  // The Rearrange notice, then a plot opened from the column: the notice is never over the panel.
  await rearrange(page, info)
  await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(1)
  await column.locator('.thr-plot-row').first().click()
  const panel = page.locator('.thr-panel')
  await expect(panel).toBeVisible()
  const notice = page
    .locator(
      '.mantine-Notifications-root[data-position="bottom-center"] .mantine-Notification-root',
    )
    .first()
  for (const size of ['', '150%']) {
    await page.evaluate((size) => (document.documentElement.style.fontSize = size), size)
    await expect.poll(() => overlap(notice, panel)).toBe(false)
    await expect.poll(() => overlap(notice, column)).toBe(false)
    await expect
      .poll(async () => {
        for (const control of await page.locator(dockControls).all())
          if (await overlap(notice, control)) return true
        return false
      })
      .toBe(false)
    await expect.poll(() => overlap(notice, page.locator('.thr-minimap'))).toBe(false)
    // At 150 % it stands narrow right of the zoom buttons: Undo drops its icon, never its word.
    await expect.poll(() => undoWhole(page)).toBe(true)
  }
  // At 150 % the kinds open too: the notice, its words on more lines between the column and the
  // panel, still stops below the toolbar.
  await page.getByRole('button', { name: 'Tipos de hilo' }).click()
  const bar = page.getByRole('toolbar', { name: 'Herramientas del mapa' })
  await expect
    .poll(
      async () =>
        (await notice.boundingBox())!.y >=
        (await bar.boundingBox())!.y + (await bar.boundingBox())!.height,
    )
    .toBe(true)
  await expect.poll(() => overlap(notice, panel)).toBe(false)
  await expect.poll(() => overlap(notice, column)).toBe(false)
  await expect.poll(() => undoWhole(page)).toBe(true)
  // R24-N3: the open kinds stop short of the panel, each row's menu in reach.
  const menus = page.locator('.thr-legend').getByRole('button', { name: /^Más sobre / })
  await expect(menus.first()).toBeVisible()
  for (const menu of await menus.all())
    expect((await menu.boundingBox())!.x + (await menu.boundingBox())!.width).toBeLessThanOrEqual(
      (await panel.boundingBox())!.x,
    )
  // R24-N6: the plot's two episode fields stand one under the other where their words would not
  // fit side by side, and side by side again at the usual text size.
  const fields = panel.locator('.thr-episodes > *')
  const [from, closed] = [
    (await fields.nth(0).boundingBox())!,
    (await fields.nth(1).boundingBox())!,
  ]
  expect(closed.y).toBeGreaterThanOrEqual(from.y + from.height)
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))
  await expect
    .poll(
      async () => (await fields.nth(1).boundingBox())!.y === (await fields.nth(0).boundingBox())!.y,
    )
    .toBe(true)
})

// R21-N3: where the column and a panel would leave no map between them, they never stand together.
test('RYT-214 a narrow map shows the plots column or a panel, never both', async ({
  page,
}, info) => {
  test.skip(phone(info.project.name), 'The plots column is the tablet and desktop view.')
  if (info.project.name.endsWith('desktop'))
    await page.setViewportSize({ width: 1000, height: 800 })
  await open(page, { query: '?focus=all' })
  const plots = page.getByRole('button', { name: /^Tramas abiertas/ })
  const panel = page.locator('.thr-panel')
  // A person opened on the map closes the column.
  await plots.click()
  await expect(page.locator('.thr-frame')).toHaveAttribute('data-plots', 'true')
  // A person the column leaves in sight.
  const person = await page.evaluate(() => {
    for (const one of document.querySelectorAll<HTMLElement>('.react-flow__node-person')) {
      const box = one.getBoundingClientRect()
      const x = box.left + box.width / 2
      const y = box.top + box.height / 2
      if (document.elementFromPoint(x, y)?.closest('.react-flow__node-person') === one)
        return one.dataset.id ?? null
    }
    return null
  })
  expect(person).not.toBeNull()
  await page.locator(`.react-flow__node[data-id="${person}"]`).click()
  await expect(panel).toBeVisible()
  await expect(page.locator('.thr-plots-col')).toHaveCount(0)
  // The column opened over the panel closes the panel; the keyboard stays on the plots button.
  await plots.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.thr-plots-col')).toBeVisible()
  await expect(panel).toHaveCount(0)
  await expect(plots).toBeFocused()
  // Every control in the dock stays in reach.
  for (const button of await page.locator('.thr-legend-dock button').all()) {
    const box = (await button.boundingBox())!
    expect(
      await page.evaluate(
        ({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.thr-legend-dock'),
        { x: box.x + box.width / 2, y: box.y + box.height / 2 },
      ),
    ).toBe(true)
  }
  if (!info.project.name.endsWith('desktop')) return
  // Both open on a wide window, then the window made narrow: the column steps aside.
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.locator('.thr-plots-col .thr-plot-row').first().click()
  await expect(panel).toBeVisible()
  await expect(page.locator('.thr-plots-col')).toBeVisible()
  await page.setViewportSize({ width: 1000, height: 800 })
  await expect(page.locator('.thr-plots-col')).toHaveCount(0)
  await expect(panel).toBeVisible()
})

// R22: the notice never rises over the toolbar, and something being added is never thrown away
// for the plots column.
test('RYT-214 the notice stays below the toolbar, and a draft is kept from the plots column', async ({
  page,
}, info) => {
  test.skip(phone(info.project.name), 'The plots column is the tablet and desktop view.')
  const desktop = info.project.name.endsWith('desktop')
  if (desktop) await page.setViewportSize({ width: 1000, height: 800 })
  const map = await open(page, { dm: true, query: '?focus=all' })
  const bar = page.getByRole('toolbar', { name: 'Herramientas del mapa' })
  const plots = page.getByRole('button', { name: /^Tramas abiertas/ })
  // Something being added keeps its words when the plots button is pressed below 1100px.
  await page.getByRole('button', { name: 'Añadir', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Trama abierta' }).click()
  const words = page.locator('.thr-panel').getByRole('textbox').first()
  await words.fill('Texto nuevo sin guardar')
  await plots.click()
  await expect(words).toHaveValue('Texto nuevo sin guardar')
  await expect(words).toBeFocused()
  await expect(
    page.getByRole('status').filter({ hasText: 'Crea o cancela esto para abrir las tramas.' }),
  ).toBeVisible()
  await expect(page.locator('.thr-plots-col')).toHaveCount(0)
  // R24-N4: a window made wide enough takes the request back, and the plots open beside the draft.
  const before = page.viewportSize()!
  await page.setViewportSize({ width: 1180, height: 820 })
  await expect(page.locator('.thr-new-waiting')).toBeEmpty()
  await plots.click()
  await expect(page.locator('.thr-plots-col')).toBeVisible()
  await expect(words).toHaveValue('Texto nuevo sin guardar')
  await plots.click()
  await page.setViewportSize(before)
  await page.locator('.thr-panel').getByRole('button', { name: 'Cerrar' }).click()
  await expect(page.locator('.thr-panel')).toHaveCount(0)
  // The kinds open at 150 %, then Rearrange: the notice stays below the toolbar.
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  await page.getByRole('button', { name: 'Tipos de hilo' }).click()
  await rearrange(page, info)
  await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(1)
  await expect(page.getByText('Mapa reordenado.')).toBeVisible()
  await expect
    .poll(async () => {
      const a = (await bar.boundingBox())!
      const b = (await page
        .locator(
          '.mantine-Notifications-root[data-position="bottom-center"] .mantine-Notification-root',
        )
        .first()
        .boundingBox())!
      return b.y >= a.y + a.height
    })
    .toBe(true)
})

// R22-S2: Fit keeps beside an open column or panel only while the whole map still fits there.
test('RYT-214 Fit beside the column or a panel never cuts the map at the frame', async ({
  page,
}, info) => {
  test.skip(phone(info.project.name), 'The plots column is the tablet and desktop view.')
  const desktop = info.project.name.endsWith('desktop')
  if (desktop) await page.setViewportSize({ width: 1000, height: 800 })
  await open(page, {
    query: desktop ? `?focus=all&open=person%3A${celiaId}` : '?focus=all',
    spread: 4.5,
  })
  const frame = page.locator('.thr-frame')
  const whole = async () => {
    const room = (await frame.boundingBox())!
    for (const one of await page
      .locator('.react-flow__node-zone, .react-flow__node-person')
      .all()) {
      const box = await one.boundingBox()
      if (!box) continue
      if (box.x < room.x - 1 || box.x + box.width > room.x + room.width + 1) return false
    }
    return true
  }
  if (desktop) {
    // A panel open, then Fit.
    await expect(page.locator('.thr-panel')).toBeVisible()
  } else {
    await page.getByRole('button', { name: /^Tramas abiertas/ }).click()
    await expect(page.locator('.thr-plots-col')).toBeVisible()
  }
  await page.getByRole('button', { name: 'Encuadrar el mapa' }).click()
  // Measured once the map has stopped gliding (a script, not a CSS transition).
  const view = () =>
    page.evaluate(
      () => (document.querySelector('.react-flow__viewport') as HTMLElement).style.transform,
    )
  await expect
    .poll(async () => {
      const before = await view()
      await page.waitForTimeout(150)
      return before === (await view())
    })
    .toBe(true)
  expect(await whole()).toBe(true)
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

// R27-S2: after Rearrange the zones lie close around the party; far away their cards keep a
// steady size, so at larger text two may come over each other: they step apart.
test('RYT-214 zone cards laid close together step apart', async ({ page }, info) => {
  test.skip(phone(info.project.name), 'The phone shows its zones on a ring.')
  const map = await open(page, { dm: true, query: '?focus=all', grid: true })
  await page.getByRole('button', { name: 'Reordenar' }).click()
  await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(1)
  const frame = page.locator('.thr-frame')
  // R27-S2: zones laid close together keep their cards apart, at larger text too, after Fit.
  for (const size of ['100%', '150%']) {
    await page.evaluate((to) => (document.documentElement.style.fontSize = to), size)
    await page.getByRole('button', { name: 'Encuadrar el mapa' }).click()
    await settle(page)
    await expect(async () => {
      if ((await frame.getAttribute('data-far')) !== null) return
      await page.getByRole('button', { name: 'Alejar' }).click()
      await settle(page)
      expect(await frame.getAttribute('data-far')).not.toBeNull()
    }).toPass()
    await expect
      .poll(() =>
        page.evaluate(() => {
          const boxes = [...document.querySelectorAll('.thr-zone-card')].map((card) =>
            card.getBoundingClientRect(),
          )
          return boxes.flatMap((a, i) =>
            boxes
              .slice(i + 1)
              .filter(
                (b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom,
              )
              .map(() => i),
          ).length
        }),
      )
      .toBe(0)
    // R28-S1: a card stepped over another zone stays above its fill, and a tap on it is its own.
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('.thr-zone-card')].flatMap((card) => {
            const own = card.closest('.react-flow__node')
            const box = card.getBoundingClientRect()
            const lost: string[] = []
            for (let i = 1; i < 8; i++)
              for (let j = 1; j < 8; j++) {
                const hit = document.elementFromPoint(
                  box.left + (box.width * i) / 8,
                  box.top + (box.height * j) / 8,
                )
                const node = hit?.closest('.react-flow__node')
                if (node && node !== own && node.querySelector('.thr-zone'))
                  lost.push(card.textContent ?? '')
              }
            return lost
          }),
        ),
      )
      .toEqual([])
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))
})

// R28-S2, S4, N2: on a laptop the Rearrange notice keeps clear of the zones it shows, the search
// keeps room for a name, and the tools' empty box lets the map be touched.
test('RYT-214 after Rearrange on a laptop the notice and the tools leave the map readable', async ({
  page,
}, info) => {
  test.skip(!info.project.name.endsWith('desktop'), 'A laptop window.')
  await page.setViewportSize({ width: 1000, height: 800 })
  const map = await open(page, { dm: true, query: '?focus=all', story: true })
  const search = page.getByPlaceholder('Nombre o alias')
  expect(
    await search.evaluate((one) => {
      const style = getComputedStyle(one)
      return (
        one.getBoundingClientRect().width -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight)
      )
    }),
  ).toBeGreaterThanOrEqual(120)
  await page.getByRole('button', { name: 'Reordenar' }).click()
  await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(1)
  const notice = page.locator('.mantine-Notification-root')
  await expect(notice).toBeVisible()
  // Once the map has glided to its new frame (its transform holds for a second).
  const seen: string[] = []
  await expect
    .poll(
      async () => {
        seen.push(
          await page.evaluate(
            () => (document.querySelector('.react-flow__viewport') as HTMLElement).style.transform,
          ),
        )
        return seen.length >= 5 && new Set(seen.slice(-5)).size === 1
      },
      { intervals: [200] },
    )
    .toBe(true)
  await expect(page.locator('.thr-frame')).toHaveAttribute('data-far', /.*/)
  await expect(notice).toBeVisible()
  expect(
    await page.evaluate(() => {
      const over = document.querySelector('.mantine-Notification-root')!.getBoundingClientRect()
      return [...document.querySelectorAll('.thr-zone-card')]
        .filter((card) => {
          const box = card.getBoundingClientRect()
          return (
            box.left < over.right &&
            over.left < box.right &&
            box.top < over.bottom &&
            over.top < box.bottom
          )
        })
        .map((card) => card.textContent)
    }),
  ).toEqual([])
  // A point of the dock's box beside its buttons is the map's.
  expect(
    await page.evaluate(() => {
      const dock = document.querySelector('.thr-legend-dock')!.getBoundingClientRect()
      const tools = [...document.querySelectorAll('.thr-zoom > *, .thr-dock-stack > *')].map(
        (one) => one.getBoundingClientRect(),
      )
      for (let x = dock.left + 2; x < dock.right; x += 6)
        for (let y = dock.top + 2; y < dock.bottom; y += 6)
          if (!tools.some((b) => x >= b.left && x <= b.right && y >= b.top && y <= b.bottom))
            return !document.elementFromPoint(x, y)?.closest('.thr-legend-dock')
      return null
    }),
  ).toBe(true)
})

// R29-S1: at 150 % text too the Rearrange notice keeps clear of the zones: one short line, at the
// window's foot with the whole map in view, on the tablet's row of tools beside them, and the
// view framed again once the notice has moved into the room far away leaves it.
// With reduced motion too (R32-B1, R33): the framing is instant, the notice still moves into the
// room the minimap leaves before the zones are framed around it, and the cards step apart where
// they are drawn.
for (const [width, height, column, device, size, still, tight = false, campaign = ''] of [
  [1180, 820, false, 'desktop', '150%', false],
  [1180, 820, true, 'desktop', '150%', false],
  [1280, 800, false, 'desktop', '150%', false],
  [1366, 768, true, 'desktop', '150%', false],
  [820, 1180, false, 'tablet', '150%', false],
  [1180, 820, true, 'desktop', '150%', true],
  [1000, 800, true, 'desktop', '100%', true],
  [1366, 768, false, 'desktop', '150%', true],
  [820, 1180, false, 'tablet', '150%', true],
  [820, 1180, true, 'tablet', '100%', true],
  // R34-N3: R33-B2's worst case. The notice covers Eryndor's count line here (a limit of room,
  // validation.md), so only the cards are checked.
  [1000, 800, true, 'desktop', '150%', true, true],
  // R38-M2: a short name keeps the header on one line, and the map taller.
  [820, 1180, false, 'tablet', '150%', true, false, 'Astyr'],
] as const)
  test(`RYT-214 at ${size} text the Rearrange notice leaves the zones in sight at ${width}${column ? ' beside the column' : ''}${still ? ' with reduced motion' : ''}${campaign ? ' under a short campaign name' : ''}`, async ({
    page,
  }, info) => {
    test.skip(!info.project.name.endsWith(device), `A ${device} window.`)
    await page.setViewportSize({ width, height })
    if (still) await page.emulateMedia({ reducedMotion: 'reduce' })
    const map = await open(page, { dm: true, query: '?focus=all', story: true, campaign })
    await page.evaluate((to) => (document.documentElement.style.fontSize = to), size)
    if (column) {
      await page.getByRole('button', { name: /^Tramas abiertas/ }).click()
      await expect(page.locator('.thr-plots-col')).toBeVisible()
    }
    await page.getByRole('button', { name: 'Reordenar' }).click()
    await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(1)
    const notice = page.locator('.mantine-Notification-root')
    await expect(notice).toBeVisible()
    const seen: string[] = []
    await expect
      .poll(
        async () => {
          seen.push(
            await page.evaluate(
              () =>
                (document.querySelector('.react-flow__viewport') as HTMLElement).style.transform,
            ),
          )
          return seen.length >= 5 && new Set(seen.slice(-5)).size === 1
        },
        { intervals: [200] },
      )
      .toBe(true)
    await expect(notice).toBeVisible()
    expect(
      await page.evaluate(() => {
        const over = document.querySelector('.mantine-Notification-root')!.getBoundingClientRect()
        const lines: string[] = []
        for (const card of document.querySelectorAll('.thr-zone-card')) {
          const range = document.createRange()
          range.selectNodeContents(card)
          for (const box of range.getClientRects())
            if (
              box.width > 0 &&
              box.left < over.right &&
              over.left < box.right &&
              box.top < over.bottom &&
              over.top < box.bottom
            )
              lines.push(card.textContent ?? '')
        }
        // Nor the people still off the map, in their row (R31-S2).
        const tray = [...document.querySelectorAll('.thr-row-title, .thr-row-person')].some(
          (one) => {
            const row = one.getBoundingClientRect()
            return (
              row.width > 0 &&
              row.left < over.right &&
              over.left < row.right &&
              row.top < over.bottom &&
              over.top < row.bottom
            )
          },
        )
        // The zones stand apart and inside the map.
        const pane = document.querySelector('.thr-canvas')!.getBoundingClientRect()
        const cards = [...document.querySelectorAll('.thr-zone-card')].map((card) =>
          card.getBoundingClientRect(),
        )
        const apart = cards.every((a, i) =>
          cards
            .slice(i + 1)
            .every(
              (b) =>
                a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
            ),
        )
        const inside = cards.every(
          (b) =>
            b.left >= pane.left - 1 &&
            b.right <= pane.right + 1 &&
            b.top >= pane.top - 1 &&
            b.bottom <= pane.bottom + 1,
        )
        // Nor under the map's own controls (R37-M2).
        const controls = [...document.querySelectorAll('.thr-zoom, .thr-dock-stack > *')]
          .map((control) => control.getBoundingClientRect())
          .filter((control) => control.width > 0)
        const clear = cards.every((a) =>
          controls.every(
            (b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
          ),
        )
        return { tall: Math.round(over.height) <= 66, lines, tray, apart, inside, clear }
      }),
    ).toEqual({
      tall: true,
      lines: tight ? expect.any(Array) : [],
      tray: false,
      apart: true,
      inside: true,
      clear: true,
    })
  })

// R32-N2: Undo answers a press held from the first frame the notice is seen.
test('RYT-214 the Rearrange notice answers a press as soon as it shows', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('desktop'), 'A laptop window.')
  await page.setViewportSize({ width: 1180, height: 820 })
  const map = await open(page, { dm: true, query: '?focus=all', story: true })
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  await page.getByRole('button', { name: /^Tramas abiertas/ }).click()
  await expect(page.locator('.thr-plots-col')).toBeVisible()
  await page.getByRole('button', { name: 'Reordenar' }).click()
  await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(1)
  const notices = page.locator('.mantine-Notifications-root[data-position="bottom-center"]')
  // The first frame it is seen at all.
  await page.waitForFunction(
    () => {
      const root = document.querySelector<HTMLElement>(
        '.mantine-Notifications-root[data-position="bottom-center"]',
      )
      return !!root?.querySelector('.chr-notice') && parseFloat(getComputedStyle(root).opacity) > 0
    },
    undefined,
    { polling: 'raf' },
  )
  const box = (await notices.getByRole('button', { name: 'Deshacer', exact: true }).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(150)
  await page.mouse.up()
  await expect.poll(() => writes(map, 'undo_chronicle_arrangement').length).toBe(1)
})

// R31-B1: Undo fills the notice's body, and its focus ring still shows whole around it.
test('RYT-214 the focus ring of the notice Undo is not clipped', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('desktop'), 'A laptop window.')
  await page.setViewportSize({ width: 1180, height: 820 })
  const map = await open(page, { dm: true, query: '?focus=all', story: true })
  await page.getByRole('button', { name: 'Reordenar' }).click()
  await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(1)
  const undo = page
    .locator('.mantine-Notification-root')
    .getByRole('button', { name: 'Deshacer', exact: true })
  await expect(undo).toBeVisible()
  // Seen and settled: no longer waiting for the map's framing, done sliding in (R34-N2).
  await page.waitForFunction(
    () =>
      !('thrNoticeWait' in document.documentElement.dataset) &&
      document
        .querySelector('.mantine-Notifications-root[data-position="bottom-center"]')!
        .getAnimations({ subtree: true })
        .every((one) => one.playState !== 'running'),
  )
  // The keyboard reaches it: × comes after it, so one step back from ×.
  await undo.focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(undo).toBeFocused()
  expect(
    await undo.evaluate((button) => {
      const style = getComputedStyle(button)
      const ring = parseFloat(style.outlineWidth) + Math.max(0, parseFloat(style.outlineOffset))
      const box = button.getBoundingClientRect()
      const clipped: string[] = []
      for (let up = button.parentElement; up; up = up.parentElement) {
        const look = getComputedStyle(up)
        if (look.overflowX === 'visible' && look.overflowY === 'visible') continue
        const edge = up.getBoundingClientRect()
        if (
          box.left - ring < edge.left ||
          box.top - ring < edge.top ||
          box.right + ring > edge.right ||
          box.bottom + ring > edge.bottom
        )
          clipped.push(up.className.toString().slice(0, 40))
      }
      return { ring: ring > 0, clipped }
    }),
  ).toEqual({ ring: true, clipped: [] })
})

// R29-B1: at larger text the Rearrange notice holds still under a press: its Undo and its close
// answer the first time, pressed and held as a hand does (R30-B1), and once settled it stays put.
for (const [width, height, column, press] of [
  [1180, 820, true, 'Deshacer'],
  [1180, 820, false, 'Deshacer'],
  [1180, 820, true, 'Cerrar'],
  [1280, 800, true, 'Deshacer'],
  [1000, 800, false, 'Cerrar'],
] as const)
  test(`RYT-214 the Rearrange notice answers its first held press on ${press} at ${width} with 150 % text${column ? ' beside the column' : ''}`, async ({
    page,
  }, info) => {
    test.skip(!info.project.name.endsWith('desktop'), 'A laptop window.')
    await page.setViewportSize({ width, height })
    const map = await open(page, { dm: true, query: '?focus=all', story: true })
    await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
    if (column) {
      await page.getByRole('button', { name: /^Tramas abiertas/ }).click()
      await expect(page.locator('.thr-plots-col')).toBeVisible()
    }
    await page.getByRole('button', { name: 'Reordenar' }).click()
    await expect.poll(() => writes(map, 'arrange_chronicle_map').length).toBe(1)
    const notice = page.locator('.mantine-Notification-root')
    await expect(notice).toBeVisible()
    await page.waitForTimeout(2000)
    const button = notice.getByRole('button', { name: press, exact: true })
    const box = (await button.boundingBox())!
    await page.evaluate(
      () =>
        new Promise((done) => {
          window.dispatchEvent(new Event('resize'))
          requestAnimationFrame(() => requestAnimationFrame(done))
        }),
    )
    const again = (await button.boundingBox())!
    expect(Math.abs(again.x - box.x) + Math.abs(again.y - box.y)).toBeLessThanOrEqual(1)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.waitForTimeout(120)
    await page.mouse.up()
    if (press === 'Deshacer')
      await expect.poll(() => writes(map, 'undo_chronicle_arrangement').length).toBe(1)
    await expect(notice).toHaveCount(0)
  })

// R29-B2: on a tablet, beside the column, the kinds open above the strip of tools: inside the
// map, every row's menu in reach and the plots button still uncovered, at larger text too.
test('RYT-214 on a tablet the folded kinds open inside the map', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('tablet'), 'The tablet strip.')
  await open(page, { query: '?focus=all' })
  const plots = page.getByRole('button', { name: /^Tramas abiertas/ })
  await plots.click()
  await expect(page.locator('.thr-plots-col')).toBeVisible()
  for (const size of ['100%', '150%']) {
    await page.evaluate((to) => (document.documentElement.style.fontSize = to), size)
    const kinds = page.getByRole('button', { name: 'Tipos de hilo' })
    await kinds.click()
    await expect(kinds).toHaveAttribute('aria-expanded', 'true')
    await settle(page)
    expect(
      await page.evaluate(() => {
        const pane = document.querySelector('.thr-canvas')!.getBoundingClientRect()
        const list = document.querySelector('#thr-legend-list')!.getBoundingClientRect()
        const inside =
          list.left >= pane.left &&
          list.right <= pane.right &&
          list.top >= pane.top &&
          list.bottom <= pane.bottom
        const menus = [...document.querySelectorAll<HTMLElement>('#thr-legend-list button')]
          .filter((one) => one.getAttribute('aria-label')?.startsWith('Más sobre'))
          // Those in sight: the rest come up as the list scrolls.
          .filter((one) => {
            const box = one.getBoundingClientRect()
            return box.top >= list.top && box.bottom <= list.bottom
          })
          .every((one) => {
            const box = one.getBoundingClientRect()
            return one.contains(
              document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2),
            )
          })
        const toggle = [...document.querySelectorAll<HTMLElement>('.thr-dock-button')].find((one) =>
          one.textContent?.includes('Tramas abiertas'),
        )!
        const box = toggle.getBoundingClientRect()
        const reach = toggle.contains(
          document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2),
        )
        return { inside, menus, reach }
      }),
      size,
    ).toEqual({ inside: true, menus: true, reach: true })
    await kinds.click()
    await expect(kinds).toHaveAttribute('aria-expanded', 'false')
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))
})

// R27-B1, S3, N1: beside the column the kinds open without moving their button, show their
// focus ring whole, and Escape closes the kinds, then the column, the keyboard back on each button.
test('RYT-214 the folded kinds and plots buttons beside the column', async ({ page }, info) => {
  test.skip(phone(info.project.name), 'The plots column is the tablet and desktop view.')
  if (info.project.name.endsWith('desktop'))
    await page.setViewportSize({ width: 1000, height: 800 })
  await open(page, { query: '?focus=all' })
  const plots = page.getByRole('button', { name: /^Tramas abiertas/ })
  await plots.click()
  await expect(page.locator('.thr-plots-col')).toBeVisible()
  const kinds = page.getByRole('button', { name: 'Tipos de hilo' })
  await kinds.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(kinds).toBeFocused()
  // The ring shows whole, as the zoom buttons' (R28-N1), and the folded kinds do not clip it.
  const ring = (one: HTMLElement) => {
    const style = getComputedStyle(one)
    return `${style.outlineStyle} ${style.outlineWidth} ${style.outlineOffset} ${style.outlineColor}`
  }
  expect(await kinds.evaluate(ring)).toMatch(/^solid 2px 2px /)
  await page.getByRole('button', { name: 'Acercar' }).focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  const zoomRing = await page.getByRole('button', { name: 'Acercar' }).evaluate(ring)
  await kinds.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  expect(await kinds.evaluate(ring)).toBe(zoomRing)
  expect(
    await kinds.evaluate((one) => {
      for (let up = one.parentElement; up; up = up.parentElement)
        if (up.classList.contains('thr-legend-dock')) return 'visible'
        else if (getComputedStyle(up).overflow !== 'visible') return getComputedStyle(up).overflow
      return 'visible'
    }),
  ).toBe('visible')
  const before = (await kinds.boundingBox())!
  await page.keyboard.press('Enter')
  await expect(kinds).toHaveAttribute('aria-expanded', 'true')
  expect(await kinds.boundingBox()).toEqual(before)
  await page.keyboard.press('Escape')
  await expect(kinds).toHaveAttribute('aria-expanded', 'false')
  await expect(kinds).toBeFocused()
  await plots.focus()
  await page.keyboard.press('Escape')
  await expect(page.locator('.thr-plots-col')).toHaveCount(0)
  await expect(plots).toBeFocused()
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
  // R37-M1: a name in the row takes a second line rather than losing its end.
  for (const size of ['100%', '150%']) {
    await page.evaluate((to) => (document.documentElement.style.fontSize = to), size)
    expect(
      await page
        .locator('.thr-row-person > .user-copy, .thr-off-person > .user-copy')
        .evaluateAll((names) =>
          names
            .filter(
              (name) =>
                name.scrollHeight > name.clientHeight + 1 ||
                name.scrollWidth > name.clientWidth + 1,
            )
            .map((name) => name.textContent),
        ),
    ).toEqual([])
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))
  // R38-B1: the row scrolls sideways, so it clips: a person's focus ring still shows whole.
  const vera = page.getByRole('button', { name: 'Poner a Vera Sinhierro en el mapa' })
  await vera.focus()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Tab')
  await expect(vera).toBeFocused()
  // R39-M1: at 150 % too, where the phone's sheet gives the row its width.
  for (const size of ['100%', '150%']) {
    await page.evaluate((to) => (document.documentElement.style.fontSize = to), size)
    expect(
      await vera.evaluate((button) => {
        const ring = getComputedStyle(button)
        const reach = parseFloat(ring.outlineWidth) + parseFloat(ring.outlineOffset)
        const at = button.getBoundingClientRect()
        const list = button.closest('.thr-row-list, .thr-off-list') ?? button.parentElement!
        const room = list.getBoundingClientRect()
        return (
          ring.outlineStyle !== 'none' &&
          at.left - reach >= room.left - 0.5 &&
          at.right + reach <= room.right + 0.5 &&
          at.top - reach >= room.top - 0.5 &&
          at.bottom + reach <= room.bottom + 0.5
        )
      }),
      size,
    ).toBe(true)
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))
  await page.getByRole('button', { name: 'Poner a Vera Sinhierro en el mapa' }).click()
  await expect.poll(() => writes(map, 'move_chronicle_people').length).toBe(2)
  await expect(node(page, 'Vera Sinhierro')).toBeVisible()
  expect(writes(map, 'arrange_chronicle_map')).toHaveLength(0)
})

// R40-M1: a row of people longer than its room scrolls; the keyboard brings each one whole into
// view, its focus ring too, at 100 % and 150 % text.
test('RYT-214 the keyboard keeps each person of a long off-map row in sight', async ({
  page,
}, info) => {
  await open(page, { dm: true, query: '?focus=all', story: true, offMap: 6 })
  if (phone(info.project.name)) await page.getByRole('button', { name: /fuera del mapa/ }).click()
  const people = page.locator('.thr-row-person')
  await expect(people).toHaveCount(6)
  for (const size of ['100%', '150%']) {
    await page.evaluate((to) => (document.documentElement.style.fontSize = to), size)
    await page.locator('.thr-row-list').evaluate((list) => (list.scrollLeft = 0))
    await people.first().focus()
    for (let i = 0; i < 6; i++) {
      if (i > 0) await page.keyboard.press('Tab')
      await expect(people.nth(i)).toBeFocused()
      expect(
        await people.nth(i).evaluate((button) => {
          const at = button.getBoundingClientRect()
          const room = button.closest('.thr-row-list')!.getBoundingClientRect()
          return at.left - 6 >= room.left - 0.5 && at.right + 6 <= room.right + 0.5
        }),
        `${size} ${i}`,
      ).toBe(true)
    }
  }
  // R41-M1: a press on a person cut by the row's edge places them; the row stays still under it.
  await page.locator('.thr-row-list').evaluate((list) => (list.scrollLeft = 0))
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  const cut = await people.evaluateAll((buttons) => {
    const room = buttons[0]!.closest('.thr-row-list')!.getBoundingClientRect()
    return buttons.findIndex((button) => {
      const at = button.getBoundingClientRect()
      return at.left < room.right - 4 && at.right > room.right
    })
  })
  if (cut < 0) return
  const name = await people.nth(cut).locator('.user-copy').textContent()
  const room = (await page.locator('.thr-row-list').boundingBox())!
  await page.mouse.click(room.x + room.width - 2, room.y + room.height / 2)
  await expect(people).toHaveCount(5)
  // By the whole name: another may hold it as a part ("John", "El capitán John").
  expect(await people.locator('.user-copy').allTextContents()).not.toContain(name)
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
  const card = page.locator('.thr-plot-node', { hasText: 'Who sank the Gull?' })
  await expect(card).toBeVisible()
  if (wide)
    await expect(node(page, 'Andy').locator('.thr-person')).toHaveAttribute('data-ringed', 'true')
  else
    // The phone settles on the card alone, too far from its people to read them beside it; any
    // person drawn on the way there is ringed only when the plot holds them.
    expect(
      await page
        .locator('.react-flow__node-person:has(.thr-person[data-ringed="true"])')
        .evaluateAll((nodes) =>
          nodes.every((n) => ['R0B3R', 'Andy'].includes(n.getAttribute('aria-label') ?? '')),
        ),
    ).toBe(true)
  if (!wide) {
    // m4: the phone's sheet covers the foot of the screen; the card is brought above it.
    // The map glides there (a script, not a CSS transition): measured once it has stopped.
    await expect(async () => {
      const sheet = (await page.locator('.thr-sheet').boundingBox())!
      const box = (await card.boundingBox())!
      expect(box.y + box.height).toBeLessThanOrEqual(sheet.y + 1)
      expect(box.y).toBeGreaterThanOrEqual((await page.locator('.thr-frame').boundingBox())!.y)
    }).toPass()
  }
  await audit(page)
})

// R24-S1, N1, N2: a story of six zones in two rows. Fit keeps it clear of the plots column, the
// zoom buttons, the kinds and the minimap wherever the window leaves room for that.
test('RYT-214 Fit keeps the zones clear of the column and the controls', async ({ page }, info) => {
  test.skip(phone(info.project.name), 'The phone fits to its ring of zones.')
  const desktop = info.project.name.endsWith('desktop')
  // R25-S2, R26-S1: the words of every zone stay clear, the column open on a laptop 800 px tall
  // and at 150 % included.
  const cases = (
    desktop
      ? [
          [1000, 800, false, '100%'],
          [1000, 800, false, '150%'],
          [1280, 800, true, '100%'],
          [1280, 800, true, '150%'],
          [1180, 820, true, '100%'],
          [1180, 820, true, '150%'],
          [1000, 800, true, '100%'],
          [1000, 800, true, '150%'],
        ]
      : [
          [820, 1180, false, '100%'],
          [820, 1180, false, '150%'],
        ]
  ) as [number, number, boolean, string][]
  await page.setViewportSize({ width: cases[0]![0], height: cases[0]![1] })
  await open(page, { dm: true, query: '?focus=all', grid: true })
  // R25-S1: someone waits off the map, in the row at its foot, which Fit keeps clear too.
  await expect(page.locator('.thr-row')).toBeVisible()
  const fit = page.getByRole('button', { name: 'Encuadrar el mapa' })
  const plots = page.getByRole('button', { name: /^Tramas abiertas/ })
  // The fit waits for the map to measure, then glides: steady once the view holds for 0.8 s.
  const steady = async () => {
    const seen: string[] = []
    await expect
      .poll(
        async () => {
          seen.push(
            await page.evaluate(
              () =>
                (document.querySelector('.react-flow__viewport') as HTMLElement).style.transform,
            ),
          )
          return seen.length >= 5 && new Set(seen.slice(-5)).size === 1
        },
        { intervals: [200] },
      )
      .toBe(true)
  }
  const covered = (
    what = `${dockControls}, .thr-minimap, .thr-plots-col, .thr-toolbar, .thr-row`,
  ) =>
    page.evaluate((selector) => {
      const shown = [...document.querySelectorAll(selector)]
        .filter((one) => getComputedStyle(one).visibility !== 'hidden')
        .map((one) => one.getBoundingClientRect())
        .filter((box) => box.width > 0)
      const hits: string[] = []
      for (const one of document.querySelectorAll('.thr-zone-card, .react-flow__node-person')) {
        const box = one.getBoundingClientRect()
        if (box.width === 0) continue
        if (
          shown.some(
            (c) =>
              box.left < c.right && c.left < box.right && box.top < c.bottom && c.top < box.bottom,
          )
        )
          hits.push(one.textContent ?? '')
      }
      // Nor does one zone's card cover another's.
      const cards = [...document.querySelectorAll('.thr-zone-card')].map(
        (one) => [one.textContent ?? '', one.getBoundingClientRect()] as const,
      )
      cards.forEach(([name, a], i) =>
        cards.slice(i + 1).forEach(([other, b]) => {
          if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
            hits.push(`${name} ~ ${other}`)
        }),
      )
      return hits
    }, what)
  for (const [width, height, column, text] of cases) {
    await page.setViewportSize({ width, height })
    await page.evaluate((to) => (document.documentElement.style.fontSize = to), text)
    if (column) {
      await plots.click()
      await expect(page.locator('.thr-plots-col')).toBeVisible()
      // R26-S1: beside the column the kinds and the plots buttons fold to icons, names kept,
      // as wide as the zoom buttons above them.
      const zoomIn = (await page.getByRole('button', { name: 'Acercar' }).boundingBox())!.width
      for (const name of ['Tipos de hilo', /^Tramas abiertas/])
        expect(
          Math.abs((await page.getByRole('button', { name }).boundingBox())!.width - zoomIn),
        ).toBeLessThan(2)
    }
    await fit.click()
    await steady()
    expect(await covered(), `${width} ${text}`).toEqual([])
    if (column) await plots.click()
  }
  // R25-N1: the open kinds stop below the toolbar, so their own button, which closes them, stays
  // in reach.
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))
  await page.getByRole('button', { name: 'Tipos de hilo' }).click()
  const legend = page.locator('.thr-legend')
  await expect(legend).toHaveAttribute('data-open')
  const toolbar = page.locator('.thr-toolbar')
  if (desktop)
    expect((await legend.boundingBox())!.y).toBeGreaterThanOrEqual(
      (await toolbar.boundingBox())!.y + (await toolbar.boundingBox())!.height,
    )
  else
    expect((await legend.boundingBox())!.y).toBeGreaterThanOrEqual(
      (await page.locator('.thr-canvas').boundingBox())!.y,
    )
  await page.getByRole('button', { name: 'Tipos de hilo' }).click()
  await expect(legend).not.toHaveAttribute('data-open')
})

test('RYT-260 the people off the map are named with the words they show', async ({
  page,
}, info) => {
  await open(page, { dm: true, query: '?focus=all', story: true, offMap: 3 })
  if (phone(info.project.name)) await page.getByRole('button', { name: /fuera del mapa/ }).click()
  const people = page.locator('.thr-row-person')
  await expect(people).toHaveCount(3)
  await expectNamesHoldText(page, '.thr-row')
})
