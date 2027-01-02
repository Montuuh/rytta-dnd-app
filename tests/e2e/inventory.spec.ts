import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { identityFixture, campaignId, characterId } from './fixtures/identity.ts'
import {
  expectNamesHoldText,
  expectTouchTargets,
  capture,
  limitMatrix,
  expectArtPrompt,
} from './fixtures/audit.ts'
import { forgeStep, forgeToEnd, giveItem, storeAction } from './fixtures/storeroom.ts'

const url = `./campaign/${campaignId}/inventory`
/** The fixture's sheet sets its armour class by hand; here it is a fighter's, of what they wear. */
function ownArmorClass({ sheetOf }: Awaited<ReturnType<typeof identityFixture>>) {
  const sheet = sheetOf(characterId)!
  sheet.build = { ...sheet.build, acOverride: null, classKey: 'fighter' }
}
async function audit(page: Page, path: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await expectTouchTargets(
    page,
    'main button:visible, main label.portrait-edit:visible, [role="dialog"] button:visible, .undo-fuse button:visible',
  )
  await capture(page, path)
}

for (const [language, scheme] of [
  ['es', 'dark'],
  ['en', 'light'],
] as const)
  test(`${language} ${scheme} satchel, card, use and undo at 150%`, async ({ page }, info) => {
    limitMatrix(info, language === 'es')
    await page.addInitScript(
      ({ language, scheme }) => {
        localStorage.setItem('rytta-language', language)
        localStorage.setItem('rytta-color-scheme', scheme)
      },
      { language, scheme },
    )
    const fixture = await identityFixture(page, {
      player: true,
      sheet: 'complete',
      inventory: true,
    })
    ownArmorClass(fixture)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(url)
    const es = language === 'es'
    const potion = page.getByRole('button', { name: /Poción de curación, (cantidad|quantity) 3/ })
    await expect(potion).toBeVisible()
    await page.addStyleTag({ content: 'html { font-size: 150%; }' })
    await expect(page.getByRole('meter')).toHaveAttribute('aria-valuemax', es ? '105' : '210')
    await audit(page, info.outputPath(`satchel-${language}-${scheme}-150.png`))
    await potion.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await audit(page, info.outputPath(`card-${language}-${scheme}-150.png`))
    const seal = page.getByRole('button', { name: es ? /Usar 1 × Poción/ : /Use 1 × Poción/ })
    await seal.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog').locator('.card-result')).toContainText(
      es ? 'Usaste 1. Te quedan 2' : 'Used one, 2 left',
    )
    await expect(page.locator('.undo-fuse')).toHaveCount(0)
    await expect(page.getByText('×2')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.locator('.undo-fuse')).toContainText(es ? 'Has usado' : 'You used')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(
      page.getByRole('button', { name: /Poción de curación, (cantidad|quantity) 2/ }),
    ).toBeFocused()
    await audit(page, info.outputPath(`fuse-${language}-${scheme}-150.png`))
    await page
      .locator('.undo-fuse')
      .getByRole('button', { name: es ? /Deshacer/ : /Undo/ })
      .click()
    await expect(
      page.getByRole('button', { name: /Poción de curación, (cantidad|quantity) 3/ }),
    ).toBeVisible()
    await page
      .locator('.view-switch')
      .getByText(es ? 'Equipo' : 'Equipment', { exact: true })
      .click()
    // Leather and the sheet's Dexterity 14.
    await expect(page.locator('.number-strip dd').first()).toHaveText('13')
    await audit(page, info.outputPath(`doll-${language}-${scheme}-150.png`))
    await page
      .locator('.view-switch')
      .getByText(es ? 'Bitácora' : 'Ledger', { exact: true })
      .click()
    await expect(page.locator('.ledger-entry')).toHaveCount(2)
    await audit(page, info.outputPath(`ledger-${language}-${scheme}-150.png`))
  })

