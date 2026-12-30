import { test, expect, type Locator, type Page, type TestInfo } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import {
  beaId,
  campaignId,
  characterId,
  dmId,
  identityFixture,
  playerId,
} from './fixtures/identity.ts'
import { capture, expectTouchTargets, expectArtPrompt } from './fixtures/audit.ts'
import { combatServer } from './fixtures/combat.ts'
import { photoTraces, photoWithPlace } from './fixtures/photo.ts'
import { showingFixture } from './fixtures/showing.ts'
import { tabletopServer } from './fixtures/tabletop.ts'

// RYT-055–062 (ADR 032): the tabletop library, generator, editor, table screen and Player view.
const size = (info: TestInfo) =>
  info.project.name === 'identity-mobile'
    ? 'mobile'
    : info.project.name === 'identity-tablet'
      ? 'tablet'
      : 'desktop'
const phone = (info: TestInfo) => info.project.name === 'identity-mobile'
async function evidence(page: Page, info: TestInfo, name: string) {
  const s = size(info)
  if (s && process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `docs/evidence/RYT-055/${name}-${s}.png` })
  await capture(page, info.outputPath(`${name}.png`))
}
async function audit(page: Page, scope = 'body', exclude?: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  let builder = new AxeBuilder({ page }).include(scope).withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
  if (exclude) builder = builder.exclude(exclude)
  expect((await builder.analyze()).violations).toEqual([])
}

/** RYT-262: the distance unit is the signed-in account's choice; without one, metres in Spanish. */
async function chooseUnit(page: Page, unit: 'm' | 'ft' | 'sq', who: string = dmId) {
  await page.addInitScript(
    ([key, value]) => localStorage.setItem(key!, value!),
    [`rytta.distance-unit:${who}`, unit],
  )
}

async function prepare(
  page: Page,
  modules = ['party', 'combat', 'tabletop'],
  player = false,
  aliases?: Record<string, string>,
) {
  const server = tabletopServer({ aliases })
  const combat = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules, player })
  await combat.install(page)
  await server.install(page)
  return { server, combat }
}

/** A prepared scene on the table: a free token, a hidden one, a note, an event and a secret door. */
function seedScene(server: ReturnType<typeof tabletopServer>, name = 'Puente de Vado') {
  const scene = server.act('save_tabletop_scene', {
    target_campaign: campaignId,
    target_scene: null,
    expected_revision: null,
    request_id: 'scene',
    fields: {
      name,
      map_kind: 'blank',
      ground: 'grass',
      cols: 20,
      rows: 12,
      fog_enabled: true,
      rooms: [{ id: 'ford', rects: [[0, 0, 12, 12]] }],
      items: [
        { kind: 'token', x: 4, y: 4, w: 1, h: 1, label: 'Centinela', data: { color: 'crimson' } },
        {
          kind: 'token',
          x: 6,
          y: 4,
          w: 2,
          h: 2,
          label: 'Ogro emboscado',
          hidden: true,
          data: { color: 'slate', size: 'large' },
        },
        {
          kind: 'note',
          x: 2,
          y: 2,
          w: 1,
          h: 1,
          label: 'Trampa',
          secret: { text: 'CD 15 para verla' },
        },
        {
          kind: 'event',
          x: 8,
          y: 8,
          w: 1,
          h: 1,
          label: 'Emboscada',
          secret: { actions: { reveal_room: 'ford', show_hidden: true } },
        },
        {
          kind: 'door',
          x: 10,
          y: 5.5,
          w: 1,
          h: 0.25,
          rotation: 90,
          data: { state: 'closed', secret: true },
        },
        { kind: 'prop', x: 3, y: 7, w: 1, h: 1, data: { prop: 'campfire' } },
      ],
    },
  }) as { id: string }
  server.act('set_tabletop_live', {
    target_campaign: campaignId,
    request_id: 'live',
    patch: {
      scene_id: scene.id,
      view_x: 10,
      view_y: 6,
      screen: { diagonal_in: 32, px_w: 1920, px_h: 1080, base_mm: 25.4, fine: 1, flip: false },
    },
  })
  return scene.id
}

