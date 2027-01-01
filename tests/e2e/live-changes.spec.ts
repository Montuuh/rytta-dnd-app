import { expect, test, type Page } from '@playwright/test'
import { beaId, campaignId, characterId, identityFixture } from './fixtures/identity.ts'
import { realtimeFixture } from './fixtures/realtime.ts'

/**
 * RYT-300: a change of somebody else arrives the moment it is made, in the middle of whatever one is doing. Nothing
 * that was being written, pressed or sent is lost, and nothing old stays.
 */
type Part = 'vitals' | 'purses' | 'items'
const party = `./campaign/${campaignId}/party`
const sheet = `${party}/${characterId}`

async function listening(page: Page) {
  const realtime = await realtimeFixture(page)
  return {
    /** What the database does at the end of an operation. */
    say: (part: Part) =>
      realtime.push('campaign_changes', { campaign_id: campaignId, part }, 'INSERT'),
    ready: () =>
      expect.poll(() => realtime.joins.some((t) => t.startsWith('realtime:changes:'))).toBe(true),
  }
}
const health = (page: Page, hp: number) =>
  page.getByRole('button', { name: new RegExp(`^${hp}/\\d+ puntos de golpe`) })
/** The answers of one operation come late, although it is done: as on a poor connection. */
const answerLate = (page: Page, operation: string, ms: number) =>
  page.addInitScript(
    ({ operation, ms }) => {
      const ask = window.fetch
      window.fetch = async (input, init) => {
        const answer = await ask(input, init)
        const url = input instanceof Request ? input.url : String(input)
        if (url.endsWith(`/rpc/${operation}`)) await new Promise((later) => setTimeout(later, ms))
        return answer
      }
    },
    { operation, ms },
  )

for (const late of [60, 450])
  test(`the DM presses a counter fast and no press is lost (answers in ${late} ms)`, async ({
    page,
  }) => {
    const f = await identityFixture(page, { sheet: 'complete' })
    const { say, ready } = await listening(page)
    await answerLate(page, 'set_character_resources', late)
    page.on('response', (response) => {
      if (response.url().endsWith('/rpc/set_character_resources'))
        setTimeout(() => say('purses'), 80)
    })
    await page.goto(party)
    await ready()
    const arin = page.getByRole('article', { name: 'Arin', exact: true })
    const toggle = page.getByRole('button', { name: 'Arin', exact: true })
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
    const more = arin.getByRole('button', { name: 'Aumentar Raciones de comida · Arin' })
    await expect(more).toBeVisible()
    const before = f.resourcesOf(characterId).rations
    const row = more.locator('xpath=ancestor::dd[1]')
    await row.evaluate((node) => {
      const shown: number[] = []
      ;(window as unknown as { shown: number[] }).shown = shown
      new MutationObserver(() =>
        shown.push(Number(/\d+/.exec(node.textContent ?? '')?.[0])),
      ).observe(node, { subtree: true, characterData: true, childList: true })
    })
    for (let press = 0; press < 8; press++) {
      await more.click()
      await page.waitForTimeout(150)
    }
    await expect.poll(() => f.resourcesOf(characterId).rations, { timeout: 8_000 }).toBe(before + 8)
    await page.waitForTimeout(1_500)
    const shown = await page.evaluate(() => (window as unknown as { shown: number[] }).shown)
    expect(shown.at(-1)).toBe(before + 8)
    // Never back: each number is the last one or a greater.
    expect(shown).toEqual([...shown].sort((a, b) => a - b))
    await expect(page.getByRole('alert')).toHaveCount(0)
  })

