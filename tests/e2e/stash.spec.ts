import { expect, test, type Page, type TestInfo } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import {
  beaId,
  campaignId,
  catoId,
  characterId,
  identityFixture,
  peerId,
} from './fixtures/identity.ts'
import {
  capture,
  expectNamesHoldText,
  expectTouchTargets,
  limitMatrix,
  placeholderRoom,
} from './fixtures/audit.ts'
import { enterPlayerView } from './fixtures/player-view.ts'
import { realtimeFixture } from './fixtures/realtime.ts'
import { shopsFixture } from './fixtures/shops.ts'
import { localPaintings, stashFixture } from './fixtures/stash.ts'

/** RYT-265: the group's stash, the fourth view of Inventario. */
const inventory = `./campaign/${campaignId}/inventory`
const stashUrl = `${inventory}?view=stash`

/** Laid down in this order, so the last is the first on the table. */
const things = [
  { key: 'shield', name: 'Escudo de roble', category: 'shield', n: 1 },
  { key: 'torch', name: 'Antorcha', category: 'gear', n: 6 },
  { key: 'rope', name: 'Cuerda de cáñamo', category: 'gear', n: 1 },
  { key: 'potionOfHealing', name: 'Poción roja', category: 'consumable', n: 3 },
] as const
type Key = (typeof things)[number]['key']

async function table(
  page: Page,
  options: Parameters<typeof identityFixture>[1] = {},
  { empty = false, gold = 146 } = {},
) {
  const fixture = await identityFixture(page, {
    player: true,
    party: true,
    sheet: 'complete',
    inventory: true,
    ...options,
  })
  await localPaintings(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const stash = stashFixture(page)
  const ids = {} as Record<Key, string>
  const define = (name: string, extra: Record<string, unknown> = {}) => {
    const definition = {
      ...fixture.inventory.definitions[0]!,
      id: crypto.randomUUID(),
      name,
      description: '',
      translations: null,
      rarity: 'common',
      properties: {},
      value_gp: 5,
      ...extra,
    }
    fixture.inventory.definitions.push(definition as never)
    return definition.id
  }
  if (!empty)
    for (const { key, name, category, n } of things) {
      ids[key] = define(name, { basic_key: key, category })
      stash.put(ids[key], n)
    }
  stash.setGold(empty ? 0 : gold)
  const held = (id: string, of = characterId) =>
    fixture.inventory.stacks
      .filter((stack) => stack.character_id === of && stack.definition_id === id)
      .reduce((sum, stack) => sum + stack.quantity, 0)
  return { fixture, stash, ids, define, held }
}

const thing = (page: Page, name: string | RegExp) =>
  page.locator('.stash-table').getByRole('button', { name })
const sheet = (page: Page) => page.getByRole('dialog')
const notice = (page: Page) => page.locator('.stash-notice')
const moves = (page: Page) => page.locator('.stash-journal .stash-move')

async function audit(page: Page, info: TestInfo, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await expectTouchTargets(
    page,
    'main button:visible, main label.portrait-edit:visible, [role="dialog"] button:visible, label.stash-person:visible',
  )
  await expectNamesHoldText(page, '.stash-view, [role="dialog"]')
  await capture(page, info.outputPath(`${name}.png`))
}

for (const [language, scheme] of [
  ['es', 'dark'],
  ['es', 'light'],
  ['en', 'dark'],
  ['en', 'light'],
] as const)
  test(`${language} ${scheme} the table, a thing, the purse and sharing`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && scheme === 'dark')
    await page.addInitScript(
      ({ language, scheme }) => {
        localStorage.setItem('rytta-language', language)
        localStorage.setItem('rytta-color-scheme', scheme)
      },
      { language, scheme },
    )
    const es = language === 'es'
    const { stash, ids } = await table(page)
    stash.past({ kind: 'took', character_id: beaId, definition_id: ids.torch, quantity: 2 }, 3)
    stash.past({ kind: 'gold_loot', by_dm: 'Olga', gold: 120 }, 70)
    await page.goto(inventory)
    await page
      .locator('.view-switch')
      .getByText(es ? 'Alijo' : 'Stash', { exact: true })
      .click()
    await expect(thing(page, /^Antorcha/)).toContainText(es ? 'Bea cogió 2' : 'Bea took 2')
    await expect(thing(page, es ? 'Bolsa del alijo, 146 po' : 'Stash purse, 146 gp')).toBeVisible()
    await expect(moves(page)).toHaveCount(1)
    await audit(page, info, `table-${language}-${scheme}`)
    await thing(page, /^Poción roja/).click()
    await expect(sheet(page)).toContainText(es ? 'Hay 3' : '3 here')
    // A Player never sees a price, not even an empty one.
    await expect(sheet(page)).not.toContainText(es ? 'Valor' : 'Value')
    await audit(page, info, `thing-${language}-${scheme}`)
    await page.keyboard.press('Escape')
    await expect(thing(page, /^Poción roja/)).toBeFocused()
    await thing(page, /146/).click()
    await expect(sheet(page).locator('.stash-move')).toContainText(
      es ? 'Olga dejó oro' : 'Olga left gold',
    )
    await audit(page, info, `purse-${language}-${scheme}`)
    await sheet(page)
      .getByRole('button', { name: es ? 'Repartir' : 'Share out' })
      .click()
    await expect(sheet(page).getByRole('button', { pressed: true })).toHaveCount(3)
    await audit(page, info, `share-${language}-${scheme}`)
  })

test('a link to the stash opens it also from another view of the page', async ({ page }) => {
  await table(page)
  await page.goto(inventory)
  await expect(page.locator('.satchel-grid')).toBeVisible()
  // As a link of the app does: the router hears of a new entry.
  const follow = (key: string) =>
    page.evaluate(
      ({ key, url }) => {
        history.pushState({ key, usr: null, idx: 1 }, '', url)
        dispatchEvent(new PopStateEvent('popstate', { state: history.state }))
      },
      { key, url: `${new URL(page.url()).pathname}?view=stash` },
    )
  await follow('first')
  await expect(thing(page, /^Cuerda/)).toBeVisible()
  await page.locator('.view-switch').getByText('Mochila', { exact: true }).click()
  await expect(page.locator('.stash-table')).toHaveCount(0)
  await follow('second')
  await expect(thing(page, /^Cuerda/)).toBeVisible()
})

test('takes two of three, and gives them back from the notice', async ({ page }) => {
  const { stash, ids, held } = await table(page)
  await page.goto(stashUrl)
  await thing(page, 'Poción roja, cantidad 3, Común').click()
  await sheet(page).getByRole('button', { name: 'Cantidad: uno más' }).click()
  await sheet(page).getByRole('button', { name: 'Coger 2 de 3' }).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(notice(page)).toContainText('Has cogido Poción roja ×2')
  await expect(thing(page, 'Poción roja, cantidad 1, Común')).toBeFocused()
  await expect(moves(page).first()).toContainText('Cogiste Poción roja ×2')
  expect(held(ids.potionOfHealing)).toBe(2)
  await notice(page).getByRole('button', { name: 'Devolver' }).click()
  await expect(notice(page)).toContainText('Has devuelto Poción roja ×2')
  await expect(thing(page, 'Poción roja, cantidad 3, Común')).toBeVisible()
  expect(held(ids.potionOfHealing)).toBe(0)
  expect(stash.sent('take_from_stash')).toHaveLength(1)
})

test('gives back from the movements only what is left of it', async ({ page }) => {
  const { fixture, ids, held } = await table(page)
  await page.goto(stashUrl)
  await thing(page, /^Poción roja/).click()
  await sheet(page).getByRole('button', { name: 'Cantidad: uno más' }).click()
  await sheet(page).getByRole('button', { name: 'Coger 2 de 3' }).click()
  await notice(page).getByRole('button', { name: 'Ocultar aviso' }).click()
  // One was drunk on another device.
  fixture.inventory.stacks.find((s) => s.definition_id === ids.potionOfHealing)!.quantity = 1
  await page.reload()
  const back = moves(page).getByRole('button', { name: 'Devolver 1: Poción roja ×2' })
  await expect(back).toHaveText('Devolver 1')
  await back.click()
  await expect(notice(page)).toContainText('Has devuelto Poción roja')
  await expect(back).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Movimientos' })).toBeFocused()
  expect(held(ids.potionOfHealing)).toBe(0)
})

