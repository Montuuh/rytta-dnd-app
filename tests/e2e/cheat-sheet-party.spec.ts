import { test, expect, type Locator, type Page, type Request, type Route } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { beaId, campaignId, catoId, characterId, identityFixture } from './fixtures/identity.ts'
import { combatServer } from './fixtures/combat.ts'
import { expectTouchTargets } from './fixtures/audit.ts'
import { rulerParty, type RulerPerson } from './fixtures/cheat-sheet.ts'
import { enterPlayerView, leavePlayerView } from './fixtures/player-view.ts'

// RYT-268 (D6, D7): the party on the ruler of difficulties, and what is going on in the fight, over
// the actions. Where the faces go is tested in place-faces.test.ts, and who is told in now.test.ts.
const base = `./campaign/${campaignId}`

const party = (): RulerPerson[] => [
  { name: 'Sael', wis: 16, int: 12, skills: { perception: 'proficient' }, casts: 'wis', armor: 16 },
  { name: 'Bruna', wis: 16, skills: { insight: 'proficient' }, casts: 'wis', armor: 18 },
  { name: 'Tomas', wis: 14, int: 8, armor: 19 },
  { name: 'Ilse', wis: 12, int: 16, skills: { investigation: 'proficient' }, armor: 12 },
]
const chuleta = (page: Page) => page.locator('.chs-content')
const tab = (page: Page, name: string) => chuleta(page).getByRole('tab', { name, exact: true })
const checks = (page: Page) => chuleta(page).getByRole('tabpanel', { name: 'Pruebas', exact: true })
const combatLeaf = (page: Page) =>
  chuleta(page).getByRole('tabpanel', { name: 'Combate', exact: true })
const mark = (page: Page) => page.getByRole('slider', { name: 'Dificultad' })
const says = (page: Page) => page.locator('.chs-says > span:first-child')
const faces = (page: Page) => page.getByRole('list', { name: 'El grupo' }).getByRole('listitem')
/** "Sael 15": the initial of a face without a picture is not read. */
const standing = (page: Page) =>
  faces(page).evaluateAll((all) =>
    all.map((one) =>
      [...one.querySelectorAll('b.user-copy, strong')].map((el) => el.textContent).join(' '),
    ),
  )
const now = (page: Page) => page.locator('.chs-now')
const difficulty = (page: Page, name: string) =>
  checks(page).getByRole('list', { name: 'Dificultades' }).getByText(name, { exact: true })
const letters = (page: Page, size: string) =>
  page.evaluate((size) => (document.documentElement.style.fontSize = size), size)

async function sheet(page: Page, path = 'party') {
  await page.goto(`${base}/${path}`)
  await page.locator('header [data-cheat-trigger]').click()
  await expect(page.locator('.chs-strip')).toBeVisible()
}
async function visit(page: Page) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  return identityFixture(page, {
    party: true,
    linkedPlayer: true,
    sheet: 'complete',
    modules: ['party', 'combat', 'glossary'],
  })
}
async function ruler(page: Page, people: RulerPerson[] = party()) {
  await visit(page)
  const server = await rulerParty(page, people)
  await sheet(page)
  await tab(page, 'Pruebas').click()
  await expect(checks(page)).toBeInViewport()
  return server
}
async function axeClean(page: Page) {
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
}
const boxOf = async (locator: Locator) => (await locator.boundingBox())!

test('the mark says who notices, with the keyboard and by skill', async ({ page }) => {
  await ruler(page)
  await expect.poll(() => standing(page)).toEqual(['Sael 15', 'Bruna 13', 'Tomas 12', 'Ilse 11'])
  await expect(mark(page)).toHaveAttribute('aria-valuetext', 'CD 15: Sael')
  await mark(page).focus()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowDown')
  await expect(says(page)).toHaveText('CD 13: Sael y Bruna')
  await expect(mark(page)).toHaveAttribute('aria-valuetext', 'CD 13: Sael y Bruna')
  await expect(page.locator('.chs-faces li[data-up]')).toHaveCount(2)
  await page.keyboard.press('PageDown')
  await expect(says(page)).toHaveText('CD 8: todo el grupo')
  await page.keyboard.press('PageUp')
  await page.keyboard.press('End')
  await expect(mark(page)).toHaveAttribute('aria-valuenow', '30')
  await expect(says(page)).toHaveText('CD 30: nadie')
  await page.keyboard.press('PageUp')
  await expect(mark(page)).toHaveAttribute('aria-valuenow', '30')
  await page.keyboard.press('Home')
  await expect(mark(page)).toHaveAttribute('aria-valuenow', '5')
  for (let step = 0; step < 8; step += 1) await page.keyboard.press('ArrowRight')

  await tab(page, 'Perspicacia').click()
  await expect(says(page)).toHaveText('CD 13: Bruna y Sael')
  await tab(page, 'Investigación').click()
  await expect(says(page)).toHaveText('CD 13: Ilse')
  // The sheet closed to say it aloud, and opened again: the mark is where it was.
  await page.locator('.chs-head').getByRole('button', { name: 'Cerrar la chuleta' }).click()
  await expect(chuleta(page)).toHaveCount(0)
  await page.locator('header [data-cheat-trigger]').click()
  await expect(says(page)).toHaveText('CD 13: Ilse')
})

