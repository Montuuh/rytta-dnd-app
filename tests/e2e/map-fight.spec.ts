import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { beaId, campaignId, characterId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets } from './fixtures/audit.ts'
import { combatServer } from './fixtures/combat.ts'
import { tabletopServer } from './fixtures/tabletop.ts'

// RYT-280 to RYT-283: the DM's map full screen with the fight on it, a fight that brings its map, a side
// placed by room, undo, and what the table draws of it.
const phone = (info: TestInfo) => info.project.name === 'identity-mobile'
const rooms = [
  { id: 'r1', rects: [[2, 2, 8, 7]] },
  { id: 'pass-1', rects: [[10, 5, 4, 1]] },
  { id: 'r2', rects: [[14, 2, 9, 8]] },
]

async function table(page: Page, state: 'draft' | 'active' | 'none' = 'active', onTable = true) {
  const combat = combatServer()
  const map = tabletopServer({
    combatants: () => combat.encounters.flatMap((e) => e.combatants) as never,
  })
  const act = <T>(method: string, body: object) =>
    map.act(method, { target_campaign: campaignId, request_id: crypto.randomUUID(), ...body }) as T
  const scene = act<{ id: string }>('save_tabletop_scene', {
    target_scene: null,
    fields: { name: 'Cripta', cols: 25, rows: 14, ground: 'stone', fog_enabled: true, rooms },
  })
  let encounter = ''
  if (state !== 'none') {
    encounter = (
      combat.act('create_encounter', {
        target_campaign: campaignId,
        encounter_name: 'Emboscada',
      }) as { encounter_id: string }
    ).encounter_id
    combat.act('add_combatants', {
      target_campaign: campaignId,
      target_encounter: encounter,
      entries: [
        { kind: 'character', character_id: characterId },
        { kind: 'character', character_id: beaId },
        { kind: 'npc', name: 'Goblin', count: 3, max_hp: 7, armor_class: 15 },
        { kind: 'npc', name: 'Ogro', max_hp: 68, armor_class: 11 },
      ],
    })
  }
  const fight = combat.encounters.find((e) => e.id === encounter)!
  const who = (name: string) => fight.combatants.find((c) => c.name === name)!
  const put = (spots: Record<string, [number, number, number?]>) =>
    act('put_tabletop_items', {
      target_scene: scene.id,
      items: Object.entries(spots).map(([name, [x, y, size = 1]]) => ({
        kind: 'token',
        x,
        y,
        w: size,
        h: size,
        label: name,
        combatant_id: who(name).id,
        character_id: who(name).character_id ?? null,
        data: {},
      })),
    })
  if (state === 'active') {
    put({ Arin: [4, 4], Bea: [5, 6], 'Goblin 1': [16, 4], Ogro: [18, 5, 2] })
    fight.combatants.forEach((c, i) => (c.initiative = 21 - i))
    combat.act('set_encounter_status', {
      target_campaign: campaignId,
      target_encounter: encounter,
      new_status: 'active',
    })
  }
  if (onTable) act('set_tabletop_live', { patch: { scene_id: scene.id, view_x: 12, view_y: 7 } })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, {
    party: true,
    sheet: 'complete',
    linkedPlayer: true,
    modules: ['party', 'combat', 'tabletop'],
  })
  await combat.install(page)
  await map.install(page)
  return { combat, map, act, scene, encounter, who, put, fight }
}
const token = (page: Page, name: string) =>
  page.locator('.tt-token').filter({ has: page.locator('.tt-token-name', { hasText: name }) })
const open = async (page: Page, id: string) => {
  await page.goto(`./campaign/${campaignId}/tabletop/${id}`)
  await expect(page.locator('.tt-editor')).toBeVisible()
  // Hands go to a map at rest: it frames itself on the fight when the fight arrives.
  const board = page.locator('.tt-world')
  let last = ''
  await expect
    .poll(async () => {
      const before = last
      last = JSON.stringify(await board.boundingBox())
      return before === last
    })
    .toBe(true)
}
const undo = (page: Page) => page.locator('.tt-undo')

