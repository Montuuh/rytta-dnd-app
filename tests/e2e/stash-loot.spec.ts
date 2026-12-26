import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page, type TestInfo } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import {
  beaId,
  campaignId,
  catoId,
  characterId,
  identityFixture,
  playerId,
} from './fixtures/identity.ts'
import {
  capture,
  expectNamesHoldText,
  expectTouchTargets,
  limitMatrix,
  handOff,
} from './fixtures/audit.ts'
import { shopIds, shopsFixture } from './fixtures/shops.ts'
import { localPaintings } from './fixtures/stash.ts'

/** RYT-265 (G7, G8, G9): the DM hands out to the stash or to people, and a sale pays the stash. */
const store = `./campaign/${campaignId}/members?panel=items`
const lootUrl = `${store}&do=loot`
const saelId = '30000000-0000-4000-8000-000000000044'

const group = [
  { id: characterId, name: 'Bruna', class_key: 'cleric' },
  { id: beaId, name: 'Ilse', class_key: 'rogue' },
  { id: catoId, name: 'Tomas', class_key: 'fighter' },
  { id: saelId, name: 'Sael', class_key: 'druid', absent: true },
]
type Person = (typeof group)[number]
type Line = {
  character_id?: string
  stash?: true
  definition_id: string
  quantity: number
  revision?: number
}
type Sent = {
  request_id: string
  batch_name: string | null
  allocations: Line[]
  gold?: { stash?: number; lines?: { character_id: string; amount: number }[]; reason?: string }
}
type Failure = { lost: true } | { message: string; code?: string }

/** The storeroom of the DM, with who is in the group, saved batches and what is delivered. */
async function table(
  page: Page,
  {
    people = group,
    batches = [],
  }: { people?: Person[]; batches?: { id: string; name: string; allocations: Line[] }[] } = {},
) {
  const fixture = await identityFixture(page, { inventory: true, party: true })
  await localPaintings(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { definitions } = fixture.inventory
  const rename = (name: string, to: string, extra: Record<string, unknown> = {}) => {
    const item = definitions.find((entry) => entry.name === name)!
    Object.assign(item, { name: to, translations: null, ...extra })
    return String(item.id)
  }
  const ids = {
    potion: rename('Poción de curación', 'Poción de curación', { basic_key: 'potionOfHealing' }),
    lantern: rename('Espada larga', 'Farol de niebla', {
      basic_key: 'lantern',
      category: 'gear',
      icon: 'lamp',
    }),
  }
  const sent: Sent[] = []
  const done = new Map<string, Sent>()
  const failures: Failure[] = []
  let wait = 0
  let withStash: unknown = null
  await page.route('**/rest/v1/characters?*', (route) => {
    const query = new URL(route.request().url()).searchParams
    if (!query.get('or')?.includes('absent')) return route.fallback()
    return route.fulfill({
      json: people.map(({ id, name, absent = false }) => ({
        id,
        name,
        user_id: playerId,
        is_active: !absent,
        absent,
        archived_at: null,
      })),
    })
  })
  await page.route('**/rest/v1/character_sheets?*', (route) => {
    const query = new URL(route.request().url()).searchParams
    if (!query.get('select')?.startsWith('character_id,portrait_path,class_key'))
      return route.fallback()
    return route.fulfill({
      json: people.map(({ id, class_key }) => ({
        character_id: id,
        portrait_path: null,
        class_key,
      })),
    })
  })
  await page.route('**/rpc/list_loot_batches', (route) => {
    withStash = route.request().postDataJSON().with_stash
    return route.fulfill({ json: batches })
  })
  await page.route('**/rpc/distribute_loot', async (route) => {
    const body = route.request().postDataJSON() as Sent
    sent.push(body)
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait))
    const failure = failures.shift()
    if (failure && !('lost' in failure)) return route.fulfill({ status: 400, json: failure })
    done.set(body.request_id, body)
    if (failure) return route.abort('connectionreset')
    return route.fulfill({
      json: {
        allocations: body.allocations.map((line) => ({ ...line, event_id: crypto.randomUUID() })),
        batch_id: body.batch_name ? crypto.randomUUID() : null,
        ...(body.gold
          ? { gold: { group_id: body.request_id, reason: null, movements: [], ...body.gold } }
          : {}),
      },
    })
  })
  return {
    fixture,
    ids,
    sent,
    /** Deliveries the server did, each once. */
    done,
    failNext: (...next: Failure[]) => void failures.push(...next),
    delay: (ms: number) => void (wait = ms),
    askedWithStash: () => withStash,
  }
}

const loot = (page: Page) =>
  page.getByRole('dialog', { name: /^(Repartir botín|Distribute loot)$/ })
const line = (page: Page, name: string) => loot(page).getByRole('group', { name, exact: true })
const to = (where: Locator, name: string) => where.getByRole('button', { name, exact: true })
const pressed = (where: Locator) =>
  where.locator('.dest-row').getByRole('button', { pressed: true })
const summary = (page: Page) => loot(page).locator('.loot-summary')
const deliver = (page: Page) => loot(page).locator('.loot-dock').getByRole('button')
async function add(page: Page, name: string, es = true) {
  const picker = loot(page).getByRole('searchbox')
  const more = loot(page).getByRole('button', {
    name: es ? 'Añadir objeto' : 'Add item',
    exact: true,
  })
  await expect(picker.or(more)).toBeVisible()
  if (await more.isVisible()) await more.click()
  await picker.fill(name)
  await page.keyboard.press('Enter')
  await expect(line(page, name).last()).toBeVisible()
}