test('what one takes and leaves reads so in the Bitácora, without an undo', async ({ page }) => {
  await table(page)
  await page.goto(stashUrl)
  await thing(page, /^Cuerda/).click()
  await sheet(page).getByRole('button', { name: 'Coger', exact: true }).click()
  await notice(page).getByRole('button', { name: 'Devolver' }).click()
  await expect(notice(page)).toContainText('Has devuelto')
  await page.locator('.view-switch').getByText('Bitácora', { exact: true }).click()
  await expect(page.locator('.ledger-entry').nth(0)).toContainText(
    'Tú: deja 1 × Cuerda de cáñamo en el alijo',
  )
  await expect(page.locator('.ledger-entry').nth(1)).toContainText(
    'Tú: coge 1 × Cuerda de cáñamo del alijo',
  )
  await expect(page.locator('.ledger-entry button')).toHaveCount(0)
})

test('somebody faster: the open sheet follows the signal', async ({ page }) => {
  const realtime = await realtimeFixture(page)
  const { stash, ids } = await table(page)
  const takes = (quantity: number) => {
    stash.as(peerId, 'take_from_stash', {
      target_character: beaId,
      lines: [{ lot_id: stash.lotOf(ids.potionOfHealing).id, quantity }],
    })
    expect(realtime.push('stash_signals', stash.signal(campaignId))).toBeGreaterThan(0)
  }
  await page.goto(stashUrl)
  await thing(page, /^Poción roja/).click()
  await sheet(page).getByRole('button', { name: 'Cantidad: uno más' }).click()
  await sheet(page).getByRole('button', { name: 'Cantidad: uno más' }).click()
  await expect(sheet(page).getByRole('button', { name: 'Coger 3 de 3' })).toBeVisible()
  takes(2)
  await expect(sheet(page)).toContainText('Solo queda 1')
  await expect(sheet(page).getByRole('button', { name: 'Coger', exact: true })).toBeVisible()
  takes(1)
  await expect(sheet(page)).toContainText('Bea lo ha cogido.')
  await expect(sheet(page).getByRole('button', { name: /^Coger/ })).toHaveCount(0)
  await expect(sheet(page).getByRole('button', { name: 'Cerrar' }).last()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(thing(page, /^Cuerda/)).toBeFocused()
})

test('somebody faster: a refusal ends in the same place, and nothing moves', async ({ page }) => {
  const { stash, ids, held } = await table(page)
  await page.goto(stashUrl)
  await thing(page, /^Cuerda/).click()
  stash.as(peerId, 'take_from_stash', {
    target_character: beaId,
    lines: [{ lot_id: stash.lotOf(ids.rope).id, quantity: 1 }],
  })
  await sheet(page).getByRole('button', { name: 'Coger', exact: true }).click()
  await expect(sheet(page)).toContainText('Bea lo ha cogido.')
  await expect(sheet(page).getByRole('alert')).toHaveCount(0)
  expect(held(ids.rope)).toBe(0)
  expect(held(ids.rope, beaId)).toBe(1)
})

test('a second press on a slow line takes once', async ({ page }) => {
  const { stash, ids, held } = await table(page)
  stash.delay('take_from_stash', 700)
  await page.goto(stashUrl)
  await thing(page, /^Antorcha/).click()
  await sheet(page)
    .getByRole('button', { name: 'Coger 1 de 6' })
    .evaluate((button: HTMLElement) => {
      button.click()
      button.click()
    })
  const busy = sheet(page).getByRole('button', { name: 'Cogiendo…' })
  await expect(busy).toHaveAttribute('aria-disabled', 'true')
  await busy.click({ force: true })
  await expect(notice(page)).toContainText('Has cogido Antorcha')
  expect(stash.sent('take_from_stash')).toHaveLength(1)
  expect(held(ids.torch)).toBe(1)
})

test('an answer that never came is asked again with the same request', async ({ page }) => {
  const { stash, ids, held } = await table(page)
  stash.fail('take_from_stash', { lost: true })
  await page.goto(stashUrl)
  await thing(page, /^Cuerda/).click()
  await sheet(page).getByRole('button', { name: 'Coger', exact: true }).click()
  await expect(sheet(page).getByRole('alert')).toContainText('no se hará dos veces')
  await sheet(page).getByRole('button', { name: 'Reintentar' }).click()
  await expect(notice(page)).toContainText('Has cogido Cuerda de cáñamo')
  const [first, second] = stash.sent('take_from_stash')
  expect(second!.body.request_id).toBe(first!.body.request_id)
  expect(held(ids.rope)).toBe(1)
})

test('without connection it stays in sight and a write says nothing was moved', async ({
  page,
  context,
}) => {
  const { stash } = await table(page)
  await page.goto(stashUrl)
  await thing(page, /^Cuerda/).click()
  await context.setOffline(true)
  await sheet(page).getByRole('button', { name: 'Coger', exact: true }).click()
  await expect(sheet(page).getByRole('alert')).toHaveText('Sin conexión: no se ha movido nada.')
  expect(stash.sent('take_from_stash')).toHaveLength(0)
  await context.setOffline(false)
  await sheet(page).getByRole('button', { name: 'Coger', exact: true }).click()
  await expect(notice(page)).toContainText('Has cogido Cuerda')
})

test('leaves something of the satchel, with the note said before', async ({ page }, info) => {
  const { fixture, stash } = await table(page, {}, { empty: true })
  const potion = fixture.inventory.stacks.find((stack) => stack.quantity === 3)!
  Object.assign(potion, { notes: 'La de color raro' })
  await page.goto(inventory)
  await page.getByRole('button', { name: /^Poción de curación/ }).click()
  const row = sheet(page).getByRole('button', { name: 'Dejar en el alijo' })
  await expect(row).toHaveAttribute('aria-expanded', 'false')
  await row.click()
  await expect(sheet(page)).toContainText('La nota va con el objeto y la leerá el grupo.')
  await expect(sheet(page).getByRole('textbox', { name: 'Cantidad' })).toBeFocused()
  await sheet(page).getByRole('button', { name: 'Cantidad: uno más' }).click()
  await audit(page, info, 'leave-row')
  // One panel at a time.
  await sheet(page).getByRole('button', { name: 'Descartar…' }).last().click()
  await expect(row).toHaveAttribute('aria-expanded', 'false')
  await row.click()
  await sheet(page).getByRole('button', { name: 'Dejar 2 en el alijo' }).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(notice(page)).toContainText('Has dejado Poción de curación ×2 en el alijo')
  await page.getByRole('button', { name: 'Ver el alijo' }).click()
  await thing(page, /^Poción de curación, cantidad 2/).click()
  await expect(sheet(page)).toContainText('La de color raro')
  expect(stash.sent('leave_in_stash')).toHaveLength(1)
})

test('one unit without a note goes at once; what is worn cannot be left', async ({ page }) => {
  const { stash } = await table(page, {}, { empty: true })
  await page.goto(inventory)
  await page.getByRole('button', { name: /^Espada larga/ }).click()
  await sheet(page).getByRole('button', { name: 'Equipar' }).click()
  await expect(sheet(page)).toHaveCount(0)
  await handMoves(page)
  await page.getByRole('button', { name: /^Escudo, / }).click()
  await handMoves(page)
  await sheet(page).getByRole('button', { name: 'Dejar en el alijo' }).click()
  await expect(notice(page)).toContainText('Has dejado Escudo en el alijo')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await page.getByRole('button', { name: 'Ver el alijo' }).click()
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  await expect(sheet(page).getByRole('button', { name: /^Poción/ })).toBeVisible()
  await expect(sheet(page).getByRole('button', { name: /^Espada larga/ })).toHaveCount(0)
  expect(stash.units()).toBe(1)
})

test('leaves from the table, one thing after another', async ({ page }, info) => {
  const { stash } = await table(page, {}, { empty: true })
  await page.goto(stashUrl)
  await expect(page.getByText('Nada en el alijo')).toBeVisible()
  await audit(page, info, 'empty')
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  await audit(page, info, 'leave-list')
  await sheet(page)
    .getByRole('button', { name: /^Poción de curación/ })
    .click()
  await sheet(page).getByRole('button', { name: 'Cantidad: uno más' }).click()
  await sheet(page).getByRole('button', { name: 'Dejar 2 en el alijo' }).click()
  await expect(sheet(page)).toContainText('Has dejado Poción de curación ×2 en el alijo')
  await expect(
    sheet(page).getByRole('button', { name: /^Poción de curación, cantidad 1/ }),
  ).toBeFocused()
  await sheet(page)
    .getByRole('button', { name: /^Espada larga/ })
    .click()
  await sheet(page).getByRole('button', { name: 'Dejar en el alijo' }).click()
  await expect(sheet(page)).toContainText('Has dejado Espada larga en el alijo')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Dejar algo' })).toBeFocused()
  await expect(thing(page, /^Espada larga/)).toBeVisible()
  await expect(page.getByText('Nada en el alijo')).toHaveCount(0)
  expect(stash.units()).toBe(3)
})

test('puts gold in and takes it out, never more than there is', async ({ page }) => {
  const { stash, fixture } = await table(page)
  await page.goto(stashUrl)
  await thing(page, /146 po/).click()
  await sheet(page).getByRole('button', { name: 'Meter' }).click()
  const field = sheet(page).getByRole('textbox', { name: 'Cuánto oro' })
  await expect(field).toBeFocused()
  await expect(sheet(page)).toContainText('Tienes 25 po')
  await expect(sheet(page).getByRole('button', { name: 'Meter' })).toHaveAttribute(
    'aria-disabled',
    'true',
  )
  await field.fill('300')
  await expect(sheet(page)).toContainText('Solo tienes 25 po')
  await field.fill('10,5')
  await page.keyboard.press('Enter')
  await expect(sheet(page).getByRole('status')).toHaveText('Has metido 10,50 po')
  await expect(sheet(page)).toContainText('156,50 po')
  await expect(sheet(page).getByRole('button', { name: 'Meter' })).toBeFocused()
  await sheet(page).getByRole('button', { name: 'Sacar' }).click()
  await sheet(page).getByRole('textbox', { name: 'Cuánto oro' }).fill('56,5')
  await sheet(page).getByRole('button', { name: 'Sacar 56,50 po' }).click()
  await expect(sheet(page).getByRole('status')).toHaveText('Has sacado 56,50 po')
  await expect(sheet(page).locator('.stash-move').first()).toContainText('Sacaste oro')
  expect(stash.gold()).toBe(100)
  expect(fixture.inventory.stacks.length).toBeGreaterThan(0)
  expect(stash.sent('change_stash_gold').map((call) => call.body.amount)).toEqual([10.5, -56.5])
})

test('shares between who came; who did not is out', async ({ page }) => {
  const { stash } = await table(page, { as: peerId, absent: true, linkedPlayer: true })
  await page.goto(stashUrl)
  await thing(page, /146 po/).click()
  await sheet(page).getByRole('button', { name: 'Repartir' }).click()
  const faces = sheet(page).getByRole('group', { name: 'Quién recibe' })
  await expect(faces.getByRole('button')).toHaveText(['Tú73 po', 'Cato73 po'])
  await expect(faces).toContainText('No ha venido')
  // It divides: there is nothing to say of the rest.
  await expect(sheet(page)).not.toContainText('Se quedan en la bolsa')
  await faces.getByRole('button', { name: /^Cato/ }).click()
  await faces.getByRole('button', { name: /^Tú/ }).click()
  await expect(sheet(page)).toContainText('Elige al menos a una persona.')
  await expect(sheet(page).getByRole('button', { name: 'Repartir', exact: true })).toHaveAttribute(
    'aria-disabled',
    'true',
  )
  await faces.getByRole('button', { name: /^Tú/ }).click()
  await faces.getByRole('button', { name: /^Cato/ }).click()
  // Somebody took from the purse meanwhile: the new figures, and the button again.
  stash.setGold(101)
  await sheet(page).getByRole('button', { name: 'Repartir 146 po' }).click()
  await expect(sheet(page)).toContainText('Ha cambiado el oro de la bolsa.')
  await expect(faces.getByRole('button', { pressed: true })).toHaveText(['Tú50 po', 'Cato50 po'])
  await sheet(page).getByRole('button', { name: 'Repartir 100 po' }).click()
  await expect(notice(page)).toContainText('Has recibido 50 po del alijo')
  await expect(thing(page, 'Bolsa del alijo, 1 po')).toBeFocused()
  expect(stash.sent('share_stash_gold').at(-1)!.body.target_characters).toEqual([beaId, catoId])
})

test('says when it does not reach one each', async ({ page }) => {
  await table(page, {}, { gold: 2 })
  await page.goto(stashUrl)
  await thing(page, /2 po/).click()
  await sheet(page).getByRole('button', { name: 'Repartir' }).click()
  await expect(sheet(page)).toContainText('No llega a 1 po para cada uno.')
})

test('the DM gives to anybody, takes out of the game and hands out', async ({ page }, info) => {
  const { stash, ids, held } = await table(page, {
    player: false,
    linkedPlayer: true,
    absent: true,
    free: ['Guía'],
  })
  await page.goto(stashUrl)
  await expect(thing(page, /^Poción roja/)).toBeVisible()
  // The group's, not a character's: no chips and nobody's purse.
  await expect(page.locator('.camp-roster, .inventory-purse')).toHaveCount(0)
  await thing(page, /^Poción roja/).click()
  await expect(sheet(page)).toContainText('5 po')
  await expect(sheet(page)).toContainText('Elige a quién se lo das.')
  await audit(page, info, 'dm-thing')
  await expect(sheet(page).locator('.stash-person')).toContainText([
    'ArinNo ha venido',
    'Bea',
    'Cato',
    'Guía',
  ])
  await expect(sheet(page).getByText('No ha venido')).toHaveCount(1)
  await sheet(page).getByRole('radio', { name: /^Arin/ }).check({ force: true })
  await sheet(page).getByRole('button', { name: 'Cantidad: uno más' }).click()
  await sheet(page).getByRole('button', { name: 'Dar 2 a Arin' }).click()
  await expect(notice(page)).toContainText('Arin tiene Poción roja ×2')
  await expect(notice(page).getByRole('button', { name: 'Devolver' })).toHaveCount(0)
  await expect(moves(page).first()).toContainText('Olga le dio Poción roja ×2 a Arin')
  expect(held(ids.potionOfHealing)).toBe(2)
  await thing(page, /^Antorcha/).click()
  await sheet(page).getByRole('button', { name: 'Quitar del alijo' }).click()
  await expect(sheet(page)).toContainText('Quitar 1. No se puede deshacer.')
  await sheet(page).getByRole('button', { name: 'Quitar 1' }).click()
  await expect(notice(page)).toContainText('Has quitado Antorcha del alijo')
  expect(stash.sent('remove_from_stash')).toHaveLength(1)
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  await expect(page.getByRole('dialog', { name: 'Repartir botín' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Dejar algo' })).toBeFocused()
})

test('the DM puts gold in from nowhere and shares it without being one of them', async ({
  page,
}) => {
  const { stash } = await table(page, { player: false, linkedPlayer: true, free: ['Guía'] })
  await page.goto(stashUrl)
  await thing(page, /146 po/).click()
  await sheet(page).getByRole('button', { name: 'Meter' }).click()
  await expect(sheet(page)).not.toContainText('Tienes')
  await sheet(page).getByRole('textbox', { name: 'Cuánto oro' }).fill('1000')
  await sheet(page).getByRole('button', { name: 'Meter 1000 po' }).click()
  await expect(sheet(page).getByRole('status')).toHaveText('Has metido 1000 po')
  await handMoves(page)
  expect(stash.sent('change_stash_gold')[0]!.body.target_character).toBeNull()
  await sheet(page).getByRole('button', { name: 'Repartir' }).click()
  await expect(sheet(page)).toHaveAccessibleName('Repartir entre los que han venido')
  await expect(sheet(page).locator('.stash-person')).toHaveCount(3)
  await handMoves(page)
  await sheet(page).getByRole('button', { name: 'Repartir 1146 po' }).click()
  await expect(notice(page)).toContainText('Has repartido 1146 po')
})

test('the Player view is that Player’s, and nothing can be moved from it', async ({ page }) => {
  await table(page, { player: false, linkedPlayer: true })
  await page.goto(stashUrl)
  await expect(thing(page, /^Cuerda/)).toBeVisible()
  await enterPlayerView(page)
  await page.goto(stashUrl)
  if ((await page.locator('.preview-line').count()) === 0) await enterPlayerView(page)
  await page.locator('.view-switch').getByText('Alijo', { exact: true }).click()
  await expect(page.getByRole('button', { name: 'Dejar algo' })).toHaveCount(0)
  await thing(page, /^Cuerda/).click()
  await expect(sheet(page)).toContainText('Hay 1')
  await expect(sheet(page)).not.toContainText('Valor')
  await expect(sheet(page).getByRole('button', { name: /^(Coger|Dar|Quitar)/ })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await thing(page, /146 po/).click()
  await expect(sheet(page).getByRole('button', { name: /^(Meter|Sacar|Repartir)/ })).toHaveCount(0)
})

test('who has not come sees it and touches nothing', async ({ page }, info) => {
  await table(page, { absent: true })
  await page.goto(inventory)
  await expect(page.getByText('Arin no ha venido. Podrá coger cosas cuando vuelva.')).toBeVisible()
  await expect(
    page.getByRole('heading', { name: 'Aún no tienes personaje en esta campaña' }),
  ).toHaveCount(0)
  await expect(page.locator('.view-switch')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Dejar algo' })).toHaveCount(0)
  await audit(page, info, 'absent')
  await thing(page, /^Cuerda/).click()
  await expect(sheet(page).getByRole('button', { name: /^Coger/ })).toHaveCount(0)
  await expect(sheet(page)).toContainText('Arin no ha venido.')
})

test('without a character it says what is needed', async ({ page }, info) => {
  await table(page, { noCharacters: true, party: false })
  await page.goto(inventory)
  await expect(
    page.getByRole('heading', { name: 'Aún no tienes personaje en esta campaña' }),
  ).toBeVisible()
  await expect(page.getByRole('link', { name: 'Ir a Grupo' })).toBeVisible()
  // RYT-269: with things on the table no painting pushes them out of the first screen.
  await expect(page.locator('.empty-page')).toHaveCount(0)
  await expect(thing(page, /^Cuerda/)).toBeInViewport({ ratio: 1 })
  await thing(page, /^Cuerda/).click()
  await expect(sheet(page)).toContainText('Para coger algo necesitas un personaje.')
  await audit(page, info, 'no-character')
})

test('the module off: hidden for a Player, read by the DM with the word', async ({ page }) => {
  await table(page, { player: false, modules: ['party'] })
  await page.goto(stashUrl)
  await expect(thing(page, /^Cuerda/)).toBeVisible()
  await expect(page.getByText('Los jugadores todavía no ven este módulo.')).toBeVisible()
})
test('the module off hides it for a Player', async ({ page }) => {
  const { stash } = await table(page, { modules: ['party'] })
  await page.goto(stashUrl)
  await expect(page.getByText('El DM todavía no ha abierto el inventario')).toBeVisible()
  await expect(page.locator('.stash-table')).toHaveCount(0)
  expect(stash.calls).toHaveLength(0)
})

test('a read that fails says so and tries again', async ({ page }, info) => {
  const { stash } = await table(page)
  stash.fail('get_stash', { times: 2 })
  await page.goto(stashUrl)
  await expect(page.getByRole('alert')).toContainText('No se pudo leer el alijo.')
  await audit(page, info, 'error')
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(thing(page, /^Cuerda/)).toBeVisible()
})

test('three hundred things are looked for by name; long names and other people’s pictures fit', async ({
  page,
}, info) => {
  const { stash, define, ids } = await table(page)
  const long = 'Estandarte ceremonial de la tercera compañía de guardias del puerto viejo de Sal'
  stash.put(ids.rope, 1, { custom_name: 'La cuerda que Bruna no quiere volver a ver nunca más' })
  stash.put(ids.shield, 1, { image_path: `pre/${campaignId}/items/print.webp` })
  stash.put(define(long, { category: 'treasure', icon: 'gem' }))
  for (let n = stash.units(); n < 300; n += 1) stash.put(define(`Reliquia ${n}`))
  let bytes = 0
  page.on('response', async (response) => {
    if (response.url().endsWith('/rpc/get_stash')) bytes = (await response.body()).length
  })
  await page.goto(stashUrl)
  const field = page.getByRole('searchbox', { name: 'Buscar en el alijo' })
  await expect(field).toBeVisible()
  expect(await page.locator('.stash-table .stash-thing').count()).toBeGreaterThan(280)
  expect(bytes).toBeLessThan(400_000)
  await field.fill('cuerda')
  await expect(page.locator('.stash-table .stash-thing[data-thing]')).toHaveCount(2)
  await field.fill('estandarte')
  await thing(page, new RegExp(`^${long}`)).click()
  await expect(sheet(page)).toHaveAccessibleName(long)
  await page.keyboard.press('Escape')
  await field.fill('zzz')
  await expect(page.getByText('Nada coincide con la búsqueda.')).toBeVisible()
  await field.fill('e')
  await audit(page, info, 'many')
})

test('a copy with its own name shows the real one beside it', async ({ page }) => {
  const { stash, ids } = await table(page)
  stash.put(ids.rope, 1, { custom_name: 'La de Bruna', notes: 'Está gastada' })
  await page.goto(stashUrl)
  await thing(page, /^La de Bruna/).click()
  await expect(sheet(page)).toHaveAccessibleName('La de Bruna')
  await expect(sheet(page)).toContainText('Cuerda de cáñamo')
  await expect(sheet(page)).toContainText('Está gastada')
})

test('an own painting melts into the wood; an uploaded picture lies whole', async ({ page }) => {
  const { stash, ids } = await table(page)
  stash.put(ids.shield, 1, { image_path: `pre/${campaignId}/items/print.webp` })
  await page.goto(stashUrl)
  const blend = (name: RegExp) =>
    thing(page, name)
      .first()
      .locator('.thing img')
      .evaluate((image) => getComputedStyle(image).mixBlendMode)
  expect(await blend(/^Cuerda/)).toBe('lighten')
  // The newest shield is the copy with a picture of its own.
  await expect(
    thing(page, /^Escudo/)
      .first()
      .locator('.thing-photo'),
  ).toBeVisible()
  expect(await blend(/^Escudo/)).toBe('normal')
  await thing(page, /^Escudo/)
    .first()
    .click()
  await sheet(page).getByRole('button', { name: 'Ver la imagen de Escudo de roble' }).click()
  await expect(page.locator('.art-window')).toBeVisible()
})

test('more movements are asked for only when wanted', async ({ page }) => {
  const { stash, ids } = await table(page)
  for (let n = 0; n < 45; n += 1)
    stash.past({ kind: 'left', character_id: beaId, definition_id: ids.torch, quantity: 1 }, n + 1)
  await page.goto(stashUrl)
  await expect(moves(page)).toHaveCount(20)
  expect(stash.sent('list_stash_moves')).toHaveLength(0)
  await page.getByRole('button', { name: 'Ver más' }).click()
  await expect(moves(page)).toHaveCount(40)
  await page.getByRole('button', { name: 'Ver más' }).click()
  await expect(moves(page)).toHaveCount(45)
  await expect(page.getByRole('button', { name: 'Ver más' })).toHaveCount(0)
})

test('all of it with the keyboard alone', async ({ page }) => {
  const { ids, held } = await table(page)
  await page.goto(stashUrl)
  await thing(page, /146 po/).focus()
  await page.keyboard.press('Tab')
  await expect(thing(page, /^Poción roja/)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(sheet(page)).toBeVisible()
  await sheet(page).getByRole('textbox', { name: 'Cantidad' }).focus()
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Tab')
  await expect(sheet(page).getByRole('button', { name: 'Coger 3 de 3' })).toBeFocused()
  await page.keyboard.press('Enter')
  // The last of it: the next thing has the keyboard.
  await expect(thing(page, /^Cuerda/)).toBeFocused()
  expect(held(ids.potionOfHealing)).toBe(3)
})

for (const language of ['es', 'en'] as const)
  test(`${language} at 150% the four views and the table still fit`, async ({ page }, info) => {
    await page.addInitScript(
      (language) => localStorage.setItem('rytta-language', language),
      language,
    )
    const { ids, stash } = await table(page)
    stash.past({ kind: 'took', character_id: beaId, definition_id: ids.torch, quantity: 2 }, 3)
    await page.goto(stashUrl)
    await expect(thing(page, /^Poción roja/)).toBeVisible()
    await page.addStyleTag({ content: 'html { font-size: 150%; }' })
    const labels = page.locator('.view-switch .view-switch-label > span')
    await expect(labels).toHaveCount(4)
    for (const label of await labels.all())
      expect(
        await label.evaluate((node) => {
          const box = node.closest('.mantine-SegmentedControl-label')!.getBoundingClientRect()
          const text = node.getBoundingClientRect()
          const line = parseFloat(getComputedStyle(node).lineHeight)
          return text.left >= box.left && text.right <= box.right && text.height < line * 1.6
        }),
      ).toBe(true)
    // One row, whatever the size of the text, with the current view in sight and its mark under it.
    const views = page.locator('.view-switch .mantine-SegmentedControl-label')
    const tops = await views.evaluateAll((all) =>
      all.map((view) => view.getBoundingClientRect().top),
    )
    expect(new Set(tops).size).toBe(1)
    await expect
      .poll(() =>
        page.evaluate(() => {
          const row = document.querySelector('.view-switch')!.getBoundingClientRect()
          const open = document.querySelector('.view-switch label[data-active]')!
          const box = open.getBoundingClientRect()
          const marked = getComputedStyle(open, '::after').height === '5px'
          return marked && box.left >= row.left - 1 && box.right <= row.right + 1
        }),
      )
      .toBe(true)
    await audit(page, info, `large-${language}`)
    await thing(page, /^Poción roja/).click()
    await audit(page, info, `large-thing-${language}`)
    await page.keyboard.press('Escape')
    await thing(page, /146/).click()
    await sheet(page)
      .getByRole('button', { name: language === 'es' ? 'Repartir' : 'Share out' })
      .click()
    await audit(page, info, `large-share-${language}`)
  })

/** Two presses on one spot within half a second are one double tap: a hand that means the second
 * takes longer. */
const handMoves = (page: Page) => page.waitForTimeout(500)

/** Two taps of one hand on the same spot. */
async function tapTwice(
  page: Page,
  name: string | RegExp,
  apart: number,
  within = page.locator('body'),
) {
  const box = (await within.getByRole('button', { name }).first().boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.click(x, y)
  await page.waitForTimeout(apart)
  await page.mouse.click(x, y)
}

test('a write on its way holds its sheet, and what was lost never moves another thing', async ({
  page,
}) => {
  const { stash, ids, held } = await table(page)
  stash.delay('take_from_stash', 1200)
  stash.fail('take_from_stash', { lost: true })
  await page.goto(stashUrl)
  await thing(page, /^Antorcha/).click()
  await sheet(page).getByRole('button', { name: 'Coger 1 de 6' }).click()
  await expect(sheet(page).getByRole('button', { name: 'Cogiendo…' })).toBeVisible()
  // Escape, the cross, Back and the page behind: it waits with the write.
  await page.keyboard.press('Escape')
  // Forced: the browser driver itself would wait for a cross that is marked as waiting.
  await sheet(page).getByRole('button', { name: 'Cerrar' }).click({ force: true })
  await page.goBack()
  await page.mouse.click(5, 5)
  await expect(sheet(page)).toHaveAccessibleName('Antorcha')
  await expect(sheet(page).getByRole('textbox', { name: 'Cantidad' })).toBeDisabled()
  await expect(sheet(page).getByRole('alert')).toContainText('No ha llegado la respuesta')
  await expect(sheet(page).getByRole('textbox', { name: 'Cantidad' })).toBeDisabled()
  // Let go of it: another thing starts clean, with its own request.
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  expect(page.url()).toContain('/inventory')
  stash.delay('take_from_stash', 0)
  await thing(page, /^Escudo/).click()
  await expect(sheet(page).getByRole('alert')).toHaveCount(0)
  await sheet(page).getByRole('button', { name: 'Coger', exact: true }).click()
  await expect(notice(page)).toContainText('Has cogido Escudo de roble')
  expect(held(ids.torch)).toBe(1)
  expect(held(ids.shield)).toBe(1)
})

test('the DM changes neither person nor amount while the answer is not known', async ({ page }) => {
  const { stash, ids, held } = await table(page, { player: false, linkedPlayer: true })
  stash.fail('take_from_stash', { lost: true })
  await page.goto(stashUrl)
  await thing(page, /^Antorcha/).click()
  await sheet(page).getByRole('radio', { name: /^Bea/ }).check({ force: true })
  await sheet(page).getByRole('button', { name: 'Dar 1 a Bea' }).click()
  await expect(sheet(page).getByRole('alert')).toContainText('No ha llegado la respuesta')
  await expect(sheet(page).getByRole('radio', { name: /^Cato/ })).toBeDisabled()
  await expect(sheet(page).getByRole('button', { name: 'Quitar del alijo' })).toHaveAttribute(
    'aria-disabled',
    'true',
  )
  await sheet(page).getByRole('button', { name: 'Reintentar' }).click()
  await expect(notice(page)).toContainText('Bea tiene Antorcha')
  expect(held(ids.torch, beaId)).toBe(1)
  // Given by the DM, nobody took it.
  await expect(thing(page, /^Antorcha/)).toContainText('1 para Bea')
})

test('sharing: the faces wait for the answer too', async ({ page }) => {
  const { stash } = await table(page)
  stash.fail('share_stash_gold', { lost: true })
  await page.goto(stashUrl)
  await thing(page, /146 po/).click()
  await sheet(page).getByRole('button', { name: 'Repartir' }).click()
  await sheet(page).getByRole('button', { name: 'Repartir 144 po' }).click()
  await expect(sheet(page).getByRole('alert')).toContainText('No ha llegado la respuesta')
  await sheet(page).getByRole('button', { name: /^Bea/ }).click({ force: true })
  await expect(sheet(page).getByRole('button', { pressed: true })).toHaveCount(3)
  // The read of after says 2 po: what was pressed stays in sight.
  await expect(sheet(page)).toContainText('146 po')
  await sheet(page).getByRole('button', { name: 'Reintentar' }).click()
  await expect(notice(page)).toContainText('Has recibido 48 po')
  expect(stash.gold()).toBe(2)
})

test('lost, and then without connection: it is still not known, and still the same request', async ({
  page,
  context,
}) => {
  const { stash, ids, held } = await table(page)
  stash.fail('take_from_stash', { lost: true })
  await page.goto(stashUrl)
  await thing(page, /^Antorcha/).click()
  await sheet(page).getByRole('button', { name: 'Coger 1 de 6' }).click()
  await expect(sheet(page).getByRole('alert')).toContainText('No ha llegado la respuesta')
  await context.setOffline(true)
  await sheet(page).getByRole('button', { name: 'Reintentar' }).click()
  await expect(sheet(page).getByRole('alert')).toContainText('No ha llegado la respuesta')
  await expect(sheet(page).getByRole('textbox', { name: 'Cantidad' })).toBeDisabled()
  await context.setOffline(false)
  await sheet(page).getByRole('button', { name: 'Reintentar' }).click()
  await expect(notice(page)).toContainText('Has cogido Antorcha')
  expect(new Set(stash.sent('take_from_stash').map((call) => call.body.request_id)).size).toBe(1)
  expect(held(ids.torch)).toBe(1)
})

test('"Dejar algo" without an answer, then Volver: what is there is read again', async ({
  page,
}) => {
  const { stash } = await table(page, {}, { empty: true })
  stash.fail('leave_in_stash', { lost: true })
  await page.goto(stashUrl)
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  await sheet(page)
    .getByRole('button', { name: /^Poción de curación, cantidad 3/ })
    .click()
  await sheet(page).getByRole('button', { name: 'Dejar 1 en el alijo' }).click()
  await expect(sheet(page).getByRole('alert')).toContainText('No ha llegado la respuesta')
  await sheet(page).getByRole('button', { name: 'Volver' }).click()
  await expect(
    sheet(page).getByRole('button', { name: /^Poción de curación, cantidad 2/ }),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(thing(page, /^Poción de curación, cantidad 1/)).toBeVisible()
})

test('asked again before anything was read, it is the same request', async ({ page }) => {
  const { stash } = await table(page, {}, { empty: true })
  await page.goto(stashUrl)
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  const potion = sheet(page).getByRole('button', { name: /^Poción de curación, cantidad 3/ })
  await potion.click()
  stash.fail('leave_in_stash', { lost: true })
  await page.route('**/rest/v1/inventory_items?*', () => {})
  await sheet(page).getByRole('button', { name: 'Dejar 1 en el alijo' }).click()
  await expect(sheet(page).getByRole('alert')).toBeVisible()
  await handMoves(page)
  await sheet(page).getByRole('button', { name: 'Volver' }).click()
  await potion.click()
  await handMoves(page)
  await sheet(page).getByRole('button', { name: 'Dejar 1 en el alijo' }).click()
  await expect(sheet(page)).toContainText('Has dejado Poción de curación en el alijo')
  expect(stash.units()).toBe(1)
})

test('the card of something of yours waits for the answer as well', async ({ page }) => {
  const { stash } = await table(page, {}, { empty: true })
  stash.delay('leave_in_stash', 1000)
  stash.fail('leave_in_stash', { lost: true })
  await page.goto(inventory)
  await page.getByRole('button', { name: /^Espada larga/ }).click()
  await sheet(page).getByRole('button', { name: 'Dejar en el alijo' }).click()
  await page.keyboard.press('Escape')
  await page.goBack()
  await expect(sheet(page).getByRole('button', { name: 'Dejando…' })).toBeVisible()
  await expect(sheet(page).getByRole('alert')).toContainText('No ha llegado la respuesta')
  // It was done, and the satchel read since has no sword: the card stays to say so.
  await expect(sheet(page).getByRole('button', { name: 'Equipar' })).toHaveAttribute(
    'aria-disabled',
    'true',
  )
  await sheet(page).getByRole('button', { name: 'Reintentar' }).click()
  await expect(notice(page)).toContainText('Has dejado Espada larga en el alijo')
  expect(stash.units()).toBe(1)
})

test('the second tap of a hand never presses what came under it', async ({ page }) => {
  const { stash } = await table(page)
  await page.goto(stashUrl)
  await expect(thing(page, /^Cuerda/)).toBeVisible()
  // On "Coger": the sheet closes and the bar of the application is there.
  await thing(page, /^Cuerda/).click()
  await page.waitForTimeout(600)
  await tapTwice(page, /^Coger/, 250, sheet(page))
  await expect(notice(page)).toContainText('Has cogido Cuerda')
  await page.waitForTimeout(500)
  expect(page.url()).toContain('/inventory')
  expect(stash.sent('take_from_stash')).toHaveLength(1)
  expect(stash.sent('return_to_stash')).toHaveLength(0)
  // On a tile low in "Dejar algo": the next step has its button there.
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  await page.waitForTimeout(600)
  await tapTwice(page, /^Anillo/, 180, sheet(page))
  await expect(sheet(page)).toHaveAccessibleName(/^Anillo/)
  await page.waitForTimeout(500)
  expect(stash.sent('leave_in_stash')).toHaveLength(0)
  // A press of its own, a moment later, counts.
  await sheet(page).getByRole('button', { name: 'Dejar en el alijo' }).click()
  await expect(sheet(page)).toContainText('Has dejado Anillo')
})

test('a double tap on a tile of the satchel opens its card and leaves nothing', async ({
  page,
}) => {
  const { stash } = await table(page, {}, { empty: true })
  await page.goto(inventory)
  // Loaded once, the row that leaves it is there as the card opens.
  await page.getByRole('button', { name: /^Espada larga/ }).click()
  const row = sheet(page).getByRole('button', { name: 'Dejar en el alijo' })
  await expect(row).toBeVisible()
  await page.waitForTimeout(600)
  const { x, y, width, height } = (await row.boundingBox())!
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  // The tile under the very spot where that row will be.
  const tile = page.getByRole('button', { name: /^Espada larga/ })
  await tile.evaluate(
    (button: HTMLElement, spot) => {
      Object.assign(button.style, { position: 'fixed', zIndex: '100', left: `${spot.x}px` })
      Object.assign(button.style, { top: `${spot.y}px`, width: '120px' })
    },
    { x: x + width / 2 - 60, y: y + height / 2 - 40 },
  )
  await page.waitForTimeout(500)
  await page.mouse.click(x + width / 2, y + height / 2)
  await page.waitForTimeout(200)
  await page.mouse.click(x + width / 2, y + height / 2)
  await expect(sheet(page)).toBeVisible()
  await page.waitForTimeout(500)
  expect(stash.sent('leave_in_stash')).toHaveLength(0)
})

test('gold moved here is read again where it is spent', async ({ page }) => {
  const { fixture } = await table(page, { modules: ['party', 'inventory', 'shops'] })
  await shopsFixture(page, fixture)
  let reads = 0
  page.on('request', (request) => {
    if (/rpc\/\w*storefront/.test(request.url())) reads += 1
  })
  await page.goto(`./campaign/${campaignId}/shops`)
  await expect(page.getByText('Mercado del puerto').first()).toBeVisible()
  const nav = (name: string) => page.getByRole('link', { name }).first()
  await nav('Inventario').click()
  await page.locator('.view-switch').getByText('Alijo', { exact: true }).click()
  await thing(page, /146 po/).click()
  await sheet(page).getByRole('button', { name: 'Meter' }).click()
  await sheet(page).getByRole('textbox', { name: 'Cuánto oro' }).fill('5')
  await sheet(page).getByRole('button', { name: 'Meter 5 po' }).click()
  await expect(sheet(page).getByRole('status')).toHaveText('Has metido 5 po')
  await page.keyboard.press('Escape')
  const before = reads
  await nav('Tiendas').click()
  await expect.poll(() => reads).toBeGreaterThan(before)
})

test('a "Devolver" that failed is about its own taking', async ({ page }) => {
  const { stash, ids, held } = await table(page)
  await page.goto(stashUrl)
  for (const name of [/^Cuerda/, /^Escudo/]) {
    await thing(page, name).click()
    await sheet(page).getByRole('button', { name: 'Coger', exact: true }).click()
    await expect(sheet(page)).toHaveCount(0)
    await handMoves(page)
  }
  await expect(notice(page)).toContainText('Has cogido Escudo')
  stash.fail('return_to_stash', { lost: true })
  // The rope from its row, with the notice of the shield still up.
  await moves(page).getByRole('button', { name: 'Devolver: Cuerda de cáñamo' }).click()
  await expect(notice(page)).toContainText('No ha llegado la respuesta')
  await notice(page).getByRole('button', { name: 'Reintentar' }).click()
  await expect(notice(page)).toContainText('Has devuelto Cuerda de cáñamo')
  expect(held(ids.shield)).toBe(1)
  expect(held(ids.rope)).toBe(0)
  // One that failed does not come back over what is opened next.
  stash.fail('return_to_stash', { lost: true })
  await expect(moves(page).first()).toContainText('Devolviste Cuerda de cáñamo')
  await moves(page).getByRole('button', { name: 'Devolver: Escudo de roble' }).click()
  await expect(notice(page)).toContainText('No ha llegado la respuesta')
  await thing(page, /^Antorcha/).click()
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  await expect(notice(page)).toHaveCount(0)
})

test('the units of two sources are given back and said together', async ({ page }) => {
  const { stash, ids } = await table(page)
  stash.put(ids.rope, 1, { source: 'player' })
  await page.goto(stashUrl)
  await thing(page, /^Cuerda de cáñamo, cantidad 2/).click()
  await sheet(page).getByRole('button', { name: 'Cantidad: uno más' }).click()
  await sheet(page).getByRole('button', { name: 'Coger 2 de 2' }).click()
  await notice(page).getByRole('button', { name: 'Devolver' }).click()
  await expect(notice(page)).toContainText('Has devuelto Cuerda de cáñamo ×2')
})

test('the keyboard stays on the page when a notice or "Ver más" goes', async ({ page }) => {
  const { stash, ids } = await table(page)
  for (let n = 0; n < 25; n += 1)
    stash.past({ kind: 'left', character_id: beaId, definition_id: ids.torch, quantity: 1 }, n + 1)
  await page.goto(stashUrl)
  await page.getByRole('button', { name: 'Ver más' }).focus()
  await page.keyboard.press('Enter')
  await expect(moves(page)).toHaveCount(25)
  await expect(moves(page).nth(20)).toBeFocused()
  await thing(page, /^Antorcha/).click()
  await sheet(page).getByRole('button', { name: 'Coger 1 de 6' }).click()
  await expect(thing(page, /^Antorcha/)).toBeFocused()
  await notice(page).getByRole('button', { name: 'Ocultar aviso' }).focus()
  await page.keyboard.press('Enter')
  await expect(thing(page, /^Antorcha/)).toBeFocused()
})

test('after "Ver más" the movements still follow the others, without realtime', async ({
  page,
}) => {
  const { stash, ids } = await table(page)
  for (let n = 0; n < 25; n += 1)
    stash.past({ kind: 'left', character_id: beaId, definition_id: ids.torch, quantity: 1 }, n + 1)
  await page.goto(stashUrl)
  await page.getByRole('button', { name: 'Ver más' }).click()
  await expect(moves(page)).toHaveCount(25)
  stash.as(peerId, 'take_from_stash', {
    target_character: beaId,
    lines: [{ lot_id: stash.lotOf(ids.rope).id, quantity: 1 }],
  })
  await expect(moves(page).first()).toContainText('Bea cogió Cuerda', { timeout: 20_000 })
})

test('no more gold than the server moves at once', async ({ page }) => {
  const { stash } = await table(page, { player: false })
  await page.goto(stashUrl)
  await thing(page, /146 po/).click()
  await sheet(page).getByRole('button', { name: 'Meter' }).click()
  await sheet(page).getByRole('textbox', { name: 'Cuánto oro' }).fill('250000000')
  await sheet(page)
    .getByRole('button', { name: /^Meter 100/ })
    .click()
  await expect(sheet(page).getByRole('status')).toContainText('Has metido')
  expect(stash.sent('change_stash_gold')[0]!.body.amount).toBe(100_000_000)
})

test('nothing slides under a finger: what goes leaves its place for a while', async ({ page }) => {
  const realtime = await realtimeFixture(page)
  const { stash, ids } = await table(page)
  await page.goto(stashUrl)
  const place = async (name: RegExp) => {
    const { x, y } = (await thing(page, name).boundingBox())!
    return [Math.round(x), Math.round(y)]
  }
  await expect(thing(page, /^Escudo/)).toBeVisible()
  const [torch, shield] = [await place(/^Antorcha/), await place(/^Escudo/)]
  const takes = (id: string, quantity: number) => {
    stash.as(peerId, 'take_from_stash', {
      target_character: beaId,
      lines: [{ lot_id: stash.lotOf(id).id, quantity }],
    })
    realtime.push('stash_signals', stash.signal(campaignId))
  }
  // Part of the first: its line of who took it was already allowed for.
  takes(ids.potionOfHealing, 1)
  await expect(thing(page, /^Poción roja/)).toContainText('Bea cogió 1')
  expect(await place(/^Escudo/)).toEqual(shield)
  // All of the second: an empty place that nobody can press.
  takes(ids.rope, 1)
  await expect(thing(page, /^Cuerda/)).toHaveCount(0)
  await expect(page.locator('.stash-thing-gone')).toContainText('Cuerda de cáñamo')
  expect(await place(/^Antorcha/)).toEqual(torch)
  expect(await place(/^Escudo/)).toEqual(shield)
  await expect(page.locator('.stash-thing-gone')).toHaveCount(0)
  expect(await place(/^Antorcha/)).not.toEqual(torch)
})

test('with many things "Dejar algo" stands beside the search', async ({ page }, info) => {
  const { stash, define } = await table(page)
  for (let n = 0; n < 60; n += 1) stash.put(define(`Trasto ${n}`))
  await page.goto(stashUrl)
  const leave = page.getByRole('button', { name: 'Dejar algo' })
  await expect(leave).toHaveCount(1)
  expect((await leave.boundingBox())!.y).toBeLessThan(500)
  await audit(page, info, 'sixty')
  await leave.click()
  await expect(sheet(page)).toHaveAccessibleName('Dejar algo')
  await page.keyboard.press('Escape')
  await expect(leave).toBeFocused()
})

test('left from far down the satchel, it is said where the hand is', async ({ page }, info) => {
  const { fixture, define } = await table(page, {}, { empty: true })
  for (let n = 0; n < 40; n += 1)
    fixture.inventory.stacks.push({
      ...fixture.inventory.stacks[0]!,
      id: crypto.randomUUID(),
      definition_id: define(`Trasto ${n}`),
      quantity: 1,
    })
  await page.goto(inventory)
  await page.getByRole('button', { name: /^Trasto 39,/ }).click()
  const scrolled = await page.evaluate(() => scrollY)
  await sheet(page).getByRole('button', { name: 'Dejar en el alijo' }).click()
  await expect(notice(page)).toContainText('Has dejado Trasto 39 en el alijo')
  await expect(notice(page).getByRole('button', { name: 'Ver el alijo' })).toBeInViewport()
  expect(Math.abs((await page.evaluate(() => scrollY)) - scrolled)).toBeLessThan(200)
  await audit(page, info, 'left-far')
})

test('at 150% the notice keeps its words whole and leaves the table in sight', async ({ page }) => {
  await table(page)
  await page.goto(stashUrl)
  await thing(page, /^Cuerda/).click()
  await sheet(page).getByRole('button', { name: 'Coger', exact: true }).click()
  await page.addStyleTag({ content: 'html { font-size: 150%; }' })
  await expect.poll(async () => (await notice(page).boundingBox())!.height).toBeLessThan(170)
})

test('coming back from a step of a sheet, the keyboard is not pulled again', async ({ page }) => {
  await table(page)
  await page.goto(stashUrl)
  await thing(page, /146 po/).click()
  await sheet(page).getByRole('button', { name: 'Meter' }).click()
  await sheet(page).getByRole('textbox', { name: 'Cuánto oro' }).fill('5')
  await page.keyboard.press('Enter')
  await expect(sheet(page).getByRole('button', { name: 'Meter' })).toBeFocused()
  await page.keyboard.press('Tab')
  const out = sheet(page).getByRole('button', { name: 'Sacar' })
  await expect(out).toBeFocused()
  await page.waitForTimeout(1500)
  await expect(out).toBeFocused()
})

test('Movimientos keeps a readable width on a wide screen', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  const { stash, ids } = await table(page)
  stash.past({ kind: 'left', character_id: beaId, definition_id: ids.torch, quantity: 1 }, 5)
  await page.goto(stashUrl)
  expect((await moves(page).first().boundingBox())!.width).toBeLessThanOrEqual(704)
})

/** The storeroom's read waits for the returned call, or is refused. */
async function holdStoreroom(page: Page) {
  let letGo = () => {}
  let fails = false
  const held = new Promise<void>((resolve) => (letGo = resolve))
  await page.route('**/rest/v1/item_definitions?*', async (route) => {
    if (fails) return route.fulfill({ status: 400, body: '{"message":"no"}' })
    await held
    return route.fallback()
  })
  return {
    release: () => letGo(),
    refuse: (on: boolean) => {
      fails = on
    },
  }
}

test('the DM’s "Dejar algo" on a slow line says so where it was pressed, and opens there', async ({
  page,
}, info) => {
  const { stash, define } = await table(page, { player: false })
  for (let n = 0; n < 60; n += 1) stash.put(define(`Trasto ${n}`))
  const storeroom = await holdStoreroom(page)
  await page.goto(stashUrl)
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  const waiting = page.locator('.stash-tools').getByRole('button', { name: 'Abriendo…' })
  await expect(waiting).toBeInViewport()
  await expect(waiting).toHaveAttribute('aria-disabled', 'true')
  await capture(page, info.outputPath('opening.png'), { fullPage: false })
  storeroom.release()
  await expect(page.getByRole('dialog', { name: 'Repartir botín' })).toBeVisible()
})

test('it does not open over a DM who has gone on to something else', async ({ page }) => {
  await table(page, { player: false })
  const storeroom = await holdStoreroom(page)
  await page.goto(stashUrl)
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  await expect(page.getByRole('button', { name: 'Abriendo…' })).toBeVisible()
  await thing(page, /^Cuerda/).click()
  await expect(sheet(page)).toHaveAccessibleName('Cuerda de cáñamo')
  const read = page.waitForResponse(/item_definitions/)
  storeroom.release()
  await read
  await page.waitForTimeout(800)
  await expect(sheet(page)).toHaveCount(1)
  await expect(sheet(page)).toHaveAccessibleName('Cuerda de cáñamo')
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  // Asked again, it is there at once.
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  await expect(page.getByRole('dialog', { name: 'Repartir botín' })).toBeVisible()
})

test('a storeroom that cannot be read is said on the button, which tries again', async ({
  page,
}, info) => {
  await table(page, { player: false })
  const storeroom = await holdStoreroom(page)
  storeroom.release()
  storeroom.refuse(true)
  await page.goto(stashUrl)
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  const again = page.getByRole('button', { name: 'No se pudo abrir. Reintentar' })
  await expect(again).toBeInViewport({ timeout: 20_000 })
  await audit(page, info, 'open-failed')
  storeroom.refuse(false)
  await again.click()
  await expect(page.getByRole('dialog', { name: 'Repartir botín' })).toBeVisible()
})

test('pressed without connection, it says so and does not open by itself when the line is back', async ({
  page,
  context,
}) => {
  await table(page, { player: false })
  await page.goto(stashUrl)
  await expect(thing(page, /^Cuerda/)).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  const again = page.getByRole('button', { name: 'No se pudo abrir. Reintentar' })
  await expect(again).toBeVisible()
  await context.setOffline(false)
  await page.waitForTimeout(2_500)
  await expect(sheet(page)).toHaveCount(0)
  await again.click()
  await expect(page.getByRole('dialog', { name: 'Repartir botín' })).toBeVisible()
})

test('a list that takes too long is not waited for: it opens with another press', async ({
  page,
}) => {
  await table(page, { player: false })
  const storeroom = await holdStoreroom(page)
  await page.goto(stashUrl)
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  await expect(page.getByRole('button', { name: 'Abriendo…' })).toBeVisible()
  const again = page.getByRole('button', { name: 'No se pudo abrir. Reintentar' })
  await expect(again).toBeVisible({ timeout: 12_000 })
  const read = page.waitForResponse(/item_definitions/)
  storeroom.release()
  await read
  await page.waitForTimeout(800)
  await expect(sheet(page)).toHaveCount(0)
  await again.click()
  await expect(page.getByRole('dialog', { name: 'Repartir botín' })).toBeVisible()
})

test('after a thing is left whole the keyboard stands on a list with a name', async ({ page }) => {
  const { fixture } = await table(page, {}, { empty: true })
  const [, sword] = fixture.inventory.stacks
  await page.goto(stashUrl)
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  await sheet(page)
    .getByRole('button', { name: /^Espada larga/ })
    .click()
  await handMoves(page)
  await sheet(page).getByRole('button', { name: 'Dejar en el alijo' }).click()
  await expect(sheet(page).getByRole('group', { name: 'Lo que llevas suelto' })).toBeFocused()
  // The last one: what is left to read is that there is nothing.
  for (const stack of fixture.inventory.stacks)
    if (stack !== sword && !stack.equipped_slot) stack.quantity = 0
  fixture.inventory.stacks[0]!.quantity = 1
  await page.reload()
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  await sheet(page)
    .getByRole('button', { name: /^Poción de curación/ })
    .click()
  await handMoves(page)
  await sheet(page).getByRole('button', { name: 'Dejar en el alijo' }).click()
  await expect(sheet(page).getByText('No llevas nada suelto.')).toBeFocused()
})

test('choosing a thing to leave keeps the keyboard in the sheet and says what it is', async ({
  page,
}) => {
  const { stash } = await table(page, {}, { empty: true })
  await page.goto(stashUrl)
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  await sheet(page)
    .getByRole('button', { name: /^Poción de curación/ })
    .focus()
  await page.keyboard.press('Enter')
  await expect(sheet(page)).toHaveAccessibleName('Poción de curación')
  await expect(sheet(page).getByRole('status').first()).toHaveText('Poción de curación. Llevas 3')
  await expect(
    sheet(page)
      .getByRole('textbox', { name: 'Cantidad' })
      .or(sheet(page).getByRole('button', { name: 'Dejar 1 en el alijo' }))
      .and(page.locator(':focus')),
  ).toHaveCount(1)
  await sheet(page).getByRole('button', { name: 'Volver' }).click()
  // One unit: straight to the button. Enter still held from the tile does not press it.
  await sheet(page)
    .getByRole('button', { name: /^Espada larga/ })
    .focus()
  await page.keyboard.down('Enter')
  await expect(sheet(page).getByRole('button', { name: 'Dejar en el alijo' })).toBeFocused()
  await page.keyboard.down('Enter')
  await page.keyboard.down('Enter')
  await page.keyboard.up('Enter')
  await page.waitForTimeout(300)
  expect(stash.sent('leave_in_stash')).toHaveLength(0)
})

test('leaving what is no longer in the satchel says so, in the sheet and in its card', async ({
  page,
}, info) => {
  const { fixture, stash } = await table(page, {}, { empty: true })
  const loses = (id: string) => {
    fixture.inventory.stacks.find((stack) => stack.id === id)!.quantity = 0
  }
  const [, sword, , shield] = fixture.inventory.stacks
  await page.goto(stashUrl)
  await page.getByRole('button', { name: 'Dejar algo' }).click()
  await sheet(page)
    .getByRole('button', { name: /^Espada larga/ })
    .click()
  loses(sword!.id)
  await handMoves(page)
  await sheet(page).getByRole('button', { name: 'Dejar en el alijo' }).click()
  await expect(sheet(page).getByRole('status').first()).toHaveText(
    'Espada larga: ya no está en la mochila. No se ha movido nada.',
  )
  await expect(sheet(page).getByRole('button', { name: /^Espada larga/ })).toHaveCount(0)
  expect(
    await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null),
  ).toBe(true)
  await audit(page, info, 'not-loose')
  await page.keyboard.press('Escape')
  await page.locator('.view-switch').getByText('Mochila', { exact: true }).click()
  await page.getByRole('button', { name: /^Escudo, / }).click()
  loses(shield!.id)
  await handMoves(page)
  await sheet(page).getByRole('button', { name: 'Dejar en el alijo' }).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(notice(page).getByRole('alert')).toHaveText(
    'Escudo: ya no está en la mochila. No se ha movido nada.',
  )
  await expect(notice(page).getByRole('button', { name: 'Ver el alijo' })).toHaveCount(0)
  expect(stash.units()).toBe(0)
})

test('the cross waits with the write, and says why', async ({ page }, info) => {
  const { stash } = await table(page)
  stash.delay('take_from_stash', 4000)
  await page.goto(stashUrl)
  await thing(page, /^Cuerda/).click()
  await sheet(page).getByRole('button', { name: 'Coger', exact: true }).click()
  const cross = sheet(page).getByRole('button', { name: 'Cerrar' })
  await expect(cross).toHaveAttribute('aria-disabled', 'true')
  await cross.click({ force: true })
  await expect(sheet(page)).toContainText(
    'Esperando la respuesta: se podrá cerrar en cuanto llegue.',
  )
  await capture(page, info.outputPath('waits.png'), { fullPage: false })
  await expect(notice(page)).toContainText('Has cogido Cuerda')
})

test('from many things there is a way to Movimientos and back', async ({ page }, info) => {
  const { stash, ids, define } = await table(page)
  for (let n = 0; n < 60; n += 1) stash.put(define(`Trasto ${n}`))
  stash.past({ kind: 'left', character_id: beaId, definition_id: ids.torch, quantity: 1 }, 5)
  await page.goto(stashUrl)
  await expect(moves(page)).toHaveCount(1)
  await audit(page, info, 'to-moves')
  await page.locator('.stash-tools').getByRole('button', { name: 'Movimientos' }).click()
  await expect(page.getByRole('heading', { name: 'Movimientos' })).toBeFocused()
  await expect(moves(page).first()).toBeInViewport()
  await capture(page, info.outputPath('moves-end.png'), { fullPage: false })
  await page.getByRole('button', { name: 'Volver a las cosas' }).click()
  await expect(page.getByRole('heading', { name: 'Alijo', exact: true })).toBeFocused()
  await expect(page.getByRole('searchbox', { name: 'Buscar en el alijo' })).toBeInViewport()
})

for (const language of ['es', 'en'] as const)
  test(`${language} a phone of 360: the four views in one row, the search’s hint whole`, async ({
    page,
  }, info) => {
    limitMatrix(info, false)
    await page.addInitScript(
      (language) => localStorage.setItem('rytta-language', language),
      language,
    )
    // The desktop engine keeps 15 px for the scrollbar.
    await page.setViewportSize({ width: 375, height: 800 })
    const { stash, define } = await table(page)
    for (let n = 0; n < 60; n += 1) stash.put(define(`Trasto ${n}`))
    await page.goto(stashUrl)
    await expect(thing(page, /^Trasto 59/)).toBeVisible()
    expect((await page.locator('.view-switch').boundingBox())!.width).toBe(328)
    const labels = page.locator('.view-switch .mantine-SegmentedControl-label')
    const boxes = await labels.evaluateAll((all) =>
      all.map((label) => {
        const text = label.querySelector('.view-switch-label > span')!.getBoundingClientRect()
        const { top, left, right } = label.getBoundingClientRect()
        return { top: Math.round(top), fits: text.left >= left && text.right <= right }
      }),
    )
    expect(new Set(boxes.map((box) => box.top)).size).toBe(1)
    expect(boxes.every((box) => box.fits)).toBe(true)
    const hint = await placeholderRoom(page.getByRole('searchbox'))
    expect(hint.text).toBeLessThanOrEqual(hint.room)
    await audit(page, info, `narrow-${language}`)
  })