test('RYT-055 the DM sets up the table, generates a dungeon and works the map', async ({
  page,
}, info) => {
  test.setTimeout(150_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const { server } = await prepare(page)
  await page.goto(`./campaign/${campaignId}/tabletop`)
  await expect(page.getByRole('heading', { level: 1, name: 'Mesa' })).toBeVisible({
    timeout: 15_000,
  })
  await expect(page.getByText('Aún no hay escenas')).toBeVisible()
  await audit(page, 'main')
  // RYT-063: the DM's tabletop is the one section that spans the window on wide screens.
  if (size(info) === 'desktop')
    expect((await page.locator('.tt-library').boundingBox())!.width).toBeGreaterThan(1380)

  // RYT-085: Escape closes the setup and focus goes back to the button that opened it.
  const projectionButton = page.getByRole('button', { name: 'Abrir pantalla para jugadores' })
  await projectionButton.click()
  const projection = page.getByRole('dialog', { name: 'Pantalla para jugadores' })
  const setupButton = projection.getByRole('button', { name: 'Configurar la mesa' })
  const setup = page.getByRole('dialog', { name: 'Configuración de la pantalla de mesa' })
  await expect(setupButton).toBeVisible()
  await setupButton.focus()
  await page.keyboard.press('Enter')
  await expect(setup).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(setup).toHaveCount(0)
  await expect(setupButton).toBeFocused()

  // Calibration: a 55-inch 4K screen and one-inch bases hold 47 × 26 whole squares.
  await setupButton.click()
  await setup.locator('label', { hasText: '55″' }).click()
  await setup.getByLabel('Ancho', { exact: true }).fill('3840')
  await setup.getByLabel('Alto', { exact: true }).fill('2160')
  await setup.locator('label', { hasText: '1 pulgada' }).click()
  await expect(setup.getByText('La mesa admite 47 × 26 casillas enteras.')).toBeVisible()
  await audit(page, '[role="dialog"]')
  await expectTouchTargets(setup, 'button:visible, label.bst-tile')
  await setup.getByRole('button', { name: 'Guardar la mesa' }).click()
  await expect(page.getByText(/47 × 26 casillas\./)).toBeVisible()
  // Escape is for the window that is left, once focus is back in it.
  await expect(setup).toHaveCount(0)
  await expect(projection.locator(':focus')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(projectionButton).toBeFocused()
  expect(server.live.screen).toMatchObject({
    diagonal_in: 55,
    px_w: 3840,
    px_h: 2160,
    base_mm: 25.4,
  })

  // Backing out of a creation dialog returns focus to "Nueva escena".
  const newScene = page.getByRole('button', { name: 'Nueva escena' })
  await newScene.click()
  await page.getByRole('button', { name: /Cuadrícula en blanco/ }).click()
  await page.keyboard.press('Escape')
  await expect(newScene).toBeFocused()

  // Generate a dungeon that fills the table, then open its editor.
  await newScene.click()
  await page.getByRole('button', { name: /Generar un mapa/ }).click()
  const generator = page.getByRole('dialog', { name: 'Generar un mapa' })
  await expect(generator.getByRole('radio', { name: 'La mesa (47 × 26)' })).toBeChecked()
  // The preview is painted as soon as the dialog opens, before any option changes.
  await expect
    .poll(() =>
      generator.locator('canvas.tt-preview-canvas').evaluate((c: HTMLCanvasElement) => c.width),
    )
    .toBeGreaterThan(300)
  const seedField = generator.getByRole('textbox', { name: 'Semilla', exact: true })
  // RYT-063: a reroll can be taken back.
  await generator.getByRole('button', { name: 'Otro mapa' }).click()
  const rolled = await seedField.inputValue()
  await generator.getByRole('button', { name: 'Otro mapa' }).click()
  const back = generator.getByRole('button', { name: 'Volver al mapa anterior' })
  await back.click()
  await expect(seedField).toHaveValue(rolled)
  // Back to the first seed by keyboard: the key looks disabled but keeps keyboard focus.
  await back.focus()
  await page.keyboard.press('Enter')
  await expect(back).toHaveAttribute('aria-disabled', 'true')
  await expect(back).toBeFocused()
  // An emptied seed field takes the digits typed, nothing more.
  await seedField.clear()
  await seedField.pressSequentially('77')
  await expect(seedField).toHaveValue('77')
  await seedField.fill('4242')
  // RYT-068: the place, its theme and size, then what it holds in a sentence.
  const caption = generator.locator('.tt-preview-caption')
  await expect(caption).toContainText('Mazmorra (Piedra), 47 × 26 casillas')
  await expect(caption).toContainText(/\d+ salas, \d+ pasillos, \d+ puertas y \d+ objetos\./)
  // RYT-063: key rooms come with DM notes; traps add more, written when the scene is made.
  await expect(caption).toContainText(/Para el DM: .*\d+ apuntes: Entrada.*Objetivo/)
  await expect(generator.locator('.tt-preview-legend')).toContainText('Apunte del DM')
  // RYT-068: R rolls another seed while the focus is not in a field.
  await generator.getByRole('radio', { name: 'Normal' }).focus()
  await page.keyboard.press('r')
  await expect(seedField).not.toHaveValue('4242')
  await seedField.fill('4242')
  // A theme is a material sample; the dungeon keeps it when the DM looks at another kind.
  await generator.locator('label', { hasText: 'Bastión enano' }).click()
  await expect(generator.getByRole('radio', { name: 'Bastión enano' })).toBeChecked()
  await generator.locator('label', { hasText: 'Cueva' }).click()
  await expect(generator.getByRole('radio', { name: 'Roca' })).toBeChecked()
  await generator.locator('label', { hasText: 'Mazmorra' }).click()
  await expect(generator.getByRole('radio', { name: 'Bastión enano' })).toBeChecked()
  await expect(caption).toContainText('Mazmorra (Bastión enano), 47 × 26 casillas')
  // The swatches and the painted tiles load under the production subpath.
  const tiles = await generator
    .locator('.tt-theme-sample, .tt-theme-sample > span')
    .evaluateAll((nodes) =>
      nodes.map((n) => getComputedStyle(n).backgroundImage.replace(/^url\("?|"?\)$/g, '')),
    )
  expect(tiles.length).toBeGreaterThanOrEqual(7 * 3)
  for (const src of new Set(tiles)) expect((await page.request.get(src)).status(), src).toBe(200)
  await expect(generator.locator('.tt-preview-frame')).not.toHaveAttribute('data-loading')
  // Taverns show their hall floor, a band of wall and the yard in the sample.
  await generator.locator('label', { hasText: 'Taberna' }).click()
  const tavern = generator.locator('label', { hasText: 'Roble' }).locator('.tt-theme-sample')
  await expect(tavern.locator('.is-wall')).toHaveCount(1)
  await expect(tavern.locator('.is-ground')).toHaveCount(1)
  await generator.locator('label', { hasText: 'Mazmorra' }).click()
  await expect(generator.getByRole('radio', { name: 'Bastión enano' })).toBeChecked()
  await generator.getByRole('switch', { name: 'Trampas' }).check()
  await expect(caption).toContainText(/Trampa/)
  await expect(generator.locator('.tt-preview-items circle').first()).toBeVisible()
  await evidence(page, info, 'generator')
  await audit(page, '[role="dialog"]')
  await expectTouchTargets(generator, 'button:visible, label.bst-tile')
  await generator.getByRole('button', { name: 'Crear la escena' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Mazmorra' })).toBeVisible({
    timeout: 20_000,
  })
  const scene = server.scenes.at(-1)!
  expect(scene).toMatchObject({ map_kind: 'generated', cols: 47, rows: 26, fog_enabled: true })
  expect(scene.recipe).toMatchObject({
    kind: 'dungeon',
    theme: 'dwarven',
    look: 'painted',
    version: 4,
  })
  expect((scene.rooms as unknown[]).length).toBeGreaterThan(3)
  // Rooms carry only their id and squares; passages are reveal areas of their own.
  const stored = scene.rooms as { id: string }[]
  expect(stored.some((r) => r.id.startsWith('pass-'))).toBe(true)
  const notes = server.items.filter((i) => i.kind === 'note')
  expect(notes.map((n) => n.label)).toEqual(
    expect.arrayContaining(['Entrada', 'Objetivo', 'Trampa']),
  )
  if (size(info) === 'desktop')
    expect((await page.locator('.tt-editor').boundingBox())!.width).toBeGreaterThan(1380)
  const board = page.getByRole('application', { name: 'Mapa de Mazmorra' })
  await expect(board.locator('img.tt-map')).toBeVisible()
  const doors = board.getByRole('button', { name: /^Puerta cerrada/ })
  expect(await doors.count()).toBeGreaterThan(0)
  // RYT-066: the painted props' pictures load under the production subpath and then show.
  const pictures = await board
    .locator('image.tt-prop-art[href*="tabletop/props/"]')
    .evaluateAll((nodes) => [...new Set(nodes.map((n) => n.getAttribute('href')!))])
  expect(pictures.length).toBeGreaterThan(0)
  for (const href of pictures) expect((await page.request.get(href)).status(), href).toBe(200)
  await expect(board.locator('image.tt-prop-art[data-shown="false"]')).toHaveCount(0)
  // RYT-284: its doors are the painted leaf of a dwarf hold, one picture for all of them.
  const leaves = await board
    .locator('.tt-door-leaf image')
    .evaluateAll((nodes) => [...new Set(nodes.map((n) => n.getAttribute('href')!))])
  expect(leaves).toHaveLength(1)
  expect(leaves[0]).toMatch(/tabletop\/doors\/stone\.webp$/)
  expect((await page.request.get(leaves[0]!)).status()).toBe(200)
  await evidence(page, info, 'editor')
  // Room keys never sit under a DM note (they look for a free corner).
  const boxes = async (selector: string) =>
    board.locator(selector).evaluateAll((nodes) =>
      nodes.map((n) => {
        const r = n.getBoundingClientRect()
        return [r.left, r.top, r.right, r.bottom]
      }),
    )
  const plates = await boxes('.tt-room-numbers rect')
  const pins = await boxes('.tt-pin.is-note')
  expect(plates.length).toBeGreaterThan(3)
  for (const [l, t, r, b] of plates)
    for (const [pl, pt, pr, pb] of pins)
      expect(l < pr - 1 && r > pl + 1 && t < pb - 1 && b > pt + 1).toBe(false)

  // Measuring: a drag reads in feet and squares (SRD: one square per step, 5 feet).
  await page.keyboard.press('m')
  await expect(page.getByRole('radio', { name: 'Medir' })).toHaveAttribute('aria-checked', 'true')
  // The drag is computed only from a layout that has stopped moving, never from the one before it.
  const settledBox = async (target: Locator) => {
    let previous = ''
    let steady = 0
    let box = (await target.boundingBox())!
    await expect
      .poll(
        async () => {
          box = (await target.boundingBox())!
          const key = [box.x, box.y, box.width, box.height].map(Math.round).join()
          steady = key === previous ? steady + 1 : 0
          previous = key
          return steady
        },
        { timeout: 15_000, intervals: [150] },
      )
      .toBeGreaterThanOrEqual(3)
    return box
  }
  const box = await settledBox(board)
  // Until its first fit the view is the opening one (zoom 0.5: the world is 47 squares of 32px and
  // wider than the board); the fit makes the whole map fit the board. Wait for that before measuring.
  await expect
    .poll(async () => (await board.locator('.tt-world').boundingBox())!.width, { timeout: 15_000 })
    .toBeLessThanOrEqual(box.width + 1)
  const world = await settledBox(board.locator('.tt-world'))
  const square = world.width / 47
  const sx = Math.max(box.x + 20, world.x + square * 2.5)
  // Clear of the plates that float over the top of the map.
  const sy = world.y + square * 13.5
  await page.mouse.move(sx, sy)
  await page.mouse.down()
  await page.mouse.move(sx + square * 3, sy + square * 1, { steps: 6 })
  await page.mouse.up()
  await expect(page.locator('.tt-readout-feet')).toHaveText('4,5 m')
  await expect(page.locator('.tt-readout-squares')).toHaveText('3 casillas')
  await expect(page.getByRole('status').filter({ hasText: '4,5 m, 3 casillas.' })).toHaveCount(1)
  await evidence(page, info, 'measure')

  // A free token from the Tokens panel; keyboard moves and hides it.
  await page.keyboard.press('v')
  const panel = await openPanel(page, info, 'Fichas')
  await panel.getByLabel('Nombre').fill('Caballo')
  await panel.getByRole('button', { name: 'Colocar la ficha' }).click()
  // RYT-282: the DM says where, with a tap or with the cursor; it lands on free floor of that room.
  await expect(page.locator('.tt-strip')).toContainText('Caballo: toca la sala donde van.')
  await expect(board).toBeFocused()
  await page.keyboard.press('Enter')
  const horse = board.getByRole('button', { name: /^Caballo/ })
  await expect(horse).toBeVisible()
  // On phones the drawer closes after placing; its focus return must settle first.
  if (phone(info)) await expect(page.getByRole('dialog', { name: 'Fichas' })).toHaveCount(0)
  const placed = server.items.find((i) => i.label === 'Caballo')!
  const before = placed.x as number
  await horse.focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => server.items.find((i) => i.label === 'Caballo')!.x).toBe(before + 1)
  await page.keyboard.press('h')
  await expect(board.getByRole('button', { name: 'Caballo, oculta' })).toBeVisible()

  // Without a drag: "Move to a square" waits for the square, chosen with a tap or the cursor.
  await horse.click()
  await page.getByRole('button', { name: 'Mover a una casilla' }).click()
  await expect(page.locator('.tt-strip')).toContainText('Toca la casilla a la que va Caballo')
  const start = server.items.find((i) => i.label === 'Caballo')!
  const [x0, y0] = [start.x as number, start.y as number]
  if (phone(info)) {
    // The sheet closes so the board is in front; a tap lands once it is gone.
    await expect(page.locator('.mantine-Drawer-overlay')).toHaveCount(0)
    const [tx, ty] = await squareAt(page, 47, x0, y0 + 1)
    await page.mouse.click(tx, ty)
  } else {
    await expect(board).toBeFocused()
    await page.keyboard.press('ArrowDown')
    await expect(page.getByRole('status').filter({ hasText: /^Casilla \d+, \d+/ })).toHaveCount(1)
    await page.keyboard.press('Enter')
  }
  await expect.poll(() => server.items.find((i) => i.label === 'Caballo')!.y).toBe(y0 + 1)
  expect(server.items.find((i) => i.label === 'Caballo')!.x).toBe(x0)

  // Delete removes it and offers an undo that puts it back.
  await horse.focus()
  await page.keyboard.press('Delete')
  await expect.poll(() => server.items.some((i) => i.label === 'Caballo')).toBe(false)
  await expect(board).toBeFocused()
  await page.locator('.tt-banner').getByRole('button', { name: 'Deshacer' }).click()
  await expect(board).toBeFocused()
  await expect.poll(() => server.items.some((i) => i.label === 'Caballo')).toBe(true)
  await expect(board.getByRole('button', { name: 'Caballo, oculta' })).toBeVisible()

  // Doors open with a tap and say so; the scene goes on the table.
  // Keyboard first (the zoom keys may cover a door on phones), then a tap.
  const door = doors.first()
  const fogOps = () => (server.scenes.at(-1)!.fog as { ops: unknown[] }).ops.length
  const opsBefore = fogOps()
  server.failNext = 'put_tabletop_items'
  await door.focus()
  await page.keyboard.press('Enter')
  const failed = page.getByRole('alert').filter({ hasText: 'Ese cambio no se guardó' })
  await expect(failed).toBeVisible()
  expect(fogOps()).toBe(opsBefore)
  await expect(doors.first()).toBeVisible()
  await failed.getByRole('button', { name: 'Reintentar' }).press('Enter')
  await expect(board).toBeFocused()
  await expect(board.getByRole('button', { name: /^Puerta abierta/ }).first()).toBeVisible()
  await expect.poll(fogOps).toBeGreaterThan(opsBefore)
  await expect(page.locator('.tt-banner')).toContainText('Puerta abierta: sus salas se ven')
  await page.getByRole('button', { name: phone(info) ? 'A la mesa' : 'Poner en la mesa' }).click()
  await expect(page.getByText('En la mesa', { exact: true })).toBeVisible()
  expect(server.live.scene_id).toBe(scene.id)
  await audit(page, 'main', '.tt-world')
  await expectTouchTargets(
    page.locator('.tt-editor'),
    '.tt-key:visible, .tt-tab:visible, .tt-zoom button:visible',
  )
  expect(errors).toEqual([])
})

test('RYT-145 the DM checks the public projection and its freshness before launch', async ({
  page,
}, info) => {
  const { server, combat } = await prepare(page)
  const sceneId = seedScene(server)
  combat.seedActive()
  // RYT-281: with a scene on the table, the section opens its map; the list has its own address.
  await page.goto(`./campaign/${campaignId}/tabletop`)
  await expect(page.getByRole('heading', { level: 1, name: 'Puente de Vado' })).toBeVisible()
  await page.getByRole('link', { name: 'Volver a las escenas' }).click()
  await expect(page.getByRole('heading', { name: 'Editar en este dispositivo' })).toBeVisible()
  const projection = page.getByRole('button', { name: 'Abrir pantalla para jugadores' })
  await projection.click()
  const dialog = page.getByRole('dialog', { name: 'Pantalla para jugadores' })
  const preview = dialog.getByRole('region', { name: 'Vista previa para jugadores' })
  await expect(preview).toContainText('Puente de Vado')
  await expect(preview).toContainText('Arin')
  await expect(preview).not.toContainText(/Ogro emboscado|Trampa|CD 15 para verla/)
  await expect(dialog.getByRole('status')).toHaveText('Los cambios pueden tardar en aparecer')
  await expectTouchTargets(dialog, 'button:visible, a:visible')
  await audit(page, '[role="dialog"]')
  await evidence(page, info, 'ryt-145-player-screen-preview')

  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  await page.context().setOffline(true)
  await expect(dialog.getByRole('status')).toHaveText('Vista desactualizada')
  await expect(dialog.getByRole('button', { name: 'Reintentar' })).toBeVisible()
  await expect(preview).toContainText('Puente de Vado')
  await expectTouchTargets(dialog, 'button:visible, a:visible')
  await audit(page, '[role="dialog"]')
  await capture(page, info.outputPath('ryt-145-player-screen-stale-150.png'), { fullPage: false })
  await page.context().setOffline(false)
  const launch = dialog.getByRole('link', { name: 'Abrir pantalla para jugadores en otra pestaña' })
  await expect(launch).toHaveAttribute(
    'href',
    `/rytta-dnd-app/campaign/${campaignId}/tabletop-table`,
  )
  await expect(launch).toHaveAttribute('target', '_blank')
  await page.keyboard.press('Escape')
  await expect(projection).toBeFocused()
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))

  await page.goto(`./campaign/${campaignId}/tabletop/${sceneId}`)
  await expect(page.locator('.tt-viewport')).toHaveClass(/tool-select/)
  await page.locator('.tt-viewport').focus()
  await page.keyboard.press('m')
  await expect(page.locator('.tt-viewport')).toHaveClass(/tool-measure/)
  await page.keyboard.press('f')
  await expect(page.locator('.tt-viewport')).toHaveClass(/tool-fog/)
})