const shots = process.env.RYT_EVIDENCE ? 'docs/evidence/ui-review/ryt-265' : null
async function audit(page: Page, info: TestInfo, name: string) {
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.images].every((image) => image.loading === 'lazy' || image.complete),
      ),
    )
    .toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const dialog = page.getByRole('dialog')
  if (await dialog.count())
    expect(
      await dialog.evaluate((node) => {
        const body = node.querySelector('.mantine-Drawer-body') ?? node
        return body.scrollWidth <= body.clientWidth
      }),
    ).toBe(true)
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await expectTouchTargets(
    page,
    'main button:visible, [role="dialog"] button:visible, label.dest:visible',
  )
  await expectNamesHoldText(page, '[role="dialog"], main')
  const size = info.project.name.endsWith('mobile') ? '390' : '820'
  if (shots) await page.screenshot({ path: `${shots}/s4-${name}-${size}.png` })
  else await capture(page, info.outputPath(`${name}.png`), { fullPage: false })
}
const wear = (page: Page, language: string, scheme: string) =>
  page.addInitScript(
    ([language, scheme]) => {
      localStorage.setItem('rytta-language', language!)
      localStorage.setItem('rytta-color-scheme', scheme!)
    },
    [language, scheme],
  )

for (const [language, scheme] of [
  ['es', 'dark'],
  ['es', 'light'],
  ['en', 'dark'],
  ['en', 'light'],
] as const)
  test(`${language} ${scheme} everything comes marked for the stash, and a touch gives a thing to a face`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && scheme === 'dark')
    await wear(page, language, scheme)
    const es = language === 'es'
    const { ids, sent } = await table(page)
    await page.goto(lootUrl)
    await add(page, 'Poción de curación', es)
    await add(page, 'Farol de niebla', es)
    const sack = es ? 'Al alijo' : 'To the stash'
    const potion = line(page, 'Poción de curación')
    const lantern = line(page, 'Farol de niebla')
    await potion.getByRole('button', { name: es ? /uno más$/ : /one more$/ }).click()
    await potion.getByRole('button', { name: es ? /uno más$/ : /one more$/ }).click()
    await loot(page)
      .getByRole('button', { name: es ? 'Añadir oro' : 'Add gold' })
      .click()
    // The gold says what it needs, and nothing about who: that is the stash already.
    await expect(loot(page).locator('.loot-reason')).toHaveText(
      es ? 'Escribe cuánto oro, o quítalo.' : 'Write how much gold, or remove it.',
    )
    const amount = loot(page).getByRole('textbox', {
      name: es ? 'Cuánto oro (po)' : 'How much gold (gp)',
    })
    await expect(amount).toBeFocused()
    await amount.fill('120')
    const gold = line(page, es ? 'Oro' : 'Gold')
    for (const where of [potion, lantern, gold]) {
      await expect(pressed(where)).toHaveCount(1)
      await expect(to(where, sack)).toHaveAttribute('aria-pressed', 'true')
    }
    await expect(summary(page)).toHaveText(es ? 'Al alijo: todo' : 'To the stash: everything')
    await audit(page, info, `loot-${language}-${scheme}`)
    await to(lantern, 'Ilse').click()
    await expect(pressed(lantern)).toHaveText(['Ilse'])
    await expect(summary(page)).toHaveText(
      es
        ? 'Ilse: Farol de niebla. Al alijo: el resto'
        : 'Ilse: Farol de niebla. To the stash: the rest',
    )
    await audit(page, info, `loot-ilse-${language}-${scheme}`)
    await deliver(page).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(
      page.getByRole('status').filter({ hasText: es ? 'Botín entregado' : 'Loot delivered' }),
    ).toContainText(
      es
        ? 'Ilse: Farol de niebla. Al alijo: Poción de curación ×3, 120 po'
        : 'Ilse: Farol de niebla. To the stash: Poción de curación ×3, 120 gp',
    )
    expect(sent).toHaveLength(1)
    expect(sent[0]!.allocations.map(({ revision: _revision, ...rest }) => rest)).toEqual([
      { stash: true, definition_id: ids.potion, quantity: 3 },
      { character_id: beaId, definition_id: ids.lantern, quantity: 1 },
    ])
    expect(sent[0]!.gold).toEqual({ stash: 120 })
  })

test('several faces get the amount each, and with the last one gone it is for the stash again', async ({
  page,
}, info) => {
  const { sent } = await table(page)
  await page.goto(lootUrl)
  await add(page, 'Poción de curación')
  const potion = line(page, 'Poción de curación')
  await to(potion, 'Bruna').click()
  await to(potion, 'Tomas').click()
  await potion.getByRole('button', { name: /uno más$/ }).click()
  await expect(potion).toContainText('2 para cada uno')
  await expect(summary(page)).toHaveText('Bruna y Tomas, cada uno: Poción de curación ×2')
  await expect(deliver(page)).toHaveText('Entregar 4 objetos')
  await to(potion, 'Bruna').click()
  await expect(potion).not.toContainText('para cada uno')
  await to(potion, 'Tomas').click()
  await expect(pressed(potion)).toHaveText(['Al alijo'])
  await expect(deliver(page)).toBeEnabled()
  // The sack clears every face at once; pressing it again leaves it as it is.
  await to(potion, 'Todos').click()
  await expect(pressed(potion)).toHaveCount(5)
  await to(potion, 'Al alijo').click()
  await to(potion, 'Al alijo').click()
  await expect(pressed(potion)).toHaveText(['Al alijo'])
  // Gold to people is an amount each.
  await loot(page).getByRole('button', { name: 'Añadir oro' }).click()
  await loot(page).getByRole('textbox', { name: 'Cuánto oro (po)' }).fill('40')
  const gold = line(page, 'Oro')
  await expect(gold).toContainText('Lo verá el grupo')
  await to(gold, 'Bruna').click()
  await expect(gold).toContainText('Lo verá Bruna')
  await to(gold, 'Ilse').click()
  await expect(gold).toContainText('40 po para cada uno')
  await expect(summary(page)).toHaveText('Bruna e Ilse, cada uno: 40 po. Al alijo: el resto')
  await audit(page, info, 'loot-several')
  await deliver(page).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent[0]!.gold).toEqual({
    lines: [
      { character_id: characterId, amount: 40 },
      { character_id: beaId, amount: 40 },
    ],
  })
  expect(sent[0]!.allocations).toMatchObject([{ stash: true, quantity: 2 }])
})

