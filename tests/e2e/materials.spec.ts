import { test, expect, type Locator, type Page } from '@playwright/test'
import { expectFocusInSight } from './fixtures/audit.ts'
import { combatServer } from './fixtures/combat.ts'
import { dmHomeServer } from './fixtures/dm-home.ts'
import { campaignId, characterId, beaId, identityFixture } from './fixtures/identity.ts'
import { shopsFixture } from './fixtures/shops.ts'
import { tabletopServer } from './fixtures/tabletop.ts'
import { tradeServer } from './fixtures/trades.ts'

/** RYT-270 to RYT-272: what the materials of the interface keep in every screen that uses them. */
const home = `./campaign/${campaignId}`

const npc = (name: string, count = 1) => ({
  kind: 'npc',
  name,
  count,
  max_hp: 30,
  armor_class: 13,
  initiative_bonus: 1,
  legendary_max: 0,
  side: 'enemy',
  hidden: false,
  share_initiative: false,
})
/** The DM's console in a fight, Arin's turn. */
async function fight(page: Page, rename?: string) {
  await identityFixture(page, { party: true, sheet: 'complete' })
  const server = combatServer()
  await server.install(page)
  const { encounter_id: id } = server.act('create_encounter', {
    encounter_name: 'Emboscada',
    request_id: 'x',
  }) as { encounter_id: string }
  server.act('add_combatants', {
    target_encounter: id,
    entries: [
      { kind: 'character', character_id: characterId },
      { kind: 'character', character_id: beaId },
      npc('Goblin', 5),
    ],
  })
  server.encounters[0]!.combatants.forEach((one, at) => {
    one.initiative = 21 - at
    if (rename && one.name === 'Arin') one.name = rename
  })
  server.act('set_encounter_status', { target_encounter: id, new_status: 'active' })
  await page.goto(`${home}/combat/${id}?view=console`)
  await expect(page.locator('.combat-turn-bar')).toBeVisible()
}

