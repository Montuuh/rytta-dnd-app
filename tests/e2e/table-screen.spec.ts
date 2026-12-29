import { test, expect, type Locator, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import {
  beaId,
  campaignId,
  characterId,
  dmId,
  identityFixture,
  playerId,
} from './fixtures/identity.ts'
import { expectTouchTargets, focusAcrossFrames } from './fixtures/audit.ts'
import { combatServer } from './fixtures/combat.ts'
import { realtimeFixture } from './fixtures/realtime.ts'
import { showingFixture, type ShowSeed } from './fixtures/showing.ts'
import { tabletopServer } from './fixtures/tabletop.ts'
import { brokenWords, longest, titles } from './fixtures/words.ts'

// RYT-131 (ADR 046): the one table screen for combat. With a map the map fills the screen under a
// turn plate that moves and shrinks; without one it is the "now and next" order in columns.
const sizes = [
  { name: '820', width: 820, height: 1180 },
  { name: '1280', width: 1280, height: 720 },
  { name: '1920', width: 1920, height: 1080 },
]
const secret = ['Wyvern Secreta', 'Lich Verdadero', 'Nota secreta del DM']
const evidenceDir = 'docs/evidence/ui-review/ryt-131'

type Role = 'dm' | 'player'

async function prepare(
  page: Page,
  role: Role,
  options: { modules?: string[]; closed?: boolean } = {},
) {
  const server = tabletopServer({ closedToPlayers: options.closed })
  const combat = combatServer()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, {
    party: true,
    sheet: 'complete',
    modules: options.modules ?? ['party', 'combat', 'tabletop'],
    player: role === 'player',
  })
  await combat.install(page)
  await server.install(page)
  return { server, combat }
}

/** Arin, Bea, a table alias for a secret creature, a hidden creature and `goblins` goblins. */
function seedFight(
  combat: ReturnType<typeof combatServer>,
  goblins = 13,
  options: { long?: boolean } = {},
) {
  const { encounter_id: id } = combat.act('create_encounter', {
    encounter_name: 'Emboscada del puente',
  }) as { encounter_id: string }
  combat.act('add_combatants', {
    target_encounter: id,
    entries: [
      { kind: 'character', character_id: characterId },
      { kind: 'character', character_id: beaId },
      { kind: 'npc', name: 'Lich Verdadero', public_name: 'Figura Encapuchada', max_hp: 40 },
      { kind: 'npc', name: 'Wyvern Secreta', hidden: true, max_hp: 30, dm_notes: secret[2] },
      ...(options.long
        ? [
            {
              kind: 'npc',
              name: 'Guardiana',
              public_name: 'Guardiana Ancestral de la Cripta Olvidada de Vadoscuro',
              max_hp: 20,
            },
            { kind: 'npc', name: 'Archimandrita Ceremonial del Templo Hundido', max_hp: 20 },
          ]
        : []),
      { kind: 'npc', name: 'Goblin', count: goblins, max_hp: 7, armor_class: 12 },
    ],
  })
  const encounter = combat.encounters.find((e) => e.id === id)!
  encounter.combatants.forEach((c, index) => (c.initiative = 100 - index))
  combat.act('set_encounter_status', { target_encounter: id, new_status: 'active' })
  const pass = () =>
    combat.act('advance_turn', {
      target_encounter: id,
      direction: 1,
      expected_active: encounter.active,
      request_id: crypto.randomUUID(),
    })
  return { id, pass, encounter }
}

/** The screen's own network answers (as_table), for the "nothing hidden crosses the wire" check. */
function watchTableResponses(page: Page) {
  const bodies: Promise<string>[] = []
  page.on('response', (response) => {
    const request = response.request()
    if (
      /\/rpc\/get_(combat_state|tabletop)$/.test(response.url()) &&
      request.postData()?.includes('"as_table":true')
    )
      bodies.push(response.text().catch(() => ''))
  })
  return async () => {
    const all = await Promise.all(bodies)
    expect(all.length).toBeGreaterThan(0)
    for (const text of secret) expect(all.join('\n')).not.toContain(text)
  }
}

/** The way in from the fight's screen: a Player follows the link; the DM's opens a new tab. */
async function openScreen(page: Page, role: Role) {
  if (role === 'player') return page.getByRole('link', { name: /Pantalla de mesa/ }).click()
  await page.getByRole('button', { name: 'Abrir pantalla para jugadores' }).click()
  const preview = page.getByRole('region', { name: 'Vista previa para jugadores' })
  await expect(preview).toContainText('Emboscada del puente')
  for (const text of secret) await expect(preview).not.toContainText(text)
  const link = page.getByRole('link', { name: 'Abrir pantalla para jugadores en otra pestaña' })
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', /noopener/)
  // The fixture backend is per page, so the new tab is followed here at its address.
  await page.goto((await link.getAttribute('href'))!)
}

function putSceneOnTable(server: ReturnType<typeof tabletopServer>) {
  const scene = server.act('save_tabletop_scene', {
    target_campaign: campaignId,
    target_scene: null,
    expected_revision: null,
    request_id: 'scene',
    fields: {
      name: 'Puente de Vado',
      map_kind: 'blank',
      ground: 'grass',
      cols: 20,
      rows: 12,
      items: [{ kind: 'token', x: 4, y: 4, w: 1, h: 1, label: 'Centinela', data: {} }],
    },
  }) as { id: string }
  server.act('set_tabletop_live', {
    target_campaign: campaignId,
    request_id: 'live',
    patch: { scene_id: scene.id, view_x: 10, view_y: 6 },
  })
  return scene.id
}

async function audit(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const result = await new AxeBuilder({ page })
    .include('body')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze()
  expect(result.violations).toEqual([])
}

/** The DOM carries nothing the table projection hides. */
async function expectNothingHidden(page: Page) {
  const html = await page.content()
  for (const text of secret) expect(html).not.toContain(text)
}

async function begin(page: Page) {
  await page
    .getByRole('dialog', { name: 'Pantalla de mesa' })
    .getByRole('button', { name: 'Empezar' })
    .click()
}

const plate = (page: Page) => page.getByRole('complementary', { name: 'Placa de turno' })