test('who has not come is said, and can receive things and gold', async ({ page }, info) => {
  const { sent } = await table(page)
  await page.goto(lootUrl)
  await add(page, 'Farol de niebla')
  const lantern = line(page, 'Farol de niebla')
  const sael = to(lantern, 'Sael No ha venido')
  await expect(sael).toBeVisible()
  expect(
    await sael
      .locator('.portrait-medallion')
      .evaluate((node) => getComputedStyle(node).borderTopStyle),
  ).toBe('dashed')
  await sael.click()
  await expect(pressed(lantern)).toHaveCount(1)
  await expect(summary(page)).toHaveText('Sael: Farol de niebla')
  await audit(page, info, 'loot-away')
  await deliver(page).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent[0]!.allocations).toMatchObject([{ character_id: saelId, quantity: 1 }])
})

test('a saved batch keeps its destinations, of before and with the stash', async ({ page }) => {
  const batch = (name: string, allocations: Line[]) => ({
    id: crypto.randomUUID(),
    name,
    allocations,
  })
  const batches: ReturnType<typeof batch>[] = []
  const { ids, sent, askedWithStash } = await table(page, { batches })
  const potion = { definition_id: ids.potion, quantity: 2 }
  batches.push(
    batch('De antes', [
      { character_id: characterId, ...potion },
      { character_id: beaId, ...potion },
    ]),
    batch('Del faro', [
      { stash: true, ...potion },
      { character_id: saelId, definition_id: ids.lantern, quantity: 1 },
    ]),
  )
  await page.goto(lootUrl)
  const load = async (name: string) => {
    await loot(page).getByRole('button', { name: 'Usar un lote guardado' }).click()
    await loot(page).getByRole('button', { name, exact: true }).click()
  }
  await load('De antes')
  expect(askedWithStash()).toBe(true)
  await expect(pressed(line(page, 'Poción de curación'))).toHaveText(['Bruna', 'Ilse'])
  await expect(summary(page)).toHaveText('Bruna e Ilse, cada uno: Poción de curación ×2')
  await loot(page).getByRole('button', { name: 'Quitar Poción de curación del reparto' }).click()
  await expect(loot(page).getByRole('button', { name: 'Añadir objeto' })).toBeFocused()
  await load('Del faro')
  await expect(pressed(line(page, 'Poción de curación'))).toHaveText(['Al alijo'])
  await expect(pressed(line(page, 'Farol de niebla'))).toHaveCount(1)
  await expect(summary(page)).toHaveText('Sael: Farol de niebla. Al alijo: el resto')
  await loot(page).getByLabel('Guardar este reparto como lote reutilizable').check()
  await expect(deliver(page)).toBeDisabled()
  await loot(page).getByLabel('Nombre del lote').fill('Otra vez')
  await deliver(page).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent[0]!.batch_name).toBe('Otra vez')
  expect(sent[0]!.allocations).toMatchObject([
    { stash: true, ...potion },
    { character_id: saelId, definition_id: ids.lantern },
  ])
})

test('what the Forge proposes comes marked for the stash, and so does "Repartir entre varios"', async ({
  page,
}) => {
  const { ids, sent } = await table(page)
  await page.route(/\/rest\/v1\/rpc\/ai_my_status$/, (route) =>
    route.fulfill({
      json: {
        assistants: ['forge'],
        campaign_spent_usd: 0,
        campaign_cap_usd: 30,
        oracle_remaining_usd: null,
      },
    }),
  )
  const result = {
    items: [
      { item_id: ids.potion, quantity: 3 },
      { item_id: ids.lantern, quantity: 1 },
    ],
    note: 'Lo que había en el faro.',
  }
  await page.route(/\/functions\/v1\/ai(-pre)?$/, (route) =>
    route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204 })
      : route.fulfill({
          headers: { 'content-type': 'text/event-stream' },
          body: `event: done\ndata: ${JSON.stringify({ result, costUsd: 0.02 })}\n\n`,
        }),
  )
  await page.goto(lootUrl)
  await loot(page).getByRole('button', { name: 'Proponer botín' }).click()
  await loot(page).getByRole('button', { name: 'Proponer', exact: true }).click()
  await loot(page).locator('.afg-proposal').getByRole('button', { name: /^Usar/ }).click()
  await expect(pressed(line(page, 'Poción de curación'))).toHaveText(['Al alijo'])
  await expect(pressed(line(page, 'Farol de niebla'))).toHaveText(['Al alijo'])
  await expect(summary(page)).toHaveText('Al alijo: todo')
  // The same thing once more is a line of its own, and one amount when it is sent.
  await add(page, 'Farol de niebla')
  await deliver(page).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent[0]!.allocations).toMatchObject([
    { stash: true, definition_id: ids.potion, quantity: 3 },
    { stash: true, definition_id: ids.lantern, quantity: 2 },
  ])
  await page
    .locator('.store-row')
    .filter({ hasText: 'Farol de niebla' })
    .getByRole('button')
    .click()
  const sheet = page.getByRole('dialog').or(page.locator('#store-pane'))
  await sheet.getByRole('button', { name: 'Dar', exact: true }).click()
  await handOff(page)
  await sheet.getByRole('button', { name: 'Repartir entre varios' }).click()
  await expect(pressed(line(page, 'Farol de niebla'))).toHaveText(['Al alijo'])
})

test('with one character only, things and gold come marked for them', async ({ page }) => {
  const { sent } = await table(page, { people: group.slice(0, 1) })
  await page.goto(lootUrl)
  await add(page, 'Farol de niebla')
  await loot(page).getByRole('button', { name: 'Añadir oro' }).click()
  await loot(page).getByRole('textbox', { name: 'Cuánto oro (po)' }).fill('5')
  await expect(pressed(line(page, 'Farol de niebla'))).toHaveText(['Bruna'])
  await expect(pressed(line(page, 'Oro'))).toHaveText(['Bruna'])
  await expect(summary(page)).toHaveText('Bruna: Farol de niebla, 5 po')
  await to(line(page, 'Farol de niebla'), 'Bruna').click()
  await expect(pressed(line(page, 'Farol de niebla'))).toHaveText(['Al alijo'])
  await deliver(page).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent[0]).toMatchObject({
    allocations: [{ stash: true }],
    gold: { lines: [{ character_id: characterId, amount: 5 }] },
  })
})