const opaque = async (floating: Locator) => {
  const ground = await floating.evaluate((one) => getComputedStyle(one).backgroundColor)
  expect(ground).toMatch(/^rgb\(/)
}
/** One of a class, drawn by its stylesheet, for what only shows for a moment. */
const drawn = (page: Page, name: string) =>
  page.evaluate((name) => {
    const one = document.body.appendChild(document.createElement('div'))
    one.className = name
    one.textContent = 'x'
  }, name)

test.describe('with forced colours', () => {
  test.beforeEach(({ page }) =>
    page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' }),
  )

  test('RYT-272 no bar of the fight lets the row under it through', async ({ page }) => {
    await fight(page)
    await opaque(page.locator('.combat-turn-bar'))
    await page.getByRole('button', { name: 'Elegir objetivos' }).click()
    await page.getByRole('checkbox', { name: /Goblin 1/ }).check({ force: true })
    await opaque(page.locator('.combat-multi-bar'))
    await drawn(page, 'combat-news')
    await opaque(page.locator('.combat-news'))
  })

  test('RYT-271 nor the trade that waits', async ({ page }) => {
    await identityFixture(page, { player: true, party: true, sheet: 'complete' })
    await tradeServer().install(page, characterId)
    await page.goto(`${home}/party`)
    await expect(page.locator('.trade-icon').first()).toBeVisible()
    await drawn(page, 'trade-dock')
    await opaque(page.locator('.trade-dock'))
  })

  test('RYT-271 the load keeps its groove, its notches and its needle', async ({ page }) => {
    await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
    await page.goto(`${home}/inventory`)
    const colour = (part: string, name: 'backgroundColor' | 'borderTopStyle') =>
      page
        .locator(part)
        .first()
        .evaluate((one, name) => getComputedStyle(one)[name], name)
    await expect(page.locator('.balance-track')).toBeVisible()
    expect(await colour('.balance-track', 'borderTopStyle')).toBe('solid')
    const [page_, needle, notch] = [
      await colour('body', 'backgroundColor'),
      await colour('.balance-token', 'backgroundColor'),
      await colour('.balance-notch', 'backgroundColor'),
    ]
    expect(needle).not.toBe(page_)
    expect(notch).not.toBe(page_)
    expect(needle).not.toBe(notch)
  })

  test('RYT-270 a silhouette has the ink of the words beside it', async ({ page }) => {
    await identityFixture(page, { modules: ['party', 'inventory'] })
    await page.goto(`${home}/members?panel=modules`)
    const row = page.locator('.module-switch-row').first()
    await expect(row).toBeVisible()
    const ink = (one: Locator) => one.evaluate((el) => getComputedStyle(el).color)
    expect(await ink(row.locator('svg').first())).toBe(
      await ink(row.locator('.module-switch-name')),
    )
  })
})

test.describe('the focus is never under a foot that floats', () => {
  test.beforeEach(({ page }) => page.emulateMedia({ reducedMotion: 'reduce' }))

  test('RYT-272 the fight, with one turn and with several targets', async ({ page }) => {
    await fight(page)
    await expectFocusInSight(page, 40)
    await page.getByRole('button', { name: 'Elegir objetivos' }).click()
    await page.getByRole('checkbox', { name: /Goblin 1/ }).check({ force: true })
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
    await expectFocusInSight(page, 40)
  })

  test('RYT-271 the storeroom and its packs', async ({ page }) => {
    const fixture = await identityFixture(page, { inventory: true, catalogue: true, party: true })
    const source = fixture.inventory.definitions[0]!
    for (let at = 0; at < 10; at += 1)
      fixture.inventory.definitions.push({
        ...source,
        id: `80000000-0000-4000-8000-${String(900 + at).padStart(12, '0')}`,
        name: `Copia ${at}`,
      })
    await page.goto(`${home}/members?panel=items`)
    await expect(page.locator('.store-row').first()).toBeVisible()
    await expectFocusInSight(page, 40)
    await page.goto(`${home}/members?panel=items&view=packs`)
    await page.locator('.pick-group-toggle').first().click()
    await page.locator('.pick-row-box input').nth(1).check({ force: true })
    await expect(page.locator('.pick-bar')).toBeVisible()
    await expectFocusInSight(page, 40)
  })

  test('RYT-271 the shop with something in the cart', async ({ page }) => {
    const fixture = await identityFixture(page, {
      player: true,
      sheet: 'complete',
      inventory: true,
      modules: ['party', 'inventory', 'shops'],
    })
    await shopsFixture(page, fixture)
    await page.goto(`${home}/shops`)
    const add = page.getByRole('button', { name: 'Añadir Poción de curación al carrito' })
    // The owner's choice: adding is what the Player comes to do.
    await expect(add).toHaveClass(/btn-metal/)
    await add.click()
    await expectFocusInSight(page, 30)
  })

  test('RYT-272 the sheet while it is edited', async ({ page }) => {
    await identityFixture(page, { player: true, party: true, sheet: 'complete' })
    await page.goto(`${home}/party/${characterId}`)
    await page.getByRole('button', { name: 'Editar la ficha' }).click()
    const line = page.locator('.edit-line')
    await expect(line.getByRole('button', { name: 'Cancelar' })).toHaveClass(/btn-quiet/)
    await expectFocusInSight(page, 40)
  })

  test('RYT-272 the wizard of a new character', async ({ page }) => {
    await identityFixture(page, { player: true })
    await page.goto(`${home}/party`)
    await page.getByRole('button', { name: 'Terminar ficha' }).click()
    await page
      .getByRole('dialog', { name: /Nueva ficha/ })
      .getByRole('button', { name: 'Empezar' })
      .click()
    await expect(page.locator('.wizard-actions')).toBeVisible()
    await expectFocusInSight(page, 30)
  })
})

test('RYT-271 a strip of filters that does not fit fades where more of it waits', async ({
  page,
}) => {
  const fixture = await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  const { definitions, stacks } = fixture.inventory
  for (const [at, category] of ['gear', 'tool', 'treasure', 'consumable'].entries()) {
    const id = `80000000-0000-4000-8000-${String(900 + at).padStart(12, '0')}`
    definitions.push({ ...definitions[0]!, id, name: `Cosa ${at}`, category } as never)
    stacks.push({ ...stacks[0]!, id: id.replace(/^8/, '9'), definition_id: id } as never)
  }
  await page.goto(`${home}/inventory`)
  await page.getByRole('button', { name: 'Buscar y filtrar' }).click()
  const strip = page.getByRole('group', { name: 'Filtrar por categoría' })
  await expect(strip).toBeVisible()
  expect(await strip.evaluate((row) => row.scrollWidth > row.clientWidth + 1)).toBe(true)
  await expect(strip).toHaveAttribute('data-more')
  await expect(strip).not.toHaveAttribute('data-moved')
  await expect(strip).toHaveCSS('mask-image', /linear-gradient/)
  // The last one, chosen, is whole in sight, and the fade changes sides.
  const last = strip.getByRole('button').last()
  await last.click()
  await expect(last).toBeInViewport({ ratio: 0.99 })
  await expect(strip).toHaveAttribute('data-moved')
  await expect(strip).not.toHaveAttribute('data-more')
})

/** How many lines the first text of an element takes. */
const linesOf = (one: Locator) =>
  one.evaluate((el) => {
    const range = document.createRange()
    range.selectNodeContents(document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!)
    return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size
  })

for (const name of ['Arinthalas', 'Maximilian', 'Bartholomew'])
  test(`RYT-272 "${name}" is not broken in the turn's bar nor in the DM's party`, async ({
    page,
  }) => {
    await fight(page, name)
    const turn = page.locator('.combat-turn-name')
    await expect(turn).toHaveText(name)
    expect(await linesOf(turn)).toBe(1)
    await page.goto(`${home}/party`)
    const line = page.locator('.party-line-toggle')
    await expect(line.first()).toBeVisible()
    for (const one of await line.all()) {
      await one.evaluate((el, name) => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        walker.nextNode()!.textContent = name
      }, name)
      expect(await linesOf(one)).toBe(1)
    }
  })