test('RYT-156 no item definition read asks the table for value_gp; values come from the DM read', async ({
  page,
}) => {
  const selects: string[] = []
  let valueReads = 0
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.endsWith('/rest/v1/item_definitions'))
      selects.push(url.searchParams.get('select') ?? '')
    if (url.pathname.endsWith('/rpc/get_storeroom_notes')) valueReads++
  })
  await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  await page.goto(url)
  await expect(
    page.getByRole('button', { name: /Espada larga, (cantidad|quantity) 1/ }),
  ).toBeVisible()
  expect(selects.length).toBeGreaterThan(0)
  expect(selects.filter((select) => select.includes('value_gp'))).toEqual([])
  expect(valueReads).toBeGreaterThan(0)
})

test('equipping through the card and the figure updates AC and attacks', async ({ page }, info) => {
  ownArmorClass(await identityFixture(page, { player: true, sheet: 'complete', inventory: true }))
  await page.goto(url)
  await page.getByRole('button', { name: /Espada larga, (cantidad|quantity) 1/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Equipar' }).click()
  await expect(page.locator('.inventory-notice')).toHaveText(
    'Equipado en Mano principal: Espada larga.',
  )
  await expect(page.getByRole('heading', { level: 1, name: 'Inventario' })).toBeFocused()
  await page.locator('.view-switch').getByText('Equipo', { exact: true }).click()
  await expect(page.locator('.attack-lines')).toContainText('Espada larga')
  await expect(page.locator('.attack-lines')).toContainText('a dos manos')
  await page.getByRole('button', { name: 'Mano secundaria: vacío, 1 objeto para ponerse' }).click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Escudo/ })
    .click()
  await expect(page.getByRole('button', { name: 'Mano secundaria: Escudo' })).toBeFocused()
  await expect(page.locator('.number-strip dd').first()).toHaveText(/15$/)
  await expect(page.locator('.attack-lines')).not.toContainText('a dos manos')
  const ring = page.getByRole('button', { name: /^Anillo izquierdo: vacío/ })
  await ring.click()
  await expect(
    page.getByRole('dialog').getByRole('button', { name: /^Anillo de la marea/ }),
  ).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(ring).toBeFocused()
  await capture(page, info.outputPath('doll-equipped.png'))
})

test('RYT-292 a satchel whose items are all worn shows them, in their own pile', async ({
  page,
}, info) => {
  const fixture = await identityFixture(page, { inventory: true, sheet: 'complete' })
  const worn = fixture.inventory.stacks.filter((stack) => stack.equipped_slot)
  fixture.inventory.stacks.splice(0, fixture.inventory.stacks.length, ...worn)
  await page.goto(`${url}?character=${characterId}`)
  await expect(page.getByRole('heading', { name: 'Puesto' })).toBeVisible()
  await expect(page.locator('.item-tile')).toHaveCount(worn.length)
  await expect(page.getByText('Aún no llevas nada', { exact: false })).toHaveCount(0)
  await audit(page, info.outputPath('satchel-equipped.png'))
})

test('hold-to-use needs a sustained press; a tap does nothing', async ({ page }) => {
  await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  await page.goto(url)
  await page.getByRole('button', { name: /Poción de curación, (cantidad|quantity) 3/ }).click()
  const seal = page.getByRole('button', { name: /Usar 1 × Poción/ })
  await seal.click()
  await expect(page.getByText('×3')).toBeVisible()
  await page.getByRole('button', { name: 'Usar ahora' }).click()
  await expect(page.getByText('×2')).toBeVisible()
  const box = (await seal.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(800)
  await page.mouse.up()
  await expect(page.getByText('×1')).toBeVisible()
  await page.getByRole('button', { name: /Usar 1 × Poción/ }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1, name: 'Inventario' })).toBeFocused()
})