test('RYT-075/076 the DM deletes a scene and chooses what the table shows', async ({
  page,
}, info) => {
  test.setTimeout(120_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const { server } = await prepare(page)
  seedScene(server)
  server.act('save_tabletop_scene', {
    target_campaign: campaignId,
    target_scene: null,
    expected_revision: null,
    request_id: 'cavern',
    fields: { name: 'Gran caverna', map_kind: 'blank', ground: 'stone', cols: 60, rows: 40 },
  })
  await page.goto(`./campaign/${campaignId}/tabletop?scenes`)
  await expect(page.getByRole('heading', { level: 1, name: 'Mesa' })).toBeVisible({
    timeout: 15_000,
  })
  // RYT-076: delete the scene on the table from its plate's menu, after a confirmation.
  const menu = page.getByRole('button', { name: 'Más opciones de Puente de Vado' })
  await menu.click()
  await page.getByRole('menuitem', { name: 'Borrar la escena' }).click()
  const confirm = page.getByRole('dialog', { name: '¿Borrar «Puente de Vado»?' })
  await expect(confirm).toContainText('los jugadores dejarán de verla')
  await expect(confirm).toContainText('No se puede deshacer.')
  // The safe choice holds the first focus.
  await expect(confirm.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await confirm.getByRole('button', { name: 'Cancelar' }).click()
  await expect(confirm).toHaveCount(0)
  // Kept: focus returns to that scene's menu.
  await expect(menu).toBeFocused()
  expect(server.scenes).toHaveLength(2)
  await menu.click()
  // The open menu passes axe (contrast of the danger item included). Mantine's menu carries a
  // focus sentinel (an empty presentation div) that axe reads as a menu child: that rule only.
  const menuAudit = await new AxeBuilder({ page })
    .include('[role="menu"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .disableRules(['aria-required-children'])
    .analyze()
  expect(menuAudit.violations).toEqual([])
  await page.getByRole('menuitem', { name: 'Borrar la escena' }).click()
  await expect(confirm).toBeVisible()
  await audit(page, '[role="dialog"]')
  await capture(page, info.outputPath('delete-confirm.png'))
  await confirm.getByRole('button', { name: 'Borrar la escena' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(menu).toHaveCount(0)
  expect(server.scenes.map((s) => s.name)).toEqual(['Gran caverna'])
  expect(server.live.scene_id).toBeNull()
  await expect(
    page.getByRole('status').filter({ hasText: 'Escena «Puente de Vado» borrada.' }),
  ).toHaveCount(1)
  await expect(page.getByRole('button', { name: 'Nueva escena' })).toBeFocused()

  // RYT-075: prepare what the table will show before the scene goes on it: tap the frame's tab,
  // then the square to centre it on (the alternative to dragging it).
  await page
    .getByRole('button', { name: /Gran caverna/ })
    .first()
    .click()
  await expect(page.getByRole('heading', { level: 1, name: 'Gran caverna' })).toBeVisible()
  // A 32-inch screen at 1920 × 1080 holds 27 × 15 one-inch squares.
  const [fc, fr] = [27, 15]
  await page.locator('.tt-frame-handle').click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Toca la casilla donde centrar la mesa' }),
  ).toHaveCount(1)
  // The wait shows in words too, with a way out that needs no keyboard.
  const strip = page.locator('.tt-strip')
  await expect(strip).toContainText('Toca la casilla donde centrar la mesa')
  await expect(strip.getByRole('button', { name: 'Cancelar' })).toBeVisible()
  await capture(page, info.outputPath('frame-wait.png'))
  const [sx, sy] = await squareAt(page, 60, 40, 28)
  await page.mouse.click(sx, sy)
  // Centred on that square, kept inside the map, its edges on whole squares.
  const axis = (c: number, size: number, total: number) =>
    Math.min(Math.max(Math.round(c - size / 2), 0), total - size) + size / 2
  const expected = [axis(40.5, fc, 60), axis(28.5, fr, 40)]
  await page.getByRole('button', { name: phone(info) ? 'A la mesa' : 'Poner en la mesa' }).click()
  await expect.poll(() => server.live.scene_id).not.toBeNull()
  expect([server.live.view_x, server.live.view_y]).toEqual(expected)
  if (!phone(info)) {
    // On the table, dragging the tab moves what the table shows.
    // Measured once the board has settled (putting the scene on the table changes the header).
    const [ax, ay] = await squareAt(page, 60, 0, 0)
    const [bx, by] = await squareAt(page, 60, 10, 10)
    const tab = (await page.locator('.tt-frame-tab').boundingBox())!
    await page.mouse.move(tab.x + tab.width / 2, tab.y + tab.height / 2)
    await page.mouse.down()
    await page.mouse.move(tab.x + tab.width / 2 - (bx - ax), tab.y + tab.height / 2 - (by - ay), {
      steps: 6,
    })
    await page.mouse.up()
    await expect.poll(() => server.live.view_x).toBe(expected[0]! - 10)
    expect(server.live.view_y).toBe(expected[1]! - 10)
  }
  expect(errors).toEqual([])
})

test('RYT-065 a Dungeon Alchemist export arrives with its grid, doors and fog areas', async ({
  page,
}, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const { server } = await prepare(page)
  await page.goto(`./campaign/${campaignId}/tabletop`)
  await expect(page.getByRole('heading', { level: 1, name: 'Mesa' })).toBeVisible({
    timeout: 15_000,
  })
  // A 10 × 6 export at 72 px a square: two rooms, a door between them, a window.
  const image = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 720
    c.height = 432
    const x = c.getContext('2d')!
    x.fillStyle = '#6e665c'
    x.fillRect(0, 0, 720, 432)
    return c.toDataURL('image/png').split(',')[1]
  })
  const wall = (points: number[][]) => points.map(([x, y]) => ({ x, y }))
  const file = {
    format: 0.3,
    resolution: { map_origin: { x: 0, y: 0 }, map_size: { x: 10, y: 6 }, pixels_per_grid: 72 },
    line_of_sight: [
      wall([
        [1, 1],
        [9, 1],
        [9, 5],
        [1, 5],
        [1, 1],
      ]),
      wall([
        [5, 1],
        [5, 2.5],
      ]),
      wall([
        [5, 3.5],
        [5, 5],
      ]),
    ],
    portals: [
      {
        position: { x: 5, y: 3 },
        bounds: wall([
          [5, 2.5],
          [5, 3.5],
        ]),
        rotation: 1.5708,
        closed: true,
        freestanding: false,
      },
      {
        position: { x: 3, y: 1 },
        bounds: wall([
          [2.5, 1],
          [3.5, 1],
        ]),
        rotation: 0,
        closed: false,
        freestanding: false,
      },
    ],
    lights: [],
    image,
  }
  await page.getByRole('button', { name: 'Nueva escena' }).click()
  await page.getByRole('button', { name: /Subir un mapa/ }).click()
  const dialog = page.getByRole('dialog', { name: 'Subir un mapa' })
  await expectArtPrompt(dialog, page, /^Battle map [^]*top-down/)
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'Taberna del Cruce.dd2vtt',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(JSON.stringify(file)),
  })
  await expect(
    dialog.getByText('10 × 6 casillas de 72 píxeles · 1 puerta · 3 áreas de niebla', {
      exact: false,
    }),
  ).toBeVisible()
  // The grid comes from the file: no squares-across or offset fields to fill in.
  await expect(dialog.getByLabel('Desplazamiento horizontal de la cuadrícula (px)')).toHaveCount(0)
  await expect(dialog.getByLabel('Nombre de la escena')).toHaveValue('Taberna del Cruce')
  await evidence(page, info, 'uvtt')
  await audit(page, '[role="dialog"]')
  await dialog.getByRole('button', { name: 'Crear la escena' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Taberna del Cruce' })).toBeVisible({
    timeout: 20_000,
  })
  const scene = server.scenes.at(-1)!
  expect(scene).toMatchObject({
    map_kind: 'upload',
    cols: 10,
    rows: 6,
    cell_px: 72,
    fog_enabled: true,
  })
  expect((scene.rooms as unknown[]).length).toBe(3)
  const doors = server.items.filter((i) => i.kind === 'door')
  expect(doors).toHaveLength(1)
  expect(doors[0]).toMatchObject({ x: 5, y: 3, rotation: 90 })
  expect(((doors[0]!.data as { rooms: string[] }).rooms ?? []).length).toBe(2)
  expect(errors).toEqual([])
})