test('RYT-272 the small terms of the sheet and of a companion have the reach of a finger', async ({
  page,
}) => {
  await identityFixture(page, { player: true, party: true, sheet: 'complete' })
  const reach = (term: Locator) =>
    term.evaluate((el) => {
      el.scrollIntoView({ block: 'center' })
      const box = el.getBoundingClientRect()
      const x = box.left + box.width / 2
      let answers = 0
      for (let y = box.top - 40; y < box.bottom + 40; y += 1)
        if (el.contains(document.elementFromPoint(x, y))) answers += 1
      return answers
    })
  await page.goto(`${home}/party/${characterId}`)
  const terms = page.locator('.sheet-figures dt .glossary-term')
  await expect(terms.first()).toBeVisible()
  for (const term of await terms.all())
    expect(await reach(term), (await term.textContent())!).toBeGreaterThanOrEqual(44)
  await page.goto(`${home}/party`)
  const conditions = page.locator('.party-conditions .glossary-term')
  await expect(conditions.first()).toBeVisible()
  for (const term of await conditions.all())
    expect(await reach(term), (await term.textContent())!).toBeGreaterThanOrEqual(43)
})

test('RYT-272 before the first session "Ahora" ends under its button', async ({ page }) => {
  await identityFixture(page, { party: true, sheet: 'complete' })
  await combatServer().install(page)
  dmHomeServer().install(page)
  await page.route('**/rest/v1/rpc/list_encounters', (route) => route.fulfill({ json: [] }))
  await page.goto(home)
  const card = page.locator('.dm-now-card[data-state="first"]')
  await expect(card).toBeVisible()
  const [box, action] = [
    (await card.boundingBox())!,
    (await card.locator('.dm-now-action').last().boundingBox())!,
  ]
  expect(box.y + box.height - (action.y + action.height)).toBeLessThan(32)
})

test.describe('a phone lying down', () => {
  test.use({ viewport: { width: 844, height: 390 } })
  test.beforeEach(async ({ page }, info) => {
    test.skip(!info.project.name.endsWith('mobile'), 'One size, once')
    await page.emulateMedia({ reducedMotion: 'reduce' })
  })

  const pad = async (page: Page) => {
    await page.getByRole('button', { name: /^Daño/ }).first().click()
    const dialog = page.getByRole('dialog')
    await expect(dialog.getByRole('button', { name: '9', exact: true })).toBeInViewport({
      ratio: 1,
    })
    await expect(dialog.getByRole('button', { name: '0', exact: true })).toBeInViewport({
      ratio: 1,
    })
    await expect(dialog.getByRole('button', { name: /^Aplicar/ })).toBeInViewport({ ratio: 1 })
  }
  test('RYT-272 the damage shows its keypad and its key without scrolling', async ({ page }) => {
    await fight(page)
    await pad(page)
  })
  test('RYT-272 also on the sheet', async ({ page }) => {
    await identityFixture(page, { player: true, party: true, sheet: 'complete' })
    await page.goto(`${home}/party/${characterId}`)
    await pad(page)
  })
  test('RYT-272 the name of a map is read whole', async ({ page }) => {
    await identityFixture(page, { party: true, sheet: 'complete' })
    const server = tabletopServer()
    await combatServer().install(page)
    await server.install(page)
    const scene = server.act('save_tabletop_scene', {
      target_campaign: campaignId,
      target_scene: null,
      expected_revision: null,
      request_id: 'scene',
      fields: { name: 'Puente de Vado', map_kind: 'blank', ground: 'grass', cols: 20, rows: 14 },
    }) as { id: string }
    await page.goto(`${home}/tabletop/${scene.id}`)
    const title = page.locator('.tt-title')
    await expect(title).toHaveText('Puente de Vado')
    expect(
      await title.evaluate(
        (one) => one.scrollWidth <= one.clientWidth && one.scrollHeight <= one.clientHeight + 1,
      ),
    ).toBe(true)
  })
  test('RYT-272 a long word in the name of a map leaves the modes in their row', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 })
    await identityFixture(page, { party: true, sheet: 'complete' })
    const server = tabletopServer()
    await combatServer().install(page)
    await server.install(page)
    const scene = server.act('save_tabletop_scene', {
      target_campaign: campaignId,
      target_scene: null,
      expected_revision: null,
      request_id: 'scene',
      fields: { name: 'Campamento base', map_kind: 'blank', ground: 'grass', cols: 20, rows: 14 },
    }) as { id: string }
    await page.goto(`${home}/tabletop/${scene.id}`)
    const title = page.locator('.tt-title')
    await expect(title).toHaveText('Campamento base')
    const [head, modes] = [
      (await page.locator('.tt-head').boundingBox())!,
      (await page.locator('.tt-mode').boundingBox())!,
    ]
    expect(modes.y).toBeLessThan(head.y + head.height)
    expect(modes.x).toBeGreaterThanOrEqual(head.x + head.width)
    expect(await title.evaluate((one) => one.scrollHeight <= one.clientHeight + 1)).toBe(true)
  })
})