test('a hand moves the mark across, and the leaf up and down', async ({ page, hasTouch }) => {
  // Low, so that the leaf has where to go.
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 640 })
  await ruler(page)
  await expect(faces(page)).toHaveCount(4)
  const bar = await boxOf(page.locator('.chs-bar'))
  const x = async (dc: number) => {
    const from = await boxOf(difficulty(page, 'Muy fácil').locator('..'))
    const to = await boxOf(difficulty(page, 'Difícil').locator('..'))
    const [five, twenty] = [from.x + from.width / 2, to.x + to.width / 2]
    return five + ((dc - 5) / 15) * (twenty - five)
  }
  const y = bar.y + 30
  await page.mouse.click(await x(20), y)
  await expect(mark(page)).toHaveAttribute('aria-valuenow', '20')
  await expect(mark(page)).toBeFocused()
  // Taken by its side it does not jump, and it goes on out of the ruler.
  await page.mouse.move((await x(20)) + 12, y)
  await page.mouse.down()
  await expect(mark(page)).toHaveAttribute('aria-valuenow', '20')
  await page.mouse.move((await x(12)) + 12, y + 160, { steps: 6 })
  await expect(says(page)).toHaveText('CD 12: Sael, Bruna y Tomas')
  await page.mouse.up()
  await page.mouse.move(await x(25), y)
  await expect(mark(page)).toHaveAttribute('aria-valuenow', '12')

  test.skip(!hasTouch, 'The rest is for a finger')
  const client = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: [number, number]) =>
    client.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: at ? [{ x: at[0], y: at[1] }] : [],
    })
  const swipe = async (from: [number, number], to: [number, number]) => {
    await touch('touchStart', from)
    for (let step = 1; step <= 10; step += 1) {
      await touch('touchMove', [
        from[0] + ((to[0] - from[0]) * step) / 10,
        from[1] + ((to[1] - from[1]) * step) / 10,
      ])
      await page.evaluate(() => new Promise(requestAnimationFrame))
    }
    await touch('touchEnd')
  }
  await swipe([await x(12), y], [await x(18), y + 6])
  await expect(mark(page)).toHaveAttribute('aria-valuenow', '18')
  // The strip of leaves did not go with it.
  await expect(tab(page, 'Pruebas')).toHaveAttribute('aria-selected', 'true')
  // A finger that starts on the brass and goes up scrolls the leaf: the difficulty stays.
  await swipe([await x(25), y + 20], [await x(25), y - 180])
  await expect.poll(() => checks(page).evaluate((el) => el.scrollTop)).toBeGreaterThan(60)
  await expect(mark(page)).toHaveAttribute('aria-valuenow', '18')
})

test('what is under the ruler does not move with the mark', async ({ page }) => {
  await ruler(page, [
    ...party(),
    { name: 'Teodora', wis: 20 },
    { name: 'Margarita', wis: 17 },
    { name: 'Odo', wis: 9 },
  ])
  await expect(faces(page)).toHaveCount(7)
  const top = async () => (await boxOf(page.locator('.chs-who'))).y
  const at = await top()
  await mark(page).focus()
  for (const key of ['Home', 'PageUp', 'ArrowLeft', 'ArrowLeft', 'End']) {
    await page.keyboard.press(key)
    expect(await top()).toBe(at)
  }
})