test('a hit, a condition and the turn are given on the map, and each one goes back', async ({
  page,
}, info) => {
  const { scene, who, combat, encounter } = await table(page)
  await open(page, scene.id)
  // The map is the page: nothing of the app's frame is left over it.
  await expect(page.locator('.app-header')).toBeHidden()
  const board = (await page.locator('.tt-viewport').boundingBox())!
  const size = page.viewportSize()!
  expect(board.width * board.height).toBeGreaterThan(size.width * size.height * 0.98)
  await token(page, 'Ogro').click()
  const card = page.getByRole('region', { name: 'Ogro' })
  await expect(card).toContainText('68/68')
  await card.getByRole('button', { name: '5 de daño a Ogro' }).click()
  await expect(card).toContainText('63/68')
  await capture(page, info.outputPath('card.png'))
  await card.getByRole('button', { name: 'Estados' }).click()
  const conditions = page.getByRole('dialog')
  await conditions.getByText('Derribado').click()
  await expect.poll(() => who('Ogro').conditions).toContain('prone')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Siguiente turno' }).click()
  await expect(page.locator('.map-turn-name')).toHaveText('Bea')
  // Three steps, the last first; the card is closed so that the key is in sight on a phone too.
  await card.getByRole('button', { name: 'Cerrar la selección' }).click()
  await undo(page).click()
  await expect(page.locator('.map-turn-name')).toHaveText('Arin')
  await undo(page).click()
  await expect.poll(() => who('Ogro').conditions).not.toContain('prone')
  await page.locator('.tt-viewport').focus()
  await page.keyboard.press('Control+z')
  await expect.poll(() => who('Ogro').current_hp).toBe(68)
  expect(combat.encounters.find((e) => e.id === encounter)!.status).toBe('active')
})

test('one hidden state: hiding from the card takes the creature off the fight and the table', async ({
  page,
}) => {
  const { scene, who, map } = await table(page)
  await open(page, scene.id)
  await token(page, 'Goblin 1').click()
  const card = page.getByRole('region', { name: 'Goblin 1' })
  await card.getByRole('button', { name: 'Ocultar' }).click()
  await expect(card.getByRole('button', { name: 'Mostrar' })).toBeVisible()
  expect(who('Goblin 1').hidden).toBe(true)
  await expect(token(page, 'Goblin 1')).toHaveAccessibleName(/oculta/)
  expect(map.items.find((i) => i.combatant_id === who('Goblin 1').id)!.hidden).toBe(true)
  await card.getByRole('button', { name: 'Mostrar' }).click()
  await expect.poll(() => who('Goblin 1').hidden).toBe(false)
})

test('a move, a door with its rooms and a room of fog go back in one step each', async ({
  page,
}, info) => {
  const { scene, act, map, who } = await table(page)
  act('put_tabletop_items', {
    target_scene: scene.id,
    items: [
      {
        kind: 'door',
        x: 10,
        y: 5.5,
        rotation: 90,
        data: { state: 'closed', rooms: ['r1', 'pass-1'] },
      },
    ],
  })
  await open(page, scene.id)
  const goblin = () => map.items.find((i) => i.combatant_id === who('Goblin 1').id)!
  const at = (await token(page, 'Goblin 1').boundingBox())!
  const square = at.width
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
  await page.mouse.down()
  await page.mouse.move(at.x + at.width / 2 + square, at.y + at.height / 2 + square * 2, {
    steps: 6,
  })
  await expect(page.locator('.tt-drop')).toBeVisible()
  await expect(page.locator('.tt-tape-plate')).toBeVisible()
  await capture(page, info.outputPath('drag.png'))
  await page.mouse.up()
  await expect.poll(() => [goblin().x, goblin().y]).toEqual([17, 6])
  await page.locator('.tt-door').click()
  await expect(page.locator('.tt-door')).toHaveAccessibleName(/abierta/)
  const saved = map.scenes[0]!
  await expect.poll(() => saved.fog.ops.length).toBe(2)
  await undo(page).click()
  await expect.poll(() => saved.fog.ops.length).toBe(0)
  await expect(page.locator('.tt-door')).toHaveAccessibleName(/cerrada/)
  await undo(page).click()
  await expect.poll(() => [goblin().x, goblin().y]).toEqual([16, 4])
  await expect(undo(page)).toHaveAttribute('aria-disabled', 'true')
})

