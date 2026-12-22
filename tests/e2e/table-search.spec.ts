import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expectTouchTargets, limitMatrix, placeholderRoom } from './fixtures/audit.ts'
import { campaignId, dmId, playerId, rulePackState } from './fixtures/identity.ts'
import { searchTable, secrets } from './fixtures/table-search.ts'

// RYT-257: one search for the whole table, from the header of every campaign screen. What it may
// show is what the reader's own pages show: each kind has a denial test with a word that exists
// nowhere else. The rest is what a hand notices: rows that hold still, focus that is never lost,
// and the way back from a rule to the same results.
const home = `./campaign/${campaignId}`
const everywhere = `/campaign/${campaignId}`
const phone = (page: Page) => page.viewportSize()!.width < 768

const trigger = (page: Page, es = true) =>
  page
    .locator('header')
    .getByRole('button', { name: es ? 'Buscar en la campaña' : 'Search the campaign' })
const search = (page: Page, es = true) =>
  page.getByRole('dialog', { name: es ? 'Buscar en la campaña' : 'Search the campaign' })
const field = (page: Page) => page.locator('.sx-content').getByRole('combobox')
const options = (page: Page) => page.locator('.sx-content').getByRole('option')
const group = (page: Page, name: string) =>
  page.locator('.sx-content').getByRole('group', { name, exact: true })
const rule = (page: Page) => page.locator('.gl-sheet-content')
const route = (page: Page) => {
  const url = new URL(page.url())
  return url.pathname.replace('/rytta-dnd-app', '') + url.search
}

async function openSearch(page: Page) {
  await trigger(page).click()
  await expect(field(page)).toBeFocused()
}
/** A visual viewport of our own: Playwright has no on-screen keyboard. */
async function simulateKeyboard(page: Page, height: number) {
  await page.addInitScript((size) => {
    const viewport = Object.assign(new EventTarget(), {
      height: innerHeight - size,
      offsetTop: 0,
      scale: 1,
    })
    Object.defineProperty(window, 'visualViewport', { value: viewport })
  }, height)
}
/** Every kind has answered: nothing on screen is still on its way. */
async function settled(page: Page) {
  await expect(page.locator('.sx-waiting')).toHaveCount(0)
  await expect(page.getByText(/^(Buscando (también|en el resto)|(Also s|S)earching)/)).toHaveCount(
    0,
  )
}

