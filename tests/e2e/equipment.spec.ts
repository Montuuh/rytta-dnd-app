import { expect, test, type Page, type TestInfo } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { beaId, campaignId, catoId, characterId, peerId } from './fixtures/identity.ts'
import { capture, expectTouchTargets, handOff, limitMatrix } from './fixtures/audit.ts'
import { wardrobe } from './fixtures/wardrobe.ts'

/** RYT-290 to RYT-292: what a character wears, by the rules, in the inventory and in the sheet. */
const inventory = `./campaign/${campaignId}/inventory`
const equipment = `${inventory}?view=equipment`
const sheetUrl = `./campaign/${campaignId}/party/${characterId}`
const attuned = { attunement: 'attuned' }

async function audit(page: Page, info: TestInfo, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await expectTouchTargets(page, 'main button:visible, [role="dialog"] button:visible')
  // A sheet does not widen the page: what is cut inside it is measured by itself.
  const cut = await page.getByRole('dialog').evaluateAll((sheets) =>
    sheets.flatMap((sheet) => {
      const edge = sheet.getBoundingClientRect().right + 1
      return [...sheet.querySelectorAll('*')]
        .filter((one) => one.children.length === 0 && one.textContent?.trim())
        .filter(
          (one) => !one.closest('.visually-hidden') && one.getBoundingClientRect().right > edge,
        )
        .map((one) => one.textContent)
    }),
  )
  expect(cut).toEqual([])
  await capture(page, info.outputPath(`${name}.png`))
}
/** The armour class under the figure; after a change, what it was is struck out before it. */
const ac = (page: Page, value: number) =>
  expect(page.locator('.number-strip dd').first()).toHaveText(new RegExp(`^(\\d\\d)?${value}$`))

for (const [language, scheme] of [
  ['es', 'dark'],
  ['en', 'light'],
] as const)
  test(`${language} ${scheme} the figure, a place, the sheet and the satchel at 150%`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es')
    test.setTimeout(90_000)
    await page.addInitScript(
      ({ language, scheme }) => {
        localStorage.setItem('rytta-language', language)
        localStorage.setItem('rytta-color-scheme', scheme)
      },
      { language, scheme },
    )
    const { put } = await wardrobe(page)
    put('splint', { slot: 'body' })
    put('longsword', { slot: 'main_hand' })
    put('shield-plus1', { slot: 'off_hand' })
    put('ring-of-resistance', { slot: 'ring_1', ...attuned })
    put('cloak-of-protection', { slot: 'cloak' })
    put('gauntlets-of-ogre-power', { slot: 'hands', attunement: 'pending' })
    for (const key of ['greatsword', 'amulet-of-health', 'stone-of-good-luck-luckstone', 'rope'])
      put(key)
    const es = language === 'es'
    await page.goto(equipment)
    await expect(page.locator('.figure')).toBeVisible()
    await page.addStyleTag({ content: 'html { font-size: 150%; }' })
    await audit(page, info, `figure-${language}`)
    const hand = page.getByRole('button', { name: es ? /^Mano principal/ : /^Main hand/ })
    await hand.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await audit(page, info, `place-${language}`)
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(hand).toBeFocused()
    await page.goto(sheetUrl)
    await page.addStyleTag({ content: 'html { font-size: 150%; }' })
    // What goes against the character is read first.
    await expect(page.locator('.active-now li').first()).toContainText(
      es ? 'Pide Fuerza 15' : 'Needs Strength 15',
    )
    await audit(page, info, `sheet-${language}`)
    await page.goto(inventory)
    await page.addStyleTag({ content: 'html { font-size: 150%; }' })
    await expect(page.getByRole('heading', { name: es ? 'Para ponerse' : 'To wear' })).toBeVisible()
    await audit(page, info, `satchel-${language}`)
  })