test('the DM forges from an existing item, gives it out and sees the hidden-module note', async ({
  page,
}, info) => {
  await identityFixture(page, {
    sheet: 'complete',
    inventory: true,
    catalogue: true,
    modules: ['party'],
  })
  await page.goto(url)
  await expect(
    page.getByText('Los jugadores todavía no ven este módulo.', { exact: false }),
  ).toBeVisible()
  // The inventory page no longer links to the storeroom; the DM opens it from the Command Center.
  await expect(page.getByRole('link', { name: 'Almacén de objetos' })).toHaveCount(0)
  await page.goto(`./campaign/${campaignId}/members?panel=items`)
  await storeAction(page, 'new')
  await page.getByRole('textbox', { name: 'Nombre', exact: true }).fill('Custom')
  // RYT-154: the prompt follows the name typed so far.
  await expectArtPrompt(
    page.getByRole('dialog'),
    page,
    /^Create a square \(1:1\) image, 1024×1024 px\. Item icon: "Custom" [^]*\nStyle: original painterly dark-fantasy still life/,
  )
  // RYT-206: starting from an existing item is one of the ways a new item starts.
  await page.keyboard.press('Escape')
  await page
    .getByRole('dialog', { name: '¿Descartar este objeto?' })
    .getByRole('button', { name: 'Descartar', exact: true })
    .click()
  await page.getByRole('button', { name: 'Nuevo objeto', exact: true }).first().click()
  await page.getByRole('button', { name: /^Desde un objeto existente/ }).click()
  // RYT-104: the static SRD list is gone; the helper searches the campaign, templates first.
  const picker = page.getByRole('combobox', { name: 'Partir de un objeto existente' })
  await picker.click()
  expect(
    await picker.evaluate((field) => parseFloat(getComputedStyle(field).fontSize)),
  ).toBeGreaterThanOrEqual(16)
  const options = page.getByRole('dialog').getByRole('listbox')
  await expect(options).toBeVisible()
  await expect(options.getByRole('option').first()).toContainText('Plantilla')
  const viewport = page.viewportSize()!
  await page.setViewportSize({ ...viewport, height: viewport.height - 260 })
  await picker.fill('xyzxyz')
  await picker.press('Enter')
  await expect(options).toBeVisible()
  await picker.fill('espada')
  await expect(options.getByRole('option')).toHaveCount(1)
  await expect(picker).toBeFocused()
  // The option is reachable once the resized drawer has settled: nothing covers its centre.
  await expect
    .poll(() =>
      options.getByRole('option').evaluate((option) => {
        const box = option.getBoundingClientRect()
        return option.contains(
          document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2),
        )
      }),
    )
    .toBe(true)
  await capture(page, info.outputPath('template-search.png'))
  await picker.press('Escape')
  await expect(options).toBeHidden()
  await picker.tap()
  await picker.fill('espada')
  await options.getByRole('option', { name: /Espada larga/ }).tap()
  await expect(options).toBeHidden()
  await page.setViewportSize(viewport)
  await expect(page.getByRole('textbox', { name: 'Nombre', exact: true })).toHaveValue(
    'Espada larga',
  )
  await page.getByRole('textbox', { name: 'Nombre', exact: true }).fill('Espada del alba')
  await forgeStep(page.getByRole('dialog'), 'Tipo y reglas')
  await expect(page.getByLabel('Dados de daño')).toHaveValue('1d8')
  await audit(page, info.outputPath('forge.png'))
  await forgeToEnd(page.getByRole('dialog'))
  await page.getByRole('dialog').getByRole('button', { name: 'Forjar objeto' }).click()
  await expect(page.getByRole('status').filter({ hasText: /./ })).toContainText(
    'Objeto guardado: Espada del alba',
  )
  // Row, Give, character, Give to: the storeroom's four taps, then a line on the list.
  await giveItem(page, 'Espada del alba', 'Arin')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: /./ })).toContainText(
    'Arin recibe Espada del alba.',
  )
  // For the DM the page opens on the stash; Arin is beside it.
  await page.goto(url)
  await page.getByRole('button', { name: 'Arin', exact: true }).click()
  await expect(
    page.getByRole('button', { name: /Espada del alba, (cantidad|quantity) 1/ }),
  ).toBeVisible()
})

