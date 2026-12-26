import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  beaId,
  campaignId,
  characterId,
  dmId,
  identityFixture,
  otherCampaignId,
  peerId,
  playerId,
} from './fixtures/identity.ts'
import { clippedLabels, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { chronicleServer } from './fixtures/chronicles.ts'
import { combatServer } from './fixtures/combat.ts'
import { newsServer } from './fixtures/news.ts'
import { nextSessionServer } from './fixtures/next-session.ts'
import { realtimeFixture } from './fixtures/realtime.ts'
import { shopsFixture } from './fixtures/shops.ts'
import { showingFixture, type ShowSeed, type ShowServer } from './fixtures/showing.ts'
import { tabletopServer } from './fixtures/tabletop.ts'
import { tradeServer } from './fixtures/trades.ts'
import { brokenWords, longest, titles } from './fixtures/words.ts'

// RYT-266: what the DM shows, on the phone of a Player. It opens at once over a screen nobody is
// using, and it never takes anything from somebody: then it is a line at the top, or it waits.
const campaign = `./campaign/${campaignId}`
const long = 'Bajó la marea y dejó en la arena las llaves de una casa que nadie recuerda. '

type Options = Parameters<typeof identityFixture>[1]
/** `install`: the servers of other modules, which would take the live channel if they came later. */
async function player(
  page: Page,
  options: Options = {},
  install: () => Promise<unknown> = () => Promise.resolve(),
) {
  const fixture = await identityFixture(page, {
    player: true,
    party: true,
    sheet: 'complete',
    inventory: true,
    modules: ['party', 'inventory', 'shops', 'glossary', 'combat', 'tabletop'],
    ...options,
  })
  await install()
  const realtime = await realtimeFixture(page)
  const shows = await showingFixture(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const signal = () =>
    expect
      .poll(() => realtime.push('show_signals', shows.signal(playerId, campaignId)))
      .toBeGreaterThan(0)
  return {
    fixture,
    realtime,
    shows,
    signal,
    /** The DM shows it now, with the page open. */
    async arrive(seed: ShowSeed = { kind: 'note' }) {
      const id = shows.put(seed)
      await signal()
      return id
    },
    async stop(id: string) {
      shows.stop(id)
      await signal()
    },
  }
}
const ready = async (page: Page, path = 'party') => {
  await page.goto(path === '' ? './' : `${campaign}/${path}`)
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
}

/** The page may still be drawing what it read, which takes the focus away. */
const focusOn = (control: Locator) =>
  expect(async () => {
    await control.focus()
    await control.page().waitForTimeout(300)
    await expect(control).toBeFocused({ timeout: 100 })
  }).toPass()
const viewer = (page: Page) => page.locator('.shown-content')
const line = (page: Page) => page.locator('.show-line')
const closeKey = (page: Page) => viewer(page).getByRole('button', { name: 'Cerrar' })
const zoomKey = (page: Page) => viewer(page).getByRole('button', { name: 'Ampliar' })
const noteText = 'No bajéis por la escalera. Os esperan abajo.'
/** What opens by itself holds every press for a moment. */
const settled = (page: Page) => page.waitForTimeout(500)
const marks = (shows: ShowServer) =>
  shows.sent('mark_show').map(({ body }) => (body.closed ? 'closed' : 'opened'))

async function onlyALine(page: Page) {
  await expect(line(page)).toBeVisible()
  await expect(line(page)).toContainText('Olga te enseña algo')
  // Long enough for anything that was going to open.
  await page.waitForTimeout(700)
  await expect(viewer(page)).toHaveCount(0)
}
async function audit(page: Page, scope: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const { violations } = await new AxeBuilder({ page })
    .include(scope)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze()
  expect(violations).toEqual([])
  await expectTouchTargets(page.locator(scope), 'button:visible', { height: 44, width: 44 })
  expect(await clippedLabels(page.locator(scope), 'button')).toEqual([])
}
async function shot(page: Page, name: string) {
  if (!process.env.RYT_EVIDENCE) return
  await page.waitForLoadState('networkidle').catch(() => undefined)
  await page.waitForTimeout(400)
  await page.screenshot({
    path: `docs/evidence/ui-review/ryt-266/s3-${page.viewportSize()!.width}-${name}.png`,
  })
}
async function see(page: Page, state: 'hidden' | 'visible') {
  await page.evaluate((state) => {
    Object.defineProperty(document, 'visibilityState', { value: state, configurable: true })
    Object.defineProperty(document, 'hidden', { value: state === 'hidden', configurable: true })
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
  }, state)
}
const inside = async (outer: Locator, inner: Locator) => {
  const [a, b] = [(await outer.boundingBox())!, (await inner.boundingBox())!]
  return b.x >= a.x - 1 && b.x + b.width <= a.x + a.width + 1
}

for (const [language, theme] of [
  ['es', 'default'],
  ['es', 'parchment'],
  ['en', 'default'],
] as const)
  test(`RYT-266 a picture opens at once and closes with one touch (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    await page.addInitScript(
      ([language, theme]) => {
        localStorage.setItem('rytta-language', language!)
        localStorage.setItem('rytta-theme', theme!)
      },
      [language, theme],
    )
    const table = await player(page)
    await ready(page)
    const before = page.locator('main a:visible, main button:visible').first()
    await focusOn(before)
    await table.arrive({ kind: 'picture', label: 'Ahogado', picture: { width: 768, height: 1024 } })
    const dialog = page.getByRole('dialog', {
      name: es ? 'Olga te lo enseña' : 'Olga is showing you this',
    })
    await expect(dialog).toBeVisible()
    const picture = dialog.getByRole('img', { name: 'Un faro apagado entre la niebla' })
    await expect(picture).toBeVisible()
    await expect(dialog.getByText('El faro, desde la barca')).toBeVisible()
    // Whole, never cropped: its box is the room and the picture is contained in it.
    expect(await picture.evaluate((node) => getComputedStyle(node).objectFit)).toBe('contain')
    const close = dialog.getByRole('button', { name: es ? 'Cerrar' : 'Close' })
    await expect(close).toBeFocused()
    // It is over everything, and the username question and the cards know it.
    expect(
      await page.evaluate(
        () =>
          document.elementFromPoint(innerWidth / 2, innerHeight - 4)?.closest('.shown-content') !==
          null,
      ),
    ).toBe(true)
    await audit(page, '.shown-content')
    await shot(page, `picture-${language}-${theme}`)
    // What the DM calls it is on no answer that reached this phone.
    expect(await page.content()).not.toContain('Ahogado')
    await expect.poll(() => marks(table.shows)).toEqual(['opened'])
    await settled(page)
    await close.click()
    await expect(viewer(page)).toHaveCount(0)
    await expect(before).toBeFocused()
    await expect.poll(() => marks(table.shows)).toEqual(['opened', 'closed'])
    // Closed is closed: neither the next read nor a reload brings it back.
    await table.signal()
    await page.waitForTimeout(500)
    await expect(viewer(page)).toHaveCount(0)
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
    await page.waitForTimeout(1000)
    await expect(viewer(page)).toHaveCount(0)
    await expect(line(page)).toHaveCount(0)
  })

test('RYT-266 the bar says who shows it and who else sees it', async ({ page }) => {
  const table = await player(page)
  await ready(page)
  const title = (name: string) => page.getByRole('dialog', { name, exact: true })
  await table.arrive({ kind: 'note', people: [playerId] })
  await expect(title('Olga te lo enseña solo a ti')).toBeVisible()
  await shot(page, 'note-only-you')
  await table.arrive({ kind: 'note', people: [playerId, peerId] })
  await expect(title('Olga te lo enseña solo a ti y a Bea')).toBeVisible()
  await table.arrive({ kind: 'note', by: null, people: [playerId] })
  await expect(title('El DM te lo enseña solo a ti')).toBeVisible()
  await table.arrive({ kind: 'note', by: null })
  await expect(title('El DM te lo enseña')).toBeVisible()
})

test('RYT-266 it opens on My campaigns too, and again after a reload while it is read', async ({
  page,
}) => {
  const table = await player(page)
  await ready(page, '')
  await table.arrive()
  await expect(viewer(page)).toContainText(noteText)
  await page.reload()
  await expect(viewer(page)).toContainText(noteText)
})

test('RYT-266 for somebody else there is nothing: no line, no window, no word', async ({
  page,
}) => {
  const table = await player(page)
  await ready(page)
  await table.arrive({ kind: 'note', people: [peerId] })
  await page.waitForTimeout(1200)
  await expect(viewer(page)).toHaveCount(0)
  await expect(line(page)).toHaveCount(0)
  expect(table.shows.sent('mark_show')).toEqual([])
})

// ---- the rows of "Opening without taking anything away" -----------------------------------------

for (const theme of ['default', 'parchment', 'barbarian'])
  test(`RYT-266 whoever is writing gets a line, and keeps the words and the place (${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, theme === 'default')
    await page.addInitScript((theme) => localStorage.setItem('rytta-theme', theme), theme)
    const table = await player(page)
    await ready(page, 'glossary')
    const field = page.getByRole('main').getByRole('searchbox').first()
    await field.click()
    await page.keyboard.type('embosc')
    await table.arrive()
    await onlyALine(page)
    await expect(field).toBeFocused()
    // The keys that follow go where they were going.
    await page.keyboard.type('ada')
    await expect(field).toHaveValue('emboscada')
    await expect(page.getByRole('status').filter({ hasText: 'Olga te enseña algo' })).toHaveCount(1)
    await audit(page, '.top-notices')
    await shot(page, `line-writing-${theme}`)
    // It stays a line when the writing ends.
    await field.blur()
    await onlyALine(page)
    await field.focus()
    await line(page).click()
    await expect(viewer(page)).toContainText(noteText)
    await expect(line(page)).toHaveCount(0)
    await settled(page)
    await closeKey(page).click()
    await expect(viewer(page)).toHaveCount(0)
    await expect(field).toBeFocused()
    await expect(field).toHaveValue('emboscada')
  })

test('RYT-266 a purchase being confirmed stays as it was, under the line and after it', async ({
  page,
}) => {
  const table = await player(page)
  await shopsFixture(page, table.fixture)
  await ready(page, 'shops')
  await page.getByRole('button', { name: 'Añadir Poción de curación al carrito' }).click()
  await page.getByRole('button', { name: /Revisar carrito|Abrir carrito/ }).click()
  const cart = page.getByRole('dialog', { name: 'Carrito' })
  const buy = cart.getByRole('button', { name: /^Comprar por/ })
  await expect(buy).toBeVisible()
  // Where it rests once the sheet has come in; the line does not move it.
  await page.waitForTimeout(600)
  const place = await buy.boundingBox()
  await table.arrive()
  await onlyALine(page)
  expect(await buy.boundingBox()).toEqual(place)
  await audit(page, '.show-line')
  await shot(page, 'line-buying')
  await line(page).click()
  await expect(viewer(page)).toContainText(noteText)
  await settled(page)
  // Escape is the curtain's alone: the sheet under it stays.
  await page.keyboard.press('Escape')
  await expect(viewer(page)).toHaveCount(0)
  await expect(cart).toBeVisible()
  await buy.click()
  await expect(
    page.getByRole('status').filter({ hasText: /Compra completada por \d+ po/ }),
  ).toBeVisible()
})

for (const [what, open] of Object.entries({
  'the profile menu': async (page: Page) => {
    await page.getByRole('button', { name: /Perfil/ }).click()
    return page.getByRole('menu')
  },
  Ajustes: async (page: Page) => {
    await page.getByRole('button', { name: /Perfil/ }).click()
    await page.getByRole('menuitem', { name: 'Ajustes', exact: true }).click()
    return page.getByRole('dialog', { name: 'Ajustes' })
  },
  Novedades: async (page: Page) => {
    await page.locator('[data-news-bell]').click()
    return page.getByRole('dialog', { name: 'Novedades' })
  },
} satisfies Record<string, (page: Page) => Promise<Locator>>))
  test(`RYT-266 with ${what} open it is a line, and it stays open`, async ({ page }) => {
    const table = await player(page)
    newsServer({ campaignId, playerId, dmId, characterId }).install(page, table.realtime)
    await ready(page)
    const layer = await open(page)
    await expect(layer).toBeVisible()
    await table.arrive()
    await onlyALine(page)
    await expect(layer).toBeVisible()
    // Its own way out is never under the line.
    const out = layer.getByRole('button', { name: /^Cerrar/ }).first()
    if (await out.count()) {
      await expect
        .poll(() =>
          out.evaluate((node) => {
            const { x, y, width, height } = node.getBoundingClientRect()
            return node.contains(document.elementFromPoint(x + width / 2, y + height / 2))
          }),
        )
        .toBe(true)
      await shot(page, `line-over-${what}`)
      await line(page).click()
      await expect(viewer(page)).toBeVisible()
      await settled(page)
      await closeKey(page).click()
      await expect(viewer(page)).toHaveCount(0)
      await expect(layer).toBeVisible()
      await out.click()
      await expect(layer).toHaveCount(0)
    }
  })

test('RYT-266 during a trade it is a line', async ({ page, browser }, info) => {
  const table = await player(page)
  const trades = tradeServer()
  // It takes the live channel: here both are read every few seconds.
  await trades.install(page, characterId)
  const { viewport, hasTouch, baseURL } = info.project.use
  const bea = await (await browser.newContext({ viewport, hasTouch, baseURL })).newPage()
  await identityFixture(bea, { player: true, party: true, sheet: 'complete', as: peerId })
  await trades.install(bea, beaId)
  await ready(page)
  await ready(bea)
  await bea
    .getByRole('article', { name: 'Arin' })
    .getByRole('button', { name: 'Comerciar con Arin' })
    .click()
  await page.getByRole('button', { name: 'Abrir el trueque' }).click({ timeout: 20_000 })
  const window = page.getByRole('dialog', { name: 'Trueque con Bea' })
  await expect(window).toBeVisible()
  table.shows.put({ kind: 'note' })
  await expect(line(page)).toBeVisible({ timeout: 20_000 })
  await onlyALine(page)
  await expect(window).toBeVisible()
  await shot(page, 'line-trade')
  await bea.context().close()
})

function fight() {
  const combat = combatServer()
  const { encounter_id: id } = combat.act('create_encounter', { encounter_name: 'Paso' }) as {
    encounter_id: string
  }
  combat.act('add_combatants', {
    target_encounter: id,
    entries: [
      { kind: 'character', character_id: characterId },
      { kind: 'character', character_id: beaId },
    ],
  })
  const encounter = combat.encounters.find((entry) => entry.id === id)!
  encounter.combatants.forEach((c, index) => (c.initiative = 100 - index))
  combat.act('set_encounter_status', { target_encounter: id, new_status: 'active' })
  return {
    combat,
    pass: () =>
      combat.act('advance_turn', {
        target_encounter: id,
        direction: 1,
        expected_active: encounter.active,
        request_id: crypto.randomUUID(),
      }),
  }
}

test('RYT-266 on their own turn it is a line; on the turn of another it opens', async ({
  page,
}) => {
  const { combat, pass } = fight()
  const table = await player(page, {}, () => combat.install(page))
  await page.goto(`${campaign}/combat`)
  await expect(page.locator('.combat-table-active')).toHaveText('¡Te toca!')
  const first = await table.arrive()
  await onlyALine(page)
  await expect(page.getByRole('button', { name: /^Terminar mi turno/ })).toBeVisible()
  await shot(page, 'line-own-turn')
  await table.stop(first)
  await expect(line(page)).toHaveCount(0)
  pass()
  await expect(page.locator('.combat-table-active')).toHaveText('Bea', { timeout: 20_000 })
  await table.arrive()
  await expect(viewer(page)).toBeVisible()
})

test('RYT-266 a note for some never comes out by itself on the screen of a fight', async ({
  page,
}) => {
  const { combat, pass } = fight()
  const table = await player(page, {}, () => combat.install(page))
  pass()
  await page.goto(`${campaign}/combat`)
  await expect(page.locator('.combat-table-active')).toHaveText('Bea')
  await table.arrive({ kind: 'note', people: [playerId] })
  await onlyALine(page)
  // The table may be looking: neither what it is nor for whom.
  expect(await page.locator('body').innerText()).not.toContain('escalera')
  expect(await page.locator('body').innerText()).not.toContain('solo a ti')
  await page.reload()
  await onlyALine(page)
  // One for everybody that is open gives way to a line, not to the note.
  const all = await table.arrive({ kind: 'card' })
  await line(page).click()
  await expect(viewer(page)).toContainText('Suena la campana')
  table.shows.stop(all)
  await table.arrive({ kind: 'note', people: [playerId] })
  await onlyALine(page)
  await line(page).click()
  await expect(viewer(page)).toContainText('escalera')
})

test('RYT-266 on the map of a phone, their turn too', async ({ page }, info) => {
  test.skip(info.project.name !== 'identity-mobile', 'The map is the page at 390px')
  const map = tabletopServer()
  const table = await player(page, {}, async () => {
    await fight().combat.install(page)
    await map.install(page)
  })
  const scene = map.act('save_tabletop_scene', {
    target_campaign: campaignId,
    target_scene: null,
    expected_revision: null,
    request_id: 'scene',
    fields: { name: 'La cala', map_kind: 'blank', ground: 'sand', cols: 12, rows: 10, items: [] },
  }) as { id: string }
  map.act('set_tabletop_live', {
    target_campaign: campaignId,
    request_id: 'live',
    patch: { scene_id: scene.id, view_x: 6, view_y: 5 },
  })
  await page.goto(`${campaign}/tabletop`)
  await expect(page.locator('.tt-pm-strip')).toHaveClass(/is-yours/, { timeout: 15_000 })
  await table.arrive()
  await onlyALine(page)
  // Under the strip of the map, which keeps its way out.
  const [strip, own] = [
    (await page.locator('.tt-pm-strip').boundingBox())!,
    (await line(page).boundingBox())!,
  ]
  expect(own.y).toBeGreaterThanOrEqual(strip.y + strip.height - 1)
  await shot(page, 'line-map')
})

test('RYT-266 while dice roll or a finger is on the screen it waits, and then opens', async ({
  page,
}) => {
  const table = await player(page)
  await ready(page)
  // The stage of the 3D dice, which reduced motion never loads.
  await page.evaluate(() => {
    const stage = document.createElement('div')
    stage.className = 'dice-stage is-rolling'
    document.body.append(stage)
  })
  const first = await table.arrive()
  await page.waitForTimeout(1200)
  await expect(viewer(page)).toHaveCount(0)
  await expect(line(page)).toHaveCount(0)
  await page.evaluate(() => document.querySelector('.dice-stage')!.classList.remove('is-rolling'))
  await expect(viewer(page)).toBeVisible()
  await table.stop(first)
  await expect(viewer(page)).toHaveCount(0)
  await settled(page)

  await page.mouse.move(200, 400)
  await page.mouse.down()
  const second = await table.arrive()
  await page.waitForTimeout(1200)
  await expect(viewer(page)).toHaveCount(0)
  await page.mouse.up()
  await expect(viewer(page)).toBeVisible()
  await table.stop(second)
  await expect(viewer(page)).toHaveCount(0)
  await settled(page)

  // A finger that scrolls: the browser takes the pointer away, and the finger is still there.
  const touch = await page.context().newCDPSession(page)
  const at = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
    touch.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: y === undefined ? [] : [{ x: 200, y }],
    })
  await at('touchStart', 600)
  for (let y = 580; y > 400; y -= 20) await at('touchMove', y)
  await table.arrive()
  await page.waitForTimeout(1200)
  await expect(viewer(page)).toHaveCount(0)
  await at('touchEnd')
  await expect(viewer(page)).toBeVisible()
})