test('each side goes to the room the DM taps, on free floor, and comes back whole', async ({
  page,
}, info) => {
  const { scene, map, who, act } = await table(page, 'draft', false)
  act('put_tabletop_items', {
    target_scene: scene.id,
    items: [{ kind: 'prop', x: 18, y: 5, data: { prop: 'table' } }],
  })
  await open(page, scene.id)
  const panel = async () => {
    if (phone(info)) {
      await page.getByRole('button', { name: 'Más herramientas' }).click()
      await page.getByRole('menuitem', { name: 'Fichas' }).click()
    } else if (!(await page.getByRole('region', { name: 'Fichas' }).isVisible()))
      await page.getByRole('button', { name: 'Fichas' }).click()
  }
  await panel()
  await page.getByRole('button', { name: 'Colocar 4 enemigos' }).click()
  await expect(page.locator('.tt-strip')).toContainText('toca la sala')
  await page.getByRole('button', { name: 'Encajar el mapa' }).click()
  // A tap in the rock places nobody and says why.
  const tap = async (x: number, y: number) => {
    const view = page.locator('.tt-world-wrap')
    const [box, z] = await view.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return [{ x: r.x, y: r.y }, Number(getComputedStyle(el).getPropertyValue('--tt-z'))] as const
    })
    await page.mouse.click(box.x + x * 64 * z, box.y + y * 64 * z)
  }
  await tap(12.5, 10.5)
  await expect(page.locator('.tt-banner')).toContainText('Ahí no hay suelo')
  expect(map.items.filter((i) => i.kind === 'token')).toHaveLength(0)
  await tap(18, 7)
  const enemies = () => map.items.filter((i) => i.kind === 'token')
  await expect.poll(() => enemies().length).toBe(4)
  const taken = new Set<string>()
  for (const i of enemies()) {
    expect(i.x as number).toBeGreaterThanOrEqual(14)
    expect((i.x as number) + (i.w as number)).toBeLessThanOrEqual(23)
    expect((i.y as number) + (i.h as number)).toBeLessThanOrEqual(10)
    expect([i.x, i.y]).not.toEqual([18, 5])
    taken.add(`${i.x}:${i.y}`)
  }
  expect(taken.size).toBe(4)
  await capture(page, info.outputPath('placed.png'))
  await undo(page).click()
  await expect.poll(() => enemies().length).toBe(0)
  expect(who('Ogro')).toBeTruthy()
})

test('starting the fight brings its map with the party in it, and one key takes that back', async ({
  page,
}, info) => {
  const { scene, map, combat, encounter, put, who } = await table(page, 'draft', false)
  put({ 'Goblin 1': [16, 4], 'Goblin 2': [17, 6] })
  combat.encounters.find((e) => e.id === encounter)!.plan = {
    sceneId: scene.id,
    reward: '',
    attendanceSet: false,
    scenes: [{ id: scene.id, name: 'Cripta' }],
  }
  await page.goto(`./campaign/${campaignId}/combat/${encounter}`)
  await expect(page.getByRole('link', { name: 'Abrir el mapa' })).toBeVisible()
  await page.getByRole('button', { name: 'Pedir iniciativa' }).click()
  const line = page.locator('.encounter-map')
  await expect(line).toContainText('está en la mesa. Falta colocar 2 criaturas.')
  expect(map.live.scene_id).toBe(scene.id)
  const party = () =>
    map.items.filter((i) => i.kind === 'token' && i.character_id).map((i) => i.combatant_id)
  expect(party().sort()).toEqual([who('Arin').id, who('Bea').id].sort())
  await capture(page, info.outputPath('started.png'))
  await line.getByRole('button', { name: 'Quitar el mapa' }).click()
  await expect.poll(() => map.live.scene_id).toBeNull()
  await expect.poll(party).toEqual([])
  await page.getByRole('link', { name: 'Abrir el mapa' }).click()
  await expect(page.locator('.tt-editor')).toBeVisible()
})

