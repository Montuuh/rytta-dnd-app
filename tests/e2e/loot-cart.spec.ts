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
  handOff,
  limitMatrix,
} from './fixtures/audit.ts'
import { localPaintings, stashFixture } from './fixtures/stash.ts'

/** RYT-273: the DM fills one cart with things and gold, for people and for the stash, and delivers it once. */
const home = `./campaign/${campaignId}`
const saelId = '30000000-0000-4000-8000-000000000044'
const group = [
  { id: characterId, name: 'Bruna', class_key: 'cleric', gold: 25 },
  { id: beaId, name: 'Ilse', class_key: 'rogue', gold: 18 },
  { id: catoId, name: 'Tomás', class_key: 'fighter', gold: 61 },
  { id: saelId, name: 'Sael', class_key: 'druid', gold: 12, absent: true },
]
type Person = (typeof group)[number]
type Coins = { character_id: string; amount: number }[]
type Sent = {
  request_id: string
  batch_name: string | null
  allocations: Record<string, unknown>[]
  gold?: { lines?: Coins; stash?: number; from_stash?: Coins; reason?: string; award?: boolean }
}

const shelf = [
  { key: 'potionOfHealing', name: 'Poción de curación', category: 'consumable' },
  { key: 'lantern', name: 'Farol de niebla', category: 'gear' },
  { key: 'rope', name: 'Cuerda de cáñamo', category: 'gear' },
  { key: 'torch', name: 'Antorcha', category: 'gear' },
  { key: 'longbow', name: 'Arco largo', category: 'weapon' },
  { key: 'shield', name: 'Escudo de roble', category: 'shield' },
] as const
type Key = (typeof shelf)[number]['key']