test('two characters pressed by turns keep every press', async ({ page }) => {
  const f = await identityFixture(page, { party: true, sheet: 'complete' })
  const { say, ready } = await listening(page)
  await answerLate(page, 'set_character_resources', 250)
  page.on('response', (response) => {
    if (response.url().endsWith('/rpc/set_character_resources')) setTimeout(() => say('purses'), 80)
  })
  await page.goto(party)
  await ready()
  const people = [
    { name: 'Arin', id: characterId },
    { name: 'Bea', id: beaId },
  ].map(({ name, id }) => ({
    toggle: page.getByRole('button', { name, exact: true }),
    more: page.getByRole('button', { name: `Aumentar Raciones de comida · ${name}` }),
    id,
    before: 0,
  }))
  for (const who of people) {
    if ((await who.toggle.getAttribute('aria-expanded')) === 'false') await who.toggle.click()
    await expect(who.more).toBeVisible()
    who.before = f.resourcesOf(who.id).rations
  }
  for (let press = 0; press < 8; press++)
    for (const { more } of people) {
      await more.click()
      await page.waitForTimeout(60)
    }
  for (const { id, before } of people)
    await expect.poll(() => f.resourcesOf(id).rations, { timeout: 10_000 }).toBe(before + 8)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

for (const fails of [false, true])
  test(`what ${fails ? 'a write that failed left' : 'others change'} just after a press is read, though another reading is slow`, async ({
    page,
  }) => {
    const f = await identityFixture(page, { party: true, sheet: 'complete' })
    const { say, ready } = await listening(page)
    await page.goto(party)
    await ready()
    const open = async (name: string) => {
      const toggle = page.getByRole('button', { name, exact: true })
      if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
      const more = page.getByRole('button', { name: `Aumentar Raciones de comida · ${name}` })
      await expect(more).toBeVisible()
      return more
    }
    const arin = await open('Arin')
    const bea = await open('Bea')
    const before = f.resourcesOf(beaId).rations
    await page.waitForTimeout(1_500)
    await page.route(/\/rpc\/list_campaign_members$/, async (route) => {
      await new Promise((later) => setTimeout(later, 2_500))
      await route.fallback()
    })
    const answered = page.waitForResponse(/set_character_resources$/)
    await arin.click()
    await answered
    await page.waitForTimeout(300)
    if (fails) {
      await page.route(/\/rpc\/set_character_resources$/, (route) =>
        route.fulfill({ status: 500, json: { message: 'down' } }),
      )
      await bea.click()
      await expect(page.getByRole('alert')).toBeVisible()
      const count = bea.locator('xpath=ancestor::dd[1]')
      await expect(count).toContainText(String(before), { timeout: 5_000 })
      await expect(count).not.toContainText(String(before + 1))
    } else {
      f.vitalsOf(beaId)!.current_hp = 2
      say('vitals')
      await expect(
        page
          .getByRole('article', { name: 'Bea', exact: true })
          .getByRole('img', { name: /^2 de 24 puntos de golpe/ }),
      ).toBeVisible({ timeout: 2_000 })
    }
  })

test('gold that changed while its editor was open is never written over', async ({ page }) => {
  const f = await identityFixture(page, { sheet: 'complete' })
  const { say, ready } = await listening(page)
  await page.goto(party)
  await ready()
  const toggle = page.getByRole('button', { name: 'Arin', exact: true })
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click()
  const edit = page.getByRole('button', { name: /Editar oro de Arin/ })
  await edit.click()
  const gold = page.getByRole('textbox', { name: 'Oro', exact: true })
  await gold.fill('35')
  const purse = f.resourcesOf(characterId)
  purse.gold = 70
  purse.revision += 1
  say('purses')
  await expect(edit).toContainText('70')
  await expect(gold).toHaveValue('35')
  await gold.press('Enter')
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('ha actualizado')
  expect(f.resourcesOf(characterId).gold).toBe(70)
})

test('a thing renamed while the list of things is still coming has its last name', async ({
  page,
}) => {
  const f = await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  const { say, ready } = await listening(page)
  await page.goto(`./campaign/${campaignId}/inventory`)
  await ready()
  const potion = f.inventory.definitions.find(({ name }) => name === 'Poción de curación')!
  await expect(page.getByRole('button', { name: /^Poción de curación/ }).first()).toBeVisible()
  // Each list is as it was when it was asked for, and takes long to come.
  await page.route(/\/rest\/v1\/item_definitions/, async (route) => {
    const now = structuredClone(f.inventory.definitions)
    await new Promise((later) => setTimeout(later, 5_500))
    await route.fulfill({ json: now })
  })
  await page.waitForTimeout(1_500)
  potion.name = 'Poción turbia'
  say('items')
  await page.waitForTimeout(1_500)
  potion.name = 'Poción dorada'
  say('items')
  await expect(page.getByRole('button', { name: /^Poción dorada/ }).first()).toBeVisible({
    timeout: 20_000,
  })
})

test('a blow that lands while one’s own change is on its way is on the sheet', async ({ page }) => {
  const f = await identityFixture(page, { player: true, sheet: 'complete' })
  const { say, ready } = await listening(page)
  await answerLate(page, 'set_character_vitals', 1_200)
  await page.goto(sheet)
  await ready()
  const inspiration = page.getByRole('button', { name: 'Inspiración heroica' })
  const sent = page.waitForResponse(/set_character_vitals$/)
  await inspiration.click()
  await sent
  const vitals = f.vitalsOf(characterId)! as { current_hp: number; revision: number }
  vitals.current_hp = 7
  vitals.revision += 1
  say('vitals')
  await expect(health(page, 7)).toBeVisible({ timeout: 5_000 })
  await expect(inspiration).toHaveAttribute('aria-pressed', 'true')
})

test('a change whose reading fails is asked for again soon, not in five minutes', async ({
  page,
}) => {
  const f = await identityFixture(page, { player: true, sheet: 'complete' })
  const { say, ready } = await listening(page)
  await page.clock.install()
  await page.goto(sheet)
  await ready()
  await expect(page.getByRole('button', { name: 'Inspiración heroica' })).toBeVisible()
  const pass = async (seconds: number) => {
    for (let s = 0; s < seconds; s += 5) {
      await page.clock.runFor(5_000)
      await page.waitForTimeout(30)
    }
  }
  // Open for a while: by now it asks by itself every five minutes.
  await pass(90)
  let down = true
  await page.route(/\/rest\/v1\/character_vitals/, (route) =>
    down ? route.fulfill({ status: 500, json: { message: 'down' } }) : route.fallback(),
  )
  const vitals = f.vitalsOf(characterId)! as { current_hp: number; revision: number }
  vitals.current_hp = 7
  vitals.revision += 1
  say('vitals')
  await pass(40)
  down = false
  await pass(30)
  await expect(health(page, 7)).toBeVisible()
  await expect(page.getByText(/Datos de hace/)).toHaveCount(0)
})

test('what is being written in the character wizard stays when a reading fails', async ({
  page,
}) => {
  const f = await identityFixture(page, { player: true })
  const { say, ready } = await listening(page)
  await page.goto(party)
  await ready()
  await page.getByRole('button', { name: 'Terminar ficha' }).click()
  await page.getByRole('dialog').getByText('En blanco', { exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Empezar' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ficha en blanco')
  const chosen = page.getByRole('combobox', { name: 'Clase' })
  await chosen.click()
  await page.getByRole('option', { name: 'Paladín' }).click()
  await expect(chosen).toHaveValue('Paladín')
  let failed = 0
  await page.route(/\/rest\/v1\/character_sheets\?.*character_id=eq/, (route) => {
    failed++
    return route.fulfill({ status: 500, json: { message: 'down' } })
  })
  f.vitalsOf(characterId)!.temp_hp = 1
  say('vitals')
  await expect.poll(() => failed, { timeout: 10_000 }).toBeGreaterThanOrEqual(2)
  await page.waitForTimeout(1_500)
  await expect(chosen).toHaveValue('Paladín')
})

test('the refresh control moves for a press, not for each change that arrives', async ({
  page,
}) => {
  const f = await identityFixture(page, { player: true, sheet: 'complete' })
  const { say, ready } = await listening(page)
  await page.goto(sheet)
  await ready()
  const refresh = page.locator('.refresh-button')
  await refresh.evaluate((node) => {
    const seen = { turns: 0 }
    Object.assign(window, { seen })
    new MutationObserver(() => {
      if (node.hasAttribute('data-fetching')) seen.turns++
    }).observe(node, { attributes: true, attributeFilter: ['data-fetching'] })
  })
  const turns = () =>
    page.evaluate(() => (window as unknown as { seen: { turns: number } }).seen.turns)
  const vitals = f.vitalsOf(characterId)! as { current_hp: number; revision: number }
  for (const hp of [20, 7]) {
    vitals.current_hp = hp
    vitals.revision += 1
    say('vitals')
    await expect(health(page, hp)).toBeVisible()
  }
  expect(await turns()).toBe(0)
  await refresh.click()
  await expect.poll(turns).toBe(1)
  await expect(refresh).not.toHaveAttribute('data-fetching')
})

test('pulling the party down shows that it is reading', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('mobile'), 'The pull is for a phone.')
  await identityFixture(page, { player: true, sheet: 'complete' })
  await listening(page)
  await page.goto(party)
  const refresh = page.locator('.refresh-button')
  await expect(refresh).toBeVisible()
  await page.route(/\/rpc\/get_party_overview$/, async (route) => {
    await new Promise((later) => setTimeout(later, 800))
    await route.fallback()
  })
  await page.evaluate(() => {
    const at = (type: string, y: number) =>
      document.body.dispatchEvent(
        new TouchEvent(type, {
          bubbles: true,
          touches:
            type === 'touchend'
              ? []
              : [new Touch({ identifier: 1, target: document.body, clientX: 180, clientY: y })],
        }),
      )
    at('touchstart', 120)
    at('touchmove', 320)
    at('touchend', 320)
  })
  await expect(refresh).toHaveAttribute('data-fetching', 'true')
  await expect(refresh).not.toHaveAttribute('data-fetching')
})