test('several are chosen together, hidden and hit at once', async ({ page }, info) => {
  test.skip(phone(info), 'Choosing with the keyboard and the mouse is a wide screen’s')
  const { scene, map, who, put } = await table(page)
  put({ 'Goblin 2': [17, 8] })
  await open(page, scene.id)
  await token(page, 'Goblin 1').click({ modifiers: ['Shift'] })
  await token(page, 'Goblin 2').click({ modifiers: ['Shift'] })
  const bar = page.getByRole('group', { name: '2 elegidas' })
  await bar.getByRole('button', { name: 'Daño' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').fill('4')
  await dialog.getByText('Mitad').first().click()
  await dialog.getByRole('button', { name: 'Aplicar' }).click()
  await expect.poll(() => [who('Goblin 1').current_hp, who('Goblin 2').current_hp]).toEqual([5, 3])
  await bar.getByRole('button', { name: 'Ocultar' }).click()
  await expect.poll(() => [who('Goblin 1').hidden, who('Goblin 2').hidden]).toEqual([true, true])
  await undo(page).click()
  await expect.poll(() => [who('Goblin 1').hidden, who('Goblin 2').hidden]).toEqual([false, false])
  await undo(page).click()
  await expect.poll(() => [who('Goblin 1').current_hp, who('Goblin 2').current_hp]).toEqual([7, 7])
  expect(map.scenes).toHaveLength(1)
})

test('furniture is ground while playing and moves while preparing', async ({ page }, info) => {
  test.skip(phone(info), 'The same gestures; the drag is measured on wide screens')
  const { scene, act, map } = await table(page, 'none')
  act('put_tabletop_items', {
    target_scene: scene.id,
    items: [{ kind: 'prop', x: 5, y: 5, w: 2, h: 2, data: { prop: 'rug' } }],
  })
  await open(page, scene.id)
  const drag = async () => {
    const at = (await page.locator('.tt-prop').boundingBox())!
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
    await page.mouse.down()
    await page.mouse.move(at.x + at.width / 2 + at.width, at.y + at.height / 2, { steps: 5 })
    await page.mouse.up()
    return at
  }
  const before = await drag()
  const after = (await page.locator('.tt-prop').boundingBox())!
  // The map moved under the hand; the rug stayed on its square.
  expect(after.x - before.x).toBeGreaterThan(before.width * 0.7)
  expect(map.items[0]!.x).toBe(5)
  await page.getByRole('button', { name: 'Preparar' }).click()
  await drag()
  await expect.poll(() => map.items[0]!.x).toBe(7)
  // The right button has the thing's own menu.
  await page.locator('.tt-prop').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Duplicar' }).click()
  await expect.poll(() => map.items.length).toBe(2)
})

test('a run of arrow keys is one write, and a run of grid steps too', async ({ page }, info) => {
  test.skip(phone(info), 'Keyboard')
  const { scene, map, who } = await table(page)
  await open(page, scene.id)
  const writes = () => map.calls.filter((c) => c.method === 'put_tabletop_items').length
  const before = writes()
  await token(page, 'Goblin 1').focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown')
  await expect.poll(() => map.items.find((i) => i.combatant_id === who('Goblin 1').id)!.y).toBe(8)
  expect(writes() - before).toBe(1)
})

test('the table draws the base of a miniature, the state as a ring and no name through the fog', async ({
  page,
}, info) => {
  const { act, who, scene } = await table(page)
  who('Goblin 1').current_hp = 3
  act('set_tabletop_live', {
    patch: {
      screen: { diagonal_in: 43, px_w: 1920, px_h: 1080, base_mm: 25.4, fine: 1, flip: false },
    },
  })
  act('change_tabletop_fog', {
    target_scene: scene.id,
    op: { mode: 'reveal', shape: 'room', room: 'r2' },
  })
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await page.locator('.tt-start-button').click()
  await expect(token(page, 'Goblin 1').locator('.tt-band')).toHaveAttribute('data-band', 'bloodied')
  await expect(token(page, 'Goblin 1').locator('.tt-mini-base')).toHaveCount(0)
  await expect(token(page, 'Arin').locator('.tt-mini-base')).toHaveCount(1)
  // Whatever a token paints stays in its own layer, under the fog.
  for (const el of await page.locator('.tt-token').all())
    await expect(el).toHaveCSS('isolation', 'isolate')
  await capture(page, info.outputPath('table.png'))
})

test('the map is accessible with a card open, playing and preparing', async ({ page }) => {
  const { scene } = await table(page)
  await open(page, scene.id)
  await token(page, 'Ogro').click()
  await expect(page.locator('.tt-card-plate')).toBeVisible()
  const audit = async () =>
    expect(
      (
        await new AxeBuilder({ page })
          .include('.tt-editor')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
      ).violations,
    ).toEqual([])
  await audit()
  await expectTouchTargets(page, '.tt-editor')
  await page.getByRole('button', { name: 'Preparar' }).click()
  await audit()
  await expectTouchTargets(page, '.tt-editor')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

/** A real finger: the browser makes its own mouse events when it lifts. */
const finger = async (page: Page) => {
  const client = await page.context().newCDPSession(page)
  return (type: 'touchStart' | 'touchMove' | 'touchEnd', at: [number, number][] = []) =>
    client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: at.map(([x, y], id) => ({ x, y, id })),
    })
}
/** The middle of something of the map that no plate covers. */
const clear = async (page: Page, what: Locator) => {
  for (const one of await what.all()) {
    const box = await one.boundingBox()
    if (!box) continue
    const at: [number, number] = [box.x + box.width / 2, box.y + box.height / 2]
    if (
      await page.evaluate(
        ([x, y]) => Boolean(document.elementFromPoint(x!, y!)?.closest('.tt-viewport')),
        at,
      )
    )
      return at
  }
  throw new Error('Nothing of it is in sight')
}

test('a held finger opens the menu of a thing and leaves it open; a pan or a pinch opens none', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'identity-desktop', 'By touch')
  const { scene, act } = await table(page)
  act('put_tabletop_items', {
    target_scene: scene.id,
    items: [6, 8, 10, 12].map((x) => ({
      kind: 'prop',
      x,
      y: 7,
      w: 1,
      h: 1,
      data: { prop: 'crate' },
    })),
  })
  await open(page, scene.id)
  const touch = await finger(page)
  const crate = await clear(page, page.locator('.tt-prop'))
  await touch('touchStart', [crate])
  await expect(page.getByRole('menu')).toBeVisible()
  await touch('touchEnd')
  await page.waitForTimeout(600)
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  // From the furniture the map moves, and nothing opens after it.
  await touch('touchStart', [crate])
  for (const step of [12, 24, 36]) await touch('touchMove', [[crate[0] - step, crate[1]]])
  await page.waitForTimeout(800)
  await touch('touchEnd')
  await expect(page.getByRole('menu')).toHaveCount(0)
  const again = await clear(page, page.locator('.tt-prop'))
  await touch('touchStart', [again])
  await touch('touchStart', [again, [again[0] + 60, again[1] + 60]])
  await page.waitForTimeout(800)
  await touch('touchEnd')
  await expect(page.getByRole('menu')).toHaveCount(0)
})

