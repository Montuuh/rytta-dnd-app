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
import { adminServer } from './fixtures/admin.ts'
import { combatServer } from './fixtures/combat.ts'
import { expectNamesHoldText, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { enterPlayerView, leavePlayerView } from './fixtures/player-view.ts'
import { realtimeFixture } from './fixtures/realtime.ts'
import { showingFixture } from './fixtures/showing.ts'
import { tableJoinServer } from './fixtures/table-join.ts'

// RYT-268: the DM's cheat sheet. Without connection it is tested in offline-shell.spec.ts, with the
// build's service worker.
const base = `./campaign/${campaignId}`
const phone = (page: Page) => page.viewportSize()!.width < 768

const trigger = (page: Page) => page.locator('header [data-cheat-trigger]')
const sheet = (page: Page) => page.getByRole('dialog', { name: /^(Chuleta|Cheat sheet)$/ })
const tab = (page: Page, name: string) => sheet(page).getByRole('tab', { name, exact: true })
const leaf = (page: Page, name: string) => sheet(page).getByRole('tabpanel', { name, exact: true })
/** Every leaf but the one in sight is out of reach, for the keyboard and for a screen reader. */
const reachable = (page: Page) => sheet(page).locator('.chs-leaf:not([inert]) [role="tabpanel"]')
const line = (page: Page, id: string) => sheet(page).locator(`[data-line="${id}"]`)
const rule = (page: Page) => sheet(page).locator('.chs-rule')

async function open(page: Page) {
  await trigger(page).click()
  await expect(sheet(page).locator('.chs-strip')).toBeVisible()
}
async function visit(
  page: Page,
  path = 'party',
  options: Parameters<typeof identityFixture>[1] = {},
) {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const fixture = await identityFixture(page, {
    party: true,
    sheet: 'complete',
    modules: ['party', 'combat', 'glossary'],
    ...options,
  })
  await page.goto(`${base}/${path}`)
  await expect(page.locator('main h1').first()).toBeAttached()
  return fixture
}
const scrolled = (scroller: Locator) => scroller.evaluate((el) => el.scrollTop)
async function axeClean(page: Page) {
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
}

test('the button is on the DM’s screens, and the sheet closes where it was opened', async ({
  page,
}) => {
  await visit(page)
  await combatServer().install(page)
  for (const path of ['', 'party', 'members', 'combat', 'tabletop', 'glossary']) {
    await page.goto(`${base}/${path}`)
    await expect(trigger(page)).toBeVisible()
  }
  const box = (await trigger(page).boundingBox())!
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false')
  const url = page.url()
  await open(page)
  await expect(trigger(page)).toHaveAttribute('aria-expanded', 'true')
  await expect(sheet(page).locator('[data-cheat-title]')).toBeFocused()
  await sheet(page).getByRole('button', { name: 'Cerrar la chuleta' }).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(trigger(page)).toBeFocused()
  expect(page.url()).toBe(url)

  // Back and Escape, as in the search.
  await open(page)
  await page.goBack()
  await expect(sheet(page)).toHaveCount(0)
  expect(page.url()).toBe(url)
  await expect(trigger(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(sheet(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  await expect(trigger(page)).toBeFocused()
})

test('the Player view does not have it, nor the campaigns page while there is connection', async ({
  page,
}) => {
  await visit(page, 'party', { linkedPlayer: true })
  await expect(trigger(page)).toBeVisible()
  await enterPlayerView(page)
  await expect(trigger(page)).toHaveCount(0)
  await leavePlayerView(page)
  await expect(trigger(page)).toBeVisible()
  // Outside a campaign, with connection: the campaigns are at hand.
  await open(page)
  await page.keyboard.press('Escape')
  await page.goto('./')
  await expect(page.getByRole('heading', { name: 'Mis campañas', exact: true })).toBeVisible()
  await expect(trigger(page)).toHaveCount(0)
})

test('nor a Player’s own account', async ({ page }) => {
  await visit(page, 'party', { player: true })
  await expect(page.locator('header').getByRole('button', { name: /^Buscar/ })).toBeVisible()
  await expect(trigger(page)).toHaveCount(0)
})

test('nor the screens that lie on the table', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  for (const path of ['tabletop-table', 'invite-table']) {
    await page.goto(`${base}/${path}`)
    await expect(page.locator('#root').locator('h1, button').first()).toBeVisible()
    await expect(page.locator('.app-header')).toHaveCount(0)
    await expect(trigger(page)).toHaveCount(0)
  }
})

test('nor an administrator who came in through the panel, not for a moment', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page)
  await adminServer({ access: [campaignId] }).install(page)
  await page.addInitScript(() => {
    const seen = () => {
      if (document.querySelector('[data-cheat-trigger]')) Object.assign(window, { seen: true })
    }
    new MutationObserver(seen).observe(document, { childList: true, subtree: true })
  })
  await page.goto(`${base}/party`)
  await expect(page.locator('.admin-banner')).toBeVisible()
  await expect(trigger(page)).toHaveCount(0)
  expect(await page.evaluate(() => 'seen' in window)).toBe(false)
})

test('the frame and the names open at once, and a part that fails comes with Retry', async ({
  page,
}) => {
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  let broken = false
  await page.route(/\/assets\/leaves-[^/]+\.js/, async (route) => {
    await held
    return broken ? route.abort() : route.fallback()
  })
  await visit(page)
  await trigger(page).click()
  await expect(sheet(page)).toBeVisible()
  await expect(sheet(page).getByRole('tab')).toHaveText([
    'Combate',
    'Estados',
    'Pruebas',
    'Camino',
    'Lo tuyo',
  ])
  await expect(sheet(page).getByRole('status')).toHaveText('Cargando…')
  // A leaf can be chosen before it is there.
  await tab(page, 'Estados').click()
  broken = true
  release()
  const failure = sheet(page).getByRole('alert')
  await expect(failure).toContainText('No se ha podido cargar la chuleta.')
  await expectTouchTargets(failure, 'button')
  await axeClean(page)
  broken = false
  const retry = failure.getByRole('button', { name: 'Reintentar' })
  await retry.focus()
  await page.keyboard.press('Enter')
  await expect(leaf(page, 'Estados')).toBeVisible()
  await expect(line(page, 'condition.prone')).toBeInViewport()
  await expect(sheet(page).locator(':focus')).toHaveCount(1)
  // Opened again it is whole from the first frame.
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector('.chs-waiting')) Object.assign(window, { waited: true })
    }).observe(document, { childList: true, subtree: true })
  })
  await open(page)
  expect(await page.evaluate(() => 'waited' in window)).toBe(false)
})