for (const role of ['dm', 'player'] as const)
  for (const size of sizes) {
    test(`RYT-131 without a map ${role} sees the whole order at ${size.name}px`, async ({
      page,
    }) => {
      test.setTimeout(90_000)
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.setViewportSize(size)
      const { combat } = await prepare(page, role)
      const { id } = seedFight(combat)
      // The way in is the fight's own screen, for either role.
      await page.goto(
        role === 'dm' ? `./campaign/${campaignId}/combat/${id}` : `./campaign/${campaignId}/combat`,
      )
      const checkWire = watchTableResponses(page)
      await openScreen(page, role)
      const order = page.locator('.tt-order')
      await expect(order).toBeVisible({ timeout: 15_000 })

      // No app chrome, no start tap: the order is the screen.
      await expect(page.getByRole('banner')).toHaveCount(0)
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(
        page.getByRole('heading', { level: 1, name: 'Emboscada del puente' }),
      ).toBeVisible()
      await expect(order.locator('.tt-order-now .tt-order-actor')).toHaveText('Arin')
      await expect(order.locator('.tt-order-next .tt-order-after')).toHaveText('Bea')

      // All 16 visible combatants, none of the rest, laid out without scrolling.
      const rows = order.locator('.tt-order-row')
      await expect(rows).toHaveCount(16)
      const list = order.locator('.tt-order-list')
      const layout = await list.evaluate((el) => ({
        scrolls: el.scrollHeight > el.clientHeight + 1,
        columns: getComputedStyle(el).gridTemplateColumns.split(' ').length,
        font: parseFloat(getComputedStyle(el.querySelector('.tt-order-name')!).fontSize),
      }))
      expect(layout.scrolls).toBe(false)
      expect(layout.columns).toBe(size.width >= 1000 ? 3 : 2)
      expect(layout.font).toBeGreaterThanOrEqual(size.width >= 1000 ? 28 : 26)
      expect(
        await page.evaluate(
          () =>
            document.documentElement.scrollHeight <= innerHeight &&
            document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true)

      // The acting row is marked by a chevron and a state, not by colour alone.
      const acting = order.locator('.tt-order-row[aria-current="step"]')
      await expect(acting).toHaveCount(1)
      await expect(acting).toContainText('Arin')
      await expect(acting.locator('.tt-order-mark svg')).toBeVisible()
      expect(await acting.evaluate((el) => getComputedStyle(el).fontWeight)).toBe('700')
      await expect(order.getByText('Figura Encapuchada')).toBeVisible()
      await expectNothingHidden(page)
      await checkWire()
      // The tokens scale with the display (they sat at 44px).
      if (size.width >= 1280)
        expect(
          await order.locator('.tt-order-now .combat-token').evaluate((el) => el.clientWidth),
        ).toBeGreaterThan(60)

      await expectTouchTargets(page, '.tt-status button:visible')
      await audit(page)

      if (process.env.RYT_EVIDENCE)
        await page.screenshot({ path: `${evidenceDir}/order-${role}-${size.name}.png` })
      expect(errors).toEqual([])
    })

    test(`RYT-131 with a map ${role} sees the map under a turn plate at ${size.name}px`, async ({
      page,
    }) => {
      test.setTimeout(90_000)
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.setViewportSize(size)
      const { combat, server } = await prepare(page, role)
      const { id } = seedFight(combat)
      putSceneOnTable(server)
      await page.goto(
        role === 'dm' ? `./campaign/${campaignId}/combat/${id}` : `./campaign/${campaignId}/combat`,
      )
      const checkWire = watchTableResponses(page)
      await openScreen(page, role)
      await begin(page)

      const turn = plate(page)
      await expect(turn).toBeVisible({ timeout: 15_000 })
      await expect(turn).toContainText('Ronda 1')
      await expect(turn).toContainText('Arin')
      await expect(turn).toContainText('Bea')
      await expect(page.locator('.tt-order')).toHaveCount(0)
      await expect(page.locator('.tt-world')).toBeVisible()
      // The map fills the screen.
      const frame = await page.locator('.tt-table').boundingBox()
      expect(frame).toMatchObject({ x: 0, y: 0, width: size.width, height: size.height })
      await expectNothingHidden(page)
      await checkWire()
      await expectTouchTargets(page, '.tt-turnplate button:visible, .tt-status button:visible')
      await audit(page)

      if (process.env.RYT_EVIDENCE)
        await page.screenshot({ path: `${evidenceDir}/map-${role}-${size.name}.png` })
      expect(errors).toEqual([])
    })
  }

test('RYT-131 a Player whose map is closed gets the order without hammering the map', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  const frames: string[] = []
  const calls: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/rpc/get_tabletop')) calls.push(request.url())
  })
  const { combat, server } = await prepare(page, 'player', {
    modules: ['party', 'combat'],
    closed: true,
  })
  // Later routes win: watch the realtime socket the combat fixture otherwise swallows.
  await page.routeWebSocket(/realtime\/v1\/websocket/, (socket) => {
    socket.onMessage((message) => frames.push(String(message)))
  })
  seedFight(combat)
  putSceneOnTable(server)
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await expect(page.locator('.tt-order')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('alert')).toHaveCount(0)
  // No start card: there is no map to play sound for.
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expectNothingHidden(page)
  // One refused call, no retry and no fast poll; and no channel on a table it cannot read.
  const settled = calls.length
  await page.waitForTimeout(7_000)
  expect(settled).toBe(1)
  expect(calls.length).toBe(1)
  expect(frames.join('\n')).toContain('encounters:')
  expect(frames.join('\n')).not.toContain('tabletop:')
})

test('RYT-131 without a map a Player gets an honest message for each failure', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  const { combat } = await prepare(page, 'player', { modules: ['party', 'combat'], closed: true })
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  // No fight yet: what comes next is a fight, never a scene this Player cannot see.
  await expect(page.getByText('No hay combate ahora')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(/en cuanto el DM empiece un combate/)).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText(/escena/)).toHaveCount(0)
  await audit(page)
  seedFight(combat, 2)
  await expect(page.locator('.tt-order')).toBeVisible({ timeout: 20_000 })

  // The fight itself cannot be read (the network): a load failure with a retry, not "forbidden".
  await page.route(/\/rpc\/get_combat_state$/, (route) => route.abort('connectionrefused'))
  await page.reload()
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('El combate no se cargó', { timeout: 20_000 })
  await expect(alert).not.toContainText('no puede ver')
  await expect(alert.getByRole('button', { name: 'Reintentar' })).toBeVisible()
})