test('RYT-055 the table screen shows only what the table may see', async ({ page }, info) => {
  test.setTimeout(90_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const { server } = await prepare(page)
  const sceneId = seedScene(server)
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  const start = page.getByRole('dialog', { name: 'Pantalla de mesa' })
  await expect(start).toBeVisible({ timeout: 15_000 })
  await audit(page)
  await start.getByRole('button', { name: 'Empezar' }).click()
  await expect(start).toHaveCount(0)
  // The table projection: the visible token and the campfire; no hidden ogre, note, event or secret door.
  const table = page.locator('.tt-table')
  await expect(table.locator('.tt-token', { hasText: 'Centinela' })).toBeVisible()
  await expect(table.locator('.tt-token', { hasText: 'Ogro emboscado' })).toHaveCount(0)
  await expect(table.locator('.tt-pin')).toHaveCount(0)
  await expect(table.locator('.tt-door')).toHaveCount(0)
  await expect(table.locator('.tt-fog.is-opaque')).toHaveCount(1)
  await expect(page.getByRole('status').filter({ hasText: /./ })).toContainText('Puente de Vado')
  const ruler = page.getByRole('button', { name: 'Regla', exact: true })
  await ruler.click()
  const surface = table.locator('.tt-table-measure')
  await expect(surface).toBeFocused()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(surface.locator('.tt-tape-feet')).toHaveText('3 m')
  await expect(table.locator('.tt-table-distance')).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(ruler).toBeFocused()
  // The calibrated square: 32-inch 1080p with one-inch bases is about 68.8 CSS pixels at 1×.
  const token = (await table.locator('.tt-token', { hasText: 'Centinela' }).boundingBox())!
  expect(token.width).toBeGreaterThan(60)
  expect(token.width).toBeLessThan(76)
  // Firing the event reveals the ford and the ogre; a story card and a shared measure appear.
  const event = server.items.find((i) => i.kind === 'event')!
  server.act('fire_tabletop_event', {
    target_campaign: campaignId,
    target_item: event.id,
    reset: false,
    request_id: 'fire',
  })
  const card = server.act('save_tabletop_card', {
    target_campaign: campaignId,
    target_card: null,
    request_id: 'card',
    fields: {
      title: 'El vado',
      body: 'El agua corre fría bajo el puente.\n\nAlgo se mueve entre los juncos.',
    },
  }) as { id: string }
  server.act('set_tabletop_live', {
    target_campaign: campaignId,
    request_id: 'show',
    patch: {
      card_id: card.id,
      measure: {
        points: [
          [4.5, 4.5],
          [7.5, 6.5],
        ],
      },
    },
  })
  await expect(table.locator('.tt-token', { hasText: 'Ogro emboscado' })).toBeVisible({
    timeout: 10_000,
  })
  const plate = page.getByRole('region', { name: 'Historia en la mesa' })
  await expect(plate.getByRole('heading', { name: 'El vado' })).toBeVisible()
  await expect(table.locator('.tt-tape-feet')).toHaveText('4,5 m')
  await evidence(page, info, 'table')
  void sceneId
  expect(errors).toEqual([])
})

test('RYT-055 Players read the scene on the table only while the module is open', async ({
  page,
}, info) => {
  test.setTimeout(90_000)
  const { server } = await prepare(page, ['party', 'tabletop'], true)
  seedScene(server)
  await page.goto(`./campaign/${campaignId}/tabletop`)
  await expect(page.getByRole('heading', { level: 1, name: 'Puente de Vado' })).toBeVisible({
    timeout: 15_000,
  })
  const board = page.getByLabel('Mapa de Puente de Vado')
  await expect(board.locator('.tt-token', { hasText: 'Centinela' })).toBeVisible()
  await expect(board.locator('.tt-token', { hasText: 'Ogro emboscado' })).toHaveCount(0)
  await expect(board.locator('.tt-pin')).toHaveCount(0)
  // RYT-113: a Player reads the Player projection (the own token keeps its name under an alias).
  expect(
    server.calls.filter((c) => c.method === 'get_tabletop').every((c) => c.body.as_table === false),
  ).toBe(true)
  // RYT-085: the board and its zoom stack fit the viewport (above the phone bottom bar). On a phone
  // the board is the page (RYT-132, phone-map.spec.ts), so the page layout is checked from 820px up.
  if (!phone(info)) await expectBoardFits(page)
  // A private measure: the switch, then a drag (a round key on the phone map).
  if (phone(info)) {
    await zoomOutPhoneMap(page)
    await page.getByRole('button', { name: 'Medir' }).click()
  } else await page.getByLabel('Medir').check()
  const world = (await page.locator('.tt-world').boundingBox())!
  const sq = world.width / 20
  await page.mouse.move(world.x + 3.5 * sq, world.y + 3.5 * sq)
  await page.mouse.down()
  await page.mouse.move(world.x + 10.5 * sq, world.y + 3.5 * sq, { steps: 6 })
  await page.mouse.up()
  await expect(page.locator('.tt-readout-feet')).toHaveText('10,5 m')
  await audit(page, 'main', '.tt-world')
  void playerId
})

test('RYT-113 a teammate under a table alias shows only the alias on the Player map', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const { server } = await prepare(page, ['party', 'tabletop'], true, {
    [beaId]: 'Encapuchada',
    [characterId]: 'Máscara',
  })
  const sceneId = seedScene(server)
  server.act('put_tabletop_items', {
    target_campaign: campaignId,
    target_scene: sceneId,
    request_id: 'party',
    items: [
      { kind: 'token', x: 5, y: 2, label: 'Arin', character_id: characterId, data: {} },
      { kind: 'token', x: 7, y: 2, label: 'Bea', character_id: beaId, data: { srd_id: 'acolyte' } },
    ],
  })
  await page.goto(`./campaign/${campaignId}/tabletop`)
  const board = page.getByLabel('Mapa de Puente de Vado')
  await expect(board.locator('.tt-token', { hasText: 'Encapuchada' })).toBeVisible({
    timeout: 15_000,
  })
  // The own token keeps its name for its Player; the teammate's real name never arrives.
  await expect(board.locator('.tt-token', { hasText: 'Arin' })).toBeVisible()
  await expect(board.locator('.tt-token', { hasText: 'Máscara' })).toHaveCount(0)
  await expect(board.locator('.tt-token', { hasText: 'Bea' })).toHaveCount(0)
  const masked = board.locator('.tt-token', { hasText: 'Encapuchada' })
  await expect(masked.locator('img')).toHaveCount(0)
  await audit(page, 'main', '.tt-world')
  expect(errors).toEqual([])
})

test('RYT-055 the tabletop stays closed to Players until the DM opens it', async ({ page }) => {
  await prepare(page, ['party'], true)
  await page.goto(`./campaign/${campaignId}/tabletop`)
  await expect(page.getByText('El DM aún no ha abierto la mesa.')).toBeVisible({ timeout: 15_000 })
})

test('RYT-086 the Player board fits below a scene title that wraps', async ({ page }, info) => {
  test.skip(phone(info), 'The phone map has no page head: the board is the page (RYT-132).')
  const { server } = await prepare(page, ['party', 'tabletop'], true)
  const name = 'La Cripta del Rey Hechicero bajo las Colinas de Ceniza y el Puente Roto'
  seedScene(server, name)
  await page.goto(`./campaign/${campaignId}/tabletop`)
  const title = page.getByRole('heading', { level: 1, name })
  await expect(title).toBeVisible({ timeout: 15_000 })
  // The title wraps on phones and tablets; the board takes the room that is left.
  if (size(info) !== 'desktop') expect((await title.boundingBox())!.height).toBeGreaterThan(60)
  await expectBoardFits(page)
})

/** The phone map opens close on the own token (RYT-132); a measure across seven squares needs the
 * whole map in view, so zoom out with the wheel first. */