test('the leaves change by their names and the arrows; each keeps its place', async ({ page }) => {
  await visit(page)
  await open(page)
  await expect(leaf(page, 'Combate')).toBeVisible()
  await expect(reachable(page)).toHaveCount(1)
  await leaf(page, 'Combate').evaluate((el) => (el.scrollTop = 300))

  await tab(page, 'Pruebas').click()
  await expect(leaf(page, 'Pruebas')).toBeInViewport()
  await expect(reachable(page)).toHaveCount(1)
  await expect(tab(page, 'Pruebas')).toHaveAttribute(
    'aria-controls',
    (await leaf(page, 'Pruebas').getAttribute('id'))!,
  )
  await page.keyboard.press('ArrowRight')
  await expect(tab(page, 'Camino')).toBeFocused()
  await expect(leaf(page, 'Camino')).toBeInViewport()
  await page.keyboard.press('ArrowRight')
  await expect(leaf(page, 'Lo tuyo')).toBeInViewport()
  // Around the end, back at the first, which is where it was left.
  await page.keyboard.press('ArrowRight')
  await expect(leaf(page, 'Combate')).toBeInViewport()
  expect(await scrolled(leaf(page, 'Combate'))).toBe(300)

  // The keyboard goes through the leaf in sight and never into the ones beside it.
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowLeft')
  await expect(tab(page, 'Camino')).toBeFocused()
  const reached = new Set<string>()
  for (let step = 0; step < 14; step += 1) {
    await page.keyboard.press('Tab')
    reached.add(
      await page.evaluate(() => {
        const at = document.activeElement!
        if (!at.closest('[role="dialog"]')) return 'outside'
        return at.closest('[role="tabpanel"]')?.id ?? 'frame'
      }),
    )
  }
  expect([...reached].sort()).toEqual(['cheat-sheet-panel-road', 'frame'])

  // Closed and opened again: the leaf and the place are the ones that were left.
  await tab(page, 'Combate').click()
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  await open(page)
  await expect(leaf(page, 'Combate')).toBeInViewport()
  expect(await scrolled(leaf(page, 'Combate'))).toBe(300)
  await tab(page, 'Estados').click()
  await page.reload()
  await expect(trigger(page)).toBeVisible()
  await open(page)
  await expect(tab(page, 'Estados')).toHaveAttribute('aria-selected', 'true')
  await expect(line(page, 'condition.blinded')).toBeInViewport()
})