test('hits tapped faster than the server answers are all given, and undo waits for the last one', async ({
  page,
}) => {
  const { scene, who } = await table(page)
  await open(page, scene.id)
  await page.route('**/rest/v1/rpc/**', async (route) => {
    await new Promise((done) => setTimeout(done, 250))
    await route.fallback()
  })
  const before = who('Ogro').current_hp!
  await page.locator('.map-order-face', { hasText: 'Ogro' }).click()
  const five = page.getByRole('button', { name: /^5 .*Ogro/ })
  for (let n = 0; n < 4; n++) await five.click()
  await expect.poll(() => who('Ogro').current_hp).toBe(before - 20)
  await expect(page.locator('.map-card-owed')).toHaveCount(0)
  await five.click()
  await page.keyboard.press('Control+z')
  await expect(page.locator('.tt-banner')).toContainText('Deshecho')
  expect(who('Ogro').current_hp).toBe(before - 20)
})

test('choosing several says so and ends from its own key, and a locked door opens from its notice', async ({
  page,
}, info) => {
  const { scene, act, map } = await table(page)
  act('put_tabletop_items', {
    target_scene: scene.id,
    items: [{ kind: 'door', x: 10, y: 5.5, rotation: 90, data: { state: 'locked' } }],
  })
  await open(page, scene.id)
  await page.getByRole('button', { name: 'Más herramientas' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Elegir varias' }).click()
  const strip = page.locator('.tt-strip')
  await expect(strip).toContainText('Toca las fichas')
  await capture(page, info.outputPath('several.png'))
  await strip.getByRole('button', { name: 'Listo' }).click()
  await expect(strip).toHaveCount(0)
  await page.locator('.tt-door').click()
  await page.locator('.tt-banner').getByRole('button', { name: 'Quitar la llave' }).click()
  await expect.poll(() => map.items.find((i) => i.kind === 'door')!.data.state).toBe('closed')
})

test('at 150% text the keys of the table and of the card are whole', async ({ page }) => {
  const { scene } = await table(page)
  await open(page, scene.id)
  await page.locator('.map-order-face', { hasText: 'Ogro' }).click()
  await expect(page.locator('.map-card')).toBeVisible()
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  for (const strip of await page.locator('.tt-screen-keys, .map-card-keys').all())
    await expect
      .poll(() => strip.evaluate((row) => row.scrollWidth - row.clientWidth))
      .toBeLessThanOrEqual(1)
})

test('in a light theme the ring of a button over the map is the gold of the others', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('rytta-theme', 'parchment'))
  const { scene } = await table(page)
  await open(page, scene.id)
  await page.keyboard.press('Tab')
  for (const one of [
    page.locator('.map-order-face').first(),
    page.getByRole('button', { name: 'Siguiente turno' }),
    page.locator('.tt-viewport'),
  ]) {
    await one.focus()
    await expect(one).toHaveCSS('outline-color', 'rgb(246, 196, 120)')
  }
})