async function table(
  page: Page,
  {
    people = group,
    stash = {},
    gold = 146,
  }: { people?: Person[]; stash?: Partial<Record<Key, number>>; gold?: number } = {},
) {
  const fixture = await identityFixture(page, { inventory: true, party: true })
  await localPaintings(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { definitions } = fixture.inventory
  const first = definitions[0]!
  definitions.splice(0, definitions.length)
  const ids = {} as Record<Key, string>
  for (const { key, name, category } of shelf) {
    ids[key] = crypto.randomUUID()
    definitions.push({
      ...first,
      id: ids[key],
      name,
      category,
      basic_key: key,
      description: '',
      translations: null,
      rarity: 'common',
      properties: {},
      revision: 3,
    } as never)
  }
  const server = stashFixture(page)
  for (const [key, quantity] of Object.entries(stash)) server.put(ids[key as Key], quantity)
  server.setGold(gold)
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
  await page.route('**/rest/v1/character_resources?*', (route) =>
    route.fulfill({ json: people.map(({ id, gold }) => ({ character_id: id, gold })) }),
  )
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
  const sent: Sent[] = []
  const done = new Set<string>()
  const failures: ({ lost: true } | { message: string; code?: string })[] = []
  await page.route('**/rpc/distribute_loot', async (route) => {
    const body = route.request().postDataJSON() as Sent
    sent.push(body)
    const failure = failures.shift()
    if (failure && !('lost' in failure))
      return route.fulfill({ status: 400, json: { code: 'P0001', ...failure } })
    done.add(body.request_id)
    if (failure) return route.abort('connectionreset')
    return route.fulfill({
      json: { allocations: [], batch_id: body.batch_name ? crypto.randomUUID() : null },
    })
  })
  return {
    fixture,
    ids,
    stash: server,
    sent,
    done,
    failNext: (...next: typeof failures) => void failures.push(...next),
  }
}

const wear = (page: Page, language: string, scheme: string) =>
  page.addInitScript(
    ([language, scheme]) => {
      localStorage.setItem('rytta-language', language!)
      localStorage.setItem('rytta-color-scheme', scheme!)
    },
    [language, scheme],
  )
const phone = (page: Page) => page.viewportSize()!.width < 768
const dialog = (page: Page) => page.getByRole('dialog')
const face = (page: Page, name: string) =>
  dialog(page).locator('.cart-to').getByRole('button', { name, exact: true })
const thing = (page: Page, name: string | RegExp) =>
  dialog(page).locator('.cart-rows').getByRole('button', { name })
const owner = (page: Page, name: string) => dialog(page).getByRole('region', { name, exact: true })
const deliver = (page: Page) => dialog(page).locator('.cart-deliver')
/** On a tablet the cart is already in sight. */
async function seeCart(page: Page) {
  if (phone(page)) await dialog(page).getByRole('button', { name: 'Ver el carrito' }).click()
  await expect(deliver(page)).toBeVisible()
}
const amount = (page: Page, name: string) =>
  dialog(page).getByRole('textbox', { name: `Oro para ${name} (po)` })
const total = (page: Page) => dialog(page).getByRole('textbox', { name: 'Total a repartir (po)' })
const toGold = (page: Page) => thing(page, /^Oro/).click()

const shots = process.env.RYT_EVIDENCE ? 'docs/evidence/ui-review/ryt-273' : null
async function audit(page: Page, info: TestInfo, name: string, within?: Locator) {
  await expect
    .poll(() =>
      page.evaluate(() =>
        [...document.images].every((image) => image.loading === 'lazy' || image.complete),
      ),
    )
    .toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  for (const part of await page.locator('.cart-scroll').all())
    expect(await part.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await expectTouchTargets(within ?? page, 'button:visible, a:visible')
  await expectNamesHoldText(page, '[role="dialog"], main')
  const size = info.project.name.endsWith('mobile') ? '390' : '820'
  if (shots) await page.screenshot({ path: `${shots}/${name}-${size}.png` })
  else await capture(page, info.outputPath(`${name}.png`), { fullPage: false })
}

for (const [language, scheme] of [
  ['es', 'dark'],
  ['es', 'light'],
  ['en', 'dark'],
  ['en', 'light'],
] as const)
  test(`${language} ${scheme} things and gold for each, delivered at once`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es')
    const es = language === 'es'
    await wear(page, language, scheme)
    const { ids, sent } = await table(page, { stash: { torch: 6 } })
    await page.goto(home)
    await page.getByRole('button', { name: es ? 'Repartir botín' : 'Hand out loot' }).click()
    await expect(dialog(page)).toBeVisible()
    // Without touching a face it is for the stash.
    await expect(face(page, es ? 'Al alijo' : 'To the stash')).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    await thing(page, /^Cuerda/).click()
    await face(page, 'Bruna').click()
    await face(page, 'Ilse').click()
    await expect(face(page, es ? 'Al alijo' : 'To the stash')).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    await thing(page, /^Poción/).click()
    await expect(thing(page, /^Poción/)).toContainText('Bruna 1, Ilse 1')
    await face(page, 'Bruna').click()
    await thing(page, /^Farol/).click()
    await audit(page, info, `pick-${language}-${scheme}`, dialog(page))
    await thing(page, es ? /^Oro/ : /^Gold/).click()
    const whole = dialog(page).getByRole('textbox', {
      name: es ? 'Total a repartir (po)' : 'Total to share out (gp)',
    })
    await expect(whole).toBeFocused()
    await whole.fill('125')
    await expect(dialog(page).locator('.cart-coins', { hasText: 'Bruna' })).toContainText(
      es ? '25 po, tendrá 66' : '25 gp, will have 66',
    )
    await audit(page, info, `gold-${language}-${scheme}`, dialog(page))
    await page.keyboard.press('Enter')
    await expect(owner(page, 'Bruna')).toContainText(es ? '41 po' : '41 gp')
    await expect(owner(page, es ? 'Alijo' : 'Stash')).toContainText(es ? '2 po' : '2 gp')
    await audit(page, info, `cart-${language}-${scheme}`, dialog(page))
    await expect(deliver(page)).toHaveText(
      es ? 'Entregar 4 cosas y 125 po' : 'Hand out 4 things and 125 gp',
    )
    await deliver(page).click()
    await expect(dialog(page)).toHaveCount(0)
    expect(sent).toHaveLength(1)
    expect(sent[0]!.allocations).toEqual([
      { stash: true, definition_id: ids.rope, quantity: 1, revision: 3 },
      { character_id: characterId, definition_id: ids.potionOfHealing, quantity: 1, revision: 3 },
      { character_id: beaId, definition_id: ids.potionOfHealing, quantity: 1, revision: 3 },
      { character_id: beaId, definition_id: ids.lantern, quantity: 1, revision: 3 },
    ])
    expect(sent[0]!.gold).toEqual({
      lines: [characterId, beaId, catoId].map((id) => ({ character_id: id, amount: 41 })),
      stash: 2,
    })
    await expect(page.getByText(es ? /^Botín entregado/ : /^Loot delivered/)).toBeVisible()
    await expect(
      page.getByRole('button', { name: es ? 'Repartir botín' : 'Hand out loot' }),
    ).toBeFocused()
  })

test('what the stash has goes out in the same cart, never more than there is', async ({
  page,
}, info) => {
  const { stash, sent, ids } = await table(page, { stash: { potionOfHealing: 2, lantern: 1 } })
  await page.goto(`${home}/inventory?view=stash`)
  await page.getByRole('button', { name: 'Repartir del alijo' }).click()
  await expect(dialog(page).getByRole('radio', { name: 'Del alijo' })).toBeChecked()
  // The stash cannot give to itself: a face is needed.
  await expect(face(page, 'Al alijo')).toHaveCount(0)
  await expect(dialog(page).getByText('Elige para quién es.')).toBeVisible()
  await thing(page, /^Poción/).click({ force: true })
  await expect(thing(page, /^Poción/)).toContainText('Quedan 2')
  await face(page, 'Ilse').click()
  await thing(page, /^Poción/).click()
  await expect(thing(page, /^Poción/)).toContainText('Queda 1. Ilse 1')
  await thing(page, /^Poción/).click()
  await expect(thing(page, /^Poción/)).toContainText('No quedan. Ilse 2')
  await expect(thing(page, /^Poción/)).toHaveAttribute('aria-disabled', 'true')
  await audit(page, info, 'from-stash', dialog(page))
  await toGold(page)
  await total(page).fill('200')
  await expect(dialog(page).getByText('En el alijo solo hay 146 po.')).toBeVisible()
  await expect(dialog(page).getByRole('button', { name: /al carrito$/ })).toBeDisabled()
  await total(page).fill('100')
  await expect(amount(page, 'Bruna')).toHaveValue('33')
  await expect(amount(page, 'Alijo')).toHaveCount(0)
  await page.keyboard.press('Enter')
  // New things go with what was there.
  if (phone(page)) await dialog(page).getByRole('button', { name: 'Volver' }).click()
  await dialog(page).getByText('Del almacén', { exact: true }).first().click()
  await thing(page, /^Cuerda/).click()
  await seeCart(page)
  await expect(owner(page, 'Ilse')).toContainText('Del alijo')
  await audit(page, info, 'cart-mixed', dialog(page))
  await expect(deliver(page)).toHaveText('Entregar 3 cosas y 99 po')
  await deliver(page).click()
  await expect(dialog(page)).toHaveCount(0)
  const lot = String(sent[0]!.allocations[0]!.lot_id)
  expect(sent[0]!.allocations).toEqual([
    { character_id: beaId, lot_id: lot, quantity: 2 },
    { character_id: beaId, definition_id: ids.rope, quantity: 1, revision: 3 },
  ])
  expect(sent[0]!.gold).toEqual({
    from_stash: [characterId, beaId, catoId].map((id) => ({ character_id: id, amount: 33 })),
  })
  expect(stash.units()).toBe(3)
})

test('what somebody took meanwhile is said, and the cart keeps the rest', async ({ page }) => {
  const { stash, sent } = await table(page, { stash: { potionOfHealing: 2 } })
  await page.goto(`${home}/inventory?view=stash`)
  await page.getByRole('button', { name: 'Repartir del alijo' }).click()
  await face(page, 'Ilse').click()
  await thing(page, /^Poción/).click()
  await thing(page, /^Poción/).click()
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  const { lots } = stash.handle('get_stash', {}, stash.world()!).data as { lots: { id: string }[] }
  stash.handle(
    'remove_from_stash',
    { request_id: crypto.randomUUID(), lines: [{ lot_id: lots[0]!.id, quantity: 1 }] },
    stash.world()!,
  )
  await page.reload()
  await page.getByRole('button', { name: 'Repartir del alijo' }).click()
  await seeCart(page)
  await expect(dialog(page).getByRole('alert')).toContainText('ya no está o ha cambiado')
  await expect(deliver(page)).toBeDisabled()
  await dialog(page).getByRole('button', { name: 'Quitar lo que ya no está' }).click()
  await expect(deliver(page)).toHaveText('Entregar 1 cosa')
  await deliver(page).click()
  await expect(dialog(page)).toHaveCount(0)
  expect(sent[0]!.allocations).toMatchObject([{ character_id: beaId, quantity: 1 }])
})

test('closed half way it waits on the device, and says how much', async ({ page }) => {
  const { sent } = await table(page)
  await page.goto(home)
  const open = page.getByRole('button', { name: /^Repartir botín/ })
  await open.click()
  await face(page, 'Ilse').click()
  await thing(page, /^Farol/).click()
  await toGold(page)
  await amount(page, 'Tomás').fill('12,5')
  await page.keyboard.press('Enter')
  await dialog(page).getByRole('button', { name: 'Cerrar' }).click()
  await expect(open).toContainText('Carrito: 1 cosa y 12,50 po')
  await page.reload()
  await expect(open).toContainText('Carrito: 1 cosa y 12,50 po')
  await open.click()
  await seeCart(page)
  await expect(owner(page, 'Tomás')).toContainText('12,50 po')
  // Emptied by mistake, it comes back.
  await dialog(page).getByRole('button', { name: 'Vaciar el carrito' }).click()
  await expect(dialog(page).getByText('No hay nada en el carrito.')).toBeVisible()
  await dialog(page).getByRole('button', { name: 'Recuperarlo' }).click()
  await owner(page, 'Ilse')
    .getByRole('button', { name: /^Quitar Farol/ })
    .click()
  await expect(owner(page, 'Ilse')).toHaveCount(0)
  await expect(deliver(page)).toHaveText('Entregar 12,50 po')
  await deliver(page).click()
  await expect(dialog(page)).toHaveCount(0)
  expect(sent[0]!.gold).toEqual({ lines: [{ character_id: catoId, amount: 12.5 }] })
  await expect(open).not.toContainText('Carrito')
})

test('an answer that never came: nothing changes, and after a reload it is the same delivery', async ({
  page,
}, info) => {
  const { sent, done, failNext } = await table(page)
  await page.goto(home)
  const open = page.getByRole('button', { name: /^Repartir botín/ })
  await open.click()
  await thing(page, /^Farol/).click()
  await seeCart(page)
  failNext({ lost: true }, { lost: true })
  await deliver(page).click()
  await expect(dialog(page).getByRole('alert')).toContainText('No se pudo confirmar la entrega')
  await expect(dialog(page).getByRole('alert')).toBeFocused()
  await expect(dialog(page).getByRole('textbox', { name: /^Farol/ })).toBeDisabled()
  await expect(dialog(page).getByRole('button', { name: 'Vaciar el carrito' })).toBeDisabled()
  await audit(page, info, 'lost', dialog(page))
  await page.reload()
  await open.click()
  await expect(deliver(page)).toHaveText('Reintentar')
  await deliver(page).click()
  await expect(dialog(page).getByRole('alert')).toContainText('No se pudo confirmar')
  await expect(deliver(page)).toHaveText('Reintentar')
  await deliver(page).click()
  await expect(dialog(page)).toHaveCount(0)
  expect(sent).toHaveLength(3)
  expect(done.size).toBe(1)
  await expect(open).not.toContainText('Carrito')
})

test('a refusal keeps the cart and says what to do', async ({ page, context }) => {
  const { sent, failNext } = await table(page)
  await page.goto(`${home}?do=loot`)
  await expect(page).not.toHaveURL(/do=loot/)
  await thing(page, /^Farol/).click()
  await seeCart(page)
  failNext(
    { message: 'Stash full' },
    { message: 'Insufficient quantity' },
    { message: 'Odd', code: 'XX000' },
  )
  await deliver(page).click()
  await expect(dialog(page).getByRole('alert')).toContainText('El alijo está lleno')
  await expect(deliver(page)).toBeDisabled()
  await dialog(page)
    .getByRole('button', { name: /uno más$/ })
    .click()
  await expect(dialog(page).getByRole('alert')).toHaveCount(0)
  await deliver(page).click()
  await expect(dialog(page).getByRole('alert')).toContainText('ya no hay tanto')
  await dialog(page)
    .getByRole('button', { name: /uno menos$/ })
    .click()
  await deliver(page).click()
  await expect(dialog(page).getByRole('alert')).toContainText('No se ha entregado nada')
  await context.setOffline(true)
  await deliver(page).click()
  await expect(dialog(page).getByRole('alert')).toContainText('Sin conexión')
  await context.setOffline(false)
  expect(sent).toHaveLength(3)
  await deliver(page).click()
  await expect(dialog(page)).toHaveCount(0)
  // The same delivery asked again keeps its id; a changed one has another.
  expect(new Set(sent.map((one) => one.request_id)).size).toBe(3)
})

test('a batch joins the cart with its destinations, and what is new can be saved as one', async ({
  page,
}) => {
  const { sent, ids } = await table(page)
  await page.route('**/rpc/list_loot_batches', (route) =>
    route.fulfill({
      json: [
        {
          id: crypto.randomUUID(),
          name: 'Cofre del faro',
          allocations: [
            { character_id: beaId, definition_id: ids.potionOfHealing, quantity: 2 },
            { stash: true, definition_id: ids.torch, quantity: 4 },
          ],
        },
      ],
    }),
  )
  await page.goto(`${home}?do=loot`)
  await face(page, 'Ilse').click()
  await thing(page, /^Poción/).click()
  await dialog(page).getByRole('button', { name: 'Usar un lote guardado' }).click()
  await handOff(page)
  await dialog(page).getByRole('button', { name: 'Cofre del faro', exact: true }).click()
  await expect(deliver(page)).toHaveText('Entregar 7 cosas')
  await expect(owner(page, 'Ilse').getByRole('textbox')).toHaveValue('3')
  await dialog(page).getByRole('checkbox', { name: 'Guardarlo también como lote' }).check()
  await expect(deliver(page)).toBeDisabled()
  await dialog(page).getByRole('textbox', { name: 'Nombre del lote' }).fill('Segundo cofre')
  await deliver(page).click()
  await expect(dialog(page)).toHaveCount(0)
  expect(sent[0]!.batch_name).toBe('Segundo cofre')
})

test('the keyboard: whom, what, one step back at a time, and back where it was', async ({
  page,
}) => {
  await table(page)
  await page.goto(home)
  const open = page.getByRole('button', { name: /^Repartir botín/ })
  await open.focus()
  await page.keyboard.press('Enter')
  await expect(dialog(page)).toBeVisible()
  await face(page, 'Tomás').focus()
  await page.keyboard.press('Space')
  await expect(face(page, 'Tomás')).toHaveAttribute('aria-pressed', 'true')
  await thing(page, /^Escudo/).focus()
  await page.keyboard.press('Enter')
  await expect(thing(page, /^Escudo/)).toContainText('Tomás 1')
  await expect(thing(page, /^Escudo/)).toBeFocused()
  await thing(page, /^Oro/).focus()
  await page.keyboard.press('Enter')
  await expect(total(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(total(page)).toHaveCount(0)
  await expect(dialog(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await expect(open).toBeFocused()
})

test('who has not come is said, and gets things and gold', async ({ page }, info) => {
  const { sent } = await table(page)
  await page.goto(`${home}?do=loot`)
  await dialog(page).locator('.cart-to').getByRole('button', { name: /^Sael/ }).click()
  await thing(page, /^Arco/).click()
  await toGold(page)
  // Out of a total they only get a part when marked.
  await expect(
    dialog(page).getByRole('checkbox', { name: 'Entra en el reparto: Sael' }),
  ).not.toBeChecked()
  await dialog(page).getByRole('checkbox', { name: 'Entra en el reparto: Sael' }).check()
  await total(page).fill('40')
  await expect(amount(page, 'Sael')).toHaveValue('10')
  await page.keyboard.press('Enter')
  await expect(owner(page, 'Sael')).toContainText('No ha venido')
  await audit(page, info, 'away', dialog(page))
  await deliver(page).click()
  await expect(dialog(page)).toHaveCount(0)
  expect(sent[0]!.allocations).toMatchObject([{ character_id: saelId }])
  expect(sent[0]!.gold!.lines).toHaveLength(4)
})

for (const width of [390, 360])
  test(`at 150% text and ${width} px everything has room`, async ({ page }, info) => {
    test.skip(!info.project.name.endsWith('mobile'))
    await page.setViewportSize({ width, height: 740 })
    await table(page, { stash: { torch: 6 } })
    await page.goto(`${home}?do=loot`)
    await page.addStyleTag({ content: 'html { font-size: 150% !important; }' })
    await face(page, 'Ilse').click()
    await thing(page, /^Poción/).click()
    await audit(page, info, `large-pick-${width}`, dialog(page))
    // The list keeps room for two things at least.
    const list = (await dialog(page).locator('.cart-scroll').boundingBox())!
    expect(list.height).toBeGreaterThan(130)
    await toGold(page)
    await total(page).fill('125')
    await audit(page, info, `large-gold-${width}`, dialog(page))
    await page.keyboard.press('Enter')
    await audit(page, info, `large-cart-${width}`, dialog(page))
  })

test('Grupo ends with the stash, and Inventario starts with it', async ({ page }, info) => {
  await table(page, { stash: { torch: 6, lantern: 1 } })
  await page.goto(`${home}/party`)
  const line = page.getByRole('link', { name: /^Alijo/ })
  await expect(line).toContainText('2 cosas distintas')
  await expect(line).toContainText('146 po')
  await line.scrollIntoViewIfNeeded()
  await audit(page, info, 'party', line)
  await line.click()
  await expect(page).toHaveURL(/inventory\?view=stash/)
  await page.goto(`${home}/inventory`)
  const roster = page.getByRole('group', { name: 'Personajes' })
  await expect(roster.getByRole('button').first()).toHaveText('Alijo')
  await expect(roster.getByRole('button', { name: 'Alijo' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  // The views are of a character: none without one.
  await expect(page.getByRole('radiogroup')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Alijo' })).toBeVisible()
  await audit(page, info, 'inventory-stash', roster)
  // RYT-292: what everybody wears is beside it, and then each character.
  await expect(roster.getByRole('button').nth(1)).toHaveText('Equipo')
  await roster.getByRole('button').nth(2).click()
  await expect(page.getByRole('radio', { name: 'Mochila' })).toBeChecked()
  await expect(page.getByRole('radio', { name: 'Alijo' })).toHaveCount(0)
  await audit(page, info, 'inventory-character', roster)
  await roster.getByRole('button', { name: 'Alijo' }).click()
  await expect(page.getByRole('heading', { name: 'Alijo' })).toBeVisible()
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
  test(`${language} no word breaks in two at 360, at 100% nor at 150% text`, async ({
    page,
  }, info) => {
    test.skip(!info.project.name.endsWith('mobile'), 'A phone')
    await narrowPhone(page, 800)
    await wear(page, language, 'dark')
    const { fixture, ids } = await table(page)
    const base = fixture.inventory.definitions.find((entry) => entry.id === ids.lantern)!
    const things = longestNames(language, 60).map((name) => ({
      ...base,
      id: crypto.randomUUID(),
      name,
    }))
    fixture.inventory.definitions.push(...things)
    await page.route('**/rpc/list_loot_batches', (route) =>
      route.fulfill({
        json: [
          {
            id: crypto.randomUUID(),
            name: 'SRD',
            allocations: things.map(({ id }) => ({
              stash: true,
              definition_id: id,
              quantity: 1000,
            })),
          },
        ],
      }),
    )
    await page.goto(`${home}?do=loot`)
    await dialog(page)
      .getByRole('button', {
        name: language === 'es' ? 'Usar un lote guardado' : 'Use a saved batch',
      })
      .click()
    await dialog(page).getByRole('button', { name: 'SRD', exact: true }).click()
    const names = dialog(page).locator('.cart-line-name')
    await expect(names).toHaveCount(60)
    for (const size of ['100%', '150%']) {
      await page.evaluate((size) => (document.documentElement.style.fontSize = size), size)
      expect(await brokenWords(names), size).toEqual([])
      // Nor is anything cut: the amount's four digits and its keys are whole inside the view.
      expect(
        await dialog(page)
          .locator('.cart-line')
          .evaluateAll((lines) =>
            lines
              .filter((line) => {
                const input = line.querySelector('input')!
                const edge = Math.max(
                  ...[...line.querySelectorAll('*')].map((x) => x.getBoundingClientRect().right),
                )
                return edge > innerWidth || input.scrollWidth > input.clientWidth + 1
              })
              .map((line) => line.textContent),
          ),
        size,
      ).toEqual([])
    }
    await audit(page, info, `long-names-${language}`, dialog(page))
  })

test('the second tap of a double tap never delivers', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('mobile'), 'The two keys share a place on a phone')
  const { sent } = await table(page)
  await page.goto(`${home}?do=loot`)
  await thing(page, /^Farol/).click()
  const at = (await dialog(page).getByRole('button', { name: 'Ver el carrito' }).boundingBox())!
  const [x, y] = [at.x + at.width / 2, at.y + at.height / 2]
  await handOff(page)
  await page.mouse.click(x, y)
  await page.waitForTimeout(150)
  await page.mouse.click(x, y)
  await page.waitForTimeout(400)
  expect(sent).toHaveLength(0)
  await expect(deliver(page)).toBeVisible()
  // Two taps on a thing are two of it.
  await dialog(page).getByRole('button', { name: 'Volver' }).click()
  await thing(page, /^Farol/).dblclick()
  await expect(thing(page, /^Farol/)).toContainText('Alijo 3')
})

test('with one character only, everything is for them', async ({ page }) => {
  const { sent } = await table(page, { people: group.slice(0, 1) })
  await page.goto(`${home}?do=loot`)
  await expect(face(page, 'Bruna')).toHaveAttribute('aria-pressed', 'true')
  await thing(page, /^Farol/).click()
  await toGold(page)
  await total(page).fill('40')
  await page.keyboard.press('Enter')
  await deliver(page).click()
  await expect(dialog(page)).toHaveCount(0)
  expect(sent[0]).toMatchObject({
    allocations: [{ character_id: characterId }],
    gold: { lines: [{ character_id: characterId, amount: 40 }] },
  })
})

test('a storeroom that cannot be read says so, and gold still goes out', async ({ page }) => {
  const { sent } = await table(page)
  let fails = true
  await page.route('**/rest/v1/item_definitions?*', (route) =>
    fails ? route.fulfill({ status: 400, json: { message: 'no' } }) : route.fallback(),
  )
  await page.goto(`${home}?do=loot`)
  const retry = dialog(page).getByRole('button', { name: 'Reintentar' })
  await expect(retry).toBeVisible({ timeout: 20_000 })
  await toGold(page)
  await amount(page, 'Ilse').fill('7')
  await page.keyboard.press('Enter')
  await expect(deliver(page)).toBeEnabled()
  if (phone(page)) await dialog(page).getByRole('button', { name: 'Volver' }).click()
  fails = false
  await retry.click()
  await expect(thing(page, /^Farol/)).toBeVisible()
  await seeCart(page)
  await deliver(page).click()
  await expect(dialog(page)).toHaveCount(0)
  expect(sent[0]!.gold).toEqual({ lines: [{ character_id: beaId, amount: 7 }] })
})

test('what the Forge proposes is for whoever is marked, and "Repartir entre varios" brings its item first', async ({
  page,
}) => {
  const { ids } = await table(page)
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
  const result = { items: [{ item_id: ids.potionOfHealing, quantity: 3 }], note: 'Lo del faro.' }
  await page.route(/\/functions\/v1\/ai(-pre)?$/, (route) =>
    route.request().method() === 'OPTIONS'
      ? route.fulfill({ status: 204 })
      : route.fulfill({
          headers: { 'content-type': 'text/event-stream' },
          body: `event: done\ndata: ${JSON.stringify({ result, costUsd: 0.02 })}\n\n`,
        }),
  )
  await page.goto(`${home}/members?panel=items&do=loot`)
  await face(page, 'Ilse').click()
  await dialog(page).getByRole('button', { name: 'Proponer botín' }).click()
  await dialog(page).getByRole('button', { name: 'Proponer', exact: true }).click()
  await dialog(page).locator('.afg-proposal').getByRole('button', { name: /^Usar/ }).click()
  await expect(thing(page, /^Poción/)).toContainText('Ilse 3')
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await page
    .locator('.store-row')
    .filter({ hasText: 'Farol de niebla' })
    .getByRole('button')
    .click()
  const sheet = page.getByRole('dialog').or(page.locator('#store-pane'))
  await sheet.getByRole('button', { name: 'Dar', exact: true }).click()
  await handOff(page)
  await sheet.getByRole('button', { name: 'Repartir entre varios' }).click()
  await expect(dialog(page).locator('.cart-rows .rows-name').nth(1)).toHaveText('Farol de niebla')
})

test('the same cart in two tabs is delivered once', async ({ page, context }) => {
  const { sent } = await table(page)
  await page.goto(`${home}?do=loot`)
  await toGold(page)
  await amount(page, 'Ilse').fill('7')
  await page.keyboard.press('Enter')
  await expect(deliver(page)).toBeEnabled()
  // The other tab sends it and gets no answer: it is kept beside the cart.
  const other = await context.newPage()
  const { sent: theirs, failNext: failTheirs } = await table(other)
  await other.goto(`${home}?do=loot`)
  await seeCart(other)
  failTheirs({ lost: true })
  await deliver(other).click()
  await expect(dialog(other).getByRole('alert')).toContainText('No se pudo confirmar')
  await deliver(page).click()
  await expect(deliver(page)).toHaveText('Reintentar')
  expect(sent).toHaveLength(0)
  await deliver(page).click()
  await expect(dialog(page)).toHaveCount(0)
  expect(sent.map((one) => one.request_id)).toEqual(theirs.map((one) => one.request_id))
})

/** Where the keyboard is: never on the page itself. */
const kept = (page: Page) =>
  expect
    .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]'))))
    .toBe(true)

test('Back goes one step at a time, and leaves the page only from the page', async ({ page }) => {
  await table(page)
  await page.goto(`${home}/party`)
  await page.goto(home)
  await page.getByRole('button', { name: /^Repartir botín/ }).click()
  await thing(page, /^Farol/).click()
  for (let turn = 0; turn < 2; turn++) {
    await handOff(page)
    await toGold(page)
    await expect(total(page)).toBeVisible()
    await page.goBack()
    await expect(total(page)).toHaveCount(0)
    await expect(thing(page, /^Farol/)).toBeVisible()
  }
  await dialog(page).getByRole('button', { name: 'Usar un lote guardado' }).click()
  await expect(dialog(page).getByText('No hay lotes guardados.')).toBeVisible()
  await page.goBack()
  await expect(thing(page, /^Farol/)).toBeVisible()
  await page.goBack()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`${campaignId}/?$`))
  await page.goBack()
  await expect(page).toHaveURL(/party$/)
})

test('gold being written is never left behind', async ({ page }, info) => {
  const { sent } = await table(page)
  await page.goto(`${home}?do=loot`)
  await thing(page, /^Farol/).click()
  await toGold(page)
  await total(page).fill('126')
  if (!phone(page)) {
    // The cart is in sight, and waits for it.
    await expect(deliver(page)).toBeDisabled()
    await expect(dialog(page).getByText(/^Echa el oro al carrito/)).toBeVisible()
    await audit(page, info, 'writing', dialog(page))
  }
  // Looking at something else does not lose it, and the row says it waits.
  await page.keyboard.press('Escape')
  await expect(thing(page, /^Oro/)).toContainText('126 po sin echar al carrito')
  await toGold(page)
  await expect(total(page)).toHaveValue(/^126/)
  await expect(amount(page, 'Bruna')).toHaveValue('42')
  await page.keyboard.press('Enter')
  await deliver(page).click()
  await expect(dialog(page)).toHaveCount(0)
  expect(sent[0]!.gold!.lines).toHaveLength(3)
})

test('the keyboard stays in the cart when what it pressed goes away', async ({ page }) => {
  await table(page)
  await page.goto(`${home}?do=loot`)
  await thing(page, /^Farol/).click()
  await thing(page, /^Cuerda/).click()
  await seeCart(page)
  await handOff(page)
  await dialog(page)
    .getByRole('button', { name: /^Quitar Farol/ })
    .click()
  // The line that comes in its place.
  await expect(dialog(page).getByRole('button', { name: /^Quitar Cuerda/ })).toBeFocused()
  await dialog(page).getByRole('button', { name: 'Vaciar el carrito' }).click()
  await expect(dialog(page).getByRole('button', { name: 'Recuperarlo' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(deliver(page)).toBeVisible()
  await kept(page)
  await dialog(page)
    .getByRole('button', { name: /^Quitar Cuerda/ })
    .click()
  await expect(dialog(page).getByText('No hay nada en el carrito.')).toBeFocused()
})

test('with no characters, the way to Grupo leaves the cart behind', async ({ page }) => {
  await table(page, { people: [] })
  await page.goto(`${home}?do=loot`)
  await dialog(page).getByRole('link', { name: 'Grupo' }).click()
  await expect(page).toHaveURL(/party$/)
  await expect(dialog(page)).toHaveCount(0)
})

for (const width of [390, 360])
  test(`at 150% and ${width} px what is in the cart is read beside its key`, async ({
    page,
  }, info) => {
    test.skip(!info.project.name.endsWith('mobile'), 'A phone')
    await page.setViewportSize({ width, height: 740 })
    await table(page)
    await page.goto(`${home}?do=loot`)
    await page.addStyleTag({ content: 'html { font-size: 150% !important; }' })
    await thing(page, /^Farol/).click()
    await toGold(page)
    await total(page).fill('1234')
    await page.keyboard.press('Enter')
    await dialog(page).getByRole('button', { name: 'Volver' }).click()
    const words = (await dialog(page).locator('.cart-bar-words').boundingBox())!
    const key = (await dialog(page).getByRole('button', { name: 'Ver el carrito' }).boundingBox())!
    expect(words.x + words.width <= key.x + 1 || words.y + words.height <= key.y + 1).toBe(true)
    expect(
      await dialog(page)
        .locator('.cart-bar-words')
        .evaluate((node) => node.scrollWidth <= node.clientWidth),
    ).toBe(true)
  })