test('the leaves are swiped with the browser’s own scrolling', async ({ page }) => {
  await visit(page)
  await open(page)
  const cdp = await page.context().newCDPSession(page)
  const box = (await leaf(page, 'Combate').boundingBox())!
  const swipe = async (x: number, y = 0) => {
    const from = { x: box.x + (box.width - x) / 2, y: box.y + (box.height - y) / 2 }
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: at === undefined ? [] : [{ x: from.x + x * at, y: from.y + y * at }],
      })
    await touch('touchStart', 0)
    for (let step = 1; step <= 12; step += 1) {
      await touch('touchMove', step / 12)
      await page.evaluate(() => new Promise(requestAnimationFrame))
    }
    // Held still, so what follows is where it was left and not how fast it went.
    await page.waitForTimeout(150)
    await touch('touchEnd')
  }
  await swipe(-box.width * 0.6)
  await expect(tab(page, 'Estados')).toHaveAttribute('aria-selected', 'true')
  await expect(leaf(page, 'Estados')).toBeInViewport({ ratio: 0.9 })
  // Up and down moves the leaf, and the strip stays.
  await swipe(0, -240)
  expect(await scrolled(leaf(page, 'Estados'))).toBeGreaterThan(150)
  await expect(tab(page, 'Estados')).toHaveAttribute('aria-selected', 'true')
  const place = await scrolled(leaf(page, 'Estados'))
  // A swipe that does not get half way comes back.
  await swipe(-box.width * 0.2)
  await expect(leaf(page, 'Estados')).toBeInViewport({ ratio: 0.99 })
  await expect(tab(page, 'Estados')).toHaveAttribute('aria-selected', 'true')
  await swipe(box.width * 0.6)
  await expect(tab(page, 'Combate')).toHaveAttribute('aria-selected', 'true')
  await swipe(-box.width * 0.6)
  await expect(leaf(page, 'Estados')).toBeInViewport({ ratio: 0.9 })
  expect(await scrolled(leaf(page, 'Estados'))).toBe(place)
  // The tablet turned: the leaf in sight fills the new width.
  await page.setViewportSize(
    phone(page) ? { width: 360, height: 740 } : { width: 1180, height: 820 },
  )
  await expect
    .poll(() =>
      sheet(page)
        .locator('.chs-strip')
        .evaluate((el) => el.scrollLeft / el.clientWidth),
    )
    .toBe(1)
  await expect(tab(page, 'Estados')).toHaveAttribute('aria-selected', 'true')
})