test('the question before deleting a scene comes into sight, and No gives the focus back', async ({
  page,
}, info) => {
  const { scene } = await table(page, 'none')
  await open(page, scene.id)
  await page.getByRole('button', { name: 'Preparar' }).click()
  // On a phone the panel is a dialog, which must not hold the focus where it was put.
  if (phone(info)) {
    await page.getByRole('button', { name: 'Más herramientas' }).click()
    await page.getByRole('menuitem', { name: 'Escena' }).click()
  } else await page.getByRole('button', { name: 'Escena', exact: true }).click()
  const erase = page.getByRole('button', { name: 'Borrar la escena' })
  await erase.click()
  await expect(page.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await expect(page.getByRole('button', { name: /^Borrarla/ })).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Shift+Tab')
  await expect(page.getByRole('button', { name: /^Borrarla/ })).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(erase).toBeFocused()
})

test('whoever acts stays in sight in an order longer than its row', async ({ page }) => {
  const { scene, encounter, combat } = await table(page)
  const fight = combat.encounters.find((e) => e.id === encounter)!
  const model = fight.combatants.find((c) => c.name === 'Goblin 1')!
  for (let n = 10; n < 24; n++)
    fight.combatants.push({
      ...model,
      id: `90000000-0000-4000-8000-0000000000${n}`,
      name: `Goblin ${n}`,
      is_active: false,
    } as never)
  await open(page, scene.id)
  const row = page.locator('.map-order')
  for (let turn = 0; turn < 8; turn++) {
    await page.getByRole('button', { name: 'Siguiente turno' }).click()
    const name = await page.locator('.map-turn-name').textContent()
    await expect
      .poll(async () => {
        const place = (await row.boundingBox())!
        const face = (await row.locator('[aria-current="true"]').boundingBox())!
        return face.x >= place.x - 1 && face.x + face.width <= place.x + place.width + 1
      }, name ?? '')
      .toBe(true)
  }
})

test("RYT-288 the players' screen opened from a fight has its map, without passing by the tabletop", async ({
  page,
}) => {
  const { encounter } = await table(page)
  await page.goto(`./campaign/${campaignId}/combat/${encounter}`)
  await page.getByRole('button', { name: 'Abrir pantalla para jugadores' }).click()
  const dialog = page.getByRole('dialog', { name: 'Pantalla para jugadores' })
  const layers = dialog.locator('.tt-world .tt-layer')
  await expect(layers.first()).toBeVisible()
  // The layers of the map lie over each other; without its styles they stand in a column.
  const tops = await layers.evaluateAll((all) => all.map((one) => getComputedStyle(one).position))
  expect(new Set(tops)).toEqual(new Set(['absolute']))
  const frame = (await dialog.locator('.tt-projection-map-frame').boundingBox())!
  const world = (await dialog.locator('.tt-world').boundingBox())!
  expect(world.width).toBeGreaterThan(0)
  expect(frame.height).toBeLessThan(frame.width * 1.2)
  await expect(
    dialog.getByRole('link', { name: 'Abrir pantalla para jugadores en otra pestaña' }),
  ).toBeInViewport()
})

test('RYT-288 two parts of a fight that lose their styles together both come', async ({ page }) => {
  const { encounter, combat, scene } = await table(page)
  combat.encounters.find((e) => e.id === encounter)!.plan = {
    sceneId: scene.id,
    reward: '',
    attendanceSet: false,
    scenes: [{ id: scene.id, name: 'Cripta' }],
  }
  const lost = new Set<string>()
  await page.route(/\/assets\/(projection|encounter-map)-[^/]+\.css/, (route) => {
    const url = route.request().url()
    if (lost.has(url)) return route.fallback()
    lost.add(url)
    return route.abort()
  })
  await page.goto(`./campaign/${campaignId}/combat/${encounter}`)
  await expect(page.getByRole('link', { name: 'Abrir el mapa' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Abrir pantalla para jugadores' })).toBeVisible()
  expect(lost.size).toBeGreaterThan(1)
})