test('Players cannot open the module until the DM turns it on', async ({ page }) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.goto(url)
  await expect(
    page.getByText('El DM todavía no ha abierto el inventario', { exact: false }),
  ).toBeVisible()
})

test('the Player sets a portrait that shows in the satchel and the sheet', async ({ page }) => {
  await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  await page.goto(url)
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8UaHBgA0wYRUdtBIAHicBeAYWg8oAAAAASUVORK5CYII=',
    'base64',
  )
  await page.locator('.inventory-head input[type=file]').setInputFiles({
    name: 'arin.png',
    mimeType: 'image/png',
    buffer: png,
  })
  // RYT-074: the editor always opens; crop is the default, fit adds black bars.
  const editor = page.getByRole('dialog', { name: 'Retrato de Arin' })
  await expect(editor.getByRole('radio', { name: 'Recortar' })).toBeChecked()
  const frame = editor.getByRole('img', { name: /Encuadre del retrato/ })
  await frame.focus()
  await page.keyboard.press('+')
  await page.keyboard.press('ArrowLeft')
  await editor.getByText('Encajar con bandas negras').click()
  await editor.getByRole('button', { name: 'Guardar retrato' }).click()
  await expect(editor).toHaveCount(0)
  // RYT-098: the medallion opens the viewer; the camera beside it stays its own control.
  const portrait = page.getByRole('button', { name: 'Ver el retrato de Arin' })
  await expect(portrait).toBeVisible()
  await expect(page.locator('.inventory-head label.portrait-edit')).toBeVisible()
  await expect(portrait.locator('label, input')).toHaveCount(0)
  await portrait.click()
  // RYT-230: the picture window; its picture is named once, as text beside it.
  const viewer = page.getByRole('dialog', { name: 'Arin', exact: true })
  await expect(viewer.locator('.art-window-picture img')).toBeVisible()
  await expect(viewer).toContainText('Retrato de Arin')
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(portrait).toBeFocused()
})