test('RYT-131 Escape and the visible key leave the screen', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  const { combat, server } = await prepare(page, 'player')
  seedFight(combat)
  await page.goto(`./campaign/${campaignId}/combat`)
  const heading = page.getByRole('heading', { level: 1, name: 'Emboscada del puente' })
  await expect(heading).toBeVisible({ timeout: 15_000 })

  // Without a map: Escape goes back to where the screen was opened from.
  await page.getByRole('link', { name: /Pantalla de mesa/ }).click()
  await expect(page.locator('.tt-order')).toBeVisible({ timeout: 15_000 })
  await page.keyboard.press('Escape')
  await expect(heading).toBeVisible()
  expect(page.url()).not.toContain('tabletop-table')

  // The visible key does the same.
  await page.getByRole('link', { name: /Pantalla de mesa/ }).click()
  await expect(page.locator('.tt-order')).toBeVisible()
  const leave = page.getByRole('button', { name: 'Salir de la pantalla de mesa' })
  await leave.focus()
  await expect(leave).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(heading).toBeVisible()

  // With a map, Escape works from the start card too.
  putSceneOnTable(server)
  await page.getByRole('link', { name: /Pantalla de mesa/ }).click()
  await expect(page.getByRole('dialog', { name: 'Pantalla de mesa' })).toBeVisible({
    timeout: 15_000,
  })
  await page.keyboard.press('Escape')
  await expect(heading).toBeVisible()

  // A screen opened on its own (the TV) goes to the campaign.
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await expect(page.getByRole('dialog', { name: 'Pantalla de mesa' })).toBeVisible({
    timeout: 15_000,
  })
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(new RegExp(`/campaign/${campaignId}(/party)?$`))
})

test('RYT-131 each turn change is announced once and the acting row follows it', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  const { combat } = await prepare(page, 'dm')
  const { pass } = seedFight(combat)
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  const order = page.locator('.tt-order')
  await expect(order).toBeVisible({ timeout: 15_000 })
  const live = page.locator('.tt-table > .visually-hidden[aria-live="polite"]')
  await expect(live).toHaveText('')
  await live.evaluate((el) => {
    const seen: string[] = []
    ;(window as unknown as { announced: string[] }).announced = seen
    let last = ''
    new MutationObserver(() => {
      const text = el.textContent ?? ''
      if (text && text !== last) seen.push(text)
      last = text
    }).observe(el, { childList: true, characterData: true, subtree: true })
  })

  pass()
  await expect(order.locator('.tt-order-row[aria-current="step"]')).toContainText('Bea', {
    timeout: 20_000,
  })
  await expect(live).toHaveText('Turno de Bea, ronda 1')
  await expect(order.locator('.tt-order-now .tt-order-actor')).toHaveText('Bea')
  pass()
  await expect(order.locator('.tt-order-row[aria-current="step"]')).toContainText('Figura', {
    timeout: 20_000,
  })
  await expect(live).toHaveText('Turno de Figura Encapuchada, ronda 1')
  // Polling again with nothing new says nothing more.
  await page.waitForTimeout(5_000)
  expect(
    await page.evaluate(() => (window as unknown as { announced: string[] }).announced),
  ).toEqual(['Turno de Bea, ronda 1', 'Turno de Figura Encapuchada, ronda 1'])
})

test('RYT-131 the plate moves by pointer and keys, shrinks, and keeps the choice on the device', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  const { combat, server } = await prepare(page, 'dm')
  seedFight(combat, 3)
  putSceneOnTable(server)
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await begin(page)
  const turn = plate(page)
  await expect(turn).toBeVisible({ timeout: 15_000 })
  await expect(turn).toHaveAttribute('data-corner', 'top-left')
  await expect(turn).toHaveAttribute('data-size', 'full')

  // Keyboard: the handle's arrow keys choose a corner, and the move is said.
  const move = turn.getByRole('button', { name: /^Mover la placa de turno/ })
  await move.focus()
  await page.keyboard.press('ArrowRight')
  await expect(turn).toHaveAttribute('data-corner', 'top-right')
  await expect(turn.getByRole('status')).toHaveText('Placa de turno en la esquina superior derecha')
  await page.keyboard.press('ArrowDown')
  await expect(turn).toHaveAttribute('data-corner', 'bottom-right')
  // The bottom corners stay above the status bar. The bar can still be growing (a wider font wraps its
  // keys once the sound and ruler keys arrive) and the plate follows on the next frame, so wait for
  // the two boxes to agree instead of sampling them at one instant.
  await expect
    .poll(async () => {
      const bar = (await page.locator('.tt-status').boundingBox())!
      const box = (await turn.boundingBox())!
      return bar.y - (box.y + box.height)
    })
    .toBeGreaterThanOrEqual(-1)
  // A plain press steps to the next corner clockwise.
  await move.click()
  await expect(turn).toHaveAttribute('data-corner', 'bottom-left')

  // Pointer: dragging follows the pointer and snaps to the corner it is released in.
  // The plate follows the status bar, which can still be growing; wait until it has stopped moving to
  // its corner so the press lands on the handle (hover alone only waits for two steady frames).
  let before = ''
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await move.boundingBox())
        const steady = now === before
        before = now
        return steady
      },
      { intervals: [250] },
    )
    .toBe(true)
  await move.hover()
  await page.mouse.down()
  await page.mouse.move(900, 120, { steps: 6 })
  await expect(turn).toHaveClass(/is-dragging/)
  await page.mouse.up()
  await expect(turn).toHaveAttribute('data-corner', 'top-right')

  // Shrinking leaves the acting name alone; growing brings the next one back.
  await turn.getByRole('button', { name: 'Reducir la placa de turno' }).click()
  await expect(turn).toHaveAttribute('data-size', 'small')
  await expect(turn).toContainText('Arin')
  await expect(turn).not.toContainText('Después')
  await expectTouchTargets(page, '.tt-turnplate button:visible')
  await audit(page)

  // The choice survives a reload.
  await page.reload()
  await begin(page)
  await expect(plate(page)).toHaveAttribute('data-corner', 'top-right', { timeout: 15_000 })
  await expect(plate(page)).toHaveAttribute('data-size', 'small')
  await plate(page).getByRole('button', { name: 'Ampliar la placa de turno' }).click()
  await expect(plate(page)).toContainText('Después')
  await page.reload()
  await begin(page)
  await expect(plate(page)).toHaveAttribute('data-size', 'full', { timeout: 15_000 })
})