for (const [width, height] of [
  [844, 390],
  [667, 375],
] as const)
  test(`lying down at ${width}x${height} who notices is read while the mark moves`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height })
    await ruler(page, [...party(), { name: 'Marga', wis: 14 }, { name: 'Odo', wis: 9 }])
    await expect(faces(page)).toHaveCount(6)
    await expect(says(page)).toHaveText('CD 15: Sael')
    /** What is cut by the leaf or lies over something else, and where the brass and the names are. */
    const look = () =>
      checks(page).evaluate((leaf) => {
        const { top, bottom } = leaf.getBoundingClientRect()
        const boxes = ['.chs-skills', '.chs-faces', '.chs-stock', '.chs-grip', '.chs-says'].map(
          (part) => ({ part, box: leaf.querySelector(part)!.getBoundingClientRect() }),
        )
        const cut = boxes.filter(({ box }) => box.top < top || box.bottom > bottom)
        const over = boxes.filter(({ box: a }, at) =>
          boxes.some(
            ({ box: b }, index) =>
              index > at &&
              a.left < b.right - 1 &&
              b.left < a.right - 1 &&
              a.top < b.bottom - 1 &&
              b.top < a.bottom - 1,
          ),
        )
        return {
          scrolled: leaf.scrollTop,
          cut: cut.map(({ part }) => part),
          over: over.map(({ part }) => part),
          at: boxes.filter(({ part }) => part !== '.chs-grip').map(({ box }) => box.top),
        }
      })
    // Taken with the keyboard, it does not push the sentence out either.
    await mark(page).focus()
    const first = await look()
    expect(first).toMatchObject({ scrolled: 0, cut: [], over: [] })
    const brass = await boxOf(page.locator('.chs-stock'))
    const x = (dc: number) => brass.x + 32 + ((dc - 5) / 25) * (brass.width - 64)
    await page.mouse.move(x(15), brass.y + 30)
    await page.mouse.down()
    for (const [dc, who] of [
      [9, 'todo el grupo'],
      [10, 'Sael, Bruna, Tomas, Marga e Ilse'],
      [13, 'Sael y Bruna'],
      [30, 'nadie'],
    ] as const) {
      await page.mouse.move(x(dc), brass.y + 30, { steps: 3 })
      await expect(says(page)).toHaveText(`CD ${dc}: ${who}`)
      expect(await look()).toEqual(first)
    }
    await page.mouse.up()
    expect(await checks(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    await expectTouchTargets(checks(page), '[role="tab"], [role="slider"]')
    await axeClean(page)
  })

test('seven faces fit on a 360 phone, and equal values stand side by side', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await ruler(page, [
    ...party(),
    { name: 'Marga', wis: 14 },
    { name: 'Odo', wis: 14 },
    { name: 'Teodora', wis: 20, skills: { perception: 'expertise' } },
  ])
  await expect(faces(page)).toHaveCount(7)
  const boxes = await page
    .locator('.chs-face')
    .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))
  const leaf = await boxOf(checks(page))
  for (const box of boxes) {
    expect(box.width).toBeGreaterThanOrEqual(40)
    expect(box.left).toBeGreaterThanOrEqual(leaf.x)
    expect(box.right).toBeLessThanOrEqual(leaf.x + leaf.width)
  }
  const inOrder = [...boxes].sort((a, b) => a.left - b.left)
  inOrder.slice(1).forEach((box, at) => expect(box.left).toBeGreaterThanOrEqual(inOrder[at]!.right))
  // Tomas, Marga and Odo, 12 each: in the party's order, on the same mark.
  expect(boxes[2]!.left).toBeLessThan(boxes[4]!.left)
  expect(boxes[4]!.left).toBeLessThan(boxes[5]!.left)
  const feet = await page
    .locator('.chs-faces > svg path')
    .evaluateAll((all) => all.map((path) => /L([\d.]+)/.exec(path.getAttribute('d')!)![1]))
  expect(new Set([feet[2], feet[4], feet[5]]).size).toBe(1)
  expect(await checks(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
})

test('the armour class and the spell DC, and a sheet that is not finished', async ({ page }) => {
  await ruler(page, [
    ...party().slice(0, 3),
    { name: 'Ilse', draft: true },
    { name: 'Odo', unowned: true },
  ])
  const table = page.locator('.chs-who')
  await expect(table.getByRole('row')).toHaveText([
    /CA.*CD de conjuros/,
    /Sael.*16.*13/,
    /Bruna.*18.*13/,
    /Tomas.*19.*No lanza conjuros/,
    /Ilse.*Ficha sin terminar/,
  ])
  await expect.poll(() => standing(page)).toEqual(['Sael 15', 'Bruna 13', 'Tomas 12'])
  await mark(page).focus()
  await page.keyboard.press('Home')
  // Nobody knows whether Ilse notices.
  await expect(says(page)).toHaveText('CD 5: Sael, Bruna y Tomas')
})