test('an answer that never came: nothing can be edited, and the same delivery is sent once', async ({
  page,
}, info) => {
  const { sent, done, failNext, delay, fixture, ids } = await table(page)
  await page.goto(lootUrl)
  await add(page, 'Farol de niebla')
  failNext({ lost: true })
  delay(400)
  // Two quick presses are one delivery.
  await deliver(page).dblclick()
  const alert = loot(page).getByRole('alert')
  await expect(alert).toContainText('No se pudo confirmar la entrega')
  await expect(alert).toBeFocused()
  expect(sent).toHaveLength(1)
  const lantern = line(page, 'Farol de niebla')
  await expect(to(lantern, 'Ilse')).toBeDisabled()
  await expect(lantern.getByRole('textbox')).toBeDisabled()
  await expect(loot(page).getByRole('button', { name: 'Añadir objeto' })).toBeDisabled()
  await audit(page, info, 'loot-lost')
  // The item changes meanwhile: what is sent again is still what was sent.
  const item = fixture.inventory.definitions.find((entry) => entry.id === ids.lantern)!
  item.revision += 1
  delay(0)
  await page.keyboard.press('Tab')
  await expect(deliver(page)).toBeFocused()
  await expect(deliver(page)).toHaveText('Reintentar')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent).toHaveLength(2)
  expect(sent[1]).toEqual(sent[0])
  expect(done.size).toBe(1)
})

test('a refusal keeps everything prepared and says what to do', async ({ page, context }) => {
  const { sent, failNext } = await table(page)
  await page.goto(lootUrl)
  await add(page, 'Poción de curación')
  await add(page, 'Farol de niebla')
  await to(line(page, 'Farol de niebla'), 'Tomas').click()
  failNext({ message: 'Stash full', code: 'P0001' }, { message: 'Odd', code: 'XX000' })
  await deliver(page).click()
  await expect(loot(page).getByRole('alert')).toContainText('El alijo está lleno')
  await expect(deliver(page)).toBeDisabled()
  await to(line(page, 'Poción de curación'), 'Ilse').click()
  await expect(loot(page).getByRole('alert')).toHaveCount(0)
  await deliver(page).click()
  await expect(loot(page).getByRole('alert')).toContainText('No se ha entregado nada')
  // Refused is not lost: it can be changed.
  await expect(to(line(page, 'Poción de curación'), 'Ilse')).toBeEnabled()
  await context.setOffline(true)
  await deliver(page).click()
  await expect(loot(page).getByRole('alert')).toContainText('Sin conexión')
  await context.setOffline(false)
  await deliver(page).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent).toHaveLength(3)
  expect(sent[1]!.request_id).not.toBe(sent[0]!.request_id)
  expect(sent[2]!.request_id).toBe(sent[1]!.request_id)
  expect(sent[2]!.allocations).toMatchObject([{ character_id: beaId }, { character_id: catoId }])
})

test('offline after a lost answer it is still not known, and closed and opened again it goes on', async ({
  page,
  context,
}) => {
  const { sent, done, failNext } = await table(page)
  await page.goto(lootUrl)
  await add(page, 'Farol de niebla')
  await to(line(page, 'Farol de niebla'), 'Ilse').click()
  failNext({ lost: true })
  await deliver(page).click()
  const alert = loot(page).getByRole('alert')
  await expect(alert).toContainText('No se pudo confirmar la entrega')
  await context.setOffline(true)
  await deliver(page).click()
  await expect(deliver(page)).toHaveText('Reintentar')
  await expect(alert).toContainText('No se pudo confirmar la entrega')
  await expect(alert).not.toContainText('no se ha entregado nada')
  await context.setOffline(false)
  await expect(to(line(page, 'Farol de niebla'), 'Tomas')).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Repartir botín', exact: true }).click()
  await expect(pressed(line(page, 'Farol de niebla'))).toHaveText(['Ilse'])
  await expect(alert).toContainText('No se pudo confirmar la entrega')
  // Stopped on the way is not a word on it either.
  failNext({ message: 'JWT expired', code: 'PGRST301' })
  await deliver(page).click()
  await expect.poll(() => sent.length).toBe(2)
  await expect(to(line(page, 'Farol de niebla'), 'Tomas')).toBeDisabled()
  await expect(alert).toContainText('No se pudo confirmar la entrega')
  await deliver(page).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent).toHaveLength(3)
  expect(new Set(sent.map((each) => JSON.stringify(each))).size).toBe(1)
  expect(done.size).toBe(1)
  await page.getByRole('button', { name: 'Repartir botín', exact: true }).click()
  await expect(loot(page).getByRole('searchbox')).toBeVisible()
})