test('RYT-098 item pictures open the viewer from the item and the slot; the tile keeps opening the item', async ({
  page,
}, info) => {
  const fixture = await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  const named = (name: string) => fixture.inventory.definitions.find((d) => d.name === name)!
  named('Espada larga').image_path = `pre/${campaignId}/items/sword.webp`
  named('Armadura de cuero').image_path = `pre/${campaignId}/items/leather.webp`
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(url)
  // A tap on the tile still opens the item; the picture in its drawer opens the viewer.
  await page.getByRole('button', { name: /Espada larga, cantidad 1/ }).click()
  // J3-27: the drawer is titled with the item's name.
  const card = page.locator('.item-card-drawer')
  const picture = card.getByRole('button', { name: 'Ver la imagen de Espada larga' })
  await expect(picture).toHaveAttribute('aria-haspopup', 'dialog')
  await picture.click()
  // RYT-230: the picture window; its picture is named once, as text beside it.
  const viewer = page.locator('.art-window')
  await expect(viewer.locator('.art-window-picture img')).toBeVisible()
  await expect(viewer).toContainText('Imagen de Espada larga')
  await audit(page, info.outputPath('item-viewer.png'))
  // Over the drawer, Escape closes only the viewer and focus returns to the picture.
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(card).toBeVisible()
  await expect(picture).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(card).toHaveCount(0)
  // An item without a picture keeps its icon, which is not a button.
  await page.getByRole('button', { name: /Poción de curación, cantidad 3/ }).click()
  await expect(card.getByRole('button', { name: /Ver la imagen/ })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // The worn armour's picture opens by itself, and comes back to its place.
  await page.locator('.view-switch').getByText('Equipo', { exact: true }).click()
  await page.getByRole('button', { name: 'Torso: Armadura de cuero' }).click()
  const slot = page.getByRole('dialog', { name: 'Torso' })
  const armour = slot.getByRole('button', { name: 'Ver la imagen de Armadura de cuero' })
  await expect(slot.getByRole('button', { name: 'Quitar Armadura de cuero' })).toBeVisible()
  await expect(armour.locator('xpath=ancestor::button')).toHaveCount(0)
  await armour.click()
  await expect(page.getByRole('dialog', { name: 'Armadura de cuero', exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(slot).toBeVisible()
  await expect(armour).toBeFocused()
  await audit(page, info.outputPath('slot-picture.png'))
})

test('RYT-271 the painting of what can be worn is pressed with its line', async ({ page }) => {
  await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  await page.goto(url)
  await page.locator('.view-switch').getByText('Equipo', { exact: true }).click()
  await page.getByRole('button', { name: 'Torso: Armadura de cuero' }).click()
  const slot = page.getByRole('dialog', { name: 'Torso' })
  await slot.getByRole('button', { name: 'Quitar Armadura de cuero' }).click()
  await expect(slot).toHaveCount(0)
  await page.getByRole('button', { name: /^Torso: vacío/ }).click()
  const line = slot.getByRole('button', { name: /^Armadura de cuero/ })
  const art = (await line.locator('.thing').boundingBox())!
  await page.mouse.click(art.x + art.width / 2, art.y + art.height / 2)
  await expect(slot).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Torso: Armadura de cuero' })).toBeVisible()
})

test('RYT-271 without a connection an item whose picture never came is not a hole', async ({
  page,
  context,
}) => {
  const fixture = await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  fixture.inventory.definitions.find((d) => d.name === 'Espada larga')!.image_path =
    `pre/${campaignId}/items/sword.webp`
  await page.goto(`${url}?view=equipment`)
  await expect(page.locator('.figure')).toBeVisible()
  // The satchel, and the address of the picture, are asked for only now.
  await context.setOffline(true)
  await page.locator('.view-switch').getByText('Mochila', { exact: true }).click()
  const tile = page.getByRole('button', { name: /^Espada larga/ })
  await expect(tile.locator('.thing > :is(img, svg)')).toHaveCount(1)
})

test('J3-05 the purse shows in the header, and J3-11 a discard amount stops at the stack', async ({
  page,
}) => {
  await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  await page.route('**/rest/v1/character_resources*', (route) =>
    route.fulfill({ json: { gold: 120 } }),
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(url)
  await expect(page.getByRole('group', { name: 'Bolsa de Arin' })).toContainText('120 po')
  await page.getByRole('button', { name: /Poción de curación, cantidad 3/ }).click()
  const card = page.locator('.item-card-drawer')
  const amount = card.getByRole('textbox', { name: 'Cuántos descartar' })
  // RYT-149: the discard controls stay folded under the seal until asked for.
  await expect(amount).toBeHidden()
  const fold = card.getByRole('button', { name: 'Descartar…' })
  await expect(fold).toHaveAttribute('aria-expanded', 'false')
  await fold.click()
  await expect(fold).toHaveAttribute('aria-expanded', 'true')
  await amount.fill('9')
  await expect(amount).toHaveValue('3')
  await expect(card.getByText('Solo tienes 3')).toBeVisible()
  await expect(card.getByText('Descartar 3')).toBeVisible()
  await card.getByRole('button', { name: /Todo \(3\)/ }).click()
  await expect(amount).toHaveValue('3')
  await amount.fill('0')
  await expect(amount).toHaveValue('1')
  await expect(card.getByText('Descartar 1')).toBeVisible()
})

test('RYT-149 tap, hold, keyboard and a double tap each spend exactly one unit', async ({
  page,
}, info) => {
  await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const uses: number[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/rpc/use_item')) uses.push(Date.now())
  })
  await page.goto(url)
  await page.getByRole('button', { name: /Poción de curación, cantidad 3/ }).click()
  const card = page.locator('.item-card-drawer')
  // The effect leads; discarding is folded away and the menu names its actions.
  await expect(card.locator('.item-card-effect')).toHaveText('Gasta 1 de 3')
  await expect(card.getByRole('textbox', { name: 'Cuántos descartar' })).toBeHidden()
  // Without anyone to trade with the menu would only repeat the Discard row, so it is left out.
  await expect(card.getByRole('button', { name: 'Más acciones' })).toHaveCount(0)
  const seal = card.getByRole('button', { name: /Usar 1 × Poción/ })
  // Two activations in a row, as a screen reader's double tap sends them: one unit.
  await seal.evaluate((element: HTMLElement) => {
    element.click()
    element.click()
  })
  await expect(card.locator('.card-result')).toContainText('Usaste 1. Te quedan 2')
  await expect(card.getByText('×2')).toBeVisible()
  await expect(card.getByRole('alert')).toHaveCount(0)
  expect(uses).toHaveLength(1)
  await expect(card.getByRole('textbox', { name: 'Cuántos descartar' })).toBeHidden()
  await audit(page, info.outputPath('card-result.png'))
  // Hold: one more.
  const box = (await seal.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(800)
  await page.mouse.up()
  await expect(card.locator('.card-result')).toContainText('Usaste 1. Te queda 1')
  expect(uses).toHaveLength(2)
  // The result line's undo puts it back.
  await card
    .locator('.card-result')
    .getByRole('button', { name: /Deshacer/ })
    .click()
  await expect(card.getByText('×2')).toBeVisible()
  // A failed use can be tried again; the earlier result line does not claim it worked.
  let failOnce = true
  await page.route('**/rpc/use_item', (route) => {
    if (!failOnce) return route.fallback()
    failOnce = false
    return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
  })
  await seal.focus()
  await page.keyboard.press('Enter')
  await expect(card.getByRole('alert')).toBeVisible()
  await expect(card.locator('.card-result')).toHaveCount(0)
  // The retry is a double activation too: still one request.
  await seal.evaluate((element: HTMLElement) => {
    element.click()
    element.click()
  })
  await expect(card.getByRole('alert')).toHaveCount(0)
  await expect(card.locator('.card-result')).toContainText('Usaste 1. Te queda 1')
  expect(uses).toHaveLength(4)
})

test('RYT-260 every stack is named with the words its tile or row shows', async ({ page }) => {
  await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  await page.goto(url)
  await expect(page.locator('.item-tile').first()).toBeVisible()
  await expectNamesHoldText(page, '#main-content')
  await page.locator('.store-view label').nth(1).click()
  await expect(page.locator('.satchel-list .store-row').first()).toBeVisible()
  await expectNamesHoldText(page, '#main-content')
})

test('RYT-262 a loaded satchel names what weighs most and the penalty in the reader’s unit', async ({
  page,
}) => {
  const fixture = await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  const bow = fixture.inventory.definitions.find((d) => d.name === 'Espada larga')!
  bow.properties = { ...(bow.properties as Record<string, unknown>), range: '150/600' }
  const heavy = fixture.inventory.definitions.find((d) => d.name === 'Flecha')!
  const load = page.locator('.balance')
  await page.goto(url)
  await expect(load).toContainText('Sin penalización')
  await expect(load).not.toContainText('Lo que más pesa')
  heavy.name = 'Paquete de explorador'
  heavy.weight_lb =
    90 / fixture.inventory.stacks.find((s) => s.definition_id === heavy.id)!.quantity
  await page.reload()
  await expect(load).toContainText('Cargado: −3 m')
  await expect(load).toContainText(
    'Lo que más pesa: Paquete de explorador, más que todo lo demás junto.',
  )
  // The announced line keeps to the load; the reason is said once, outside it.
  await expect(load.locator('[aria-live]')).not.toContainText('pesa')
  // A tie of weights names both.
  bow.weight_lb = 90
  await page.reload()
  await expect(load).toContainText(/Lo que más pesa: .+ y .+\./)
  await page.getByRole('button', { name: /^Espada larga/ }).click()
  await expect(page.getByRole('dialog')).toContainText('45/180 m')
})

test('RYT-271 what is worn, what happened and what can be worn show the painting of each thing', async ({
  page,
}) => {
  const f = await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  const sword = f.inventory.definitions.find((d) => d.name === 'Espada larga')!
  sword.basic_key = 'longsword'
  await page.goto(url)
  await page.getByText('Equipo', { exact: true }).click()
  await page.getByRole('button', { name: /^Mano principal/ }).click()
  const picker = page.getByRole('dialog', { name: 'Mano principal' })
  const own = /items\/basic\/(thumbs\/)?longsword/
  await expect(
    picker.getByRole('button', { name: /^Espada larga/ }).locator('img'),
  ).toHaveAttribute('src', own)
  await picker.getByRole('button', { name: /^Espada larga/ }).click()
  await expect(
    page.getByRole('button', { name: /^Mano principal: Espada larga/ }).locator('img'),
  ).toHaveAttribute('src', own)
  await page.getByText('Bitácora', { exact: true }).click()
  await expect(
    page.locator('.ledger-entry').filter({ hasText: 'Espada larga' }).first().locator('img'),
  ).toHaveAttribute('src', own)
})

test('RYT-292 what somebody takes away while it is open closes, and says so', async ({ page }) => {
  const { inventory } = await identityFixture(page, {
    player: true,
    sheet: 'complete',
    inventory: true,
  })
  await page.clock.install()
  await page.goto(url)
  await page.getByRole('button', { name: /^Espada larga/ }).click()
  await expect(page.getByRole('dialog', { name: 'Espada larga' })).toBeVisible()
  const sword = inventory.definitions.find((item) => item.name === 'Espada larga')!
  inventory.stacks.find((stack) => stack.definition_id === sword.id)!.quantity = 0
  // The next reading, without waiting for it.
  await page.clock.fastForward('01:00')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.inventory-notice')).toHaveText(
    'Espada larga ya no está en la mochila.',
  )
  await expect(page.getByRole('heading', { level: 1, name: 'Inventario' })).toBeFocused()
})

test('RYT-292 a copy that changed meanwhile is refused once, and then saved', async ({ page }) => {
  const { inventory } = await identityFixture(page, {
    player: true,
    sheet: 'complete',
    inventory: true,
  })
  const sword = inventory.definitions.find((item) => item.name === 'Espada larga')!
  const stack = inventory.stacks.find((one) => one.definition_id === sword.id)!
  const sent: number[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/rpc/set_item_copy'))
      sent.push(request.postDataJSON().expected_revision as number)
  })
  await page.goto(url)
  await page.getByRole('button', { name: /^Espada larga/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Personalizar' }).click()
  const editor = page.getByRole('dialog')
  await editor.getByRole('textbox', { name: 'Nombre' }).fill('Alba')
  stack.revision += 1
  const save = editor.getByRole('button', { name: /^Guardar/ })
  await save.click()
  await expect(editor.getByRole('alert')).toBeVisible()
  await save.click()
  await expect(editor).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Alba/ })).toBeVisible()
  expect(sent).toEqual([stack.revision - 2, stack.revision - 1])
})

test('RYT-292 a name is searched in one go, whichever piles it leaves', async ({ page }) => {
  await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  await page.goto(url)
  const find = page.getByRole('button', { name: 'Buscar y filtrar' })
  const before = (await find.boundingBox())!
  await find.click()
  const field = page.getByRole('textbox', { name: 'Buscar en la mochila' })
  await expect(field).toBeFocused()
  // The button stays where the finger left it.
  expect((await find.boundingBox())!.y).toBeCloseTo(before.y, 0)
  const at = (await field.boundingBox())!.y
  await page.keyboard.type('espadas')
  await expect(field).toHaveValue('espadas')
  await expect(page.getByText('Nada coincide', { exact: false })).toBeVisible()
  expect((await field.boundingBox())!.y).toBeCloseTo(at, 0)
  await page.keyboard.press('Backspace')
  await expect(page.locator('.item-tile')).toHaveCount(1)
  await expect(field).toBeFocused()
})