for (const language of ['es', 'en'])
  test(`whole, a long name leaves both numbers of the party in sight (${language})`, async ({
    page,
  }) => {
    await page.addInitScript((to) => localStorage.setItem('rytta-language', to), language)
    await visit(page)
    await rulerParty(page, [
      ...party().slice(0, 2),
      { name: 'Teodora Salitre', wis: 14, casts: 'wis', armor: 15 },
      { name: 'Petra del Escollo', wis: 12, casts: 'wis', armor: 17 },
      { name: 'Maximilianadelaspiedras', wis: 10, armor: 13 },
    ])
    await page.setViewportSize({ width: 1180, height: 796 })
    await sheet(page)
    await page.locator('.chs-whole-key').click()
    const table = page.locator('.chs-board .chs-who')
    await expect(table.getByRole('row')).toHaveCount(6)
    for (const width of [1180, 1152, 1440, 820]) {
      await page.setViewportSize({ width, height: width === 820 ? 1180 : 796 })
      // What passes the edge of the leaf cannot be reached: it does not slide sideways.
      const past = () =>
        table.evaluate((all) => {
          const edge = all.closest('.chs-scroll')!.getBoundingClientRect().right
          const past: string[] = []
          const texts = document.createTreeWalker(all, NodeFilter.SHOW_TEXT)
          for (let text = texts.nextNode(); text; text = texts.nextNode()) {
            if (text.parentElement!.closest('.visually-hidden')) continue
            const words = document.createRange()
            words.selectNode(text)
            if (words.getBoundingClientRect().right > edge - 4) past.push(text.textContent!)
          }
          return past
        })
      await expect.poll(past, { message: String(width) }).toEqual([])
    }
  })

test('without a party the difficulties are read all the same', async ({ page }) => {
  await ruler(page, [])
  for (const name of ['Muy fácil', 'Fácil', 'Media', 'Difícil', 'Muy difícil', 'Casi imposible'])
    await expect(difficulty(page, name)).toBeVisible()
  await expect(mark(page)).toHaveCount(0)
  await expect(page.locator('.chs-who')).toHaveCount(0)
})

test('RYT-288 only whoever reaches the difficulty has a bright rim', async ({ page }) => {
  await ruler(page)
  await expect(says(page)).toHaveText('CD 15: Sael')
  const rims = await faces(page).evaluateAll((all) =>
    all.map((one) => {
      const token = getComputedStyle(one.querySelector('.combat-token')!)
      const ring = (name: string) => token.getPropertyValue(name).trim()
      return { up: one.hasAttribute('data-up'), party: ring('--ring') === ring('--info') }
    }),
  )
  expect(rims.some(({ up }) => up) && rims.some(({ up }) => !up)).toBe(true)
  expect(rims.filter(({ party }) => party)).toEqual([])
})

test('a party that does not load leaves the ruler, and Retry brings it', async ({ page }) => {
  await visit(page)
  const { trouble } = await rulerParty(page, party())
  trouble.failing = true
  await sheet(page)
  await tab(page, 'Pruebas').click()
  await expect(difficulty(page, 'Muy fácil')).toBeVisible()
  const failure = checks(page).getByRole('alert')
  await expect(failure).toContainText('No se ha podido cargar el grupo.')
  await expect(difficulty(page, 'Difícil')).toBeVisible()
  await axeClean(page)
  trouble.failing = false
  await failure.getByRole('button', { name: 'Reintentar' }).click()
  await expect(says(page)).toHaveText('CD 15: Sael')
  await expect(failure).toHaveCount(0)
})