test('one gift without an answer is the same gift, also after its sheet was closed', async ({
  page,
  context,
}) => {
  const { sent, failNext } = await table(page)
  await page.goto(store)
  const sheet = page.getByRole('dialog').or(page.locator('#store-pane'))
  const open = (name: string) =>
    page.locator('.store-row').filter({ hasText: name }).getByRole('button').click()
  await open('Farol de niebla')
  await sheet.getByRole('button', { name: 'Dar', exact: true }).click()
  await handOff(page)
  await sheet.getByRole('button', { name: /uno más$/ }).click()
  await sheet.locator('.dest').filter({ hasText: 'Ilse' }).click()
  failNext({ lost: true })
  await sheet.getByRole('button', { name: 'Dar a Ilse' }).click()
  await expect(sheet.getByRole('alert')).toContainText('No se pudo confirmar la entrega')
  await context.setOffline(true)
  await sheet.getByRole('button', { name: 'Reintentar' }).click()
  await expect(sheet.getByRole('alert')).toContainText('No se pudo confirmar la entrega')
  await context.setOffline(false)
  await expect(sheet.getByRole('radio').first()).toBeDisabled()
  await sheet.getByRole('button', { name: 'Cerrar' }).click()
  await open('Poción de curación')
  await expect(sheet.getByRole('button', { name: 'Dar', exact: true })).toBeVisible()
  await sheet.getByRole('button', { name: 'Cerrar' }).click()
  await open('Farol de niebla')
  await expect(sheet.getByRole('radio', { name: 'Ilse' })).toBeChecked()
  await sheet.getByRole('button', { name: 'Reintentar' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Ilse recibe 2 × Farol de niebla.' }),
  ).toBeVisible()
  expect(sent).toHaveLength(2)
  expect(sent[1]).toEqual(sent[0])
})

test('the second tap of a double tap never presses what comes under it', async ({ page }) => {
  const { sent, fixture, ids } = await table(page)
  const base = fixture.inventory.definitions.find((entry) => entry.id === ids.lantern)!
  for (let n = 0; n < 20; n++)
    fixture.inventory.definitions.push({ ...base, id: crypto.randomUUID(), name: `Vela ${n}` })
  await page.goto(lootUrl)
  await add(page, 'Farol de niebla')
  const at = (await deliver(page).boundingBox())!
  const x = at.x + at.width / 2
  const y = at.y + at.height / 2
  await loot(page).getByRole('button', { name: 'Añadir objeto', exact: true }).click()
  await expect(loot(page).locator('.loot-pick-row').first()).toBeVisible()
  await handOff(page)
  expect(
    await page.evaluate(
      ([x, y]) => Boolean(document.elementFromPoint(x!, y!)?.closest('.loot-pick-row')),
      [x, y],
    ),
  ).toBe(true)
  await page.mouse.click(x, y)
  await page.waitForTimeout(180)
  await page.mouse.click(x, y)
  await page.waitForTimeout(300)
  expect(sent).toHaveLength(0)
  await expect(loot(page).locator('.loot-line')).toHaveCount(2)
  // By keyboard there is no second tap: what comes under the last press can be pressed at once.
  await page.mouse.click(5, 300)
  await loot(page).getByRole('button', { name: 'Añadir objeto', exact: true }).click()
  await loot(page).getByRole('searchbox').fill('Vela 3')
  await page.keyboard.press('Enter')
  await loot(page).getByRole('button', { name: 'Añadir objeto', exact: true }).click()
  await expect(loot(page).getByRole('searchbox')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(loot(page).locator('.loot-line')).toHaveCount(3)
  // A press meant for it, a moment later, counts.
  await page.mouse.click(x, y)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent).toHaveLength(1)
})

test('after something is added the keyboard is the DM’s', async ({ page }) => {
  await table(page)
  await page.goto(lootUrl)
  await add(page, 'Farol de niebla')
  await expect(loot(page).getByRole('button', { name: 'Añadir objeto' })).toBeFocused()
  await page.waitForTimeout(600)
  const ilse = to(line(page, 'Farol de niebla'), 'Ilse')
  await ilse.focus()
  // Its own row went away with a press: nothing brings the keyboard back up to three seconds later.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.waitForTimeout(500)
  await expect(loot(page).getByRole('button', { name: 'Añadir objeto' })).not.toBeFocused()
})

test('with four people, two things and gold every destination is in sight, and no name breaks', async ({
  page,
}, info) => {
  const people = group.map((person) =>
    person.id === catoId ? { ...person, name: 'Wilhelmina' } : person,
  )
  await table(page, { people })
  await page.goto(lootUrl)
  await add(page, 'Poción de curación')
  await add(page, 'Farol de niebla')
  await loot(page).getByRole('button', { name: 'Añadir oro' }).click()
  await loot(page).getByRole('textbox', { name: 'Cuánto oro (po)' }).fill('120')
  await loot(page)
    .locator('.mantine-Drawer-content')
    .or(loot(page))
    .last()
    .evaluate((node) => {
      for (const each of [node, ...node.querySelectorAll('*')]) each.scrollTop = 0
    })
  const dock = (await loot(page).locator('.loot-dock').boundingBox())!
  const rows = loot(page).locator('.dest-row')
  await expect(rows).toHaveCount(3)
  for (const row of await rows.all()) {
    const box = (await row.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(dock.y + 1)
  }
  await expectTouchTargets(loot(page), '.dest-all', { height: 44, width: 44 })
  const broken = await loot(page)
    .locator('.dest-name')
    .evaluateAll((names) =>
      names
        .filter((name) => {
          const range = document.createRange()
          range.selectNodeContents(name)
          const words = name.textContent!.split(/\s+/).length
          const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)))
          return lines.size > words || name.scrollWidth > name.clientWidth + 1
        })
        .map((name) => name.textContent),
    )
  expect(broken).toEqual([])
  await audit(page, info, 'loot-in-sight')
})

/** The things of the SRD and the basics whose words are longest, in one language. */
function longestNames(language: 'es' | 'en', most: number) {
  const read = (file: string) =>
    JSON.parse(readFileSync(`tests/fixtures/srd/items/${file}.json`, 'utf8'))
  const names = [
    ...read('basic-items').items.map(
      (item: { name: { es: string; en: string } }) => item.name[language],
    ),
    ...read('magic-items').entries.map((item: Record<string, string>) => item[`name_${language}`]),
  ] as string[]
  const longest = (name: string) => Math.max(...name.split(/\s+/).map((word) => word.length))
  return [...new Set(names)].sort((a, b) => longest(b) - longest(a)).slice(0, most)
}
/** A phone 360 px wide: its scrollbar takes no room. */
async function narrowPhone(page: Page, height: number) {
  await page.setViewportSize({ width: 360, height })
  await page.addInitScript(() =>
    addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style')
      style.textContent = '::-webkit-scrollbar { display: none }'
      document.head.append(style)
    }),
  )
}
/** Words written on more than one line. */
const brokenWords = (names: Locator) =>
  names.evaluateAll((all) =>
    all.flatMap((name) => {
      const text = name.firstChild!
      return [...text.textContent!.matchAll(/\S+/g)]
        .filter(({ 0: word, index }) => {
          const range = document.createRange()
          range.setStart(text, index)
          range.setEnd(text, index + word.length)
          // A word with a hyphen may end a line there.
          if (/[-/]/.test(word)) return false
          return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1
        })
        .map(({ 0: word }) => word)
    }),
  )