async function zoomOutPhoneMap(page: Page) {
  const box = (await page.locator('.tt-viewport').boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.wheel(0, 900)
  await expect
    .poll(async () => (await page.locator('.tt-world').boundingBox())!.width)
    .toBeLessThan(box.width)
}

/** The Player board and its zoom stack end above the phone bottom bar, or inside the viewport. */
async function expectBoardFits(page: Page) {
  const fit = await page.evaluate(() => {
    const frame = document.querySelector('.tt-player-board')!.getBoundingClientRect()
    const zoom = document.querySelector('.tt-zoom')!.getBoundingClientRect()
    const bar = document.querySelector('.bottom-nav')?.getBoundingClientRect()
    const limit = bar && bar.height > 0 ? bar.top : innerHeight
    return { frame: frame.bottom, zoom: zoom.bottom, limit }
  })
  expect(fit.frame).toBeLessThanOrEqual(fit.limit)
  expect(fit.zoom).toBeLessThanOrEqual(fit.limit)
}

/**
 * RYT-281: preparing, a wide screen keeps the panels' keys beside the map; playing, and on a phone, they
 * wait with the other tools under "Más".
 */
async function openPanel(page: Page, info: TestInfo, name: string, more = 'Más herramientas') {
  const tab = page.locator('.tt-dock .tt-tab', { hasText: name })
  if (await tab.count()) {
    if ((await tab.getAttribute('aria-expanded')) !== 'true') await tab.click()
  } else {
    await page.locator('.tt-kit').getByRole('button', { name: more }).click()
    await page.getByRole('menuitem', { name, exact: true }).click()
  }
  return phone(info)
    ? page.getByRole('dialog', { name })
    : page.getByRole('region', { name, exact: true })
}
async function closePanel(page: Page, info: TestInfo) {
  if (!phone(info)) return
  // Choosing a prop closes the sheet by itself; Escape on the board would change the tool.
  await page.waitForTimeout(300)
  if (await page.getByRole('dialog').count()) await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
}
/** The centre of a square on the board, in page pixels. */
async function squareAt(page: Page, cols: number, x: number, y: number) {
  // The board refits when the option strip changes height: wait until its box stops moving.
  const world = page.locator('.tt-viewport .tt-world')
  let box = (await world.boundingBox())!
  await expect
    .poll(async () => {
      await page.waitForTimeout(150)
      const next = (await world.boundingBox())!
      const still =
        Math.abs(next.x - box.x) + Math.abs(next.y - box.y) + Math.abs(next.width - box.width) < 0.5
      box = next
      return still
    })
    .toBe(true)
  const size = box.width / cols
  return [box.x + (x + 0.5) * size, box.y + (y + 0.5) * size] as const
}

test('RYT-266 the picture of a story card leaves its place on the phone', async ({
  page,
}, info) => {
  const { server } = await prepare(page)
  const sceneId = seedScene(server)
  const uploads: { url: string; body: Buffer }[] = []
  await page.route('**/storage/v1/object/tabletop-media/**', async (route) => {
    const request = route.request()
    if (request.method() !== 'POST') return route.fallback()
    uploads.push({ url: request.url(), body: request.postDataBuffer() ?? Buffer.alloc(0) })
    return route.fulfill({ json: { Key: 'tabletop-media/card' } })
  })
  await page.goto(`./campaign/${campaignId}/tabletop/${sceneId}`)
  const panel = await openPanel(page, info, 'Historia')
  await panel.getByRole('button', { name: 'Nueva carta de historia' }).click()
  await panel.getByLabel('Título').fill('La casa')
  await panel.locator('input[type="file"]').setInputFiles({
    name: 'puerta de casa.jpg',
    mimeType: 'image/jpeg',
    buffer: await photoWithPlace(page),
  })
  await panel.getByRole('button', { name: 'Guardar la carta' }).click()
  await expect.poll(() => uploads.length).toBe(1)
  expect(uploads[0]!.body.length).toBeGreaterThan(100)
  for (const trace of photoTraces) expect(uploads[0]!.body.includes(trace), trace).toBe(false)
  expect(uploads[0]!.url).not.toContain('casa')
})

test('RYT-056–062 story cards, audio, props, areas, fog and events from the editor', async ({
  page,
}, info) => {
  test.setTimeout(150_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const { server } = await prepare(page)
  const showing = await showingFixture(page)
  const sceneId = seedScene(server)
  await page.goto(`./campaign/${campaignId}/tabletop/${sceneId}`)
  await expect(page.getByRole('heading', { level: 1, name: 'Puente de Vado' })).toBeVisible({
    timeout: 15_000,
  })
  await expect(page.getByText('En la mesa', { exact: true })).toBeVisible()

  // Story: write a card and show it to the table (RYT-266): a show like any other, not the map's plate.
  let panel = await openPanel(page, info, 'Historia')
  await panel.getByRole('button', { name: 'Nueva carta de historia' }).click()
  await panel.getByLabel('Título').fill('Llegada al vado')
  await expectArtPrompt(panel, page, /^Story card illustration .*"Llegada al vado"/)
  await panel.getByLabel('Texto para leer en voz alta').fill('Las ranas callan de golpe.')
  await panel.getByRole('button', { name: 'Guardar la carta' }).click()
  await expect(panel.getByRole('button', { name: 'Mostrar: Llegada al vado' })).toBeVisible()
  await evidence(page, info, 'story')
  await expectTouchTargets(panel, 'button:visible')
  await panel.getByRole('button', { name: 'Mostrar: Llegada al vado' }).click()
  const send = page.getByRole('dialog', { name: 'Mostrar a', exact: true })
  await send.getByRole('button', { name: /^Mostrar/ }).click()
  await expect.poll(() => showing.sent('show_to_table').length).toBe(1)
  expect(showing.sent('show_to_table')[0]!.body.what).toMatchObject({
    kind: 'card',
    content: { title: 'Llegada al vado', body: 'Las ranas callan de golpe.' },
  })
  await expect(send).toHaveCount(0)
  expect(server.live.card_id).toBeNull()
  await closePanel(page, info)
  // The strip lies over the top of the board, whose squares are tapped below.
  const strip = page.getByRole('region', { name: 'Mostrando' })
  await expect(strip).toBeVisible()
  // A press as it comes was meant for what was there before.
  await page.waitForTimeout(500)
  await strip.getByRole('button', { name: 'Dejar de mostrar' }).click()
  await expect(strip).toHaveCount(0)

  // Audio: a synthesized ambience and an effect, played by the table.
  panel = await openPanel(page, info, 'Sonido')
  await panel.locator('label', { hasText: 'Lluvia' }).click()
  await expect(panel.getByText('Suena en la mesa: Lluvia')).toBeVisible()
  expect(server.live).toMatchObject({ ambience: 'rain', playing: true })
  await panel.getByRole('button', { name: 'Trueno' }).click()
  await expect.poll(() => (server.live.sound as { key: string } | null)?.key).toBe('thunder')
  await audit(page, phone(info) ? '[role="dialog"]' : '.tt-dock')
  await expectTouchTargets(panel, 'button:visible, label.bst-tile')
  await evidence(page, info, 'audio')
  await closePanel(page, info)

  // Props: find one in the library and place it with a tap.
  panel = await openPanel(page, info, 'Objetos')
  await panel.getByLabel('Buscar objetos').fill('barril')
  await panel.getByRole('button', { name: 'Barril' }).click()
  await closePanel(page, info)
  await expect(page.locator('.tt-viewport')).toHaveClass(/tool-prop/)
  const [px, py] = await squareAt(page, 20, 1, 10)
  await page.mouse.click(px, py)
  await expect
    .poll(() => server.items.filter((i) => i.kind === 'prop' && i.data.prop === 'barrel').length)
    .toBe(1)
  // RYT-077: the placing bar turns the prop; a translucent preview shows where it goes.
  const placing = page.getByRole('group', { name: 'Colocando Barril' })
  await expect(placing).toBeVisible()
  await placing.getByRole('button', { name: 'Girar a la derecha' }).click()
  await expect(placing).toContainText('90°')
  await placing.getByRole('button', { name: 'Otra versión' }).click()
  const [gx, gy] = await squareAt(page, 20, 4, 6)
  if (!phone(info)) {
    await page.mouse.move(gx, gy)
    await expect(page.locator('.tt-prop-ghost')).toHaveCount(1)
    // R turns it again from the keyboard; Shift+R turns it back.
    await page.keyboard.press('r')
    await expect(placing).toContainText('180°')
    await page.keyboard.press('Shift+R')
    await expect(placing).toContainText('90°')
    await capture(page, info.outputPath('prop-ghost.png'))
  }
  await page.mouse.click(gx, gy)
  await expect
    .poll(
      () =>
        server.items.filter(
          (i) => i.kind === 'prop' && i.data.prop === 'barrel' && i.rotation === 90,
        ).length,
    )
    .toBe(1)

  // Areas: a 20-foot sphere left on the map lists the tokens it catches.
  await page.keyboard.press('a')
  // The option strip changes height with the tool: measure the board after it settles.
  await expect(page.locator('.tt-strip').getByText('Esfera')).toBeVisible()
  // The area options never widen the page (phones scroll the strip itself).
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  )
  const [ax, ay] = await squareAt(page, 20, 4, 4)
  await page.mouse.click(ax, ay)
  await expect(page.locator('.tt-placebar .tt-caught-title')).toHaveText(/\d+ fichas? en el área/)
  await page.getByRole('button', { name: 'Dejar en el mapa' }).click()
  await expect.poll(() => server.items.filter((i) => i.kind === 'area').length).toBe(1)
  // A lasting area is an item: its origin seal takes focus, Delete removes it, Undo restores it.
  await page.keyboard.press('v')
  const seal = page.getByRole('button', { name: /^Área: / })
  await seal.focus()
  await page.keyboard.press('Enter')
  await expect(
    (phone(info)
      ? page.getByRole('dialog', { name: 'Selección' })
      : page.locator('.tt-inspector')
    ).getByText('Área', { exact: true }),
  ).toBeVisible()
  if (phone(info)) await page.getByRole('button', { name: 'Cerrar', exact: true }).click()
  await seal.focus()
  await page.keyboard.press('Delete')
  await expect.poll(() => server.items.filter((i) => i.kind === 'area').length).toBe(0)
  await page.locator('.tt-banner').getByRole('button', { name: 'Deshacer' }).click()
  await expect.poll(() => server.items.filter((i) => i.kind === 'area').length).toBe(1)

  // Fog: reveal the room under a tap.
  await page.keyboard.press('f')
  await expect(page.locator('.tt-strip').getByText('Sala', { exact: true })).toBeVisible()
  const [fx, fy] = await squareAt(page, 20, 3, 3)
  await page.mouse.click(fx, fy)
  await expect.poll(() => server.scenes[0]!.fog.ops.length).toBe(1)

  // Events: reach the pin by keyboard and fire it.
  await page.keyboard.press('v')
  const pin = page.getByRole('button', { name: 'Evento: Emboscada' })
  await pin.focus()
  await page.keyboard.press('Enter')
  const inspector = phone(info)
    ? page.getByRole('dialog', { name: 'Selección' })
    : page.locator('.tt-inspector')
  await inspector.getByRole('button', { name: 'Activar el evento' }).click()
  await expect(inspector.getByText('Activado', { exact: true })).toBeVisible()
  await expect.poll(() => server.items.find((i) => i.kind === 'event')!.data.fired).toBe(true)
  await evidence(page, info, 'event')

  // A write that fails says so over the board; trying again succeeds once the server answers.
  server.failNext = 'put_tabletop_items'
  if (phone(info)) {
    await page.getByRole('button', { name: 'Cerrar', exact: true }).click()
    // Letters work once focus is back in the editor, after the drawer has gone.
    await expect(page.getByRole('dialog')).toHaveCount(0)
  } else await inspector.getByRole('button', { name: 'Cerrar la selección' }).click()
  await page.keyboard.press('p')
  await expect(page.locator('.tt-strip')).toContainText('Barril')
  const props = server.items.filter((i) => i.kind === 'prop').length
  // A square that no panel covers, at any width.
  const [bx, by] = await squareAt(page, 20, 6, 9)
  await page.mouse.click(bx, by)
  const alert = page.getByRole('alert').filter({ hasText: 'Ese cambio no se guardó' })
  await expect(alert).toBeVisible()
  expect(server.items.filter((i) => i.kind === 'prop').length).toBe(props)
  await alert.getByRole('button', { name: 'Reintentar' }).click()
  await expect.poll(() => server.items.filter((i) => i.kind === 'prop').length).toBe(props + 1)
  await expect(alert).toHaveCount(0)
  expect(errors).toEqual([])
})

test('RYT-101 the DM places a party character and grants map actions without an encounter', async ({
  page,
}, info) => {
  const { server } = await prepare(page, ['party', 'tabletop'])
  const id = seedScene(server)
  await page.goto(`./campaign/${campaignId}/tabletop/${id}`)
  await openPanel(page, info, 'Fichas')
  const party = page.getByRole('region', { name: 'Grupo' })
  await expect(party).toBeVisible()
  if (process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `docs/evidence/RYT-101/party-${size(info)}.png` })
  await party.getByRole('button', { name: 'Colocar Arin' }).click()
  await expect(page.locator('.tt-viewport')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect.poll(() => server.items.filter((i) => i.character_id === characterId).length).toBe(1)
  const token = page.locator('.tt-token').filter({ hasText: 'Arin' })
  await token.focus()
  await token.press('Enter')
  const allowTorch = page.getByRole('checkbox', { name: 'Encender antorcha' })
  await allowTorch.click()
  await expect(allowTorch).toBeChecked()
  await expect
    .poll(() => server.items.find((i) => i.character_id === characterId)?.data.map_actions)
    .toEqual(['torch'])
})

test('RYT-101 pointer ruler, door and five-foot area controls', async ({ page }, info) => {
  await chooseUnit(page, 'ft')
  const { server } = await prepare(page)
  const id = seedScene(server)
  await page.goto(`./campaign/${campaignId}/tabletop/${id}`)
  const board = page.locator('.tt-viewport')
  await expect(board).toBeVisible()
  await board.focus()
  await page.keyboard.press('m')
  await expect(page.getByRole('radio', { name: 'Medir' })).toHaveAttribute('aria-checked', 'true')
  const world = await page.locator('.tt-world').boundingBox()
  const square = world!.width / 20
  const x = world!.x + square * 3.5,
    y = world!.y + square * 3.5
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + square * 3, y, { steps: 6 })
  await page.mouse.up()
  await expect(page.locator('.tt-readout-feet')).toHaveText('15 pies')
  await expect(page.locator('.tt-readout-squares')).toHaveText('3 casillas')
  await board.focus()
  await page.keyboard.press('v')
  const door = board.locator('.tt-door')
  await door.focus()
  await door.click()
  await expect.poll(() => server.items.find((i) => i.kind === 'door')?.data.state).toBe('open')
  await board.focus()
  await page.keyboard.press('a')
  const radius = page.getByRole('textbox', { name: 'Radio (pies)', exact: true })
  await expect(radius).toBeVisible()
  const initial = Number(await radius.inputValue())
  await page.getByRole('button', { name: 'Sumar a Radio (pies)', exact: true }).click()
  await expect(radius).toHaveValue(String(initial + 5))
  await page.getByRole('button', { name: 'Restar a Radio (pies)', exact: true }).click()
  await expect(radius).toHaveValue(String(initial))
  if (process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `docs/evidence/RYT-101/map-tools-${size(info)}.png` })
})