test.describe('without connection', () => {
  test.use({ serviceWorkers: 'allow' })
  const backend = /\/(rest|auth|storage)\/v1\//
  const unreachable = (route: Route) => route.abort('internetdisconnected')
  const kept = (page: Page) =>
    page.evaluate(async () => {
      const urls: string[] = []
      for (const name of await caches.keys())
        for (const { url } of await (await caches.open(name)).keys()) urls.push(url)
      return urls
    })

  test('after a reload the difficulties are read, and the party comes back with the signal', async ({
    page,
    context,
  }) => {
    await ruler(page)
    await expect(says(page)).toHaveText('CD 15: Sael')
    await page.evaluate(() => navigator.serviceWorker.ready)
    await expect
      .poll(
        async () =>
          (await kept(page)).filter((url) => /assets\/(leaves|screens)-/.test(url)).length,
      )
      .toBeGreaterThanOrEqual(2)
    expect((await kept(page)).filter((url) => backend.test(url))).toEqual([])
    await page.waitForTimeout(500)
    await page.route(backend, unreachable)
    await context.setOffline(true)
    await page.reload()
    await expect(page.locator('.load-error')).toBeVisible()
    await page.locator('header [data-cheat-trigger]').click()
    await tab(page, 'Pruebas').click()
    await expect(checks(page)).toContainText('Sin conexión: falta el grupo')
    for (const name of ['Muy fácil', 'Media', 'Casi imposible'])
      await expect(difficulty(page, name)).toBeVisible()
    await expect(mark(page)).toHaveCount(0)
    await axeClean(page)
    await page.unroute(backend, unreachable)
    await context.setOffline(false)
    await expect(says(page)).toHaveText('CD 15: Sael', { timeout: 30_000 })
    await expect(checks(page)).not.toContainText('falta el grupo')
  })
})

test('while it loads the party has its place, and nothing jumps when it comes', async ({
  page,
}) => {
  await visit(page)
  const { trouble } = await rulerParty(page, party())
  let come = () => {}
  trouble.gate = new Promise<void>((resolve) => (come = resolve))
  await sheet(page)
  await tab(page, 'Pruebas').click()
  await expect(page.locator('.chs-faces')).toBeVisible()
  await expect(says(page)).toHaveText('CD 15:')
  const at = (await boxOf(page.locator('.chs-stock'))).y
  come()
  await expect.poll(() => standing(page)).toEqual(['Sael 15', 'Bruna 13', 'Tomas 12', 'Ilse 11'])
  expect((await boxOf(page.locator('.chs-stock'))).y).toBe(at)
})

test('the party is read with its leaf in sight, and not before nor after', async ({ page }) => {
  await visit(page)
  const { reads } = await rulerParty(page, party())
  await page.clock.install()
  await sheet(page, 'glossary')
  await page.clock.runFor(130_000)
  expect(reads).toEqual({ overview: 0, sheets: 0 })
  await tab(page, 'Pruebas').click()
  await expect(says(page)).toHaveText('CD 15: Sael')
  expect(reads).toEqual({ overview: 1, sheets: 1 })
  // RYT-300: with nothing changed, once in five minutes.
  await page.clock.runFor(240_000)
  expect(reads).toEqual({ overview: 1, sheets: 1 })
  await page.clock.runFor(70_000)
  await expect.poll(() => reads).toEqual({ overview: 2, sheets: 2 })
  await tab(page, 'Camino').click()
  await expect(tab(page, 'Camino')).toHaveAttribute('aria-selected', 'true')
  await page.clock.runFor(130_000)
  expect(reads).toEqual({ overview: 2, sheets: 2 })
  // Nothing of the party stays on the device.
  const kept = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))
  expect(kept).not.toMatch(/Sael|Bruna|Tomas/)
})