for (const language of ['es', 'en'] as const)
  test(`${language} no word of a thing breaks in two at 360, at 100% nor at 150% text`, async ({
    page,
  }, info) => {
    test.skip(!info.project.name.endsWith('mobile'), 'A phone')
    await narrowPhone(page, 800)
    await wear(page, language, 'dark')
    const batches: { id: string; name: string; allocations: Line[] }[] = []
    const { fixture, ids } = await table(page, { batches })
    const base = fixture.inventory.definitions.find((entry) => entry.id === ids.lantern)!
    const things = longestNames(language, 60).map((name) => ({
      ...base,
      id: crypto.randomUUID(),
      name,
    }))
    fixture.inventory.definitions.push(...things)
    batches.push({
      id: crypto.randomUUID(),
      name: 'SRD',
      allocations: things.map(({ id }) => ({ stash: true, definition_id: id, quantity: 1000 })),
    })
    await page.goto(lootUrl)
    await loot(page)
      .getByRole('button', {
        name: language === 'es' ? 'Usar un lote guardado' : 'Use a saved batch',
      })
      .click()
    await loot(page).getByRole('button', { name: 'SRD', exact: true }).click()
    const names = loot(page).locator('.loot-line-name')
    await expect(names).toHaveCount(60)
    for (const size of ['100%', '150%']) {
      await page.evaluate((size) => (document.documentElement.style.fontSize = size), size)
      expect(await brokenWords(names), size).toEqual([])
      // Nor is anything cut: the amount, its four digits and the cross are whole inside the view.
      expect(
        await loot(page)
          .locator('.loot-line-head')
          .evaluateAll((heads) =>
            heads
              .filter((head) => {
                const input = head.querySelector('input')!
                const edge = Math.max(
                  ...[...head.querySelectorAll('*')].map((x) => x.getBoundingClientRect().right),
                )
                return edge > innerWidth || input.scrollWidth > input.clientWidth + 1
              })
              .map((head) => head.textContent),
          ),
        size,
      ).toEqual([])
      await audit(page, info, `loot-srd-${language}-${size.slice(0, 3)}-360`)
    }
  })

test('at 360 the gold and its faces are in sight with four people and two things', async ({
  page,
}, info) => {
  test.skip(!info.project.name.endsWith('mobile'), 'A phone')
  await narrowPhone(page, 800)
  await table(page)
  await page.goto(lootUrl)
  await add(page, 'Poción de curación')
  await add(page, 'Farol de niebla')
  await loot(page).getByRole('button', { name: 'Añadir oro' }).click()
  await loot(page).getByRole('textbox', { name: 'Cuánto oro (po)' }).fill('120')
  await loot(page).evaluate((node) => {
    for (const each of [node, ...node.querySelectorAll('*')]) each.scrollTop = 0
  })
  const under = async (part: Locator) => {
    const box = (await part.boundingBox())!
    const dock = (await loot(page).locator('.loot-dock').boundingBox())!
    return box.y + box.height - dock.y
  }
  const gold = line(page, 'Oro')
  expect(await under(gold.locator('.dest-row'))).toBeLessThanOrEqual(1)
  await audit(page, info, 'loot-in-sight-360')
  // With the browser's bars taking 60 px more, at least every face and its name.
  await page.setViewportSize({ width: 360, height: 740 })
  for (const name of await gold.locator('.dest-name').all())
    expect(await under(name)).toBeLessThanOrEqual(1)
  await audit(page, info, 'loot-in-sight-360x740')
})