test('RYT-131 the plate works when the device blocks storage', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  await page.addInitScript(() => {
    const blocked = (key: string) => key === 'rytta-table-plate'
    const get = Storage.prototype.getItem
    const set = Storage.prototype.setItem
    Storage.prototype.getItem = function (key: string) {
      if (blocked(key)) throw new DOMException('blocked', 'SecurityError')
      return get.call(this, key)
    }
    Storage.prototype.setItem = function (key: string, value: string) {
      if (blocked(key)) throw new DOMException('blocked', 'SecurityError')
      return set.call(this, key, value)
    }
  })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const { combat, server } = await prepare(page, 'dm')
  seedFight(combat, 3)
  putSceneOnTable(server)
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await begin(page)
  const turn = plate(page)
  await expect(turn).toHaveAttribute('data-corner', 'top-left', { timeout: 15_000 })
  await turn.getByRole('button', { name: /^Mover la placa de turno/ }).click()
  await expect(turn).toHaveAttribute('data-corner', 'top-right')
  await page.reload()
  await begin(page)
  await expect(plate(page)).toHaveAttribute('data-corner', 'top-left', { timeout: 15_000 })
  expect(errors).toEqual([])
})

test('RYT-131 the table screen says what it cannot show', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  const { combat } = await prepare(page, 'dm')
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await expect(page.getByText('Nada en la mesa')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByText(/empieza un combate/)).toBeVisible()
  await audit(page)
  // A fight that starts turns the same screen into the order.
  seedFight(combat, 3)
  await expect(page.locator('.tt-order')).toBeVisible({ timeout: 20_000 })
})

/** Rows keep to their own space: none overlaps another or the status bar, names stay in two lines. */
async function expectRowsApart(page: Page) {
  const problems = () =>
    page.evaluate(() => {
      const list = document.querySelector<HTMLElement>('.tt-order-list')!
      const listBox = list.getBoundingClientRect()
      const bar = document.querySelector('.tt-status')!.getBoundingClientRect()
      const rows = [...list.querySelectorAll<HTMLElement>('.tt-order-row')]
      const rects = rows.map((row) => row.getBoundingClientRect())
      const out: string[] = []
      if (listBox.bottom > bar.top + 1) out.push('the list runs under the status bar')
      rows.forEach((row, i) => {
        const rect = rects[i]!
        const name = row.querySelector<HTMLElement>('.tt-order-name')!
        const box = name.getBoundingClientRect()
        const line = parseFloat(getComputedStyle(name).lineHeight)
        const label = row.textContent?.slice(0, 30)
        if (box.top < rect.top - 1 || box.bottom > rect.bottom + 1)
          out.push(`name leaves its row: ${label}`)
        if (box.height > line * 2 + 2) out.push(`name takes more than two lines: ${label}`)
        if (name.scrollWidth > name.clientWidth + 1) out.push(`name runs sideways: ${label}`)
        rects.forEach((other, j) => {
          if (j <= i) return
          const across = Math.min(rect.right, other.right) - Math.max(rect.left, other.left)
          const down = Math.min(rect.bottom, other.bottom) - Math.max(rect.top, other.top)
          if (across > 1 && down > 1) out.push(`rows overlap: ${label}`)
        })
      })
      return out
    })
  // A change of text size takes the rows a moment to settle.
  await expect.poll(problems).toEqual([])
}

// Verdana is wider than the fonts the app asks for: CI runs on Linux with wider glyphs and a
// minimum font size, so every size rule is also read with it.
const wideFont = '* { font-family: Verdana, sans-serif !important }'

/** The size of a name's type and whether it was made smaller because it did not fit. */
const nameTypes = (page: Page) =>
  page.evaluate(async () => {
    // Two frames let the instant transitions of reduced motion finish before the type is read.
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    return Object.fromEntries(
      [...document.querySelectorAll<HTMLElement>('.tt-order-name')].map((el) => [
        el.textContent!,
        { small: el.hasAttribute('data-long'), size: parseFloat(getComputedStyle(el).fontSize) },
      ]),
    )
  })

test('RYT-135 with reduced motion the names are measured once and then left alone', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 1280, height: 720 })
  const { combat } = await prepare(page, 'player')
  seedFight(combat, 9, { long: true })
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await expect(page.locator('.tt-order-row')).toHaveCount(14, { timeout: 15_000 })
  await expect(page.getByText('Guardiana Ancestral de la Cripta')).toBeVisible()
  // Once the screen has settled, nothing measures the names again: no attribute flips and every
  // name keeps its height, frame after frame.
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const names = [...document.querySelectorAll<HTMLElement>('.tt-order-name')]
          let flips = 0
          const watcher = new MutationObserver((records) => (flips += records.length))
          for (const el of names)
            watcher.observe(el, { attributes: true, attributeFilter: ['data-long'] })
          const heights = new Set<string>()
          for (let frame = 0; frame < 60; frame += 1) {
            await new Promise((done) => requestAnimationFrame(done))
            heights.add(names.map((el) => Math.round(el.getBoundingClientRect().height)).join())
          }
          watcher.disconnect()
          return { flips, layouts: heights.size }
        }),
      { timeout: 20_000 },
    )
    .toEqual({ flips: 0, layouts: 1 })
})