test.describe('the look of it', () => {
  for (const theme of ['default', 'parchment'])
    for (const size of ['16px', '24px'])
      test(`${theme} at ${size}`, async ({ page }) => {
        await page.addInitScript((theme) => localStorage.setItem('rytta-theme', theme), theme)
        await ruler(page, [...party(), { name: 'Marga' }, { name: 'Odo' }, { name: 'Teodora' }])
        await letters(page, size)
        await expect(faces(page)).toHaveCount(7)
        await expectTouchTargets(checks(page), 'button, [role="tab"], [role="slider"]')
        const slider = await boxOf(mark(page))
        expect(slider.width).toBeGreaterThanOrEqual(44)
        // No name of the ruler is over another, nor out of the brass.
        const wrong = () =>
          page.locator('.chs-stock').evaluate((stock) => {
            const brass = stock.getBoundingClientRect()
            const names = [...stock.querySelectorAll('li > span')].map((el) => ({
              text: el.textContent,
              box: el.getBoundingClientRect(),
            }))
            const over = (a: DOMRect, b: DOMRect) =>
              a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
            return names
              .filter(
                ({ box }, at) =>
                  box.left < brass.left ||
                  box.right > brass.right ||
                  box.bottom > brass.bottom ||
                  names.slice(at + 1).some((other) => over(box, other.box)),
              )
              .map(({ text }) => text)
          })
        await expect.poll(wrong).toEqual([])
        expect(await checks(page).evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
        await axeClean(page)
      })
})

/* ---- "Ahora" ---- */
type Change = {
  conditions?: string[]
  concentration?: string
  hidden?: boolean
  public_name?: string
  name?: string
  defeated?: boolean
}
async function fight(page: Page, changes: Change[]) {
  await visit(page)
  const combat = combatServer()
  await combat.install(page)
  await rulerParty(page, party())
  const { encounter_id: id } = combat.act('create_encounter', {
    encounter_name: 'La Puerta de Sal',
  }) as { encounter_id: string }
  combat.act('add_combatants', {
    target_encounter: id,
    entries: [
      { kind: 'npc', name: 'Bandido', count: 4, max_hp: 11, armor_class: 12 },
      { kind: 'character', character_id: characterId },
      { kind: 'character', character_id: beaId },
      { kind: 'character', character_id: catoId },
    ],
  })
  const { combatants } = combat.encounters.find((one) => one.id === id)!
  combatants.forEach((one, at) => Object.assign(one, { initiative: 20 - at }, changes[at]))
  const begin = () =>
    combat.act('set_encounter_status', { target_encounter: id, new_status: 'active' })
  return { combat, id, combatants, begin }
}
/** The fight changed on the server: the page reads it on coming back to it, and not at its next turn. */
const comeBack = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
/** How many readings of the fight are on their way: one that left before a change does not bring it. */
function readings(page: Page) {
  const left = new Set<unknown>()
  const isOne = (request: Request) =>
    request.method() === 'POST' && request.url().endsWith('/rpc/get_combat_state')
  page.on('request', (request) => isOne(request) && left.add(request))
  for (const end of ['requestfinished', 'requestfailed'] as const)
    page.on(end as 'requestfinished', (request) => left.delete(request))
  return () => left.size
}
const people = (page: Page) => now(page).locator('.chs-one-name')
const onThem = (page: Page, name: string) =>
  now(page).locator('.chs-one').filter({ hasText: name }).getByRole('button')

test('in a fight it opens with what is going on, whose turn it is first', async ({ page }) => {
  const { id, begin, combat, combatants } = await fight(page, [
    {},
    {},
    { conditions: ['prone'] },
    {},
    { name: 'Ilse', conditions: ['poisoned'], concentration: 'Invisibilidad' },
  ])
  begin()
  await sheet(page, `combat/${id}?view=console`)
  await expect(tab(page, 'Combate')).toHaveAttribute('aria-selected', 'true')
  await expect(people(page)).toHaveText([/^Bandido 1\s*Su turno$/, /^Bandido 3$/, /^Ilse$/])
  await expect(onThem(page, 'Bandido 1')).toHaveCount(0)
  await expect(onThem(page, 'Bandido 3')).toHaveText(/^Derribado\. Atacas con desventaja\./)
  await expect(onThem(page, 'Ilse')).toHaveText([
    /^Envenenado\. Desventaja/,
    /^Concentrado en Invisibilidad\. .*salva CON/,
  ])
  // The same words as in Estados.
  const said = (await onThem(page, 'Ilse').first().innerText()).replace(/^Envenenado\.\s*/, '')
  await expect(chuleta(page).locator('[data-line="condition.poisoned"] .chs-text')).toHaveText(said)
  await expectTouchTargets(combatLeaf(page), 'button')
  await axeClean(page)

  // Touched, the rule opens whole, and back is where it was touched.
  await onThem(page, 'Ilse').first().click()
  await expect(chuleta(page).locator('.chs-rule .gl-headword')).toHaveText('Envenenado')
  await chuleta(page).locator('.chs-back').click()
  await expect(onThem(page, 'Ilse').first()).toBeFocused()

  // It keeps up with the fight.
  combat.act('advance_turn', {
    target_encounter: id,
    direction: 1,
    expected_active: combatants[0]!.id,
  })
  Object.assign(combatants[4]!, { conditions: [] })
  await comeBack(page)
  await expect(people(page)).toHaveText([/^Bandido 2\s*Su turno$/, /^Bandido 3\s*Después$/, 'Ilse'])
  await expect(onThem(page, 'Ilse')).toHaveCount(1)
})

test('outside a fight, and before it begins, there is nothing to say', async ({ page }) => {
  const { id } = await fight(page, [{ conditions: ['prone'] }])
  await sheet(page, `combat/${id}`)
  await expect(chuleta(page).locator('[data-line="action.attack"]')).toBeVisible()
  await expect(now(page)).toHaveCount(0)
})

test('what changes above the reader does not move the line they are reading', async ({ page }) => {
  const { id, begin, combatants } = await fight(page, [{ conditions: ['prone'] }])
  begin()
  await sheet(page, `combat/${id}?view=console`)
  await expect(now(page)).toBeVisible()
  const read = chuleta(page).locator('[data-line="action.influence"]')
  await read.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const at = Math.round((await boxOf(read)).y)
  const tall = (await boxOf(now(page))).height
  const height = () => now(page).evaluate((el) => el.getBoundingClientRect().height)
  Object.assign(combatants[1]!, { conditions: ['blinded', 'charmed'] })
  Object.assign(combatants[2]!, { conditions: ['stunned'] })
  await comeBack(page)
  await expect.poll(height).toBeGreaterThan(tall + 60)
  expect(Math.abs(Math.round((await boxOf(read)).y) - at)).toBeLessThanOrEqual(1)
  for (const one of combatants) one.conditions = []
  await comeBack(page)
  await expect.poll(height).toBeLessThan(tall)
  expect(Math.abs(Math.round((await boxOf(read)).y) - at)).toBeLessThanOrEqual(1)
})

test('a condition that ends under the focus leaves it in the leaf', async ({ page }) => {
  const { id, begin, combatants } = await fight(page, [{ conditions: ['prone', 'blinded'] }])
  begin()
  await sheet(page, `combat/${id}?view=console`)
  await onThem(page, 'Bandido 1').first().focus()
  combatants[0]!.conditions = ['blinded']
  await comeBack(page)
  await expect(onThem(page, 'Bandido 1')).toHaveCount(1)
  await expect(combatLeaf(page)).toBeFocused()
})

test('whoever is hidden is said in the console and never in the table view', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const { id, begin } = await fight(page, [
    {},
    { name: 'Acechador', hidden: true, conditions: ['invisible'] },
    { name: 'Marga', public_name: 'Encapuchada', conditions: ['prone'] },
  ])
  // Prepared here and begun here: the address never says which view it is.
  await page.goto(`${base}/combat/${id}`)
  await expect(page.locator('.bld, .combat-dm-encounter').first()).toBeVisible()
  await page.locator('header [data-cheat-trigger]').click()
  begin()
  await page.reload()
  const names = () => people(page).allInnerTexts()
  // After a reload it is the table view, and the sheet is still at its side.
  await expect(now(page)).toBeVisible()
  await expect
    .poll(names)
    .toEqual([expect.stringContaining('Bandido 1'), expect.stringContaining('Encapuchada')])
  await expect(now(page)).not.toContainText(/Acechador|Marga/)
  await page.locator('.combat-view-switch label', { hasText: 'Consola del DM' }).click()
  await expect(people(page)).toContainText(['Bandido 1', 'Acechador', 'Marga'])
  await expect(people(page).nth(1)).toContainText('Oculto')
  await page.locator('.combat-view-switch label', { hasText: 'Orden' }).click()
  await expect(now(page)).not.toContainText(/Acechador|Marga/)
})