test('RYT-266 nothing holds it for ever: after six seconds it opens', async ({ page }) => {
  const table = await player(page)
  await ready(page)
  await page.mouse.move(200, 400)
  await page.mouse.down()
  await table.arrive()
  await page.waitForTimeout(4500)
  await expect(viewer(page)).toHaveCount(0)
  await expect(viewer(page)).toBeVisible({ timeout: 5000 })
})

test('RYT-266 a press that opens something counts as what it opens', async ({ page }) => {
  const table = await player(page)
  await ready(page)
  const profile = page.getByRole('button', { name: /Perfil/ })
  const box = (await profile.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await table.arrive()
  await page.waitForTimeout(600)
  await page.mouse.up()
  await expect(page.getByRole('menu')).toBeVisible()
  await onlyALine(page)
})

test('RYT-266 a sheet half edited is something in hand, though no field has the keyboard', async ({
  page,
}) => {
  const table = await player(page)
  await page.goto(`${campaign}/party/${characterId}`)
  await page.getByRole('button', { name: 'Editar la ficha' }).click()
  const bar = page.getByRole('region', { name: 'Editando la ficha' })
  await expect(bar).toBeVisible()
  await table.arrive()
  await onlyALine(page)
  await expect(bar).toBeVisible()
})

test('RYT-266 a sheet that closes with a press outside does not close with the line', async ({
  page,
}) => {
  const table = await player(page)
  await nextSessionServer({
    dmIds: [dmId],
    now: '2027-01-05T18:00:00+00:00',
    date: { day: '2027-01-07', time: '19:00', place: 'Casa de Olga' },
    people: [
      {
        user_id: playerId,
        name: null,
        character: { id: characterId, name: 'Arin', class_key: 'bard' },
        answer: 'yes',
      },
    ],
  }).install(page)
  await ready(page)
  await page.getByRole('button', { name: 'Añadir a mi calendario' }).click()
  const sheet = page.locator('[data-slot="drawer-popup"]')
  await expect(sheet).toBeVisible()
  await table.arrive()
  await onlyALine(page)
  await expect(sheet).toBeVisible()
  await line(page).click()
  await expect(viewer(page)).toBeVisible()
  await settled(page)
  await expect(closeKey(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(viewer(page)).toHaveCount(0)
  await expect(sheet).toBeVisible()
  await page.waitForTimeout(400)
  expect(await sheet.evaluate((node) => node.contains(document.activeElement))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
})

test('RYT-266 a notice with a button that is there for seconds is not covered', async ({
  page,
}) => {
  const table = await player(page)
  await ready(page)
  // As the app draws it: words, and one key beside its cross.
  await page.evaluate(() => {
    const notice = document.createElement('div')
    notice.className = 'stash-notice'
    notice.innerHTML = '<p>Has cogido 2</p><button class="stash-notice-back">Devolver</button>'
    document.body.append(notice)
  })
  await table.arrive()
  await onlyALine(page)
})

test('RYT-266 one over another takes its place, and is said', async ({ page }) => {
  const table = await player(page)
  await ready(page)
  await table.arrive({ kind: 'letter', content: { body: long.repeat(30) } })
  await expect(viewer(page)).toContainText('A quien lleve')
  await settled(page)
  await zoomKey(page).click()
  await expect(zoomKey(page)).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.shown-body').evaluate((node) => node.scrollTo(0, 400))
  await table.arrive({ kind: 'poster' })
  await expect(viewer(page).getByRole('heading', { name: 'Se busca' })).toBeVisible()
  await expect(viewer(page)).toHaveCount(1)
  await expect(viewer(page).getByRole('status')).toHaveText('Olga te lo enseña. Se busca')
  // From the top and at its own size.
  await expect(zoomKey(page)).toHaveAttribute('aria-pressed', 'false')
  expect(await page.locator('.shown-body').evaluate((node) => node.scrollTop)).toBe(0)
  await expect.poll(() => marks(table.shows)).toEqual(['opened', 'opened'])
  await settled(page)
  await closeKey(page).click()
  await expect(viewer(page)).toHaveCount(0)
  await page.waitForTimeout(500)
  await expect(line(page)).toHaveCount(0)
})

test('RYT-266 a second one while there is a line: still one line, and it leads to the last', async ({
  page,
}) => {
  const table = await player(page)
  await ready(page, 'glossary')
  await page.getByRole('main').getByRole('searchbox').first().focus()
  await table.arrive()
  await onlyALine(page)
  await page.getByRole('main').getByRole('searchbox').first().blur()
  await table.arrive({ kind: 'card' })
  await onlyALine(page)
  await expect(line(page)).toHaveCount(1)
  await line(page).click()
  await expect(viewer(page)).toContainText('Suena la campana')
})

// ---- closing, and what closes it ----------------------------------------------------------------

test('RYT-266 Back closes it and only it, and a tap meant for the page does not', async ({
  page,
}) => {
  const table = await player(page)
  await ready(page)
  const address = page.url()
  // The tap that was on its way when it opened: pressed from the page itself, as soon as there is
  // something to press, since a test that waits its turn may come too late.
  await page.evaluate(() => {
    const watcher = new MutationObserver(() => {
      const close = document.querySelector<HTMLElement>('.shown-content button')
      if (!close) return
      watcher.disconnect()
      setTimeout(() => {
        close.click()
        document.documentElement.dataset.pressed = 'yes'
      }, 120)
    })
    watcher.observe(document.body, { childList: true, subtree: true })
  })
  await table.arrive()
  await expect(page.locator('html')).toHaveAttribute('data-pressed', 'yes')
  await page.waitForTimeout(300)
  await expect(viewer(page)).toBeVisible()
  await settled(page)
  await page.goBack()
  await expect(viewer(page)).toHaveCount(0)
  expect(page.url()).toBe(address)
  await expect(page.locator('#main-content')).toBeFocused()

  // The second tap of a double one finds nothing: under "Cerrar" there is the way to My campaigns.
  await table.arrive({ kind: 'card' })
  await expect(viewer(page)).toBeVisible()
  await settled(page)
  const box = (await closeKey(page).boundingBox())!
  await page.mouse.dblclick(box.x + 20, box.y + 20, { delay: 20 })
  await expect(viewer(page)).toHaveCount(0)
  await page.waitForTimeout(300)
  expect(page.url()).toBe(address)
})

test('RYT-266 when the DM stops showing it, it closes and says so', async ({ page }) => {
  const table = await player(page)
  await ready(page)
  const before = page.locator('main a:visible, main button:visible').first()
  await focusOn(before)
  const id = await table.arrive()
  await expect(viewer(page)).toBeVisible()
  await table.stop(id)
  await expect(viewer(page)).toHaveCount(0)
  await expect(
    page.getByRole('status').filter({ hasText: 'Olga ha dejado de mostrarlo' }),
  ).toHaveCount(1)
  const notice = page.locator('.show-stopped')
  await expect(notice).toBeVisible()
  await shot(page, 'stopped')
  await expect(before).toBeFocused()
  await expect(notice).toHaveCount(0, { timeout: 8000 })
  expect(marks(table.shows)).toEqual(['opened'])
  // A line goes too, with nothing to say.
  await ready(page, 'glossary')
  await page.getByRole('main').getByRole('searchbox').first().focus()
  const second = await table.arrive()
  await onlyALine(page)
  await table.stop(second)
  await expect(line(page)).toHaveCount(0)
})

test('RYT-266 without connection what is open stays, and what came meanwhile is read on coming back', async ({
  page,
  context,
}) => {
  const table = await player(page)
  await ready(page)
  await table.arrive()
  await expect(viewer(page)).toBeVisible()
  await context.setOffline(true)
  table.realtime.drop()
  await page.waitForTimeout(800)
  await expect(viewer(page)).toContainText(noteText)
  await settled(page)
  await closeKey(page).click()
  await expect(viewer(page)).toHaveCount(0)
  table.shows.put({ kind: 'card' })
  await page.waitForTimeout(800)
  await expect(viewer(page)).toHaveCount(0)
  await context.setOffline(false)
  await expect(viewer(page).or(line(page))).toBeVisible({ timeout: 20_000 })
})

test('RYT-266 with Rytta in the background it waits, and only opens what is still shown', async ({
  page,
}) => {
  const table = await player(page)
  await ready(page)
  await see(page, 'hidden')
  const id = await table.arrive()
  await page.waitForTimeout(800)
  await expect(viewer(page)).toHaveCount(0)
  expect(marks(table.shows)).toEqual([])
  // Stopped with nobody to hear the signal: coming back reads first.
  table.shows.stop(id)
  await see(page, 'visible')
  await page.waitForTimeout(1000)
  await expect(viewer(page)).toHaveCount(0)
  await see(page, 'hidden')
  await table.arrive()
  await see(page, 'visible')
  await expect(viewer(page)).toBeVisible()
  await expect.poll(() => marks(table.shows)).toEqual(['opened'])
})

test('RYT-266 the same thing shown again while it is open is opened again for the DM', async ({
  page,
}) => {
  const table = await player(page)
  await ready(page)
  const first = await table.arrive()
  await expect.poll(() => marks(table.shows)).toEqual(['opened'])
  await settled(page)
  const second = await table.arrive()
  await expect.poll(() => marks(table.shows)).toEqual(['opened', 'opened'])
  expect(table.shows.sent('mark_show').map(({ body }) => body.target_show)).toEqual([first, second])
  await expect(viewer(page).getByRole('status')).toHaveText('Olga te lo enseña. Nota')
})

test('RYT-266 an opening that was not saved is told again with the next answer', async ({
  page,
}) => {
  const table = await player(page)
  await ready(page)
  // The first try and its two more.
  table.shows.fail('mark_show', { times: 3 })
  await table.arrive()
  await expect(viewer(page)).toBeVisible()
  await expect.poll(() => marks(table.shows).length, { timeout: 15_000 }).toBe(3)
  await page.waitForTimeout(1000)
  expect(marks(table.shows)).toHaveLength(3)
  await table.signal()
  await expect.poll(() => marks(table.shows).length).toBe(4)
  // Saved: nothing is left to tell.
  await table.signal()
  await page.waitForTimeout(1000)
  expect(marks(table.shows)).toHaveLength(4)
})

test('RYT-266 what was closed without signal stays closed after a reload, and is told', async ({
  page,
  context,
}) => {
  const table = await player(page)
  await ready(page)
  const id = await table.arrive()
  await expect.poll(() => marks(table.shows)).toEqual(['opened'])
  await settled(page)
  await context.setOffline(true)
  await closeKey(page).click()
  await expect(viewer(page)).toHaveCount(0)
  // Not even the reload finds the server at first.
  table.shows.fail('mark_show', { times: 3 })
  await context.setOffline(false)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible()
  await expect
    .poll(() => table.shows.sent('mark_show').at(-1)?.body, { timeout: 15_000 })
    .toMatchObject({ target_show: id, closed: true })
  await page.waitForTimeout(1500)
  await expect(viewer(page)).toHaveCount(0)
  await expect(line(page)).toHaveCount(0)
  await expect
    .poll(
      async () => {
        await table.signal()
        return page.evaluate(() =>
          Object.keys(localStorage).filter((key) => key.startsWith('rytta.show.marks.')),
        )
      },
      { timeout: 20_000 },
    )
    .toEqual([])
})

test('RYT-266 telling the DM what was opened never holds the next one', async ({ page }) => {
  const table = await player(page)
  await ready(page)
  table.shows.delay('mark_show', 9000)
  await table.arrive()
  await expect(viewer(page)).toBeVisible()
  await settled(page)
  await closeKey(page).click()
  await expect(viewer(page)).toHaveCount(0)
  await settled(page)
  await table.arrive({ kind: 'card' })
  await expect(viewer(page)).toContainText('Suena la campana', { timeout: 3000 })
})

test('RYT-266 an answer from before the phone slept opens nothing when it wakes', async ({
  page,
}) => {
  const table = await player(page)
  let old = ''
  page.on('response', async (response) => {
    if (response.url().endsWith('/rpc/get_my_shows')) old = await response.text().catch(() => old)
  })
  await ready(page)
  await see(page, 'hidden')
  const id = await table.arrive()
  await expect.poll(() => old).toContain(id)
  // One more read leaves, answered with what there was, and the phone sleeps before it lands.
  let asked = 0
  let land = () => {}
  const landing = new Promise<void>((resolve) => (land = resolve))
  await page.route(/\/rpc\/get_my_shows$/, async (route) => {
    asked += 1
    if (asked > 1) return route.fallback()
    const body = old
    await landing
    await route.fulfill({ status: 200, contentType: 'application/json', body })
  })
  await table.signal()
  await expect.poll(() => asked).toBe(1)
  table.shows.stop(id)
  await see(page, 'visible')
  await page.waitForTimeout(300)
  land()
  // It asks again by itself, and nothing came out meanwhile.
  for (let look = 0; look < 15; look += 1) {
    await expect(viewer(page)).toHaveCount(0)
    await page.waitForTimeout(100)
  }
  expect(asked).toBeGreaterThan(1)
  await expect(line(page)).toHaveCount(0)
  expect(marks(table.shows)).toEqual([])
  // And what is shown from then on opens.
  await table.arrive({ kind: 'card' })
  await expect(viewer(page)).toBeVisible()
})

test('RYT-266 of another campaign it is always a line with its name', async ({ page }) => {
  const table = await player(page)
  await ready(page)
  await table.arrive({
    kind: 'note',
    campaign: { id: otherCampaignId, name: 'Winter at the Keep' },
  })
  await onlyALine(page)
  await expect(line(page)).toContainText('Winter at the Keep')
  await audit(page, '.top-notices')
  await shot(page, 'line-elsewhere')
  await line(page).click()
  await expect(viewer(page)).toContainText(noteText)
})

test('RYT-266 a loot card and the question about the username wait for it', async ({ page }) => {
  const table = await player(page, { username: null })
  const news = newsServer({ campaignId, playerId, dmId, characterId, actorName: 'Olga' })
  news.install(page, table.realtime)
  table.shows.put({ kind: 'note' })
  await ready(page)
  await expect(viewer(page)).toBeVisible()
  await page.waitForTimeout(5000)
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await closeKey(page).click()
  await expect(viewer(page)).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Elige tu nombre de usuario' })).toBeVisible()
  // And over the question, which is being answered, it is a line.
  await table.arrive({ kind: 'card' })
  await onlyALine(page)
})

test('RYT-266 a picture whose link ran out is asked for again; then its reader asks', async ({
  page,
}) => {
  const table = await player(page)
  await ready(page)
  table.shows.fail('picture', { times: 2 })
  await table.arrive({ kind: 'picture' })
  await expect(viewer(page)).toBeVisible()
  await expect(
    viewer(page).getByRole('img', { name: 'Un faro apagado entre la niebla' }),
  ).toBeVisible()
  await settled(page)
  await closeKey(page).click()

  table.shows.fail('picture', { times: 40 })
  await table.arrive({ kind: 'picture', content: { title: 'La cala' } })
  const retry = viewer(page).getByRole('button', { name: 'Reintentar' })
  await expect(retry).toBeVisible()
  await expect(viewer(page).getByText('La cala')).toBeVisible()
  await audit(page, '.shown-content')
  await shot(page, 'picture-failed')
  table.shows.fail('picture', { times: 0 })
  await settled(page)
  await retry.click()
  await expect(
    viewer(page).getByRole('img', { name: 'Un faro apagado entre la niebla' }),
  ).toBeVisible()
  await expect(retry).toHaveCount(0)
})

test('RYT-266 all of it with the keyboard', async ({ page }) => {
  const table = await player(page)
  await shopsFixture(page, table.fixture)
  await ready(page, 'glossary')
  const field = page.getByRole('main').getByRole('searchbox').first()
  await field.focus()
  await table.arrive({ kind: 'letter', content: { body: long.repeat(30) } })
  await onlyALine(page)
  // The line is among the notices, before the page.
  for (
    let step = 0;
    step < 40 && !(await line(page).evaluate((n) => n === document.activeElement));
    step += 1
  )
    await page.keyboard.press('Shift+Tab')
  await expect(line(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(closeKey(page)).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(zoomKey(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(zoomKey(page)).toHaveAttribute('aria-pressed', 'true')
  await page.keyboard.press('Tab')
  await page.keyboard.press('PageDown')
  await expect
    .poll(() => page.locator('.shown-body').evaluate((node) => node.scrollTop))
    .toBeGreaterThan(100)
  // The keyboard goes round inside it.
  await page.keyboard.press('Tab')
  await expect(closeKey(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(viewer(page)).toHaveCount(0)
})

// ---- the papers ---------------------------------------------------------------------------------

const papers: Record<string, ShowSeed> = {
  letter: { kind: 'letter' },
  'letter-one-line': {
    kind: 'letter',
    content: { greeting: '', body: 'Ven.', signature: 'Íñigo Muñoz de Úbeda' },
  },
  'letter-long': {
    kind: 'letter',
    content: {
      body: Array.from({ length: 12 }, () => long.repeat(4).trim()).join('\n\n'),
      signature: 'Íñigo Muñoz de Úbeda, capitán de la Güera',
    },
  },
  'letter-unsigned': { kind: 'letter', content: { signature: '' } },
  note: { kind: 'note' },
  'note-one-line': { kind: 'note', content: { body: 'Corred.' } },
  'note-long': { kind: 'note', content: { body: long.repeat(15).trim() } },
  poster: { kind: 'poster', picture: { width: 1024, height: 1024 } },
  'poster-tall': { kind: 'poster', picture: { width: 600, height: 1200 } },
  'poster-no-picture': { kind: 'poster' },
  'poster-title-only': {
    kind: 'poster',
    content: { who: '', body: '', reward: '', reward_for: '', signature: '' },
  },
  'poster-long': {
    kind: 'poster',
    content: {
      title: 'Recompensa por el contramaestre de Úbeda',
      who: 'Íñigo Muñoz de Úbeda, llamado el Contramaestre',
      body: long.repeat(7).trim(),
      reward: '1.250 piezas de oro y un barco pequeño',
    },
  },
  card: { kind: 'card' },
  'card-picture': { kind: 'card', picture: { width: 1024, height: 640 } },
}
for (const [name, seed] of Object.entries(papers))
  test(`RYT-266 paper: ${name}`, async ({ page }, info) => {
    const table = await player(page)
    table.shows.put(seed)
    await ready(page)
    await expect(viewer(page)).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const paper = page.locator('.shown-body .paper')
    const whole = async () => {
      expect(await inside(page.locator('.shown-body'), paper)).toBe(true)
      // No word, letter or picture leaves its sheet, and the sheet grows with them.
      const out = await paper.evaluate((node) => {
        const sheet = node.querySelector('.paper-sheet')!
        const room = sheet.getBoundingClientRect()
        const tilted = getComputedStyle(node).rotate !== 'none' ? 12 : 1
        return [...sheet.querySelectorAll('p, h2, img, svg')]
          .filter((el) => {
            const range = document.createRange()
            range.selectNodeContents(el)
            const box = el.matches('img, svg')
              ? el.getBoundingClientRect()
              : range.getBoundingClientRect()
            return (
              box.left < room.left - tilted ||
              box.right > room.right + tilted ||
              box.top < room.top - tilted ||
              box.bottom > room.bottom + tilted
            )
          })
          .map((el) => el.className)
      })
      expect(out).toEqual([])
      expect(
        await page.locator('.shown-body').evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true)
    }
    await whole()
    await audit(page, '.shown-content')
    await shot(page, `paper-${name}`)
    await settled(page)
    const size = () => paper.evaluate((node) => parseFloat(getComputedStyle(node).fontSize))
    const own = await size()
    expect(own).toBeGreaterThanOrEqual(18)
    await zoomKey(page).click()
    await expect.poll(async () => (await size()) / own).toBeCloseTo(1.4, 1)
    await whole()
    await shot(page, `paper-${name}-large`)
    await zoomKey(page).click()
    await page.addStyleTag({ content: 'html { font-size: 150% !important }' })
    await expect.poll(size).toBeGreaterThan(own * 1.45)
    await whole()
    await audit(page, '.shown-content')
    if (info.project.name === 'identity-mobile') await shot(page, `paper-${name}-150`)
  })

/** On screen, with its letters. */
const drawnPaper = async (page: Page, words: string) => {
  const paper = page.locator('.shown-body .paper')
  await expect(paper).toContainText(words)
  await expect(paper).toBeVisible()
  return paper
}
const large = (page: Page) => page.addStyleTag({ content: 'html { font-size: 150% !important }' })

for (const width of [360, 390, 820])
  test(`RYT-266 no word of a poster is broken at ${width}px, at any size of letter`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'identity-mobile', 'It sets its own widths')
    test.setTimeout(120_000)
    await page.setViewportSize({ width, height: width === 820 ? 1180 : 780 })
    const table = await player(page)
    await ready(page)
    const broken: Record<string, string[]> = {}
    const look = async (word: string, how: string) => {
      const found = await brokenWords(await drawnPaper(page, word))
      if (found.length > 0) broken[`${word}, ${how}`] = found
    }
    const show = (word: string) =>
      table.arrive({
        kind: 'poster',
        content: {
          title: word,
          who: word,
          reward: word,
          body: '',
          reward_for: word,
          signature: word,
        },
      })
    for (const word of [...titles, longest]) {
      await show(word)
      await look(word, 'as it is')
    }
    await settled(page)
    for (const word of titles) {
      await show(word)
      await drawnPaper(page, word)
      await settled(page)
      await zoomKey(page).click()
      await expect(zoomKey(page)).toHaveAttribute('aria-pressed', 'true')
      await look(word, 'enlarged')
    }
    await large(page)
    await look(titles.at(-1)!, '150% and enlarged')
    for (const word of [...titles, longest]) {
      await show(word)
      await look(word, '150%')
    }
    expect(broken).toEqual({})
  })

test('RYT-266 nor of a note, a letter or a signature', async ({ page }) => {
  test.setTimeout(90_000)
  const table = await player(page)
  await ready(page)
  const body = 'Encontraréis inmediatamente al contramaestre bajo la escalera.'
  const seeds: ShowSeed[] = [
    { kind: 'note', content: { body } },
    {
      kind: 'letter',
      content: { greeting: 'Queridísimos aventureros:', body, signature: 'Contramaestre' },
    },
    { kind: 'card', content: { title: 'Proclamación extraordinaria', body } },
  ]
  for (const text of [100, 150]) {
    if (text === 150) await large(page)
    for (const seed of seeds) {
      await table.arrive(seed)
      const paper = await drawnPaper(page, 'contramaestre')
      await expect(paper).toHaveAttribute('data-kind', seed.kind!)
      expect(await brokenWords(paper), `${seed.kind} ${text}%`).toEqual([])
      await settled(page)
      await zoomKey(page).click()
      await expect(paper).toHaveAttribute('data-large', 'true')
      expect(await brokenWords(paper), `${seed.kind} ${text}% enlarged`).toEqual([])
      await shot(page, `words-${seed.kind}-${text}-large`)
    }
  }
  // Longer than any line: a hyphen where the browser knows how, in the language of the page.
  expect(await page.locator('.paper-text').evaluate((node) => getComputedStyle(node).hyphens)).toBe(
    'auto',
  )
  await expect(page.locator('html')).toHaveAttribute('lang', 'es')
})

test('RYT-266 a paper waits for its letters, and never changes them in front of its reader', async ({
  page,
}) => {
  const table = await player(page)
  let letGo = () => {}
  const held = new Promise<void>((resolve) => (letGo = resolve))
  await page.route(/literata.*\.woff2/, async (route) => {
    await held
    await route.fallback()
  })
  await ready(page)
  await table.arrive({ kind: 'poster', content: { title: 'Recompensa' } })
  await expect(closeKey(page)).toBeVisible()
  const title = page.locator('.shown-body .paper-title')
  await expect(title).toHaveCount(1)
  await expect(title).toBeHidden()
  letGo()
  await expect(title).toBeVisible()
  const sizes = await title.evaluate(async (node) => {
    const seen = new Set<string>()
    for (let frame = 0; frame < 60; frame += 1) {
      await new Promise((done) => requestAnimationFrame(done))
      const { width, height } = node.getBoundingClientRect()
      seen.add(`${getComputedStyle(node).fontSize} ${Math.round(width)} ${Math.round(height)}`)
    }
    return [...seen]
  })
  expect(sizes).toHaveLength(1)
  expect(await page.evaluate(() => document.fonts.check("700 20px 'Literata Variable'"))).toBe(true)
  expect(await brokenWords(page.locator('.shown-body .paper'))).toEqual([])
})

test('RYT-266 letters that never come do not keep the paper from its reader', async ({ page }) => {
  const table = await player(page)
  await page.route(/(literata|marck).*\.woff2/, (route) => route.abort())
  await ready(page)
  await table.arrive({ kind: 'poster', content: { title: 'RECOMPENSA' } })
  const paper = await drawnPaper(page, 'RECOMPENSA')
  expect(await brokenWords(paper)).toEqual([])
})

test('RYT-266 a poster enlarged keeps its words whole, and prints its picture as it is', async ({
  page,
}, info) => {
  const table = await player(page)
  table.shows.put({ kind: 'poster', picture: { width: 1024, height: 768 } })
  await ready(page)
  const title = viewer(page).getByRole('heading', { name: 'Se busca' })
  await expect(title).toBeVisible()
  await settled(page)
  const lines = () =>
    title.evaluate((node) => {
      const range = document.createRange()
      range.selectNodeContents(node)
      return new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size
    })
  expect(await lines()).toBe(1)
  const paper = page.locator('.shown-body .paper')
  const before = (await paper.boundingBox())!.width
  await zoomKey(page).click()
  await expect(zoomKey(page)).toHaveAttribute('aria-pressed', 'true')
  if (info.project.name === 'identity-tablet') {
    expect(await lines()).toBe(1)
    expect((await paper.boundingBox())!.width).toBeGreaterThan(before * 1.35)
  }
  // Multiplied by the paper, a night scene went black.
  const picture = viewer(page).locator('.paper-picture')
  expect(await picture.evaluate((node) => getComputedStyle(node).mixBlendMode)).toBe('normal')
  expect(await picture.evaluate((node) => getComputedStyle(node).filter)).not.toContain('contrast')
})

test('RYT-266 the signature draws every letter of a Spanish name itself', async ({ page }) => {
  const table = await player(page)
  table.shows.put(papers['letter-one-line']!)
  await ready(page)
  await expect(page.locator('.paper-signature')).toHaveText('Íñigo Muñoz de Úbeda')
  await page.evaluate(() => document.fonts.load("40px 'Marck Script'", 'Íñigo Muñoz de Úbeda'))
  // A letter that the face lacks is drawn by the next one in the list: two lists, two widths.
  const borrowed = await page.evaluate(() => {
    const pen = document.createElement('canvas').getContext('2d')!
    const width = (letter: string, next: string) => {
      pen.font = `200px 'Marck Script', ${next}`
      return pen.measureText(letter).width
    }
    return [...'ÁÉÍÓÚÜÑáéíóúüñ¿¡çÇabcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'].filter(
      (letter) => width(letter, 'monospace') !== width(letter, 'sans-serif'),
    )
  })
  expect(borrowed).toEqual([])
  if (process.env.RYT_EVIDENCE)
    await page.locator('.paper').screenshot({
      path: `docs/evidence/ui-review/ryt-266/s3-${page.viewportSize()!.width}-signature.png`,
    })
})

test('RYT-266 in Mostrado, previous and next cover neither a paper nor a picture', async ({
  page,
}, info) => {
  const { shows } = await player(page, { modules: ['party', 'chronicles'] }, () =>
    chronicleServer({ album: true }).install(page),
  )
  const ids = (
    [
      { kind: 'picture', picture: { width: 1024, height: 1365 } },
      { kind: 'note' },
      { kind: 'letter', content: { body: long.repeat(30) } },
      { kind: 'poster' },
    ] satisfies ShowSeed[]
  ).map((seed, at) => shows.put({ ...seed, ended: true, minutesAgo: 1 - at / 10 }))
  await page.goto(`${campaign}/chronicles/album`)
  const keys = viewer(page).locator('.shown-step')
  const apart = async () => {
    const covered = await viewer(page).evaluate((node) => {
      const thing = node.querySelector('.paper, .image-viewer-stage')!.getBoundingClientRect()
      const body = node.querySelector('.shown-body')!.getBoundingClientRect()
      // Of a long paper, what is in sight.
      const [top, bottom] = [Math.max(thing.top, body.top), Math.min(thing.bottom, body.bottom)]
      return [...node.querySelectorAll('.shown-step')].filter((key) => {
        const box = key.getBoundingClientRect()
        return (
          box.left < thing.right && box.right > thing.left && box.top < bottom && box.bottom > top
        )
      }).length
    })
    expect(covered).toBe(0)
  }
  for (const text of [100, 150]) {
    await page.getByRole('tab', { name: /^Mostrado/ }).click()
    await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text)
    // Newest first: the poster, and then the older ones.
    await page.locator(`[data-shown="${ids[3]}"]`).click()
    await expect(viewer(page)).toBeVisible()
    await expect(keys).toHaveCount(2)
    await expect(keys.first()).toHaveAttribute('aria-disabled', 'true')
    for (const at of [3, 2, 1, 0]) {
      await page.waitForTimeout(250)
      await apart()
      await audit(page, '.shown-content')
      await shot(page, `steps-${text}-${at}`)
      if (at > 0) await keys.last().click()
    }
    // At the end the keyboard keeps its place.
    await expect(keys.last()).toBeFocused()
    await expect(keys.last()).toHaveAttribute('aria-disabled', 'true')
    await page.keyboard.press('ArrowLeft')
    await expect(viewer(page)).toContainText(noteText)
    await page.keyboard.press('Escape')
    await expect(viewer(page)).toHaveCount(0)
  }
  expect(info.errors).toEqual([])
})

test('RYT-266 what is kept reaches Crónicas while it is open, and asks nothing elsewhere', async ({
  page,
}) => {
  let read = 0
  page.on('request', (request) => {
    if (request.url().endsWith('/rpc/get_chronicles')) read += 1
  })
  const table = await player(page, { modules: ['party', 'chronicles'] }, () =>
    chronicleServer({ album: true }).install(page),
  )
  await page.goto(`${campaign}/chronicles/album`)
  await expect(page.locator('.chr-album-tabs, main h1').first()).toBeVisible()
  await expect(page.getByRole('tab', { name: /^Mostrado/ })).toHaveCount(0)
  await expect.poll(() => read).toBeGreaterThan(0)
  await page.waitForTimeout(1500)
  const before = read
  await table.arrive()
  await expect(viewer(page)).toBeVisible()
  await expect.poll(() => read).toBe(before + 1)
  await settled(page)
  await closeKey(page).click()
  await expect(page.getByRole('tab', { name: /^Mostrado/ })).toBeVisible()
  // The signal and the answer behind it are one reading, not two.
  expect(read).toBe(before + 1)

  await ready(page)
  await page.waitForTimeout(1500)
  const elsewhere = read
  await table.arrive({ kind: 'card' })
  await expect(viewer(page)).toBeVisible()
  await page.waitForTimeout(1000)
  expect(read).toBe(elsewhere)
})