for (const [unit, first, second, radiusLabel, step, typed] of [
  ['m', '4,5 m', '3 casillas', 'Radio (metros)', 1.5, '10,5'],
  ['ft', '15 pies', '3 casillas', 'Radio (pies)', 5, '35'],
  ['sq', '3 casillas', '4,5 m', 'Radio (casillas)', 1, '7'],
] as const)
  test(`RYT-262 the map reads and takes distances in ${unit}, and keeps feet and squares`, async ({
    page,
  }, info) => {
    await chooseUnit(page, unit)
    const { server } = await prepare(page)
    const id = seedScene(server)
    await page.goto(`./campaign/${campaignId}/tabletop/${id}`)
    const board = page.locator('.tt-viewport')
    await expect(board).toBeVisible()
    await board.focus()
    await page.keyboard.press('m')
    const world = await page.locator('.tt-world').boundingBox()
    const square = world!.width / 20
    const [x, y] = [world!.x + square * 3.5, world!.y + square * 3.5]
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + square * 3, y, { steps: 6 })
    await page.mouse.up()
    // The chosen unit first; squares second, or the language's own unit when squares are the choice.
    await expect(page.locator('.tt-readout-feet')).toHaveText(first)
    await expect(page.locator('.tt-readout-squares')).toHaveText(second)
    await expect(page.locator('.tt-tape-feet')).toHaveText(first)
    await expect(page.locator('.tt-tape-squares')).toHaveText(second)
    await expect(page.getByRole('status').filter({ hasText: `${first}, ${second}.` })).toHaveCount(
      1,
    )

    // An area's size takes the reader's unit, one square a step.
    await board.focus()
    await page.keyboard.press('a')
    const radius = page.getByRole('textbox', { name: radiusLabel, exact: true })
    await expect(radius).toBeVisible()
    const number = (text: string) => Number(text.replace(',', '.'))
    const initial = number(await radius.inputValue())
    await page.getByRole('button', { name: `Sumar a ${radiusLabel}`, exact: true }).click()
    expect(number(await radius.inputValue())).toBeCloseTo(initial + step, 5)
    await page.getByRole('button', { name: `Restar a ${radiusLabel}`, exact: true }).click()
    expect(number(await radius.inputValue())).toBeCloseTo(initial, 5)

    // The sight range is typed in the unit and stored in squares: 35 ft, 10,5 m and 7 squares agree.
    await openPanel(page, info, 'Escena', 'Más herramientas')
    await page.getByRole('switch', { name: 'Visión del grupo' }).click()
    const vision = page.getByRole('textbox', {
      name: `Alcance de visión (${unit === 'm' ? 'metros' : unit === 'ft' ? 'pies' : 'casillas'})`,
    })
    await vision.focus()
    await vision.press('ControlOrMeta+a')
    await vision.pressSequentially(typed, { delay: 80 })
    await vision.press('Enter')
    await expect
      .poll(() => (server.scenes[0]!.visibility as { radius: number } | undefined)?.radius)
      .toBe(7)
    await expect(vision).toHaveValue(typed)
  })

test('RYT-262 the ruler on the DM and Player screens follows English feet', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('rytta-language', 'en'))
  const { server } = await prepare(page)
  const id = seedScene(server)
  await page.goto(`./campaign/${campaignId}/tabletop/${id}`)
  const board = page.locator('.tt-viewport')
  await expect(board).toBeVisible()
  await board.focus()
  await page.keyboard.press('m')
  const world = await page.locator('.tt-world').boundingBox()
  const square = world!.width / 20
  const [x, y] = [world!.x + square * 3.5, world!.y + square * 3.5]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + square * 3, y + square * 2, { steps: 6 })
  await page.mouse.up()
  await expect(page.locator('.tt-readout-feet')).toHaveText('15 ft')
  await expect(page.locator('.tt-readout-squares')).toHaveText('3 squares')
  await expect(page.getByRole('status').filter({ hasText: '15 ft, 3 squares.' })).toHaveCount(1)
})