test('a fight begun on this screen is at its console, and the hidden are said', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const { id, begin } = await fight(page, [
    {},
    { name: 'Acechador', hidden: true, conditions: ['invisible'] },
  ])
  const onTheirWay = readings(page)
  await sheet(page, `combat/${id}`)
  // Read as a draft first: a fight that is already on when the page reads it opens at the table view.
  // The sheet reads it once more as it opens, and that answer is still the draft.
  await expect(page.locator('.bld').first()).toBeVisible()
  await expect(chuleta(page).locator('[data-line="action.attack"]')).toBeVisible()
  await expect.poll(onTheirWay).toBe(0)
  begin()
  await comeBack(page)
  await expect(page.getByRole('radio', { name: 'Consola del DM' })).toBeChecked()
  expect(new URL(page.url()).searchParams.get('view')).toBe(null)
  await expect(people(page)).toContainText(['Bandido 1', 'Acechador'])
})

test('what a Player does not share is not said beside the table view', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 })
  const { id, begin } = await fight(page, [
    {},
    {},
    {},
    {},
    { conditions: ['poisoned'], concentration: 'Bendición' },
    {},
    // Cato's Player does not share it.
    { name: 'Tomas', conditions: ['frightened'], concentration: 'Invisibilidad' },
  ])
  begin()
  await sheet(page, `combat/${id}?view=table`)
  await expect(people(page)).toContainText(['Bandido 1', 'Arin'])
  await expect(now(page)).not.toContainText(/Tomas|Asustado|Invisibilidad/)
  await page.locator('.combat-view-switch label', { hasText: 'Consola del DM' }).click()
  await expect(onThem(page, 'Tomas')).toHaveCount(2)
})

