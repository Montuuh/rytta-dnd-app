import { expect, test, type Page, type TestInfo } from '@playwright/test'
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