test('one press changes a piece, and a two-handed weapon puts the shield away', async ({
  page,
}) => {
  const { put } = await wardrobe(page)
  put('chainMail', { slot: 'body' })
  put('longsword', { slot: 'main_hand' })
  put('shield', { slot: 'off_hand' })
  put('greatsword')
  await page.goto(equipment)
  await ac(page, 18)
  await page.getByRole('button', { name: 'Mano principal: Espada larga' }).click()
  const option = page.getByRole('dialog').getByRole('button', { name: /^Espadón/ })
  // What it would do is said before it is pressed.
  await expect(option).toContainText('CA: de 18 a 16')
  await expect(option).toContainText('Guarda Escudo')
  await option.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await ac(page, 16)
  await expect(
    page.getByRole('button', { name: 'Mano secundaria: ocupada por Espadón' }),
  ).toBeVisible()
  await expect(page.locator('.attack-lines')).toContainText('2d6 + 2')
  // A shield takes the other hand back.
  await page.getByRole('button', { name: /^Mano secundaria/ }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Escudo/ })
    .click()
  await ac(page, 18)
  await expect(page.getByRole('button', { name: /^Mano principal: vacío/ })).toBeVisible()
})

test('an item that asks for attunement does nothing until the rest, and a fourth breaks one', async ({
  page,
}) => {
  const { put, fixture } = await wardrobe(page)
  put('chainMail', { slot: 'body' })
  put('ring-of-protection', { slot: 'ring_1' })
  await page.goto(equipment)
  await ac(page, 16)
  await page
    .getByRole('button', { name: 'Anillo izquierdo: Anillo de protección, sin sintonizar' })
    .click()
  const place = page.getByRole('dialog')
  await expect(place.getByRole('button', { name: /^Sintonizar sin descanso/ })).toHaveCount(0)
  await place.getByRole('button', { name: 'Sintonizar: Anillo de protección' }).click()
  await expect(place).toContainText('Se sintoniza al terminar el próximo descanso')
  await ac(page, 16)
  await handOff(page)
  await place.getByRole('button', { name: /^Cancelar sintonía/ }).click()
  await expect(place).toContainText('Necesita sintonía para funcionar')
  // Three in use.
  for (const key of ['cloak-of-protection', 'amulet-of-health', 'stone-of-good-luck-luckstone'])
    put(key, attuned)
  await page.reload()
  await page.getByRole('button', { name: /^Anillo izquierdo/ }).click()
  await place.getByRole('button', { name: 'Sintonizar: Anillo de protección' }).click()
  await expect(page.getByRole('dialog', { name: 'Ya hay tres sintonías' })).toBeVisible()
  await page.getByRole('button', { name: 'Romper la sintonía con Amuleto de salud' }).click()
  await expect(place).toContainText('Se sintoniza al terminar el próximo descanso')
  const marks = fixture.inventory.stacks.map((stack) => stack.attunement ?? null)
  expect(marks.filter((mark) => mark === 'attuned')).toHaveLength(2)
  expect(marks.filter((mark) => mark === 'pending')).toHaveLength(1)
})

test('the DM completes an attunement at once and the numbers follow', async ({ page }) => {
  const { put } = await wardrobe(page, { player: false })
  put('chainMail', { slot: 'body' })
  put('ring-of-protection', { slot: 'ring_1' })
  await page.goto(`${equipment}&character=${characterId}`)
  await ac(page, 16)
  await page.getByRole('button', { name: /^Anillo izquierdo/ }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Sintonizar sin descanso/ })
    .click()
  await expect(page.getByRole('dialog')).toContainText('Sintonizado')
  await ac(page, 17)
})