for (const size of sizes)
  for (const [zoom, wide] of [
    ['100%', false],
    ['150%', false],
    ['100%', true],
  ] as const) {
    test(`RYT-131 long names stay in their rows at ${size.name}px and ${zoom} text${wide ? ' with a wide font' : ''}`, async ({
      page,
    }) => {
      test.setTimeout(90_000)
      await page.setViewportSize(size)
      const { combat } = await prepare(page, 'player')
      seedFight(combat, 9, { long: true })
      await page.goto(`./campaign/${campaignId}/tabletop-table`)
      await expect(page.locator('.tt-order-row')).toHaveCount(14, { timeout: 15_000 })
      await page.evaluate((fontSize) => (document.documentElement.style.fontSize = fontSize), zoom)
      if (wide) await page.addStyleTag({ content: wideFont })
      await expect(page.getByText('Guardiana Ancestral de la Cripta')).toBeVisible()
      await expectRowsApart(page)
      await audit(page)
      // A trailing number never wraps away from its word ("Goblin" over "3").
      expect(
        await page.evaluate(
          () =>
            [...document.querySelectorAll('.tt-order-tail')].filter(
              (tail) => tail.getClientRects().length > 1,
            ).length,
        ),
      ).toBe(0)
      // RYT-135: only a name that does not fit at the normal size takes the smaller type.
      await expect
        .poll(async () => {
          const types = await nameTypes(page)
          return {
            plain: !types['Goblin 1']!.small && !types['Arin']!.small,
            longest: types['Guardiana Ancestral de la Cripta Olvidada de Vadoscuro']!.small,
          }
        })
        .toEqual({ plain: true, longest: true })
      const types = await nameTypes(page)
      for (const [name, type] of Object.entries(types))
        if (!type.small) expect(type.size, name).toBe(types['Goblin 1']!.size)
        else expect(type.size, name).toBeLessThan(types['Goblin 1']!.size)
      // A name that is long by its letters but fits keeps the type of the others (wide screens).
      if (size.width >= 1920 && zoom === '100%' && !wide)
        expect(types['Figura Encapuchada']!.small).toBe(false)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      if (process.env.RYT_EVIDENCE)
        await page.screenshot({
          path: `docs/evidence/ui-review/ryt-135/order-long-names-${size.name}-${zoom.replace('%', '')}${wide ? '-wide' : ''}.png`,
        })
    })
  }

test('RYT-131 the order follows a re-ordered and a shortened fight', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const { combat } = await prepare(page, 'player')
  const { encounter } = seedFight(combat, 5)
  const idOf = (name: string) => encounter.combatants.find((c) => c.name === name)!.id
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  const rows = page.locator('.tt-order-row')
  const acting = page.locator('.tt-order-row[aria-current="step"]')
  await expect(rows).toHaveCount(8, { timeout: 15_000 })
  await expect(acting).toContainText('Arin')

  // A total changed mid-round moves its row; the acting row stays Arin's.
  encounter.combatants.find((c) => c.name === 'Goblin 5')!.initiative = 110
  await expect(rows.first()).toContainText('Goblin 5', { timeout: 20_000 })
  await expect(acting).toContainText('Arin')

  // A combatant removed from the fight leaves the order.
  combat.act('remove_combatant', { target_combatant: idOf('Goblin 2') })
  await expect(rows).toHaveCount(7, { timeout: 20_000 })
  await expect(page.locator('.tt-order-list')).not.toContainText('Goblin 2')
  await expect(acting).toContainText('Arin')

  // The acting combatant removed: the turn passes on and the row mark follows it.
  combat.act('remove_combatant', { target_combatant: idOf('Arin') })
  await expect(acting).toContainText('Bea', { timeout: 20_000 })
  await expect(rows).toHaveCount(6)
  await expect(page.getByRole('alert')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('RYT-131 a hidden creature’s turn is announced without a name', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  const { combat } = await prepare(page, 'player')
  const { encounter } = seedFight(combat, 3)
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await expect(page.locator('.tt-order')).toBeVisible({ timeout: 15_000 })
  const live = page.locator('.tt-table > .visually-hidden[aria-live="polite"]')
  // The fixture cannot pass the turn to a hidden creature, so the DM's pick is set directly.
  encounter.active = encounter.combatants.find((c) => c.name === 'Wyvern Secreta')!.id
  await expect(live).toHaveText('Un turno fuera de vista, ronda 1', { timeout: 20_000 })
  await expect(page.locator('.tt-order-actor')).toHaveText('Turno oculto')
  await expect(page.locator('.tt-order-next')).toHaveCount(0)
  await expect(page.locator('.tt-order-row[aria-current="step"]')).toHaveCount(0)
  await expectNothingHidden(page)
})

test('RYT-131 a turned table mirrors the plate’s arrow keys and its announced corner', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  const { combat, server } = await prepare(page, 'dm')
  seedFight(combat, 3)
  const scene = putSceneOnTable(server)
  server.act('set_tabletop_live', {
    target_campaign: campaignId,
    request_id: 'turned',
    patch: {
      scene_id: scene,
      screen: { diagonal_in: 32, px_w: 1920, px_h: 1080, base_mm: 25.4, fine: 1, flip: true },
    },
  })
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await begin(page)
  const turn = plate(page)
  await expect(turn).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.tt-table')).toHaveClass(/is-flipped/)
  const move = turn.getByRole('button', { name: /^Mover la placa de turno/ })
  await move.focus()
  // Right on the screen is left in the turned frame: the plate is already at the left, so it stays.
  await page.keyboard.press('ArrowRight')
  await expect(turn).toHaveAttribute('data-corner', 'top-left')
  // Left on the screen moves it to the other side of its frame, and the corner named is the screen's.
  await page.keyboard.press('ArrowLeft')
  await expect(turn).toHaveAttribute('data-corner', 'top-right')
  await expect(turn.getByRole('status')).toHaveText(
    'Placa de turno en la esquina inferior izquierda',
  )
  // The plate is where the screen says: at the bottom left of the physical screen.
  const box = (await turn.boundingBox())!
  expect(box.x + box.width / 2).toBeLessThan(640)
  expect(box.y + box.height / 2).toBeGreaterThan(360)
})