test('RYT-101 Player measures seven squares by drag, touch and keyboard', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'identity-desktop', 'Player phone and tablet use touch.')
  const { server } = await prepare(page, ['party', 'combat', 'tabletop'], true)
  seedScene(server)
  const own = server.items.find((item) => item.kind === 'token' && !item.hidden)!
  own.controllable = true
  const other = server.items.find((item) => item.kind === 'token' && item.hidden)!
  other.hidden = false
  server.scenes[0]!.visibility = {
    vision: true,
    lighting: true,
    radius: 12,
    explored: [],
    visible: [],
    lit: [],
    bright: [],
  }
  await page.goto(`./campaign/${campaignId}/tabletop`)
  await expect(page.locator('.tt-world .tt-token')).toHaveCount(2)
  const outlines = page.locator('.tt-own-token-outlines > g')
  await expect(outlines).toHaveCount(1)
  await expect(outlines).toHaveAttribute('transform', 'translate(4.5 4.5)')
  const measure = phone(info)
    ? page.getByRole('button', { name: 'Medir' })
    : page.getByRole('switch', { name: 'Medir' })
  if (phone(info)) {
    await zoomOutPhoneMap(page)
    await measure.click()
  } else await measure.check()
  const board = page.getByRole('application')
  const readout = page.locator('.tt-player-tools .tt-readout-feet, .tt-pm-chip .tt-readout-feet')
  const clear = page.getByRole('button', { name: 'Borrar la medida' })
  const [x, y] = await squareAt(page, 20, 3, 3)
  const [endX] = await squareAt(page, 20, 10, 3)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(endX, y, { steps: 7 })
  await page.mouse.up()
  await expect(readout).toHaveText('10,5 m')
  await clear.click()
  await page.touchscreen.tap(x, y)
  await page.touchscreen.tap(endX, y)
  await expect(readout).toHaveText('10,5 m')
  await clear.click()
  await board.focus()
  await page.keyboard.press('Enter')
  for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  await expect(readout).toHaveText('10,5 m')
  await page.keyboard.press('Escape')
  await expect(measure).toBeFocused()
})

for (const language of ['es', 'en'])
  for (const theme of ['default', 'parchment']) {
    test(`RYT-101 shared light controls ${language} ${theme}`, async ({ page }, info) => {
      test.skip(
        info.project.name === 'identity-desktop' ||
          (info.project.name === 'identity-tablet' && (language !== 'es' || theme !== 'default')),
        'Full matrix at 390px',
      )
      const { server } = await prepare(page)
      await page.addInitScript(
        ({ language, theme }) => {
          localStorage.setItem('rytta-language', language)
          localStorage.setItem('rytta-theme', theme)
        },
        { language, theme },
      )
      const id = seedScene(server)
      await page.goto(`./campaign/${campaignId}/tabletop/${id}`)
      await expect(page.locator('.tt-viewport')).toBeVisible()
      await openPanel(
        page,
        info,
        language === 'es' ? 'Escena' : 'Scene',
        language === 'es' ? 'Más herramientas' : 'More tools',
      )
      const vision = page.getByRole('switch', {
        name: language === 'es' ? 'Visión del grupo' : 'Party vision',
      })
      await vision.click()
      await expect
        .poll(() => (server.scenes[0]!.visibility as { vision: boolean } | undefined)?.vision)
        .toBe(true)
      const radius = page.getByRole('textbox', {
        name: language === 'es' ? 'Alcance de visión (metros)' : 'Sight range (feet)',
      })
      await radius.focus()
      await radius.press('ControlOrMeta+a')
      // 120 feet, written in the reader's unit: 36 m in Spanish.
      await radius.pressSequentially(language === 'es' ? '36' : '120', { delay: 100 })
      await expect(radius).toHaveValue(language === 'es' ? '36' : '120')
      await radius.press('Enter')
      await expect.poll(() => (server.scenes[0]!.visibility as { radius: number }).radius).toBe(24)
      const lighting = page.getByRole('switch', {
        name: language === 'es' ? 'Iluminación' : 'Lighting',
        exact: true,
      })
      await lighting.click()
      await expect
        .poll(() => (server.scenes[0]!.visibility as { lighting: boolean } | undefined)?.lighting)
        .toBe(true)
      await audit(page, 'body', '.tt-world')
      if (process.env.RYT_EVIDENCE)
        await page.screenshot({
          path: `docs/evidence/RYT-101/settings-${size(info)}-${theme}-${language}.png`,
        })
      if (phone(info)) await page.keyboard.press('Escape')
      const token = server.items.find((i) => i.kind === 'token' && !i.hidden)!
      token.controllable = true
      token.data = { map_actions: ['torch', 'light', 'reveal'], light_radius: 4, light_on: false }
      // The campfire illuminates the ford; the party previously visited the approach.
      const around = (x: number, y: number, radius: number) =>
        Array.from({ length: 240 }, (_, i) => i).filter(
          (i) => Math.hypot((i % 20) - x, Math.floor(i / 20) - y) <= radius,
        )
      const lit = around(3, 7, 5)
      server.scenes[0]!.visibility = {
        vision: true,
        lighting: true,
        radius: 12,
        explored: [...new Set([...lit, ...around(9, 5, 3)])],
        visible: lit,
        lit,
        bright: around(3, 7, 2),
      }
      const playerPage = await page.context().newPage()
      await playerPage.addInitScript(
        ({ language, theme }) => {
          localStorage.setItem('rytta-language', language)
          localStorage.setItem('rytta-theme', theme)
        },
        { language, theme },
      )
      await identityFixture(playerPage, {
        party: true,
        sheet: 'complete',
        modules: ['party', 'combat', 'tabletop'],
        player: true,
      })
      await server.install(playerPage)
      await combatServer().install(playerPage)
      await playerPage.goto(`./campaign/${campaignId}/tabletop`)
      // On a phone the effects open from a round key over the map, in a sheet (RYT-132).
      if (phone(info))
        await playerPage
          .getByRole('button', {
            name: language === 'es' ? 'Efectos de mi ficha' : 'Effects of my token',
          })
          .click()
      const torch = playerPage.getByRole('button', {
        name: language === 'es' ? 'Encender antorcha' : 'Light torch',
        exact: true,
      })
      await torch.click()
      await expect.poll(() => token.data.light_on).toBe(true)
      await expect(playerPage.locator('.tt-lighting')).toHaveCount(1)
      await playerPage
        .getByRole('button', { name: language === 'es' ? 'Apagar luz' : 'Extinguish light' })
        .click()
      await expect.poll(() => token.data.light_on).toBe(false)
      await expect(
        playerPage.getByRole('button', {
          name: language === 'es' ? 'Revelar entorno (9 m)' : 'Reveal surroundings (30 ft)',
        }),
      ).toBeVisible()
      await playerPage.getByRole('button', { name: /Revelar entorno|Reveal surroundings/ }).focus()
      await playerPage.keyboard.press('Enter')
      await expect(
        playerPage.getByRole('status').filter({ hasText: /Efecto aplicado|Effect applied/ }),
      ).toBeVisible()
      await audit(playerPage, phone(info) ? 'body' : 'main')
      await expectTouchTargets(playerPage.locator('.tt-player-effects'), 'button:visible')
      if (process.env.RYT_EVIDENCE)
        await playerPage.screenshot({
          path: `docs/evidence/RYT-101/player-${size(info)}-${theme}-${language}.png`,
        })
    })
  }

test('RYT-126 the table screen says when it is offline, dims stale news and recovers', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const { server } = await prepare(page)
  seedScene(server)
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await page
    .getByRole('dialog', { name: 'Pantalla de mesa' })
    .getByRole('button', { name: 'Empezar' })
    .click()
  const status = page.locator('.tt-status')
  await expect(status).toContainText('Puente de Vado', { timeout: 15_000 })
  // Muting switches the label and the icon (it used to read "Mute" forever).
  await page.getByRole('button', { name: 'Silenciar' }).click()
  await expect(page.getByRole('button', { name: 'Activar sonido' })).toBeVisible()
  await page.getByRole('button', { name: 'Activar sonido' }).click()
  // Offline: one persistent line with the age of what is on screen, never "En directo".
  await page.context().setOffline(true)
  await expect(status.locator('.tt-status-net.is-offline')).toContainText('Sin conexión', {
    timeout: 15_000,
  })
  await expect(status.locator('.tt-status-net.is-offline span[aria-hidden="true"]')).toContainText(
    /hace \d+ s/,
  )
  await expect(status).not.toContainText('En directo')
  await expect(status.getByRole('button', { name: 'Reintentar' })).toBeVisible()
  await page.context().setOffline(false)
  await expect(status.locator('.tt-status-net.is-offline')).toHaveCount(0, { timeout: 15_000 })
  expect(errors).toEqual([])
})

test('RYT-126 one invalid token does not blank the map, and a scene change clears the measure', async ({
  page,
}) => {
  test.setTimeout(90_000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  const { server } = await prepare(page)
  seedScene(server)
  // The server hands out a token whose colour this build does not know.
  server.items.find((i) => i.label === 'Centinela')!.data = { color: 'not-a-colour' }
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await page
    .getByRole('dialog', { name: 'Pantalla de mesa' })
    .getByRole('button', { name: 'Empezar' })
    .click()
  const table = page.locator('.tt-table')
  // The rest of the scene still shows; the bad token is skipped.
  await expect(page.locator('.tt-status')).toContainText('Puente de Vado', { timeout: 15_000 })
  await expect(table.locator('.tt-token', { hasText: 'Centinela' })).toHaveCount(0)
  await expect(table.locator('.tt-prop, .tt-fog').first()).toBeAttached()
  await expect(page.getByRole('alert')).toHaveCount(0)
  // A shared measure belongs to the scene it was made on.
  const second = server.act('save_tabletop_scene', {
    target_campaign: campaignId,
    target_scene: null,
    expected_revision: null,
    request_id: 'second',
    fields: {
      name: 'Segunda sala',
      map_kind: 'blank',
      ground: 'grass',
      cols: 10,
      rows: 8,
      items: [],
    },
  }) as { id: string }
  server.act('set_tabletop_live', {
    target_campaign: campaignId,
    request_id: 'measure',
    patch: {
      measure: {
        points: [
          [4.5, 4.5],
          [7.5, 6.5],
        ],
      },
    },
  })
  await expect(table.locator('.tt-tape-feet')).toHaveText('4,5 m', { timeout: 15_000 })
  server.act('set_tabletop_live', {
    target_campaign: campaignId,
    request_id: 'scene-2',
    patch: { scene_id: second.id },
  })
  await expect(page.locator('.tt-status')).toContainText('Segunda sala', { timeout: 15_000 })
  await expect(table.locator('.tt-tape-feet')).toHaveCount(0)
  expect(errors.filter((e) => !/invalid tabletop item/i.test(e))).toEqual([])
})

test('RYT-131 every scene card in the library is visible and none covers another', async ({
  page,
}) => {
  test.setTimeout(60_000)
  const { server } = await prepare(page)
  for (const name of ['Puente de Vado', 'Cripta olvidada', 'Taberna del Ciervo'])
    server.act('save_tabletop_scene', {
      target_campaign: campaignId,
      target_scene: null,
      expected_revision: null,
      request_id: `library-${name}`,
      fields: { name, map_kind: 'blank', ground: 'grass', cols: 12, rows: 8, items: [] },
    })
  await page.goto(`./campaign/${campaignId}/tabletop`)
  const cards = page.locator('.tt-plates > li')
  await expect(cards).toHaveCount(3, { timeout: 15_000 })
  for (const name of ['Puente de Vado', 'Cripta olvidada', 'Taberna del Ciervo'])
    await expect(cards.filter({ hasText: name }).getByRole('button').first()).toBeVisible()
  const boxes = await cards.evaluateAll((items) =>
    items.map((item) => {
      const { x, y, width, height } = item.getBoundingClientRect()
      return { x, y, width, height }
    }),
  )
  boxes.forEach((a, i) => {
    expect(a.width).toBeGreaterThan(100)
    expect(a.x + a.width).toBeLessThanOrEqual(page.viewportSize()!.width + 1)
    boxes.forEach((b, j) => {
      if (j <= i) return
      const across = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
      const down = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y)
      expect(across > 1 && down > 1, `scene cards ${i} and ${j} overlap`).toBe(false)
    })
  })
})