test('more than five are behind a button, which leaves the focus on the sixth', async ({
  page,
}) => {
  const { id, begin } = await fight(page, Array(7).fill({ conditions: ['prone'] }))
  begin()
  await sheet(page, `combat/${id}?view=console`)
  await expect(people(page)).toHaveCount(5)
  const more = now(page).getByRole('button', { name: 'Ver los 7' })
  await expectTouchTargets(now(page), 'button')
  await more.click()
  await expect(people(page)).toHaveCount(7)
  await expect(more).toHaveCount(0)
  await expect(now(page).locator('.chs-one').nth(5).getByRole('button')).toBeFocused()
})

for (const language of ['es', 'en'])
  test(`whole, Pruebas fits without scrolling with a party of four (${language})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1180, height: 796 })
    await page.addInitScript((to) => localStorage.setItem('rytta-language', to), language)
    const { id, begin } = await fight(page, [
      { conditions: ['prone'] },
      {},
      {},
      {},
      { conditions: ['poisoned'], concentration: 'Invisibilidad' },
    ])
    begin()
    await sheet(page, `combat/${id}?view=console`)
    await page.locator('.chs-whole-key').click()
    const leaf = page.locator('.chs-board [data-leaf="checks"] .chs-scroll')
    await expect(leaf.locator('.chs-face')).toHaveCount(4)
    await page.evaluate(() => document.fonts.ready)
    expect(await leaf.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0)
    // "Ahora" says the names alone: what each one does is in Estados, beside it.
    const names = now(page).getByRole('button')
    await expect(names).toHaveText(
      language === 'es'
        ? ['Derribado', 'Envenenado', 'Concentrado en Invisibilidad']
        : ['Prone', 'Poisoned', 'Concentrating on Invisibilidad'],
    )
    expect((await boxOf(now(page))).height).toBeLessThan(120)
    await names.first().click()
    await expect(page.locator('.chs-board .chs-rule .gl-headword')).toBeVisible()
  })

test('the mark goes back to its place when the sheet is somebody else’s', async ({ page }) => {
  await ruler(page)
  await mark(page).focus()
  await page.keyboard.press('ArrowLeft')
  await tab(page, 'Perspicacia').click()
  await expect(mark(page)).toHaveAttribute('aria-valuenow', '14')
  await page.locator('.chs-head').getByRole('button', { name: 'Cerrar la chuleta' }).click()
  await expect(chuleta(page)).toHaveCount(0)
  // The Player view does not have the sheet: everything it kept goes.
  await enterPlayerView(page)
  await leavePlayerView(page)
  await page.locator('header [data-cheat-trigger]').click()
  await tab(page, 'Pruebas').click()
  await expect(mark(page)).toHaveAttribute('aria-valuenow', '15')
  await expect(tab(page, 'Percepción')).toHaveAttribute('aria-selected', 'true')
})

test('whole, the ruler and what is going on have their place in the four leaves', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1180, height: 820 })
  const { id, begin } = await fight(page, [{ conditions: ['prone'] }])
  await rulerParty(page, [
    ...party(),
    { name: 'Marga', wis: 13 },
    { name: 'Odo', wis: 8 },
    { name: 'Teodora', wis: 20 },
  ])
  begin()
  await sheet(page, `combat/${id}?view=console`)
  await page.getByRole('button', { name: 'Entera', exact: true }).click()
  const leaf = page.locator('.chs-board [data-leaf="checks"] .chs-scroll')
  await expect(leaf.locator('.chs-face')).toHaveCount(7)
  await expect(now(page)).toBeVisible()
  const rows = await leaf
    .locator('.chs-face')
    .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))
  const edge = await boxOf(leaf)
  for (const [at, one] of rows.entries()) {
    expect(one.width).toBeLessThanOrEqual(40)
    expect(one.left).toBeGreaterThanOrEqual(edge.x)
    expect(one.right).toBeLessThanOrEqual(edge.x + edge.width)
    for (const other of rows.slice(at + 1))
      expect(
        one.right <= other.left ||
          other.right <= one.left ||
          one.bottom <= other.top ||
          other.bottom <= one.top,
      ).toBe(true)
  }
  expect(await leaf.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  // Its rows are lower there, as those of the other leaves; the mark is not.
  await expectTouchTargets(leaf, '[role="slider"]', { height: 44, width: 44 })
  await expectTouchTargets(leaf, '[role="tab"]', { height: 30, width: 44 })
  await axeClean(page)
})