test('RYT-131 the table screen at 390px: order and map', async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 390, height: 844 })
  const { combat, server } = await prepare(page, 'player')
  seedFight(combat)
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  const order = page.locator('.tt-order')
  await expect(order).toBeVisible({ timeout: 15_000 })
  // One column; the list may scroll here, and the acting row is in view.
  expect(
    await order
      .locator('.tt-order-list')
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length),
  ).toBe(1)
  await expect(order.locator('.tt-order-row[aria-current="step"]')).toBeInViewport()
  await expectNothingHidden(page)
  await expectTouchTargets(page, '.tt-status button:visible')
  await audit(page)
  if (process.env.RYT_EVIDENCE) await page.screenshot({ path: `${evidenceDir}/order-390.png` })

  putSceneOnTable(server)
  await page.reload()
  await begin(page)
  const turn = plate(page)
  await expect(turn).toBeVisible({ timeout: 15_000 })
  const box = (await turn.boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(390)
  await expectTouchTargets(page, '.tt-turnplate button:visible, .tt-status button:visible')
  await audit(page)
  if (process.env.RYT_EVIDENCE) await page.screenshot({ path: `${evidenceDir}/map-390.png` })
})

// Evidence: both themes and languages, with and without a map, at the three sizes.
test('RYT-131 evidence captures', async ({ page }) => {
  test.skip(!process.env.RYT_EVIDENCE, 'Evidence captures run with RYT_EVIDENCE')
  test.setTimeout(300_000)
  const { combat, server } = await prepare(page, 'dm')
  seedFight(combat)
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  for (const scene of [false, true]) {
    if (scene) putSceneOnTable(server)
    for (const language of ['es', 'en'])
      for (const theme of ['default', 'parchment'])
        for (const size of sizes) {
          // The start card asks for full screen, and a full-screen window cannot be resized.
          await page.evaluate(() => document.fullscreenElement && document.exitFullscreen())
          await page.setViewportSize(size)
          await page.evaluate(
            ([l, t]) => {
              localStorage.setItem('rytta-language', l!)
              localStorage.setItem('rytta-theme', t!)
            },
            [language, theme],
          )
          await page.reload()
          if (scene) {
            await page.locator('.tt-start-button').click()
            await expect(page.locator('.tt-turnplate')).toBeVisible({ timeout: 15_000 })
            await page.waitForTimeout(600)
          } else await expect(page.locator('.tt-order')).toBeVisible({ timeout: 15_000 })
          await page.screenshot({
            path: `${evidenceDir}/${scene ? 'map' : 'order'}-${theme === 'default' ? 'hearth' : 'parchment'}-${language}-${size.name}.png`,
          })
        }
  }
})

test('RYT-135 leaving the table screen puts keyboard focus back on the Player link', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  const { combat } = await prepare(page, 'player')
  seedFight(combat)
  await page.goto(`./campaign/${campaignId}/combat`)
  const link = page.getByRole('link', { name: /Pantalla de mesa/ })
  await expect(link).toBeVisible({ timeout: 15_000 })
  for (const leave of ['Escape', 'key'] as const) {
    await link.focus()
    await page.keyboard.press('Enter')
    await expect(page.locator('.tt-order')).toBeVisible({ timeout: 15_000 })
    if (leave === 'Escape') await page.keyboard.press('Escape')
    else {
      await page.getByRole('button', { name: 'Salir de la pantalla de mesa' }).focus()
      await page.keyboard.press('Enter')
    }
    await expect(page.locator('.tt-order')).toHaveCount(0)
    await expect(link).toBeFocused()
    // It stays there: focus is not taken again, frame after frame.
    expect(new Set(await focusAcrossFrames(page, 40)).size).toBe(1)
    await expect(link).toBeFocused()
  }
  // A Player who moves on before the return finishes keeps the control they chose.
  await link.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.tt-order')).toBeVisible({ timeout: 15_000 })
  await page.keyboard.press('Escape')
  // The screen is gone and the link is back before the person moves on with Tab.
  await expect(page.locator('.tt-order')).toHaveCount(0)
  await expect(link).toBeVisible()
  await page.keyboard.press('Tab')
  const after = await focusAcrossFrames(page, 40)
  expect(after.some((label) => label.includes('Pantalla de mesa'))).toBe(false)
  expect(new Set(after).size).toBe(1)
  await expect(link).not.toBeFocused()
})

test('RYT-135 a fight that cannot be loaded says the fight, in English too', async ({ page }) => {
  test.setTimeout(90_000)
  await page.addInitScript(() => localStorage.setItem('rytta-language', 'en'))
  await page.setViewportSize(sizes[1]!)
  const { combat } = await prepare(page, 'player', { modules: ['party', 'combat'], closed: true })
  seedFight(combat, 2)
  await page.route(/\/rpc\/get_combat_state$/, (route) => route.abort('connectionrefused'))
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('The fight did not load', { timeout: 20_000 })
  await expect(alert).not.toContainText('tabletop')
  await expect(alert.getByRole('button', { name: /Try again|Retry/ })).toBeVisible()
})