test('a tap beside the view does not throw away what is prepared', async ({ page }) => {
  await table(page)
  await page.goto(lootUrl)
  await add(page, 'Farol de niebla')
  await page.mouse.click(10, 10)
  await expect(line(page, 'Farol de niebla')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('one thing from its sheet: to the stash, or to who has not come', async ({ page }, info) => {
  const { sent } = await table(page)
  await page.goto(store)
  const open = async () => {
    await page
      .locator('.store-row')
      .filter({ hasText: 'Farol de niebla' })
      .getByRole('button')
      .click()
    const sheet = page.getByRole('dialog').or(page.locator('#store-pane'))
    await sheet.getByRole('button', { name: 'Dar', exact: true }).click()
    await handOff(page)
    return sheet
  }
  const sheet = await open()
  // Here one chooses a person: nothing comes marked.
  await expect(sheet.getByRole('radio')).toHaveCount(5)
  await expect(sheet.getByRole('radio', { checked: true })).toHaveCount(0)
  await expect(sheet.getByRole('button', { name: 'Elige a quién' })).toBeDisabled()
  await sheet.getByText('Al alijo', { exact: true }).click()
  await audit(page, info, 'give-stash')
  await sheet.getByRole('button', { name: 'Dejar en el alijo' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: 'El alijo recibe Farol de niebla.' }),
  ).toBeVisible()
  expect(sent[0]!.allocations).toMatchObject([{ stash: true, quantity: 1 }])
  await open()
  // The keyboard walks the choice as one control.
  await expect(sheet.getByRole('radio').first()).toBeFocused()
  for (let step = 0; step < 4; step++) await page.keyboard.press('ArrowRight')
  await expect(sheet.getByRole('radio', { name: 'Sael No ha venido' })).toBeChecked()
  await sheet.getByRole('button', { name: 'Dar a Sael' }).click()
  await expect(
    page.getByRole('status').filter({ hasText: 'Sael recibe Farol de niebla.' }),
  ).toBeVisible()
  expect(sent[1]!.allocations).toMatchObject([{ character_id: saelId }])
})

for (const language of ['es', 'en'] as const)
  test(`${language} at 150% text everything has room and nothing is cut`, async ({
    page,
  }, info) => {
    await wear(page, language, 'dark')
    const { fixture, ids } = await table(page)
    const long = 'Catalejo de latón del viejo farero de La Puerta de Sal'
    fixture.inventory.definitions.find((entry) => entry.id === ids.potion)!.name = long
    await page.goto(lootUrl)
    await page.addStyleTag({ content: 'html { font-size: 150% !important; }' })
    const es = language === 'es'
    await add(page, long, es)
    await add(page, 'Farol de niebla', es)
    await to(line(page, long), 'Ilse').click()
    await to(line(page, long), 'Bruna').click()
    await loot(page)
      .getByRole('button', { name: es ? 'Añadir oro' : 'Add gold' })
      .click()
    await loot(page)
      .getByRole('textbox', { name: es ? 'Cuánto oro (po)' : 'How much gold (gp)' })
      .fill('1234567,89'.replace(',', es ? ',' : '.'))
    // The unit is there too, whole.
    const amount = loot(page).locator('.loot-gold-amount input')
    expect(await amount.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
    await audit(page, info, `loot-150-end-${language}`)
    await line(page, long).scrollIntoViewIfNeeded()
    await loot(page)
      .locator('.loot-line')
      .first()
      .evaluate((node) => node.scrollIntoView())
    await audit(page, info, `loot-150-${language}`)
  })

type Order = Record<string, unknown> & { id: string; status: string; pays_stash: boolean }
/** The sales of Bruna's player as the database answers them, for the stash or for the seller. */
async function sales(page: Page, options: { player?: boolean } = {}) {
  const fixture = await identityFixture(page, {
    player: options.player ?? true,
    linkedPlayer: true,
    inventory: true,
    sheet: 'complete',
    modules: ['party', 'inventory', 'shops'],
  })
  await shopsFixture(page, fixture)
  await localPaintings(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const definition = (id: string) => fixture.inventory.definitions.find((entry) => entry.id === id)!
  const orders: Order[] = []
  const calls: Record<string, unknown>[] = []
  const failures: number[] = []
  let gold = 0
  const answer = ({ id, status, total, refunded }: Order) => ({
    order_id: id,
    status,
    total,
    refunded,
    gold: null,
  })
  await page.route('**/rpc/sell_to_shop', (route) => {
    const body = route.request().postDataJSON()
    calls.push(body)
    if (failures.shift()) return route.fulfill({ status: 503, json: { message: 'Unavailable' } })
    const auto = body.target_shop === shopIds.market
    const total = 25
    const at = new Date().toISOString()
    const order: Order = {
      id: crypto.randomUUID(),
      kind: 'sale',
      status: auto ? 'completed' : 'pending',
      total,
      refunded: 0,
      pays_stash: body.to_stash === true,
      player_note: '',
      dm_note: '',
      created_at: at,
      updated_at: at,
      closed_at: null,
      shop: {
        id: body.target_shop,
        name: auto ? 'Mercado del puerto' : 'El Yunque de Ámbar',
        mode: auto ? 'auto' : 'approval',
        kind: null,
      },
      character: { id: characterId, name: 'Arin' },
      lines: body.order_lines.map((entry: { definition_id: string; quantity: number }) => ({
        id: crypto.randomUUID(),
        definition_id: entry.definition_id,
        item_name: definition(entry.definition_id).name,
        icon: definition(entry.definition_id).icon,
        quantity: entry.quantity,
        unit_price: total / entry.quantity,
        offered_price: null,
        countered_price: null,
        final_price: auto ? total / entry.quantity : null,
        reverted_quantity: 0,
      })),
    }
    orders.unshift(order)
    if (auto && order.pays_stash) gold += total
    return route.fulfill({ json: answer(order) })
  })
  await page.route('**/rpc/list_shop_orders', (route) => route.fulfill({ json: orders }))
  await page.route('**/rpc/respond_order', (route) => {
    const order = orders.find((entry) => entry.id === route.request().postDataJSON().target_order)!
    order.status = 'completed'
    if (order.pays_stash) gold += Number(order.total)
    return route.fulfill({ json: answer(order) })
  })
  await page.route('**/rpc/revert_order', (route) => {
    const order = orders.find((entry) => entry.id === route.request().postDataJSON().target_order)!
    if (gold < Number(order.total))
      return route.fulfill({ status: 400, json: { message: 'Insufficient gold', code: 'P0001' } })
    gold -= Number(order.total)
    Object.assign(order, { status: 'reverted', refunded: order.total })
    return route.fulfill({ json: answer(order) })
  })
  return {
    orders,
    calls,
    failNext: () => void failures.push(1),
    takeGold: (amount: number) => void (gold -= amount),
    gold: () => gold,
  }
}
/** A Player's request to sell for the stash, as the smith left it for the DM. */
async function ask(page: Page) {
  await page.goto(shop(shopIds.smith))
  await page.evaluate(
    async ([campaign, shopId, character]) => {
      await fetch('https://rytta-test.supabase.co/rest/v1/rpc/sell_to_shop', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          target_campaign: campaign,
          target_shop: shopId,
          target_character: character,
          order_lines: [],
          to_stash: true,
        }),
      })
    },
    [campaignId, shopIds.smith, characterId],
  )
}

test('a sale without an answer waits for it: offline, in another tab and on another page', async ({
  page,
  context,
}) => {
  const { calls, failNext } = await sales(page)
  await page.goto(shop(shopIds.market))
  await sword(page).fill('1')
  failNext()
  await page.getByRole('button', { name: /^Vender por/ }).click()
  const again = page.getByRole('button', { name: 'Reintentar', exact: true })
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('no se sabe si se hizo')
  await context.setOffline(true)
  await again.click()
  await expect(alert).toContainText('no se sabe si se hizo')
  await context.setOffline(false)
  await expect(sword(page)).toHaveCount(0)
  await page.getByRole('tab', { name: 'Comprar' }).click()
  await page.getByRole('tab', { name: 'Vender' }).click()
  await expect(alert).toContainText('no se sabe si se hizo')
  await page.getByRole('link', { name: 'Inventario' }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Inventario' })).toBeVisible()
  await page.goBack()
  await expect(alert).toContainText('no se sabe si se hizo')
  await again.click()
  await expect(page.getByRole('status').filter({ hasText: 'Vendido por 25 po.' })).toBeVisible()
  expect(calls).toHaveLength(2)
  expect(calls[1]).toEqual(calls[0])
  await expect(sword(page)).toBeVisible()
})

test('a purchase without an answer keeps the cart as it was sent', async ({ page, context }) => {
  await sales(page)
  const calls: Record<string, unknown>[] = []
  await page.route('**/rpc/checkout', (route) => {
    calls.push(route.request().postDataJSON())
    return calls.length === 1 ? route.abort('connectionreset') : route.fallback()
  })
  await page.goto(shop(shopIds.market, 'buy'))
  await page.getByRole('button', { name: 'Añadir Poción de curación al carrito' }).click()
  await page.getByRole('button', { name: /Revisar carrito|Abrir carrito/ }).click()
  const cart = page.getByRole('dialog', { name: 'Carrito' })
  await cart.getByRole('button', { name: /^Comprar por/ }).click()
  await expect(cart.getByRole('alert')).toContainText('no se sabe si se hizo')
  await expect(cart.getByRole('textbox').first()).toBeDisabled()
  await context.setOffline(true)
  await cart.getByRole('button', { name: 'Reintentar' }).click()
  await expect(cart.getByRole('alert')).toContainText('no se sabe si se hizo')
  await context.setOffline(false)
  await expect(cart.getByRole('textbox').first()).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(cart).toHaveCount(0)
  // From the shelf neither: it opens the cart, which says why.
  await page.getByRole('button', { name: /Poción de curación.*uno más/ }).click()
  await expect(cart.getByRole('alert')).toContainText('no se sabe si se hizo')
  await cart.getByRole('button', { name: 'Reintentar' }).click()
  await expect(cart).toHaveCount(0)
  expect(calls).toHaveLength(2)
  expect(calls[1]).toEqual(calls[0])
})

test('what the DM answers to an order without an answer back is the same answer when it is sent again', async ({
  page,
}) => {
  const world = await sales(page, { player: false })
  await ask(page)
  const calls: Record<string, unknown>[] = []
  await page.route('**/rpc/respond_order', (route) => {
    calls.push(route.request().postDataJSON())
    return calls.length === 1 ? route.abort('connectionreset') : route.fallback()
  })
  await page.goto(`./campaign/${campaignId}/shops?tab=ledger`)
  const approve = page.getByRole('button', { name: 'Aprobar por 25 po' })
  await approve.click()
  await expect(page.getByRole('alert')).toContainText('no se sabe si se hizo')
  await approve.click()
  await expect.poll(() => world.gold()).toBe(25)
  expect(calls).toHaveLength(2)
  expect(calls[1]).toEqual(calls[0])
})

const shop = (id: string, tab = 'sell') => `./campaign/${campaignId}/shops?shop=${id}&tab=${tab}`
const payee = (page: Page) => page.getByRole('group', { name: 'Quién se lleva el oro' })
const sword = (page: Page) => page.getByRole('textbox', { name: 'Cuántos Espada larga vender' })

for (const scheme of ['dark', 'light'] as const)
  test(`${scheme} selling: the seller keeps the gold, or it is for the stash, this time only`, async ({
    page,
  }, info) => {
    limitMatrix(info, scheme === 'dark')
    await wear(page, 'es', scheme)
    const { calls, failNext } = await sales(page)
    await page.goto(shop(shopIds.market))
    // Nothing chosen, nothing to ask.
    await expect(sword(page)).toBeVisible()
    await expect(payee(page)).toHaveCount(0)
    await sword(page).fill('1')
    await expect(payee(page).getByRole('radio', { name: 'Tú', exact: true })).toBeChecked()
    await expect(page.getByText('Recibes', { exact: true })).toBeVisible()
    await payee(page).getByText('El alijo', { exact: true }).click()
    await expect(page.getByText('El alijo recibe', { exact: true })).toBeVisible()
    await payee(page).scrollIntoViewIfNeeded()
    await audit(page, info, `sell-${scheme}`)
    // Without an answer nobody knows: it stays as it was sent, and is sent again as the same sale.
    failNext()
    const sell = page.getByRole('button', { name: /^Vender por/ })
    await sell.click()
    await expect(page.getByRole('alert')).toContainText('no se sabe si se hizo')
    await expect(page.getByRole('alert')).toBeFocused()
    await expect(sword(page)).toHaveCount(0)
    await audit(page, info, `sell-lost-${scheme}`)
    await page.getByRole('button', { name: 'Reintentar', exact: true }).click()
    await expect(
      page.getByRole('status').filter({ hasText: 'Vendido: 25 po para el alijo.' }),
    ).toBeVisible()
    expect(calls).toHaveLength(2)
    expect(calls[1]).toEqual(calls[0])
    expect(calls[0]).toMatchObject({ to_stash: true })
    await handOff(page)
    await expect(payee(page)).toHaveCount(0)
    await sword(page).fill('1')
    await expect(payee(page).getByRole('radio', { name: 'Tú', exact: true })).toBeChecked()
    await sell.click()
    await expect.poll(() => calls.length).toBe(3)
    expect(calls[2]).not.toHaveProperty('to_stash')
    expect(calls[2]!.request_id).not.toBe(calls[0]!.request_id)
    await page.getByRole('tab', { name: /Mis pedidos/ }).click()
    await expect(page.locator('.order-flow')).toContainText(['Recibiste', 'Para el alijo'])
    await audit(page, info, `orders-${scheme}`)
  })

test('the choice travels with the request the DM approves, and a sale undone takes it back from the stash', async ({
  page,
}, info) => {
  const world = await sales(page, { player: false })
  await ask(page)
  expect(world.orders).toHaveLength(1)
  await page.goto(`./campaign/${campaignId}/shops?tab=ledger`)
  const order = page.locator('.order-card.order-sale')
  await expect(order.locator('.order-flow')).toContainText('Para el alijo')
  await audit(page, info, 'orders-dm')
  await order.getByRole('button', { name: 'Aprobar por 25 po' }).click()
  await expect.poll(() => world.gold()).toBe(25)
  await page.getByText(/^Historial/).click()
  await order.getByRole('button', { name: 'Revertir', exact: true }).click()
  await expect(order).toContainText('las 25 po salen del alijo')
  const undo = async () => {
    // The panel that has just opened takes the focus first.
    await expect(order.getByRole('group', { name: 'Revertir pedido' })).toBeFocused()
    await order.getByRole('button', { name: /Mantén pulsado/ }).focus()
    await page.keyboard.press('Enter')
  }
  // The stash spent it: nothing changes, and it is said in the order.
  world.takeGold(10)
  await undo()
  await expect(page.getByRole('alert')).toContainText('No hay oro suficiente')
  world.takeGold(-10)
  await order.getByRole('button', { name: 'Revertir', exact: true }).click()
  await undo()
  await expect(order).toContainText('25 po recuperadas del alijo.')
  expect(world.gold()).toBe(0)
})