/** A scene whose event shows a story card, open in the editor with that event chosen. */
async function chosenEvent(page: Page, info: TestInfo) {
  const { server } = await prepare(page)
  const showing = await showingFixture(page)
  const sceneId = seedScene(server)
  const card = server.act('save_tabletop_card', {
    target_campaign: campaignId,
    target_card: null,
    request_id: 'card',
    fields: { title: 'Suena la campana', body: 'Tres golpes.', image_path: null },
  }) as { id: string }
  const event = server.items.find((i) => i.kind === 'event')!
  event.secret = { actions: { card_id: card.id, ambience: 'rain' } }
  await page.goto(`./campaign/${campaignId}/tabletop/${sceneId}`)
  const pin = page.getByRole('button', { name: 'Evento: Emboscada' })
  await expect(pin).toBeVisible({ timeout: 15_000 })
  await pin.focus()
  await page.keyboard.press('Enter')
  const inspector = phone(info)
    ? page.getByRole('dialog', { name: 'Selección' })
    : page.locator('.tt-inspector')
  return { server, showing, event, card, inspector, sceneId }
}
const fired = (server: ReturnType<typeof tabletopServer>) =>
  server.calls.filter(({ method }) => method === 'fire_tabletop_event')

test('RYT-266 an event of the map shows its card to everybody, and stands when that fails', async ({
  page,
}, info) => {
  const { server, showing, event, inspector } = await chosenEvent(page, info)
  // Refused: without any answer nobody knows, and it says that instead.
  showing.fail('show_to_table', { message: 'Unavailable', status: 400 })
  await inspector.getByRole('button', { name: 'Activar el evento' }).click()
  const failure = page.getByRole('alert').filter({ hasText: 'Suena la campana' })
  await expect(failure).toHaveText(
    /^El evento se ha activado, pero «Suena la campana» no se ha mostrado\./,
  )
  // The rest of the event stands, and the map's own plate is left alone.
  expect(event.data.fired).toBe(true)
  expect(server.live).toMatchObject({ ambience: 'rain', card_id: null })
  expect(fired(server).map(({ body }) => body.with_card)).toEqual([false])
  // On a phone the event's sheet leaves the board in sight, where it is said.
  if (phone(info)) await expect(page.getByRole('dialog')).toHaveCount(0)
  await evidence(page, info, 'event-card-failed')
  await expectTouchTargets(failure, 'button:visible')
  await failure.getByRole('button', { name: 'Reintentar' }).click()
  await expect(failure).toHaveCount(0)
  const last = showing.sent('show_to_table').at(-1)!
  expect(last.body).toMatchObject({
    people: null,
    what: { kind: 'card', content: { title: 'Suena la campana', body: 'Tres golpes.' } },
  })
  // Trying again shows the card alone: the event is not fired twice.
  expect(fired(server)).toHaveLength(1)
})

test('RYT-266 a card put on the map by an app not yet updated can be taken away', async ({
  page,
}, info) => {
  const { server, showing, event, card, sceneId } = await chosenEvent(page, info)
  // The four named arguments of the app released before.
  server.act('fire_tabletop_event', {
    target_campaign: campaignId,
    target_item: event.id,
    reset: false,
    request_id: 'old',
  })
  expect(server.live.card_id).toBe(card.id)
  await page.goto(`./campaign/${campaignId}/tabletop/${sceneId}`)
  await expect(page.getByRole('button', { name: /^Evento/ }).first()).toBeVisible({
    timeout: 15_000,
  })
  const panel = await openPanel(page, info, 'Historia')
  await panel.getByRole('button', { name: 'Quitar de la mesa' }).click()
  await expect.poll(() => server.live.card_id).toBeNull()
  await expect(panel.getByRole('button', { name: 'Quitar de la mesa' })).toHaveCount(0)
  expect(showing.sent('show_to_table')).toEqual([])
})

test('RYT-284 a door picture that does not load leaves a drawn door, on the map and in the preview', async ({
  page,
}, info) => {
  test.skip(size(info) !== 'tablet', 'one size is enough')
  const { server } = await prepare(page)
  await page.route('**/tabletop/doors/*', (route) => route.abort())
  await page.goto(`./campaign/${campaignId}/tabletop`)
  await page.getByRole('button', { name: 'Nueva escena' }).click()
  await page.getByRole('button', { name: /Generar un mapa/ }).click()
  const generator = page.getByRole('dialog', { name: 'Generar un mapa' })
  await expect(generator.locator('.tt-preview-frame')).not.toHaveAttribute('data-loading')
  const drawn = generator.locator('.tt-preview-items > rect')
  await expect.poll(() => drawn.count()).toBeGreaterThan(0)
  await expect(generator.locator('image[href*="tabletop/doors/"]')).toHaveCount(0)
  await generator.getByRole('button', { name: 'Crear la escena' }).click()
  const board = page.getByRole('application', { name: 'Mapa de Mazmorra' })
  await expect(board).toBeVisible({ timeout: 20_000 })
  expect(server.items.some((i) => i.kind === 'door')).toBe(true)
  await expect(board.locator('.tt-door-leaf rect').first()).toBeAttached()
  await expect(board.locator('.tt-door-leaf image')).toHaveCount(0)
})

test('RYT-284 a wide door has two leaves that meet, and the table gets the place of the map', async ({
  page,
}, info) => {
  test.skip(size(info) !== 'desktop', 'one size is enough')
  const { server } = await prepare(page)
  const act = (method: string, body: object) =>
    server.act(method, {
      target_campaign: campaignId,
      request_id: crypto.randomUUID(),
      ...body,
    }) as { id: string }
  const scene = act('save_tabletop_scene', {
    target_scene: null,
    fields: {
      name: 'Templo',
      map_kind: 'generated',
      cols: 12,
      rows: 7,
      ground: 'stone',
      fog_enabled: false,
      recipe: { kind: 'dungeon', theme: 'temple', seed: 7, look: 'painted', version: 4 },
    },
  })
  act('put_tabletop_items', {
    target_scene: scene.id,
    items: [1, 2].map((w, i) => ({
      kind: 'door',
      x: 3 + i * 4,
      y: 3,
      w,
      h: 0.25,
      rotation: 0,
      data: { state: 'closed' },
    })),
  })
  act('set_tabletop_live', { patch: { scene_id: scene.id, view_x: 6, view_y: 3 } })
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  const doors = page.locator('.tt-door')
  await expect(doors).toHaveCount(2)
  await expect(doors.nth(0).locator('.tt-door-leaf')).toHaveCount(1)
  await expect(doors.nth(1).locator('.tt-door-leaf')).toHaveCount(2)
  for (const leaf of await page.locator('.tt-door-leaf image').all())
    await expect(leaf).toHaveAttribute('href', /tabletop\/doors\/bronze\.webp$/)
})

test('RYT-284 a locked door shows its padlock with the whole map in view, upright on any wall', async ({
  page,
}, info) => {
  const { server } = await prepare(page)
  const act = (method: string, body: object) =>
    server.act(method, {
      target_campaign: campaignId,
      request_id: crypto.randomUUID(),
      ...body,
    }) as { id: string }
  const scene = act('save_tabletop_scene', {
    target_scene: null,
    fields: {
      name: 'Fortaleza',
      map_kind: 'generated',
      cols: 48,
      rows: 36,
      ground: 'stone',
      fog_enabled: false,
      recipe: { kind: 'dungeon', theme: 'stone', seed: 7, look: 'painted', version: 4 },
    },
  })
  act('put_tabletop_items', {
    target_scene: scene.id,
    items: ['closed', 'locked', 'locked'].map((state, i) => ({
      kind: 'door',
      x: 12 + i * 10,
      y: 18,
      w: 1,
      h: 0.25,
      rotation: i === 2 ? 90 : 0,
      data: { state },
    })),
  })
  await page.goto(`./campaign/${campaignId}/tabletop/${scene.id}`)
  await expect(page.locator('.tt-door')).toHaveCount(3)
  const locks = page.locator('.tt-door-lock')
  await expect(locks).toHaveCount(2)
  for (const lock of await locks.all()) {
    // Taller than wide, whichever way the door stands, and never a speck.
    await expect.poll(async () => (await lock.boundingBox())!.width).toBeGreaterThan(10)
    const box = (await lock.boundingBox())!
    expect(box.height).toBeGreaterThan(box.width)
  }
  if (size(info) === 'mobile') await evidence(page, info, 'locked-doors')
  // The table reads it too, at any size of screen.
  act('set_tabletop_live', { patch: { scene_id: scene.id, view_x: 24, view_y: 18 } })
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await expect(locks).toHaveCount(2)
  await expect.poll(async () => (await locks.first().boundingBox())!.width).toBeGreaterThan(10)
})