test('a rule touched opens whole inside the sheet and comes back to its line', async ({ page }) => {
  await visit(page, 'party', { homebrew: true })
  const url = page.url()
  await open(page)
  await tab(page, 'Estados').click()
  const unconscious = line(page, 'condition.unconscious')
  await unconscious.scrollIntoViewIfNeeded()
  const place = await scrolled(leaf(page, 'Estados'))
  const read = async () => {
    await unconscious.click()
    await expect(rule(page).getByRole('heading', { name: 'Inconsciente' })).toBeFocused()
    await expect(rule(page).locator('.gl-prose')).toContainText('incapacitado')
  }
  const returned = async () => {
    await expect(rule(page)).toHaveCount(0)
    await expect(unconscious).toBeFocused()
    expect(await scrolled(leaf(page, 'Estados'))).toBe(place)
  }
  await read()
  await expectTouchTargets(sheet(page), 'button:visible, a:visible')
  await axeClean(page)
  await rule(page).getByRole('button', { name: 'Estados' }).click()
  await returned()
  await read()
  await page.keyboard.press('Escape')
  await returned()
  await read()
  await page.goBack()
  await returned()
  await read()
  // By the name of its leaf, and of another one.
  await tab(page, 'Estados').click()
  await expect(rule(page)).toHaveCount(0)
  expect(await scrolled(leaf(page, 'Estados'))).toBe(place)
  await read()
  await tab(page, 'Combate').click()
  await expect(leaf(page, 'Combate')).toBeInViewport()
  await expect(rule(page)).toHaveCount(0)

  // A definition over the rule closes alone.
  await line(page, 'condition.unconscious').count()
  await tab(page, 'Estados').click()
  await read()
  await rule(page).locator('.glossary-term').first().click()
  const definition = page.locator('.gl-sheet-content')
  await expect(definition).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(definition).toHaveCount(0)
  await expect(rule(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await returned()
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  await expect(trigger(page)).toBeFocused()

  // Closed with a rule open, both give their history entries back.
  await open(page)
  await read()
  await sheet(page).getByRole('button', { name: 'Cerrar la chuleta' }).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(page.url()).toBe(url)
  await open(page)
  await expect(rule(page)).toHaveCount(0)
  await read()
  await rule(page).getByRole('link', { name: 'Abrir en el glosario' }).click()
  await expect(page).toHaveURL(/\/glossary\/condition\.unconscious$/)
  await expect(sheet(page)).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(url)
  await expect(sheet(page)).toHaveCount(0)
})

test('what the campaign plays otherwise says so in its line and in the rule', async ({ page }) => {
  const fixture = await visit(page, 'party', { homebrew: true })
  fixture.changeHomebrew('50000000-0000-4000-8000-000000000001', {
    srd_ref: 'rule.breaking-objects',
    name: 'Puertas de roble',
  })
  await page.reload()
  await expect(trigger(page)).toBeVisible()
  await open(page)
  await tab(page, 'Pruebas').click()
  const armour = line(page, 'object.armor')
  await expect(armour).toHaveAccessibleName('CA de un objeto de la casa')
  await expect(sheet(page).getByText('de la casa')).toHaveCount(2)
  await armour.click()
  await expect(rule(page).getByRole('complementary')).toContainText('Puertas de roble')
  // It is changed in the Glossary, not from here.
  await expect(rule(page).getByRole('button', { name: /Editar|Acciones/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(armour).toBeFocused()
})

test('in a fight it opens at Combate, elsewhere where it was left', async ({ page }) => {
  await visit(page)
  await open(page)
  await tab(page, 'Camino').click()
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  const server = combatServer()
  await server.install(page)
  server.seedActive()
  await page.goto(`${base}/combat`)
  await expect(page.getByText('Bridge ambush').first()).toBeVisible()
  await open(page)
  await expect(leaf(page, 'Combate')).toBeInViewport()
})

test('opening it asks the backend for nothing but the party on its ruler', async ({ page }) => {
  await visit(page)
  await page.waitForLoadState('networkidle')
  const asked: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).hostname.endsWith('supabase.co')) asked.push(request.url())
  })
  await open(page)
  for (const name of ['Estados', 'Camino']) await tab(page, name).click()
  await expect(leaf(page, 'Camino')).toBeInViewport()
  // Other parts of the page go on with their own.
  expect(asked.filter((url) => /cheat|content|pack|sheet|overview|encounter/.test(url))).toEqual([])
})

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'parchment'],
  ['es', 'parchment'],
  ['en', 'default'],
] as const)
  test(`every line is written and every rule opens (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    test.setTimeout(120_000)
    await page.addInitScript(
      ({ language, theme }) => {
        localStorage.setItem('rytta-language', language)
        localStorage.setItem('rytta-theme', theme)
      },
      { language, theme },
    )
    await visit(page)
    await open(page)
    const names = await sheet(page).locator('.chs-tabs').getByRole('tab').allTextContents()
    let written = ''
    for (const name of names) {
      await tab(page, name).click()
      await expect(leaf(page, name)).toBeInViewport()
      await axeClean(page)
      await expectTouchTargets(sheet(page), 'button:visible')
      await expectNamesHoldText(page, '.chs-content')
      written += ` ${await leaf(page, name).evaluate((el) => el.textContent)}`
    }
    written = written.replace(/\s+/g, ' ')
    // Neither a key without its text nor a distance left as it is stored (leaves.test.ts holds the
    // words of every line).
    expect(written).not.toMatch(/cheat\.|glossary\.|[{}]|undefined|\[object/)

    for (const name of names) {
      await tab(page, name).click()
      for (const id of await leaf(page, name)
        .locator('[data-line]')
        .evaluateAll((lines) => lines.map((el) => el.getAttribute('data-line')!))) {
        await line(page, id).click()
        await expect(rule(page).getByRole('heading', { level: 2 })).toBeFocused()
        const whole = (await rule(page).textContent())!
        expect(whole.length, id).toBeGreaterThan(200)
        expect(whole, id).not.toMatch(/cheat\.|glossary\.[a-z]|[{}]|undefined|\*\*/)
        await page.keyboard.press('Escape')
        await expect(line(page, id)).toBeFocused()
      }
    }
  })

test('nothing is cut at 360, at 150% text nor on a phone on its side', async ({ page }, info) => {
  await visit(page)
  if (info.project.name.endsWith('mobile')) await page.setViewportSize({ width: 360, height: 740 })
  await open(page)
  const fits = async () => {
    for (const name of ['Combate', 'Estados', 'Pruebas', 'Camino', 'Lo tuyo']) {
      await tab(page, name).click()
      const box = await sheet(page).evaluate((el) => {
        const cut = [
          ...el.querySelectorAll<HTMLElement>(
            '.chs-tab, .chs-title, .chs-line, .chs-line > *, td, th, dt, dd',
          ),
        ]
          .filter((part) => !part.closest('[inert]') && !part.querySelector('.visually-hidden'))
          .filter((part) => part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 0)
          .map((part) => part.textContent)
        const scroller = [...el.querySelectorAll('.chs-scroll')].find(
          (one) => !one.closest('[inert]'),
        )!
        return {
          cut,
          sideways: scroller.scrollWidth > scroller.clientWidth,
          room: scroller.clientHeight,
          inside: el.getBoundingClientRect().bottom <= innerHeight + 1,
        }
      })
      expect(box, name).toMatchObject({ cut: [], sideways: false, inside: true })
      expect(box.room, name).toBeGreaterThan(120)
    }
  }
  await fits()
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  await fits()
  await expectTouchTargets(sheet(page), 'button:visible')
  await axeClean(page)
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))
  await page.setViewportSize({ width: 740, height: 360 })
  await fits()
})

/** A fight of seven, which the DM leads from its console. */
async function lead(page: Page, options: Parameters<typeof identityFixture>[1] = {}) {
  await visit(page, 'party', options)
  const server = combatServer()
  await server.install(page)
  const { encounter_id: id } = server.act('create_encounter', {
    encounter_name: 'La Puerta de Sal',
  }) as { encounter_id: string }
  server.act('add_combatants', {
    target_encounter: id,
    entries: [
      ...[characterId, beaId, catoId].map((character_id) => ({ kind: 'character', character_id })),
      { kind: 'npc', name: 'Bandido', count: 4, max_hp: 11, armor_class: 12 },
    ],
  })
  const { combatants } = server.encounters.find((one) => one.id === id)!
  combatants.forEach((one, at) => (one.initiative = 20 - at))
  server.act('set_encounter_status', { target_encounter: id, new_status: 'active' })
  return `${base}/combat/${id}?view=console`
}
const turnBar = (page: Page) => page.getByRole('region', { name: 'Controles de turno' })
/** The button can be touched where it is, and whoever acts is whole between the bars. */
const inSight = (page: Page) =>
  page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect()
    const [button, row] = [box('[data-cheat-trigger]'), box('.combat-row.is-active')]
    const touched = document.elementFromPoint(
      button.left + button.width / 2,
      button.top + button.height / 2,
    )
    const above = Math.max(box('.topbar').bottom, box('.top-notices').bottom)
    return {
      button: button.top >= 0 && touched?.closest('[data-cheat-trigger]') !== null,
      acts: row.top >= above && row.bottom <= box('.combat-turn-bar').top,
      sideways: document.documentElement.scrollWidth > innerWidth,
    }
  })

for (const shown of [false, true])
  test(`in a fight the button stays at hand turn after turn${shown ? ', with something shown' : ''}`, async ({
    page,
  }) => {
    const fight = await lead(page)
    if (shown) (await showingFixture(page)).put({ kind: 'letter' })
    // The last one lets the sheet stand at the side, and the header goes with the page there.
    const sizes = phone(page)
      ? [
          { width: 360, height: 640 },
          { width: 390, height: 844 },
        ]
      : [
          { width: 820, height: 1180 },
          { width: 1180, height: 746 },
        ]
    await page.goto(fight)
    if (shown) await expect(page.getByRole('region', { name: 'Mostrando' })).toBeVisible()
    for (const size of sizes) {
      await page.setViewportSize(size)
      // Around the seven and on: whoever acts is up and down the list.
      for (let turn = 1; turn <= 9; turn += 1) {
        const before = await turnBar(page).locator('.combat-turn-name').textContent()
        await turnBar(page).getByRole('button', { name: 'Siguiente turno' }).click()
        await expect(turnBar(page).locator('.combat-turn-name')).not.toHaveText(before!)
        await expect
          .poll(() => inSight(page), { message: `${size.width}, turn ${turn}` })
          .toEqual({ button: true, acts: true, sideways: false })
        if (turn !== 4) continue
        // One touch, or the keyboard, and closing leaves the DM where they were.
        const place = await page.evaluate(() => window.scrollY)
        const box = (await trigger(page).boundingBox())!
        if (size === sizes[0]) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
        else {
          await page.locator('.brand-campaign').evaluate((el) => {
            ;(el as HTMLElement).focus({ preventScroll: true })
          })
          await page.keyboard.press('Tab')
          await expect(trigger(page)).toBeFocused()
          await page.keyboard.press('Enter')
        }
        const cross = page.getByRole('button', { name: 'Cerrar la chuleta' })
        await expect(cross).toBeVisible()
        await cross.click()
        await expect(cross).toHaveCount(0)
        expect(await page.evaluate(() => window.scrollY)).toBe(place)
        await expect(trigger(page)).toBeFocused()
      }
    }
  })

test('somebody asking to join in the middle of a fight does not cover the button', async ({
  page,
}) => {
  const fight = await lead(page)
  const realtime = await realtimeFixture(page)
  const asker = '10000000-0000-4000-8000-0000000000b1'
  const joins = tableJoinServer({
    campaignId,
    campaignName: 'The Sunken Coast',
    playerId: asker,
    playerName: 'Tomas',
    playerEmail: 'tomas@example.com',
    dmId,
  })
  joins.install(page, realtime)
  const first = page.waitForResponse('**/rpc/list_campaign_join_requests')
  await page.goto(fight)
  await (await first).finished()
  await expect.poll(() => realtime.joins.length).toBeGreaterThan(0)
  joins.ask(asker)
  const notice = page.locator('.mantine-Notification-root').filter({ hasText: 'Tomas' })
  await expect(notice).toBeVisible()
  for (const top of [0, 400]) {
    await page.evaluate((to) => window.scrollTo(0, to), top)
    await expect
      .poll(() =>
        page.evaluate(() => {
          const row = document.querySelector('.topbar')!.getBoundingClientRect()
          const key = document.querySelector('[data-cheat-trigger]')!.getBoundingClientRect()
          const touched = document.elementFromPoint(
            key.left + key.width / 2,
            key.top + key.height / 2,
          )
          const over = document.querySelector('.mantine-Notification-root')!
          return {
            under: over.getBoundingClientRect().top >= row.bottom,
            button: touched?.closest('[data-cheat-trigger]') !== null,
          }
        }),
      )
      .toEqual({ under: true, button: true })
  }
  await trigger(page).click()
  await expect(page.getByRole('button', { name: 'Cerrar la chuleta' })).toBeVisible()
})

test('a phone lying down keeps its height for the fight, and nobody else’s header stays', async ({
  page,
  browser,
}, info) => {
  const fight = await lead(page)
  const stays = (on: Page) =>
    on.evaluate(async () => {
      document.querySelector('main')!.style.minHeight = '4000px'
      window.scrollTo(0, 900)
      await new Promise(requestAnimationFrame)
      return document.querySelector('.topbar')!.getBoundingClientRect().bottom > 0
    })
  await page.goto(fight)
  await expect(turnBar(page)).toBeVisible()
  expect(await stays(page)).toBe(true)
  await page.setViewportSize({ width: 844, height: 390 })
  expect(await stays(page)).toBe(false)
  await page.setViewportSize(info.project.use.viewport!)
  await page.goto(`${base}/party`)
  await expect(trigger(page)).toBeVisible()
  expect(await stays(page)).toBe(false)

  const context = await browser.newContext({ viewport: info.project.use.viewport })
  const player = await context.newPage()
  await player.goto(await lead(player, { player: true }))
  await expect(player.locator('.combat-table-now').first()).toBeVisible()
  expect(await stays(player)).toBe(false)
  await context.close()
})