declare global {
  interface Window {
    searchFocus: { focus: string; pressed: boolean }[]
  }
}
/** Records what holds focus on every frame. */
async function recordFocus(page: Page) {
  await page.addInitScript(() => {
    window.searchFocus = []
    let pressed = false
    const press = () => (pressed = true)
    document.addEventListener('keydown', press, true)
    // Not the press itself: WebKit leaves focus on the page until the click.
    document.addEventListener('click', press, true)
    const tick = () => {
      const active = document.activeElement
      window.searchFocus.push({
        focus:
          !active || active === document.body
            ? 'body'
            : `${active.tagName}.${active.className}`.slice(0, 60),
        pressed,
      })
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}
async function expectFocusNeverLost(page: Page, step: string) {
  const lost = await page.evaluate(() => {
    const frames = window.searchFocus.filter(({ pressed }) => pressed)
    window.searchFocus = []
    return { frames: frames.length, body: frames.filter(({ focus }) => focus === 'body').length }
  })
  expect(lost.frames, step).toBeGreaterThan(0)
  expect(lost.body, `focus fell to the page: ${step}`).toBe(0)
}

/** The start of a secret word: what is typed is echoed, so the whole word must appear nowhere. */
const startOf = (word: string) => word.slice(0, 6)
async function expectUnknown(page: Page, word: string) {
  await field(page).fill(startOf(word))
  await settled(page)
  // Long enough for the count to be announced.
  await page.waitForTimeout(450)
  const html = await page.evaluate(() => document.documentElement.outerHTML)
  expect(html.toLocaleLowerCase('es')).not.toContain(word.toLocaleLowerCase('es'))
  await expect(options(page).filter({ hasText: word })).toHaveCount(0)
}

test('a Player reads the best match at once and finds their own things below', async ({ page }) => {
  await searchTable(page)
  await page.goto(home)
  await openSearch(page)
  await field(page).fill('grappled')
  const best = options(page).first()
  await expect(best).toContainText('Agarrado')
  await expect(best).toContainText('Velocidad 0')
  await expect(best).toContainText('Escapar')
  await expect(best).toHaveAttribute('aria-selected', 'true')

  await field(page).fill('faro')
  await settled(page)
  await expect(options(page).first()).toContainText('Luces en el faro')
  await expect(group(page, 'Personas').getByRole('option')).toContainText(['Nadia del faro'])
  await field(page).fill('pocion')
  await expect(options(page).first()).toContainText('Poción de curación')
  await field(page).fill('inventario')
  await expect(options(page).first()).toContainText('Inventario')
  // Three of each kind, and the rest one touch away with the hand where it was.
  await field(page).fill('fuego')
  const rules = group(page, 'Reglas').getByRole('option')
  await expect(rules).toHaveCount(4)
  const more = rules.last()
  await expect(more).toHaveText(/^Ver los \d+$/)
  const total = Number((await more.innerText()).replace(/\D/g, ''))
  await more.click()
  await expect(rules).toHaveCount(total)
  await expect(rules.nth(3)).toHaveAttribute('aria-selected', 'true')
  await expect(field(page)).toBeFocused()
})

test('nothing hidden reaches a Player: no row, no count, no word', async ({ page }) => {
  await searchTable(page, {
    modules: ['party', 'inventory', 'shops', 'quests', 'chronicles', 'combat'],
  })
  rulePackState.hidden = ['condition.grappled']
  const asked: string[] = []
  page.on('request', (request) => asked.push(new URL(request.url()).pathname.split('/').at(-1)!))
  await page.goto(home)
  await openSearch(page)
  for (const word of [
    secrets.house,
    secrets.item,
    secrets.quest,
    secrets.objective,
    secrets.person,
    secrets.fact,
    secrets.shop,
    secrets.creature,
  ])
    await expectUnknown(page, word)
  await field(page).fill('agarrado')
  await settled(page)
  await expect(
    page.locator('.sx-name, .sx-headword').getByText('Agarrado', { exact: true }),
  ).toHaveCount(0)
  // The DM's places and actions are not a Player's.
  for (const place of ['bestiario', 'tesoreria', 'repartir botin']) {
    await field(page).fill(place)
    await settled(page)
    await expect(group(page, 'Ir a')).toHaveCount(0)
  }
  // The rules page is closed to them, so nothing leads there.
  await expect(page.getByRole('link', { name: 'Explorar todas las reglas' })).toHaveCount(0)
  for (const call of ['get_shop_admin', 'list_combatant_templates', 'get_campaign_creature_packs'])
    expect(asked, call).not.toContain(call)
  rulePackState.hidden = []
})

test('the DM finds all of it, and what Players cannot see says so', async ({ page }) => {
  await searchTable(page, { as: 'dm' })
  await page.goto(home)
  await openSearch(page)
  for (const word of [
    secrets.house,
    secrets.item,
    secrets.quest,
    secrets.person,
    secrets.creature,
  ]) {
    await field(page).fill(startOf(word))
    await settled(page)
    await expect(options(page).first(), word).toBeVisible()
  }
  for (const word of [secrets.quest, secrets.person, secrets.shop]) {
    await field(page).fill(word)
    await settled(page)
    await expect(
      options(page).filter({ hasText: word }).first(),
      `${word} is marked`,
    ).toContainText('Oculto para los jugadores')
  }
  // S4: a private note and a hidden fact are never read out.
  await field(page).fill(startOf(secrets.fact))
  await settled(page)
  await expect(options(page)).toHaveCount(0)
})

test('the DM in Player view searches as that Player, whatever the DM had loaded', async ({
  page,
}) => {
  await searchTable(page, { as: 'dm' })
  await page.goto(home)
  // Every kind read as the DM, and a search left behind.
  await openSearch(page)
  await field(page).fill(secrets.quest)
  await settled(page)
  await options(page).first().click()
  await expect(search(page)).toHaveCount(0)
  await expect.poll(() => route(page)).toMatch(/\/quests/)
  // On a phone the quest opens over its page.
  await page.waitForTimeout(500)
  if (await page.getByRole('dialog').count()) await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await openSearch(page)
  await expect(group(page, 'Hace poco').getByRole('option')).toHaveText([secrets.quest])
  await field(page).fill(secrets.creature)
  await settled(page)
  await expect(options(page).first()).toContainText(secrets.creature)
  await page.keyboard.press('Escape')
  await expect(search(page)).toHaveCount(0)

  await page.getByRole('switch', { name: 'Vista jugador', exact: true }).click()
  await page.getByRole('button', { name: 'Arin', exact: true }).click()
  await expect(page.getByText('Viendo como jugador · Arin')).toBeVisible()
  await openSearch(page)
  await expect(page.getByRole('link', { name: 'Explorar todas las reglas' })).toBeVisible()
  await page.waitForTimeout(600)
  await expect(group(page, 'Hace poco')).toHaveCount(0)
  await expect(group(page, 'Paneles')).toHaveCount(0)
  for (const word of [
    secrets.item,
    secrets.quest,
    secrets.objective,
    secrets.person,
    secrets.fact,
    secrets.shop,
    secrets.creature,
  ])
    await expectUnknown(page, word)
  // Nothing is remembered from the Player view.
  await field(page).fill('agarrado')
  await options(page).first().click()
  await expect(rule(page)).toBeVisible()
  expect(
    await page.evaluate((key) => localStorage.getItem(key), `rytta-search:${dmId}:${campaignId}`),
  ).toBe(JSON.stringify([secrets.quest]))
})

/** Where each option shown now is, by its id. */
const places = (page: Page) =>
  options(page).evaluateAll((nodes) =>
    Object.fromEntries(
      nodes.map((node) => {
        const { top, height } = node.getBoundingClientRect()
        return [node.id, `${Math.round(top)} ${Math.round(height)}`]
      }),
    ),
  )

for (const [what, call] of [
  ['quests', /rpc\/list_quests/],
  ['people', /rpc\/get_chronicles|rpc\/list_chronicle/],
  ['shops', /rpc\/get_storefront/],
  ['items', /rest\/v1\/(inventory_items|item_stacks|character_items)/],
  ['the party', /rpc\/get_party_overview/],
  ['the text of the rules', /rpc\/get_\w*(rule|part|pack)\w*/],
] as const)
  test(`${what} arriving late: nothing on screen moves`, async ({ page }) => {
    await searchTable(page)
    let release = () => {}
    const gate = new Promise<void>((done) => (release = done))
    let held = 0
    await page.route(call, async (request) => {
      const text = what === 'the text of the rules'
      const part = (request.request().postDataJSON() as { part?: string } | null)?.part
      if (text && part !== 'es') return request.fallback()
      held += 1
      await gate
      await request.fallback()
    })
    await page.goto(`${home}/glossary`)
    await openSearch(page)
    await field(page).fill('ar')
    await expect(options(page).nth(3)).toBeVisible()
    await page.waitForTimeout(800)
    const before = await places(page)
    expect(held, 'the slow answer was asked for').toBeGreaterThan(0)
    release()
    await settled(page)
    await expect(page.locator('.sx-answer .sx-loading')).toHaveCount(0)
    await page.waitForTimeout(300)
    expect(await places(page)).toMatchObject(before)
  })

test('a kind that fails says so once and can be tried again; a refused one says nothing', async ({
  page,
}) => {
  await searchTable(page)
  let failing = true
  await page.route(/rpc\/list_quests/, (request) =>
    failing ? request.fulfill({ status: 500, json: { message: 'Down' } }) : request.fallback(),
  )
  await page.route(/rpc\/get_storefront/, (request) =>
    request.fulfill({ status: 403, json: { code: '42501', message: 'Forbidden' } }),
  )
  await page.goto(`${home}/glossary`)
  await openSearch(page)
  await field(page).fill('faro')
  const notice = search(page).getByRole('alert')
  await expect(notice).toContainText('No se ha podido buscar: misiones.', { timeout: 15_000 })
  await expect(options(page).first()).toContainText('Nadia del faro')
  await expect(search(page)).not.toContainText(/tiendas/i)
  failing = false
  await notice.getByRole('button', { name: 'Reintentar' }).click()
  await expect(field(page)).toBeFocused()
  await expect(options(page).filter({ hasText: 'Luces en el faro' })).toBeVisible()
  await expect(notice).toHaveCount(0)
})

test('a rule opens over the fight and the way back is one step at a time', async ({ page }) => {
  await recordFocus(page)
  const { combat } = await searchTable(page, { fight: true })
  const fight = `/combat/${combat.encounters[0]!.id}`
  await page.goto(`${home}${fight}`)
  await expect(page.getByText('¡Te toca!').first()).toBeVisible()
  await openSearch(page)
  await expectFocusNeverLost(page, 'opening')
  await field(page).fill('de')
  await settled(page)
  // Down to a row that needs scrolling to, so there is a place to come back to.
  await group(page, 'Reglas')
    .getByRole('option', { name: /^Ver los/ })
    .click()
  for (let step = 0; step < 14; step += 1) await page.keyboard.press('ArrowDown')
  const picked = page.locator('.sx-content [role="option"][aria-selected="true"]')
  const name = await picked.innerText()
  const scroll = () => page.locator('.sx-scroll').evaluate((node) => node.scrollTop)
  const was = await scroll()
  expect(was).toBeGreaterThan(0)

  for (const [way, goBack] of [
    ['the arrow', () => rule(page).getByRole('button', { name: 'Resultados de «de»' }).click()],
    ['Escape', () => page.keyboard.press('Escape')],
    ['the phone’s Back', () => page.goBack()],
  ] as const) {
    await page.keyboard.press('Enter')
    await expect(rule(page)).toBeVisible()
    await expect(page.locator('.gl-sheet-headword')).toBeFocused()
    // The way back stands over the title, and the fight stays as visible as under the search.
    // Both in one look: the sheet may still be sliding in.
    expect(
      await rule(page).evaluate((sheet) => {
        const top = (part: string) => sheet.querySelector(part)!.getBoundingClientRect().top
        return top('.gl-sheet-back') < top('.gl-sheet-headword')
      }),
    ).toBe(true)
    expect(
      await page
        .locator('.mantine-Drawer-overlay')
        .evaluateAll((veils) =>
          veils.map((veil) => getComputedStyle(veil).backgroundColor.match(/[\d.]+(?=\)$)/)?.[0]),
        ),
    ).toEqual(expect.arrayContaining(['0.3', '0']))
    await goBack()
    await expect(rule(page)).toHaveCount(0)
    await expect(search(page)).toBeVisible()
    await expect(field(page)).toBeFocused()
    await expect(field(page)).toHaveValue('de')
    expect(await picked.innerText()).toBe(name)
    expect(await scroll()).toBe(was)
    await expectFocusNeverLost(page, way)
  }

  // The cross of the rule ends both: the reader is on their turn again.
  await page.keyboard.press('Enter')
  await expect(rule(page)).toBeVisible()
  await rule(page).locator('.gl-sheet-header button').last().click()
  await expect(rule(page)).toHaveCount(0)
  await expect(search(page)).toHaveCount(0)
  await expect(trigger(page)).toBeFocused()
  await expectFocusNeverLost(page, 'the cross of the rule')
  expect(route(page)).toBe(`${everywhere}${fight}`)
})

test('every way out gives focus back to where it came from', async ({ page }) => {
  await recordFocus(page)
  await searchTable(page)
  await page.goto(`${home}/party`)
  await expect(trigger(page)).toBeVisible()
  const link = page.locator('main').getByRole('link').first()
  await expect(link).toBeVisible()
  for (const [way, leave] of [
    ['Escape', () => page.keyboard.press('Escape')],
    ['the cross', () => search(page).getByRole('button', { name: 'Cerrar búsqueda' }).click()],
    ['Back', () => page.goBack()],
  ] as const) {
    await link.focus()
    await page.keyboard.press('Control+k')
    await expect(field(page)).toBeFocused()
    await leave()
    await expect(search(page)).toHaveCount(0)
    await expect(link, way).toBeFocused()
    await expectFocusNeverLost(page, way)
  }
  // A page still arriving that takes focus for its content does not take it from the field.
  await openSearch(page)
  await page.locator('#main-content').evaluate((node) => (node as HTMLElement).focus())
  await expect(field(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(search(page)).toHaveCount(0)
  // Touching the page beside or above the search.
  await openSearch(page)
  await page.mouse.click(5, 5)
  await expect(search(page)).toHaveCount(0)
  await expect(trigger(page)).toBeFocused()
  // Escape in the very frame it opens.
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await expect(search(page)).toHaveCount(0)
  await expect(trigger(page)).toBeFocused()
  await expect(trigger(page)).toHaveAttribute('aria-expanded', 'false')
  expect(route(page)).toBe(`${everywhere}/party`)
})

test('a result, the rules page and a rule’s own page lead there, and Back returns', async ({
  page,
}) => {
  await recordFocus(page)
  await searchTable(page)
  await page.goto(`${home}/party`)
  await openSearch(page)
  await field(page).fill('luces en el faro')
  // By its name: a kind that arrives late goes below what is already on screen.
  await options(page).filter({ hasText: 'Luces en el faro' }).click()
  await expect(search(page)).toHaveCount(0)
  await expect.poll(() => route(page)).toMatch(/\/quests/)
  await expectFocusNeverLost(page, 'a result')
  // On a phone the quest opens over its page, and Back closes that first.
  await expect(async () => {
    await page.goBack()
    await page.waitForTimeout(200)
    expect(route(page)).toBe(`${everywhere}/party`)
  }).toPass()

  await openSearch(page)
  await field(page).fill('agarrado')
  await page.getByRole('link', { name: 'Explorar todas las reglas' }).click()
  await expect.poll(() => route(page)).toBe(`${everywhere}/glossary?q=agarrado`)
  await expect(search(page)).toHaveCount(0)
  await page.goBack()
  await expect.poll(() => route(page)).toBe(`${everywhere}/party`)

  await openSearch(page)
  await field(page).fill('agarrado')
  await options(page).first().click()
  await rule(page).getByRole('link', { name: 'Abrir en el glosario' }).click()
  await expect.poll(() => route(page)).toBe(`${everywhere}/glossary/condition.grappled`)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goBack()
  await expect.poll(() => route(page)).toBe(`${everywhere}/party`)
})

test('before typing: what affects the reader, their turn and their last searches', async ({
  page,
}) => {
  await searchTable(page, { conditions: ['grappled', 'poisoned'], fight: true })
  await page.goto(home)
  await openSearch(page)
  // Nobody has asked for anything yet.
  await page.keyboard.press('Enter')
  await expect(rule(page)).toHaveCount(0)
  const affects = group(page, 'Te afecta').getByRole('option')
  await expect(affects).toHaveCount(2)
  await expect(affects.first()).toContainText('Velocidad 0')
  await expect(affects.nth(1)).toHaveText('Envenenado')
  const turn = group(page, 'En tu turno').getByRole('option')
  await expect(turn).toHaveText([
    'Atacar',
    'Ayudar',
    'Correr',
    'Destrabarse',
    'Esquivar',
    'Esconderse',
    'Las 12 acciones',
  ])
  await turn.last().click()
  await expect(turn).toHaveCount(12)
  await expect(field(page)).toBeFocused()
  await turn.first().click()
  await expect(rule(page).getByRole('button', { name: 'Volver a la búsqueda' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(rule(page)).toHaveCount(0)

  // A search is kept once it led somewhere, not on every key.
  await expect(group(page, 'Hace poco')).toHaveCount(0)
  await field(page).fill('cobertura')
  await page.keyboard.press('Enter')
  await expect(rule(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(rule(page)).toHaveCount(0)
  await field(page).fill('descanso')
  await field(page).fill('')
  const recent = group(page, 'Hace poco').getByRole('option')
  await expect(recent).toHaveText(['cobertura'])
  // "Borrar" is on the line of the first search, beside the heading.
  const clear = page.getByRole('button', { name: 'Borrar las últimas búsquedas' })
  expect(Math.round((await clear.boundingBox())!.y)).toBeCloseTo(
    Math.round((await recent.first().boundingBox())!.y),
    -1,
  )
  await recent.first().click()
  await expect(field(page)).toHaveValue('cobertura')
  await expect(field(page)).toBeFocused()
  // The cross takes the words away first; only then does it close.
  await search(page).getByRole('button', { name: 'Borrar el texto' }).click()
  await expect(field(page)).toHaveValue('')
  await expect(field(page)).toBeFocused()
  await expect(search(page).getByRole('button', { name: 'Cerrar búsqueda' })).toBeVisible()
  await page.getByRole('button', { name: 'Borrar las últimas búsquedas' }).click()
  await expect(group(page, 'Hace poco')).toHaveCount(0)
  await expect(field(page)).toBeFocused()
  expect(
    await page.evaluate(() => Object.keys(localStorage).filter((key) => /rytta-search/.test(key))),
  ).toEqual([])
})

test('in a fight the DM sees what affects whoever is acting', async ({ page }) => {
  const { combat } = await searchTable(page, { as: 'dm', fight: true })
  combat.encounters[0]!.combatants[0]!.conditions = ['grappled']
  await page.goto(home)
  await openSearch(page)
  await expect(group(page, 'Afecta a Arin').getByRole('option')).toContainText(['Velocidad 0'])
  await expect(group(page, 'Paneles').getByRole('option')).toHaveCount(10)
  await expect(group(page, 'Acciones').getByRole('option')).toHaveCount(6)
})

test('above the keyboard the DM sees every place and action', async ({ page }) => {
  test.skip(!phone(page), 'phone geometry')
  await simulateKeyboard(page, 336)
  await searchTable(page, { as: 'dm' })
  await page.goto(home)
  await openSearch(page)
  await expect(group(page, 'Paneles').getByRole('option')).toHaveCount(10)
  const last = (await group(page, 'Acciones').getByRole('option').last().boundingBox())!
  const seen = (await page.locator('.sx-scroll').boundingBox())!
  expect(last.y + last.height).toBeLessThanOrEqual(seen.y + seen.height + 1)
})

/** The reads of the open search are a minute old and the reader comes back to the app. */
async function comeBackLater(page: Page) {
  await page.clock.fastForward(61_000)
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    window.dispatchEvent(new Event('focus'))
  })
}
test('a quest the DM hides leaves the open search', async ({ page }) => {
  await page.clock.install()
  const { quests } = await searchTable(page)
  await page.goto(`${home}/party`)
  await openSearch(page)
  await field(page).fill('faro')
  await expect(options(page).first()).toContainText('Luces en el faro')
  quests.quests()[0]!.published = false
  await comeBackLater(page)
  await expect(options(page).filter({ hasText: 'Luces en el faro' })).toHaveCount(0)
  await expect(options(page).first()).toContainText('Nadia del faro')
  await expect(field(page)).toBeFocused()
})
test('a module the DM closes leaves the open search with all it held', async ({ page }) => {
  await page.clock.install()
  const { fixture } = await searchTable(page)
  await page.goto(`${home}/party`)
  await openSearch(page)
  await field(page).fill('faro')
  await settled(page)
  await expect(group(page, 'Personas').getByRole('option')).toHaveCount(1)
  fixture.setModules(['party', 'inventory', 'shops', 'quests', 'combat', 'glossary'])
  await comeBackLater(page)
  await expect(group(page, 'Personas')).toHaveCount(0)
  await expect(options(page).first()).toContainText('Luces en el faro')
  await field(page).fill('cronicas')
  await expect(group(page, 'Ir a')).toHaveCount(0)
  await expect(options(page).filter({ hasText: 'Pantalla' })).toHaveCount(0)
})

test('signing out, or in with another account, leaves no search on the device', async ({
  page,
}) => {
  await searchTable(page)
  const other = `rytta-search:${dmId}:${campaignId}`
  const mine = `rytta-search:${playerId}:${campaignId}`
  const kept = () =>
    page.evaluate(() =>
      Object.keys(localStorage).filter((key) => /^rytta-(search|glossary-recent)/.test(key)),
    )
  await page.goto(home)
  await expect(trigger(page)).toBeVisible()
  await page.evaluate(
    (keys) => {
      for (const key of keys) localStorage.setItem(key, '["cuerda"]')
    },
    [other, mine, 'rytta-glossary-recent:someone-else'],
  )
  await page.reload()
  await expect(trigger(page)).toBeVisible()
  await expect
    .poll(async () => (await kept()).filter((key) => key.includes('search')))
    .toEqual([mine])
  expect(await kept()).not.toContain('rytta-glossary-recent:someone-else')
  await page.getByRole('button', { name: /^Perfil/ }).click()
  await page.getByRole('menuitem', { name: 'Cerrar sesión' }).click()
  await expect(trigger(page)).toHaveCount(0)
  await expect.poll(kept).toEqual([])
})

test('with nothing found the Oracle is offered, and asked only by hand', async ({ page }) => {
  await searchTable(page)
  await page.route('**/rest/v1/rpc/ai_my_status', (request) =>
    request.fulfill({
      json: { assistants: ['oracle'], campaign_spent_usd: 0, campaign_cap_usd: 5 },
    }),
  )
  const sent: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/functions/v1/')) sent.push(request.url())
  })
  await page.goto(home)
  await openSearch(page)
  await field(page).fill('zzzz')
  await expect(page.locator('.sx-none')).toHaveText('Nada coincide con «zzzz».')
  await expect(field(page)).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Enter')
  await expect(search(page)).toBeVisible()
  await search(page).getByRole('button', { name: 'Preguntar al Oráculo: «zzzz»' }).click()
  await expect(search(page)).toHaveCount(0)
  await expect(page.getByRole('dialog')).toBeVisible()
  expect(sent).toEqual([])
})

test('the screens the whole table shares have no search', async ({ page }) => {
  const { combat } = await searchTable(page, { modules: ['party'], fight: true })
  for (const path of ['/tabletop-table', `/combat/${combat.encounters[0]!.id}/table`]) {
    await page.goto(`${home}${path}`)
    await page.waitForTimeout(800)
    await page.keyboard.press('Control+k')
    await page.keyboard.press('/')
    await page.waitForTimeout(300)
    await expect(trigger(page)).toHaveCount(0)
    await expect(search(page)).toHaveCount(0)
  }
})

test('the first touch opens the sheet at once, however slow the results are', async ({ page }) => {
  await recordFocus(page)
  await searchTable(page)
  let release = () => {}
  const gate = new Promise<void>((done) => (release = done))
  await page.route(/assets\/search-results-[^/]+\.js/, async (request) => {
    await gate
    await request.fallback()
  })
  await page.goto(home)
  await openSearch(page)
  await expect(search(page)).toBeVisible()
  await expect(page.locator('.sx-waiting')).toBeVisible()
  await page.keyboard.type('agarrad')
  await expect(field(page)).toHaveValue('agarrad')
  release()
  await expect(options(page).first()).toContainText('Agarrado')
  await expect(field(page)).toHaveValue('agarrad')
  await expect(field(page)).toBeFocused()
  await expectFocusNeverLost(page, 'a slow first opening')
})

test('when the results cannot load the sheet says so and it can be tried again', async ({
  page,
}) => {
  await searchTable(page)
  let broken = true
  await page.route(/assets\/search-results-[^/]+\.js/, (request) =>
    broken ? request.abort() : request.fallback(),
  )
  const notice = search(page).getByRole('alert')
  await page.goto(home)
  await openSearch(page)
  await expect(notice).toContainText('No se ha podido abrir la búsqueda.')
  await page.keyboard.type('agarrad')
  // Still down: the page itself is offered, which also brings the parts of a newer version.
  await notice.getByRole('button', { name: 'Reintentar' }).click()
  const reload = notice.getByRole('button', { name: 'Recargar' })
  await expect(reload).toBeVisible()
  await expect(field(page)).toBeFocused()
  await Promise.all([page.waitForEvent('load'), reload.click()])
  await openSearch(page)
  await expect(notice).toBeVisible()
  broken = false
  await page.keyboard.type('agarrad')
  await notice.getByRole('button', { name: 'Reintentar' }).click()
  await expect(options(page).first()).toContainText('Agarrado')
  await expect(field(page)).toBeFocused()
  await expect(notice).toHaveCount(0)
})

test('a rule whose text cannot load is still found, and only its text is asked for again', async ({
  page,
}) => {
  await searchTable(page)
  let failing = true
  await page.route(/rpc\/get_\w*(rule|part|pack)\w*/, (request) => {
    const part = (request.request().postDataJSON() as { part?: string } | null)?.part
    return failing && part === 'es'
      ? request.fulfill({ status: 500, json: { message: 'Down' } })
      : request.fallback()
  })
  await page.goto(home)
  await openSearch(page)
  await field(page).fill('bola de fuego')
  const notice = search(page).getByRole('alert')
  await expect(notice).toContainText('No se ha podido cargar el texto de las reglas.', {
    timeout: 15_000,
  })
  await expect(notice).toHaveCount(1)
  await expect(search(page)).not.toContainText('No se ha podido buscar')
  await expect(options(page).first()).toContainText('Bola de fuego')
  await expect(options(page).first()).toContainText('Conjuro nivel 3')
  await expect(page.locator('.sx-loading')).toHaveCount(0)
  failing = false
  await notice.getByRole('button', { name: 'Reintentar' }).click()
  await expect(field(page)).toBeFocused()
  await expect(options(page).first()).toContainText('8d6 de fuego')
  await expect(notice).toHaveCount(0)
})

test('the answer of a spell reaches its effect', async ({ page }) => {
  await searchTable(page)
  await page.goto(home)
  await openSearch(page)
  for (const [query, name, effect] of [
    // The first one of a visit may still be waiting for its text.
    ['telaraña', 'Telaraña', 'tendrá el estado de apresada'],
    ['patron hipnotico', 'Patrón hipnótico', 'tendrán el estado de hechizadas'],
    ['despertar', 'Despertar', 'obtiene una Inteligencia de 10'],
    ['invocacion instantanea', 'Invocación instantánea', 'aparecerá en tu mano'],
    ['esfera vitriolica', 'Esfera vitriólica', 'solo sufren la mitad del daño inicial'],
    ['espiritus guardianes', 'Espíritus guardianes', 'recibirá la mitad de daño'],
  ] as const) {
    await field(page).fill(query)
    const best = options(page).first()
    await expect(best).toContainText(name)
    await expect(best).toContainText(effect)
    const hidden = await best.locator('.sx-answer > .sx-text').evaluate((node, words) => {
      const text = node.firstChild!
      const range = document.createRange()
      const at = text.textContent!.indexOf(words)
      range.setStart(text, at)
      range.setEnd(text, at + words.length)
      return range.getBoundingClientRect().bottom - node.getBoundingClientRect().bottom
    }, effect)
    expect(hidden, name).toBeLessThanOrEqual(2)
  }
})

for (const zoom of [1, 1.5])
  test(`a spell whose text arrives late moves nothing below it (${zoom * 100}%)`, async ({
    page,
  }) => {
    test.setTimeout(120_000)
    await searchTable(page)
    for (const [query, words] of [
      ['patron hipnotico', 'hechizadas'],
      ['rayo solar', 'la mitad de daño'],
      ['bola de fuego', 'mitad del daño'],
      ['esfera vitriolica', 'mitad del daño inicial'],
      ['rayo de luna', 'mitad de ese daño'],
      ['dormir', 'inconsciente'],
      ['descarga de fuego', 'crece a los niveles 5, 11 y 17'],
    ] as const) {
      let release = () => {}
      const gate = new Promise<void>((done) => (release = done))
      await page.route(/rpc\/get_\w*(rule|part|pack)\w*/, async (request) => {
        const part = (request.request().postDataJSON() as { part?: string } | null)?.part
        if (part === 'es') await gate
        await request.fallback()
      })
      await page.goto(home)
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size * 100}%`
      }, zoom)
      await openSearch(page)
      await field(page).fill(query)
      await expect(page.locator('.sx-answer .sx-loading')).toBeVisible()
      await page.waitForTimeout(400)
      const before = await places(page)
      release()
      await expect(page.locator('.sx-answer .sx-loading')).toHaveCount(0)
      const answer = page.locator('.sx-answer')
      await expect(answer).toContainText(words)
      await page.waitForTimeout(200)
      expect(await places(page), query).toMatchObject(before)
      // All its lines show: what comes of the roll is not past the last one.
      const hidden = await answer.evaluate((node, said) => {
        const walk = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
        for (let text = walk.nextNode(); text; text = walk.nextNode()) {
          const at = text.textContent!.indexOf(said)
          if (at === -1) continue
          const range = document.createRange()
          range.setStart(text, at)
          range.setEnd(text, at + said.length)
          const box = text.parentElement!.getBoundingClientRect()
          const words = range.getBoundingClientRect()
          return Math.max(words.bottom - box.bottom, words.right - box.right)
        }
        return Infinity
      }, words)
      expect(hidden, query).toBeLessThanOrEqual(2)
      await page.unroute(/rpc\/get_\w*(rule|part|pack)\w*/)
    }
  })

test('a kind of damage answers with the spell of that name', async ({ page }) => {
  await searchTable(page)
  await page.goto(home)
  await openSearch(page)
  await field(page).fill('relampago')
  await expect(options(page).first()).toContainText('Conjuro nivel 3')
})

test('the DM finds every screen, and a group opens with every row it counted', async ({ page }) => {
  await searchTable(page, { as: 'dm', modules: ['party'] })
  await page.goto(home)
  await openSearch(page)
  for (const [query, name] of [
    ['misiones', 'Misiones'],
    ['tiendas', 'Tiendas'],
    ['cronicas', 'Crónicas'],
    ['mapa', 'Mesa'],
    ['combate', 'Combate'],
  ] as const) {
    await field(page).fill(query)
    await expect(options(page).first(), query).toContainText(name)
    await expect(options(page).first(), query).toContainText('Pantalla')
  }
  await field(page).fill('criatura')
  await settled(page)
  const rules = group(page, 'Reglas').getByRole('option')
  const total = Number((await rules.last().innerText()).replace(/\D/g, ''))
  expect(total).toBeGreaterThan(50)
  await rules.last().click()
  await expect(rules).toHaveCount(total)
})

test('a Player with nothing of their own finds somewhere to start', async ({ page }) => {
  await searchTable(page)
  await page.goto(`${home}/party`)
  await openSearch(page)
  const categories = group(page, 'Glosario').getByRole('option')
  await expect(categories).toHaveText([
    'Estados',
    'Acciones',
    'Reglas',
    'Conjuros',
    'Rasgos de clase',
    'De la casa',
  ])
  await categories.first().click()
  await expect.poll(() => route(page)).toBe(`${everywhere}/glossary?cat=condition`)
  await expect(search(page)).toHaveCount(0)
})

test('without the glossary page, a Player starts from rules many look for', async ({ page }) => {
  await searchTable(page, { modules: ['party'] })
  await page.goto(home)
  await openSearch(page)
  const known = group(page, 'Reglas').getByRole('option')
  await expect(known).toHaveCount(6)
  await known.first().click()
  await expect(rule(page)).toContainText('Agarrado')
})

test('a search opened once keeps working without connection', async ({ page, context }) => {
  await searchTable(page)
  await page.goto(home)
  await openSearch(page)
  await field(page).fill('faro')
  await settled(page)
  await page.keyboard.press('Escape')
  await expect(search(page)).toHaveCount(0)
  await context.setOffline(true)
  await openSearch(page)
  await field(page).fill('faro')
  await expect(options(page).first()).toContainText('Luces en el faro')
  await field(page).fill('agarrado')
  await expect(options(page).first()).toContainText('Velocidad 0')
  await expect(search(page).getByRole('alert')).toHaveCount(0)
  await context.setOffline(false)
})

test('on a phone the sheet stands on the keyboard and keeps its height while typing', async ({
  page,
}) => {
  test.skip(!phone(page), 'phone geometry')
  await simulateKeyboard(page, 0)
  await searchTable(page)
  await page.goto(home)
  await openSearch(page)
  const box = async () => (await page.locator('.sx-content').boundingBox())!
  const keyboard = (height: number) =>
    page.evaluate((size) => {
      Object.assign(window.visualViewport!, { height: innerHeight - size })
      window.visualViewport!.dispatchEvent(new Event('resize'))
    }, height)
  await keyboard(336)
  await expect
    .poll(async () => {
      const { y, height } = await box()
      return Math.round(y + height)
    })
    .toBe(844 - 336)
  const { height } = await box()
  expect(Math.round(height)).toBe(508 - 50)
  for (const query of ['a', 'agarrado', 'zzzz', '']) {
    await field(page).fill(query)
    expect((await box()).height).toBe(height)
  }
  // The field is the last thing above the keyboard; the results use the rest.
  const input = (await field(page).boundingBox())!
  expect(input.y + input.height).toBeLessThanOrEqual(844 - 336)
  expect(input.y).toBeGreaterThan((await page.locator('.sx-scroll').boundingBox())!.y)
  // A small phone: hardly anything is left, so the sheet takes it all.
  await page.setViewportSize({ width: 390, height: 667 })
  await keyboard(336)
  await expect.poll(async () => Math.round((await box()).height)).toBe(331)
  // And nothing but the field is pinned: the way to the rules page scrolls with the results.
  await field(page).fill('bola de fuego')
  await expect(page.locator('.sx-scroll .sx-explore')).toHaveCount(1)
  const seen = (await page.locator('.sx-scroll').boundingBox())!
  expect(seen.height).toBeGreaterThan(265)
})

for (const [language, theme, zoom] of [
  ['es', 'default', 1],
  ['en', 'parchment', 1],
  ['es', 'parchment', 1.5],
  ['en', 'default', 1.5],
] as const)
  test(`reads whole and passes axe (${language}, ${theme}, ${zoom * 100}%)`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    test.setTimeout(90_000)
    const es = language === 'es'
    await page.addInitScript(
      (values) => {
        localStorage.setItem('rytta-language', values.language)
        localStorage.setItem('rytta-theme', values.theme)
      },
      { language, theme },
    )
    await searchTable(page, { conditions: ['grappled'], fight: true })
    for (const height of phone(page) ? [844, 667] : [page.viewportSize()!.height]) {
      await page.setViewportSize({ ...page.viewportSize()!, height })
      await page.goto(home)
      await page.evaluate((size) => {
        document.documentElement.style.fontSize = `${size * 100}%`
      }, zoom)
      await trigger(page, es).click()
      await expect(options(page).first()).toBeVisible()
      const room = await placeholderRoom(field(page))
      expect(room.text).toBeLessThanOrEqual(room.room)
      for (const query of ['', es ? 'bola de fuego' : 'fireball', 'zzzz']) {
        await field(page).fill(query)
        await settled(page)
        await page.waitForTimeout(250)
        const axe = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .include('.sx-content')
          .analyze()
        expect(axe.violations).toEqual([])
        await expectTouchTargets(
          page.locator('.sx-content'),
          'button:visible, a:visible, input:visible, [role="option"]:visible',
        )
        expect(
          await page.locator('.sx-scroll').evaluate((node) => node.scrollWidth <= node.clientWidth),
        ).toBe(true)
        const sheet = (await search(page, es).boundingBox())!
        expect(sheet.y).toBeGreaterThanOrEqual(0)
        expect(sheet.y + sheet.height).toBeLessThanOrEqual(height + 1)
      }
    }
  })