test('the rest of the group completes the attunement that waited, and says so', async ({
  page,
}) => {
  const { put, fixture } = await wardrobe(page, { player: false, linkedPlayer: true })
  const { stack } = put('ring-of-protection', { slot: 'ring_1', attunement: 'pending' })
  fixture.openRest('short', { user: peerId, character: beaId })
  await page.goto(`./campaign/${campaignId}/party`)
  await page
    .getByRole('region', { name: 'Descanso del grupo' })
    .getByRole('button', { name: 'Ver' })
    .click()
  const panel = page.getByRole('dialog', { name: 'Descanso del grupo' })
  await panel.getByRole('button', { name: 'Descansar ya' }).click()
  await expect(panel.getByRole('heading', { name: 'El grupo ha descansado' })).toBeVisible()
  await panel.getByRole('button', { name: /^Arin/ }).click()
  await expect(panel.getByRole('term').filter({ hasText: 'Sintonía' })).toBeVisible()
  await expect(panel).toContainText('Anillo de protección')
  expect(stack).toMatchObject({ attunement: 'attuned' })
})

test('the sheet sums what is worn, says by what, and opens the same figure', async ({ page }) => {
  const { put } = await wardrobe(page)
  put('chainMail', { slot: 'body' })
  put('gauntlets-of-ogre-power', { slot: 'hands', ...attuned })
  put('ring-of-protection', { slot: 'ring_1', ...attuned })
  await page.goto(sheetUrl)
  const strength = page.locator('.ability-medal').first()
  await expect(strength).toContainText('19')
  await expect(page.locator('main')).toContainText('Guanteletes de fuerza de ogro')
  const row = page.getByRole('button', { name: /Equipo/ }).first()
  await row.click()
  await expect(page.locator('.figure')).toBeVisible()
  await page.getByRole('button', { name: /^Manos/ }).click()
  await page.getByRole('button', { name: 'Quitar Guanteletes de fuerza de ogro' }).click()
  // One Escape closes one thing: the place first, then the figure.
  await expect(page.getByRole('button', { name: /^Manos: vacío/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.figure')).toHaveCount(0)
  await expect(strength).toContainText('14')
})

test('armour without training is allowed, said, and corrected by hand', async ({ page }) => {
  const { put } = await wardrobe(page, {}, { classKey: 'wizard', classLabel: 'Mago' })
  put('shield', { slot: 'off_hand' })
  await page.goto(equipment)
  await ac(page, 12)
  await page.getByRole('button', { name: 'Mano secundaria: Escudo' }).click()
  const place = page.getByRole('dialog')
  await expect(place).toContainText('Sin entrenamiento con escudos')
  await place.getByRole('button', { name: 'Sí sabe usar Escudo' }).click()
  await expect(place).toContainText('Entrenamiento anotado a mano')
  await ac(page, 14)
  await place.getByRole('button', { name: 'Volver a lo de su clase' }).click()
  await ac(page, 12)
})

test('the DM sees what everybody wears on one screen, and gives dice to a weapon without them', async ({
  page,
}, info) => {
  const { put } = await wardrobe(page, { player: false })
  put('chainMail', { slot: 'body' })
  put('longsword', { slot: 'main_hand' })
  put('plate', { slot: 'body', who: beaId })
  put(
    'mace',
    { slot: 'main_hand', who: catoId },
    { name: 'Bastón', translations: null, basic_key: null, properties: {} },
  )
  await page.goto(inventory)
  await page.getByRole('button', { name: 'Equipo', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Equipo del grupo' })).toBeVisible()
  await audit(page, info, 'party')
  // Who listens hears what is wrong, the attunements and the class: the name of the line hides what is in it.
  await expect(page.getByRole('button', { name: 'Equipo de Bea' })).toHaveAccessibleDescription(
    /Sintonía: 0 de 3/,
  )
  await expect(page.getByRole('button', { name: 'Equipo de Arin' })).toHaveAccessibleDescription(
    /Guerrero de nivel 5.*En las manos: Espada larga.*Puesto: Cota de malla/,
  )
  const fix = page.getByRole('button', { name: /^Dar a Bastón los datos de/ })
  await fix.click()
  await expect(page.locator('.party-notice')).toContainText('Bastón ya tiene daño: 1d6')
  await expect(fix).toHaveCount(0)
  await page.getByRole('button', { name: 'Equipo de Arin' }).click()
  await expect(page.locator('.figure')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mano principal: Espada larga' })).toBeVisible()
})

test('a magic weapon without a type is asked for when it is given', async ({ page }, info) => {
  const { define, fixture } = await wardrobe(page, { player: false })
  const generic = define('weapon-plus1')
  await page.goto(`${inventory}?character=${characterId}`)
  await page.getByRole('button', { name: 'Añadir objeto' }).first().click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Objeto existente/ })
    .first()
    .click()
  const drawer = page.locator('.add-item-drawer')
  await drawer.getByRole('textbox').fill('Arma +1')
  await drawer.getByRole('button', { name: /^Arma \+1/ }).click()
  await drawer.getByRole('button', { name: /^Dar 1/ }).click()
  const which = page.getByRole('dialog', { name: '¿Qué arma es?' })
  // Escape undoes one step: the chooser closes and what asked for it stays.
  await page.keyboard.press('Escape')
  await expect(which).toHaveCount(0)
  await expect(drawer.getByRole('button', { name: /^Dar 1/ })).toBeFocused()
  await drawer.getByRole('button', { name: /^Dar 1/ }).click()
  await which.getByRole('textbox', { name: 'Buscar' }).fill('espada larga')
  await audit(page, info, 'base')
  await which.getByRole('button', { name: /^Espada larga/ }).click()
  await expect(which).toHaveCount(0)
  const made = () =>
    fixture.inventory.stacks.map((stack) =>
      fixture.inventory.definitions.find((item) => item.id === stack.definition_id),
    )
  await expect.poll(() => made().length).toBe(1)
  expect(made()[0]).toMatchObject({
    name: 'Espada larga +1',
    slot_kind: 'one_hand',
    properties: { dice: '1d8', versatileDice: '1d10', attackBonus: 1, damageBonus: 1 },
  })
  expect(made()[0]!.id).not.toBe(generic.id)
})

test('something of the stash is taken and put on in one press', async ({ page }, info) => {
  const { define, put, stash, fixture } = await wardrobe(page)
  put('leather', { slot: 'body' })
  stash().put(define('chainMail').id, 1)
  await page.goto(`${inventory}?view=stash`)
  await page.getByRole('button', { name: /^Cota de malla/ }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.locator('.wear-preview')).toContainText('CA: de 13 a 16')
  await expect(sheet.locator('.wear-preview')).toContainText('Guarda Armadura de cuero')
  await audit(page, info, 'stash')
  await sheet.getByRole('button', { name: 'Coger y ponérmelo' }).click()
  await expect(
    page.getByRole('paragraph').filter({ hasText: 'Coges y te pones Cota de malla.' }),
  ).toContainText('Guardas Armadura de cuero.')
  const on = fixture.inventory.stacks.find((stack) => stack.equipped_slot === 'body')!
  expect(fixture.inventory.definitions.find((d) => d.id === on.definition_id)!.name).toBe(
    'Cota de malla',
  )
})

test('the ledger goes by days, folds a change of equipment and is filtered', async ({
  page,
}, info) => {
  const { put } = await wardrobe(page)
  put('longsword', { slot: 'main_hand' })
  put('shield', { slot: 'off_hand' })
  put('greatsword')
  put('potionOfHealing', { quantity: 3 })
  await page.goto(equipment)
  await page.getByRole('button', { name: /^Mano principal/ }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Espadón/ })
    .click()
  await ac(page, 12)
  await page.locator('.view-switch').getByText('Mochila', { exact: true }).click()
  await page.getByRole('button', { name: /^Poción de curación/ }).click()
  await page.getByRole('button', { name: /^Usar 1/ }).press('Enter')
  await expect(page.locator('.card-result')).toContainText('Usaste 1')
  await page.keyboard.press('Escape')
  await page.locator('.view-switch').getByText('Bitácora', { exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Hoy' })).toBeVisible()
  const change = page.locator('.ledger-entry').filter({ hasText: 'Espadón' })
  await expect(change).toHaveCount(1)
  await expect(change).toContainText('Espada larga')
  await audit(page, info, 'ledger')
  await page
    .getByRole('group', { name: 'Qué se ve' })
    .getByRole('button', { name: 'Usado' })
    .click()
  await expect(change).toHaveCount(0)
  await expect(page.locator('.ledger-entry').filter({ hasText: 'Poción de curación' })).toHaveCount(
    1,
  )
})

test('one press too many breaks no attunement, and what ends is named', async ({ page }) => {
  const { put, fixture } = await wardrobe(page)
  for (const key of [
    'cloak-of-protection',
    'gauntlets-of-ogre-power',
    'stone-of-good-luck-luckstone',
  ])
    put(key, attuned)
  put('amulet-of-health', { slot: 'neck' })
  await page.goto(equipment)
  await page.getByRole('button', { name: /^Cuello/ }).click()
  const sheet = page.getByRole('dialog')
  const ask = sheet.getByRole('button', { name: 'Sintonizar: Amuleto de salud' })
  const box = (await ask.boundingBox())!
  const at = [box.x + box.width / 2, box.y + box.height / 2] as const
  await page.mouse.click(...at)
  await page.waitForTimeout(120)
  await page.mouse.click(...at)
  await expect(page.getByRole('dialog', { name: 'Ya hay tres sintonías' })).toBeVisible()
  const marks = () => fixture.inventory.stacks.filter((stack) => stack.attunement === 'attuned')
  expect(marks()).toHaveLength(3)
  // Nor with the keyboard: the sentence has it, not one of the three.
  await sheet.getByRole('button', { name: 'Volver' }).click()
  await ask.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Ya hay tres sintonías' })).toBeVisible()
  await page.keyboard.press('Enter')
  await page.waitForTimeout(300)
  expect(marks()).toHaveLength(3)
  await sheet.getByRole('button', { name: 'Romper la sintonía con Capa de protección' }).click()
  await expect(sheet.locator('.slot-attunement')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.locator('.equipment-notice')).toContainText(
    'Sintonía rota: Capa de protección.',
  )
  expect(marks()).toHaveLength(2)
})

test('a change on its way holds its sheet, and its failure is said where it was pressed', async ({
  page,
}) => {
  const { put } = await wardrobe(page)
  put('longsword', { slot: 'main_hand' })
  for (const key of [
    'club',
    'dagger',
    'greatclub',
    'handaxe',
    'mace',
    'spear',
    'battleaxe',
    'flail',
  ])
    put(key)
  put('rapier')
  let answer: () => void = () => {}
  await page.route('**/rest/v1/rpc/wear_item', async (route) => {
    await new Promise<void>((resolve) => (answer = resolve))
    await route.fulfill({ status: 500, json: { message: 'no' } })
  })
  await page.goto(equipment)
  await page.getByRole('button', { name: /^Mano principal/ }).click()
  const sheet = page.getByRole('dialog')
  const last = sheet.getByRole('button', { name: /^Estoque/ })
  await handOff(page)
  await last.click()
  await page.keyboard.press('Escape')
  await sheet.getByRole('button', { name: 'Cerrar' }).click({ force: true })
  await expect(sheet).toContainText('Esperando la respuesta')
  await last.focus()
  await expect(sheet.getByText('Esperando la respuesta', { exact: false })).toBeInViewport({
    ratio: 1,
  })
  answer()
  // Under the title of the sheet, which stays over what scrolls.
  const alert = sheet.getByRole('alert')
  await expect(alert).toBeInViewport({ ratio: 1 })
  await expect
    .poll(() =>
      alert.evaluate((one) => {
        const box = one.getBoundingClientRect()
        return one.contains(document.elementFromPoint(box.left + box.width / 2, box.top + 4))
      }),
    )
    .toBe(true)
  await expect(last).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('what is said before the press is what happens', async ({ page }) => {
  const { put } = await wardrobe(page, {}, { classKey: 'wizard', classLabel: 'Mago' })
  put('greatsword', { slot: 'main_hand' })
  put('shield')
  put('plate')
  put('mace', {}, { name: 'Sartén', translations: null, basic_key: null, properties: {} })
  put('boots-of-speed')
  await page.goto(equipment)
  const sheet = page.getByRole('dialog')
  const open = async (place: RegExp) => {
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    await page.getByRole('button', { name: place }).click()
  }
  await open(/^Mano secundaria/)
  await expect(sheet).toContainText('La ocupa Espadón, a dos manos.')
  const shield = sheet.getByRole('button', { name: /^Escudo/ })
  await expect(shield).toContainText('Sin entrenamiento con escudos')
  await expect(shield).not.toContainText(/CA \+2|CA 1/)
  await open(/^Torso/)
  await expect(sheet.getByRole('button', { name: /^Armadura de placas/ })).toContainText(
    'sin conjuros',
  )
  await open(/^Mano principal/)
  const pan = sheet.getByRole('button', { name: /^Sartén/ })
  await expect(pan).toContainText('Sin datos de daño')
  await expect(pan).not.toContainText(/Ataque|no cambian/)
  await open(/^Pies/)
  await expect(sheet.getByRole('button', { name: /^Botas de velocidad/ })).toContainText(
    'Necesita sintonía para funcionar',
  )
})

test('the keyboard keeps its place as things leave the list and the ledger grows', async ({
  page,
}) => {
  const { put, fixture } = await wardrobe(page)
  put('longsword', { slot: 'main_hand' })
  const { stack } = put('potionOfHealing', { quantity: 3 })
  await page.goto(equipment)
  await page
    .locator('.worn-list')
    .getByRole('button', { name: /Espada larga/ })
    .press('Enter')
  await page.getByRole('button', { name: 'Quitar Espada larga' }).press('Enter')
  await expect(page.getByRole('button', { name: /^Mano principal: vacío/ })).toBeFocused()
  const { events } = fixture.inventory
  const shape = events[0]!
  for (let i = 0; i < 60; i++)
    events.push({
      ...shape,
      id: `a${String(i).padStart(7, '0')}-0000-4000-8000-000000000000`,
      item_id: stack.id,
      kind: 'use',
      quantity_delta: -1,
      after_value: { ...shape.after_value, definition_id: stack.definition_id },
      created_at: new Date(Date.now() - (i + 1) * 86_400_000).toISOString(),
    } as never)
  await page.goto(`${inventory}?view=ledger`)
  const rows = page.locator('.ledger-entry')
  await expect(rows).not.toHaveCount(0)
  const had = await rows.count()
  // With the finger and with the keyboard: a button that nobody sees still answers to Enter.
  const more = page.getByRole('button', { name: 'Ver anteriores' })
  await expect(more).toHaveCSS('opacity', '1')
  await more.click()
  await expect(rows.nth(had)).toBeFocused()
})

test('what somebody else does moves no keyboard', async ({ page }) => {
  const { put } = await wardrobe(page)
  put('longsword', { slot: 'main_hand' })
  put('mace')
  await page.clock.install()
  await page.goto(equipment)
  await page.getByRole('button', { name: /^Mano principal/ }).click()
  const mace = page.getByRole('dialog').getByRole('button', { name: /^Maza/ })
  await mace.focus()
  put('dagger')
  await page.clock.fastForward('01:00')
  await expect(page.getByRole('dialog').getByRole('button', { name: /^Daga/ })).toBeVisible()
  await expect(mace).toBeFocused()
})