test('RYT-131 the offline state stays visible on the order screen and goes with the connection', async ({
  page,
  context,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  const { combat } = await prepare(page, 'player')
  seedFight(combat, 3)
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  const order = page.locator('.tt-order')
  await expect(order).toBeVisible({ timeout: 15_000 })
  const offline = page.locator('.tt-status-net.is-offline')
  await expect(offline).toHaveCount(0)
  await context.setOffline(true)
  await expect(offline).toBeVisible()
  await expect(offline).toContainText('Sin conexión')
  // More than words: the order is marked and the acting name is underlined.
  await expect(order).toHaveClass(/is-stale/)
  expect(
    await order
      .locator('.tt-order-actor')
      .evaluate((el) => getComputedStyle(el).textDecorationLine),
  ).toBe('underline')
  await expectTouchTargets(page, '.tt-status button:visible')
  await audit(page)
  await context.setOffline(false)
  await expect(offline).toHaveCount(0)
  await expect(order).not.toHaveClass(/is-stale/)
})

test('RYT-131 the offline state stays visible on the plate over the map and goes with the connection', async ({
  page,
  context,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  const { combat, server } = await prepare(page, 'dm')
  seedFight(combat, 3)
  putSceneOnTable(server)
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await begin(page)
  const turn = plate(page)
  await expect(turn).toBeVisible({ timeout: 15_000 })
  await expect(turn).not.toHaveClass(/is-stale/)
  await context.setOffline(true)
  await expect(turn).toHaveClass(/is-stale/)
  await expect(turn.locator('.tt-turnplate-stale')).toContainText('Sin conexión')
  await expect(page.locator('.tt-status-net.is-offline')).toBeVisible()
  await audit(page)
  await context.setOffline(false)
  await expect(turn).not.toHaveClass(/is-stale/)
  await expect(page.locator('.tt-status-net.is-offline')).toHaveCount(0)
})

/** Records the behaviour each scrollIntoView call asked for, to read what a motion setting did. */
async function spyOnScrolling(page: Page) {
  await page.addInitScript(() => {
    const scrolls: string[] = []
    ;(window as unknown as { scrolls: string[] }).scrolls = scrolls
    const original = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = function (arg?: boolean | ScrollIntoViewOptions) {
      scrolls.push(typeof arg === 'object' ? (arg.behavior ?? 'auto') : 'auto')
      return original.call(this, arg as ScrollIntoViewOptions)
    }
  })
}
const scrolls = (page: Page) =>
  page.evaluate(() => (window as unknown as { scrolls: string[] }).scrolls)

/** Everything inside an element that could move: a transition with a length or a running animation. */
const motionOf = (element: Locator) =>
  element.evaluate((el) =>
    [el, ...el.querySelectorAll('*')].flatMap((node) => {
      const style = getComputedStyle(node)
      const durations = style.transitionDuration.split(',').map((d) => parseFloat(d))
      const moving = durations.some((d) => d > 0.001) && style.transitionProperty !== 'none'
      const animated = style.animationName !== 'none' && parseFloat(style.animationDuration) > 0.001
      return moving || animated ? [`${node.tagName}.${String(node.className)}`] : []
    }),
  )

test('RYT-131 reduced motion: the acting row and the plate neither transition nor animate, and the order follows without smoothing', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  await spyOnScrolling(page)
  const { combat, server } = await prepare(page, 'dm')
  const { pass } = seedFight(combat, 13)
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  const order = page.locator('.tt-order')
  await expect(order).toBeVisible({ timeout: 15_000 })
  const acting = order.locator('.tt-order-row[aria-current="step"]')
  await expect(acting).toContainText('Arin')
  expect(await motionOf(acting)).toEqual([])
  pass()
  await expect(acting).toContainText('Bea', { timeout: 20_000 })
  expect(await motionOf(acting)).toEqual([])
  expect(await motionOf(order.locator('.tt-order-now'))).toEqual([])
  const followed = await scrolls(page)
  expect(followed.length).toBeGreaterThan(0)
  expect(followed.every((behavior) => behavior === 'auto')).toBe(true)

  // With a map, the plate and everything on it.
  putSceneOnTable(server)
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await begin(page)
  const turn = plate(page)
  await expect(turn).toBeVisible({ timeout: 15_000 })
  expect(await motionOf(turn)).toEqual([])
  // Moving it jumps to the corner.
  await turn.getByRole('button', { name: /^Mover la placa de turno/ }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(turn).toHaveAttribute('data-corner', 'top-right')
  expect(await motionOf(turn)).toEqual([])
})

test('RYT-131 without a reduced-motion setting the order follows the turn smoothly', async ({
  page,
}) => {
  // The control for the test above: the same spy sees "smooth" when motion is allowed.
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  await spyOnScrolling(page)
  const { combat } = await prepare(page, 'dm')
  seedFight(combat, 13)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await expect(page.locator('.tt-order')).toBeVisible({ timeout: 15_000 })
  expect(await scrolls(page)).toContain('smooth')
})

// ---- RYT-266 (M9): what the DM shows to everybody ------------------------------------------------

const onTable = (page: Page) => page.locator('.table-show')
const tide = 'Bajó la marea y dejó en la arena las llaves de una casa que nadie recuerda. '
async function showing(page: Page, role: Role, install: { map?: boolean; flip?: boolean } = {}) {
  const { combat, server } = await prepare(page, role)
  seedFight(combat, 3)
  if (install.map !== false) {
    const scene = putSceneOnTable(server)
    if (install.flip)
      server.act('set_tabletop_live', {
        target_campaign: campaignId,
        request_id: 'turned',
        patch: {
          scene_id: scene,
          screen: { diagonal_in: 32, px_w: 1920, px_h: 1080, base_mm: 25.4, fine: 1, flip: true },
        },
      })
  }
  // Last: the live channel is this one's.
  const realtime = await realtimeFixture(page)
  const shows = await showingFixture(page)
  const signal = () =>
    expect
      .poll(() =>
        realtime.push('show_signals', shows.signal(role === 'dm' ? dmId : playerId, campaignId)),
      )
      .toBeGreaterThan(0)
  return {
    shows,
    signal,
    async arrive(seed: ShowSeed) {
      const id = shows.put(seed)
      await signal()
      return id
    },
  }
}
/** All of it is on the screen, above the status row. */
async function fits(page: Page, what: Locator) {
  const box = (await what.boundingBox())!
  const view = page.viewportSize()!
  const bar = (await page.locator('.tt-status').boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(0)
  expect(box.x + box.width).toBeLessThanOrEqual(view.width)
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(bar.y + 1)
}

for (const role of ['dm', 'player'] as const)
  for (const size of sizes)
    test(`RYT-266 what is for everybody covers the map, ${role} at ${size.name}px`, async ({
      page,
    }) => {
      test.setTimeout(90_000)
      await page.setViewportSize(size)
      const table = await showing(page, role)
      await page.goto(`./campaign/${campaignId}/tabletop-table`)
      await begin(page)
      await expect(page.locator('.tt-world')).toBeVisible({ timeout: 15_000 })
      await expect(onTable(page)).toHaveCount(0)
      const shown = await table.arrive({ kind: 'picture', picture: { width: 768, height: 1024 } })
      const frame = page.locator('.table-show-frame')
      await expect(frame).toBeVisible()
      await expect(
        frame.getByRole('img', { name: 'Un faro apagado entre la niebla' }),
      ).toBeVisible()
      await expect(frame).toContainText('El faro, desde la barca')
      await fits(page, frame)
      // Neither who shows it, nor who has seen it, nor a way to close it.
      await expect(onTable(page)).not.toContainText('Olga')
      await expect(onTable(page).getByRole('button')).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Salir' })).toBeVisible()
      await audit(page)
      if (process.env.RYT_EVIDENCE)
        await page.screenshot({
          path: `docs/evidence/ui-review/ryt-266/s3-table-${role}-${size.name}-picture.png`,
        })
      const papers: [string, ShowSeed][] = [
        ['letter', { kind: 'letter' }],
        ['letter-long', { kind: 'letter', content: { body: tide.repeat(28).trim() } }],
        ['note', { kind: 'note' }],
        ['poster', { kind: 'poster', picture: { width: 1024, height: 1024 } }],
        ['poster-no-picture', { kind: 'poster' }],
        ['card', { kind: 'card' }],
        ['card-picture', { kind: 'card', picture: { width: 1024, height: 768 } }],
      ]
      const paper = page.locator('.table-show .paper')
      for (const [name, seed] of role === 'dm' ? papers : papers.slice(0, 1)) {
        await table.arrive(seed)
        await expect(paper).toHaveAttribute('data-kind', seed.kind!)
        await expect(onTable(page)).toHaveCount(1)
        await expect(page.locator('.table-show-room')).not.toHaveAttribute('data-cut', /.*/)
        await fits(page, paper)
        // It reads from a chair.
        expect(
          await paper.evaluate((node) => parseFloat(getComputedStyle(node).fontSize)),
        ).toBeGreaterThanOrEqual(16)
        await audit(page)
        if (name === 'poster' && size.width > size.height) {
          // Side by side, so both are large: its picture is most of the height of the paper.
          const [whole, picture, title] = [
            (await paper.boundingBox())!,
            (await paper.locator('.paper-picture').boundingBox())!,
            (await paper.locator('.paper-title').boundingBox())!,
          ]
          expect(picture.x + picture.width).toBeLessThan(title.x)
          expect(picture.height).toBeGreaterThan(whole.height * 0.7)
          expect(whole.width).toBeGreaterThan(whole.height)
        }
        if (process.env.RYT_EVIDENCE) {
          await page.waitForTimeout(400)
          await page.screenshot({
            path: `docs/evidence/ui-review/ryt-266/s3-table-${role}-${size.name}-${name}.png`,
          })
        }
      }
      // It marks nothing, and it goes when the DM stops it.
      expect(table.shows.sent('mark_show')).toEqual([])
      table.shows.stop(null)
      await table.signal()
      await expect(onTable(page)).toHaveCount(0)
      expect(shown).toBeTruthy()
    })

for (const role of ['dm', 'player'] as const)
  test(`RYT-266 what is for some never comes out on the table (${role})`, async ({ page }) => {
    await page.setViewportSize(sizes[1]!)
    const table = await showing(page, role)
    await page.goto(`./campaign/${campaignId}/tabletop-table`)
    await begin(page)
    await expect(page.locator('.tt-world')).toBeVisible({ timeout: 15_000 })
    await table.arrive({ kind: 'note', people: [playerId] })
    await page.waitForTimeout(1500)
    await expect(onTable(page)).toHaveCount(0)
    // Neither the line of a phone nor its window: this screen is the whole table's.
    await expect(page.locator('.show-line, .shown-content')).toHaveCount(0)
    expect(await page.content()).not.toContain('escalera')
    expect(table.shows.sent('get_my_shows')).toEqual([])
  })

test('RYT-266 over the order without a map, and turned with the table', async ({ page }) => {
  await page.setViewportSize(sizes[1]!)
  const table = await showing(page, 'dm', { map: false })
  table.shows.put({ kind: 'letter' })
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await expect(page.locator('.tt-order')).toBeVisible({ timeout: 15_000 })
  await expect(page.locator('.table-show .paper')).toBeVisible()
  await fits(page, page.locator('.table-show .paper'))
})

test('RYT-266 a table turned round shows it turned round', async ({ page }) => {
  await page.setViewportSize(sizes[1]!)
  const table = await showing(page, 'dm', { flip: true })
  table.shows.put({ kind: 'letter' })
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await begin(page)
  await expect(page.locator('.tt-table')).toHaveClass(/is-flipped/)
  const [greeting, signature] = [
    page.locator('.table-show .paper-greeting'),
    page.locator('.table-show .paper-signature'),
  ]
  await expect(greeting).toBeVisible()
  expect((await greeting.boundingBox())!.y).toBeGreaterThan((await signature.boundingBox())!.y)
})

test('RYT-266 without its picture, its title alone; then the picture by itself', async ({
  page,
}) => {
  test.setTimeout(90_000)
  await page.setViewportSize(sizes[1]!)
  const table = await showing(page, 'dm')
  table.shows.fail('picture', { times: 40 })
  table.shows.put({ kind: 'picture' })
  await page.goto(`./campaign/${campaignId}/tabletop-table`)
  await begin(page)
  await expect(onTable(page)).toHaveText('El faro, desde la barca')
  await expect(onTable(page).getByRole('img')).toHaveCount(0)
  table.shows.fail('picture', { times: 0 })
  await expect(onTable(page).getByRole('img', { name: /Un faro apagado/ })).toBeVisible({
    timeout: 25_000,
  })
})

for (const pictured of [false, true])
  test(`RYT-266 no word of a poster is broken on the table, ${pictured ? 'with' : 'without'} a picture`, async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await page.setViewportSize(sizes[1]!)
    const table = await showing(page, 'dm')
    await page.goto(`./campaign/${campaignId}/tabletop-table`)
    await begin(page)
    await expect(page.locator('.tt-world')).toBeVisible({ timeout: 15_000 })
    const broken: Record<string, string[]> = {}
    for (const word of [...titles, longest]) {
      await table.arrive({
        kind: 'poster',
        content: { title: word, who: word, reward: word },
        ...(pictured && { picture: { width: 1024, height: 768 } }),
      })
      const paper = page.locator('.table-show .paper')
      await expect(paper.locator('.paper-title')).toHaveText(word)
      await expect(paper).toBeVisible()
      await fits(page, paper)
      const found = await brokenWords(paper)
      if (found.length > 0) broken[word] = found
    }
    expect(broken).toEqual({})
  })
