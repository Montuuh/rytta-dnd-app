import { expect, test, type Page, type TestInfo } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { beaId, campaignId, characterId } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { shopsFixture } from './fixtures/shops.ts'
import { wardrobe } from './fixtures/wardrobe.ts'

/** RYT-293: what an item hides, from its Player's side and from the DM's. */
const inventory = `./campaign/${campaignId}/inventory`
const store = `./campaign/${campaignId}/members?panel=items`

async function audit(page: Page, info: TestInfo, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await expectTouchTargets(page, 'main button:visible, [role="dialog"] button:visible')
  await capture(page, info.outputPath(`${name}.png`))
}
const reading = (page: Page, language: string, scheme: string) =>
  page.addInitScript(
    ({ language, scheme }) => {
      localStorage.setItem('rytta-language', language)
      localStorage.setItem('rytta-color-scheme', scheme)
    },
    { language, scheme },
  )

for (const [language, scheme] of [
  ['es', 'dark'],
  ['en', 'light'],
] as const)
  test(`${language} ${scheme} the Player examines what nobody knows, and the seal breaks`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es')
    test.setTimeout(90_000)
    const es = language === 'es'
    await reading(page, language, scheme)
    const { fixture, hide } = await wardrobe(page)
    const ring = hide('ring-of-protection', { name: 'Cobre', description: 'Frío al tacto.' })
    hide('potion-of-heroism', { name: 'Frasco' })
    await page.goto(inventory)
    await page.addStyleTag({ content: 'html { font-size: 150%; }' })
    const piece = page.getByRole('button', {
      name: es ? /^Cobre,.*sin identificar/i : /^Cobre,.*unidentified/i,
    })
    await expect(piece).toBeVisible()
    await audit(page, info, `satchel-${language}`)
    await piece.click()
    const card = page.getByRole('dialog')
    await expect(card).not.toContainText(/protecci|protection/i)
    await expect(card).toContainText(es ? 'Sin identificar' : 'Unidentified')
    // One button for both steps: the keyboard stays on it.
    const study = card.getByRole('button', {
      name: es
        ? /(Examinar en el descanso|No examinarlo): Cobre/
        : /(rest|Do not examine it): Cobre/,
    })
    await study.focus()
    await page.keyboard.press('Enter')
    await expect(card).toContainText(
      es
        ? 'Se examina al terminar el próximo descanso'
        : 'It is examined at the end of the next rest',
    )
    await expect(study).toBeFocused()
    await audit(page, info, `card-${language}`)
    await page.keyboard.press('Escape')
    await expect(card).toHaveCount(0)
    // A sip tells a potion at once, and does not spend it.
    await page.getByRole('button', { name: /^Frasco/ }).click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: es ? /^Probar un sorbo/ : /^Take a sip/ })
      .click()
    const found = page.locator('.reveal')
    await expect(found).toContainText(es ? 'Poción de heroísmo' : 'Potion of Heroism')
    await expect(found).toContainText(es ? 'Hasta ahora, Frasco' : 'Until now, Frasco')
    await audit(page, info, `reveal-${language}`)
    await page.keyboard.press('Escape')
    await expect(found).toHaveCount(0)
    await expect(page.getByRole('dialog')).toContainText('×1')
    await page.keyboard.press('Escape')
    // The rest ends elsewhere: what was found out is told here, once, and it may be attuned to from there.
    fixture.inventory.secrets.open(ring.stack)
    await page.reload()
    await expect(found).toContainText(es ? 'Anillo de protección' : 'Ring of Protection')
    await found.getByRole('button', { name: es ? 'Sintonizar' : 'Attune' }).press('Enter')
    await expect(found.getByRole('status')).toContainText(
      es ? 'Anillo de protección' : 'Ring of Protection',
    )
    await found.getByRole('button', { name: es ? 'Cerrar' : 'Close' }).press('Enter')
    await expect(found).toHaveCount(0)
    expect(ring.stack.attunement).toBe('pending')
    await page.reload()
    await expect(
      page.getByRole('button', { name: /^(Anillo de protección|Ring of Pro)/ }),
    ).toBeVisible()
    await expect(found).toHaveCount(0)
  })

test('a curse is told, says what it holds, and refuses in words', async ({ page }, info) => {
  const { fixture, put, hide } = await wardrobe(page)
  put('chainMail')
  const armor = hide(
    'demon-armor',
    { hidden: false, looks: 'chainMail' },
    { slot: 'body', attunement: 'attuned' },
  )
  // As somebody resolved it: a demon armour is one of those that there are.
  armor.truth.slot_kind = 'body'
  fixture.inventory.definitions.at(-1)!.slot_kind = 'body'
  await page.goto(`${inventory}?view=equipment`)
  await expect(page.locator('.figure')).toBeVisible()
  await expect(page.locator('main')).not.toContainText(/demon|maldici/i)
  fixture.inventory.secrets.open(armor.stack)
  await page.reload()
  const found = page.locator('.reveal')
  await expect(found).toContainText('Tiene una maldición')
  await expect(found).toContainText('No te lo puedes quitar')
  await expect(found.getByRole('button', { name: 'Cerrar' })).toBeInViewport()
  await audit(page, info, 'curse')
  await found.getByRole('button', { name: 'Cerrar' }).press('Enter')
  await page.getByRole('button', { name: /^Torso/ }).click()
  const place = page.getByRole('dialog')
  await expect(place).toContainText('No te lo puedes quitar')
  await place.getByRole('button', { name: /^Quitar/ }).click()
  await expect(place.getByRole('alert')).toContainText('Levantar maldición')
  await audit(page, info, 'cursed-place')
  await page.goto(`./campaign/${campaignId}/party/${characterId}`)
  const acts = page.locator('.active-now summary')
  await expect(acts).toContainText('Armadura demoníaca')
  await acts.press('Enter')
  await expect(page.locator('.active-now')).toContainText('No te lo puedes quitar')
})

test('the DM sees both faces under each character and tells with two presses', async ({
  page,
}, info) => {
  const { fixture, hide } = await wardrobe(page, { player: false })
  const cloak = hide('cloak-of-protection', { name: 'Capa gris' }, { slot: 'cloak' })
  hide('ring-of-protection', { name: 'Cobre' })
  hide('ring-of-evasion', { name: 'Hueso' }, { who: beaId })
  await page.goto(inventory)
  await page.locator('.inventory-roster-key').nth(1).click()
  const hidden = page.locator('.party-hidden')
  // What they wear is there; what waits in the satchels comes with the filter.
  await expect(hidden).toHaveCount(1)
  await expect(hidden).toContainText('Es: Capa de protección')
  await expect(hidden).not.toContainText('Cobre')
  await page.getByRole('switch', { name: 'Solo lo oculto' }).press('Space')
  await expect(hidden).toHaveCount(2)
  await expect(hidden.first()).toContainText('Cobre')
  await audit(page, info, 'party')
  const tell = hidden
    .first()
    .getByRole('button', { name: /^(Contárselo|Sí, contárselo) a .*: Capa/ })
  await tell.press('Enter')
  await expect(hidden.first()).toContainText('ya no hay vuelta atrás')
  expect(cloak.stack.definition_id).not.toBe(cloak.truth.id)
  await tell.press('Enter')
  await expect(hidden.first()).toContainText('Contado: Capa de protección.')
  expect(cloak.stack.definition_id).toBe(cloak.truth.id)
  expect(fixture.inventory.secrets.reveals).toHaveLength(1)
})

test('changing one’s mind arms what was pressed, and nothing else', async ({ page }) => {
  const { fixture, hide } = await wardrobe(page, { player: false })
  const names = ['Uno', 'Dos', 'Tres', 'Cuatro']
  for (const [at, key] of [
    'ring-of-evasion',
    'ring-of-warmth',
    'ring-of-jumping',
    'ring-of-swimming',
  ].entries())
    hide(key, { name: names[at] })
  await page.goto(inventory)
  await page.locator('.inventory-roster-key').nth(1).click()
  await page.getByRole('switch', { name: 'Solo lo oculto' }).press('Space')
  const rows = page.locator('.party-hidden .rows-line')
  const of = (name: string) => rows.filter({ hasText: name }).getByRole('button')
  const press = async (name: string, times = 1) => {
    const box = (await of(name).boundingBox())!
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    for (let n = 0; n < times; n++)
      if (page.viewportSize()!.width < 768) await page.touchscreen.tap(x, y)
      else await page.mouse.click(x, y)
  }
  for (const name of names) {
    await press(name)
    await expect(of(name)).toHaveText('Sí, contárselo')
    await expect(rows.getByText('Sí, contárselo')).toHaveCount(1)
    // Longer than the two taps of one hand.
    await page.waitForTimeout(600)
  }
  // A press on nothing lets it go.
  await page.getByRole('heading', { name: 'Equipo del grupo' }).click()
  await expect(rows.getByText('Sí, contárselo')).toHaveCount(0)
  await page.waitForTimeout(600)
  // Two taps in a row arm it and tell nothing: the warning has to be read.
  await press('Uno', 2)
  await expect(of('Uno')).toHaveText('Sí, contárselo')
  await page.waitForTimeout(300)
  expect(fixture.inventory.secrets.reveals).toEqual([])
  await expect(rows).toHaveCount(4)
})

test('the storeroom keeps what a thing seems, and gives it so', async ({ page }, info) => {
  const { fixture, define } = await wardrobe(page, { player: false })
  const ring = define('ring-of-protection')
  await page.goto(store)
  await page
    .getByRole('button', { name: /^Anillo de protección/ })
    .first()
    .click()
  const sheet = page.getByRole('dialog').or(page.locator('.store-pane')).first()
  await sheet.getByRole('button', { name: 'Lo que parece' }).click()
  const face = page.getByRole('dialog', { name: 'Lo que parece' })
  await face.getByRole('textbox', { name: 'Nombre' }).fill('Cobre')
  await face.getByRole('textbox', { name: 'Lo que se le nota' }).fill('Frío al tacto.')
  await audit(page, info, 'face')
  await face.getByRole('button', { name: 'Guardar' }).click()
  await expect(sheet).toContainText('Se da sin identificar, como Cobre')
  await sheet.getByRole('button', { name: 'Dar', exact: true }).click()
  await expect(page.getByRole('switch', { name: 'Sin identificar' })).toBeChecked()
  await audit(page, info, 'giving')
  await page.getByRole('radio', { name: /^Arin/ }).check({ force: true })
  await page.getByRole('button', { name: /^Dar(le)? a Arin|^Dar a/ }).click()
  await expect
    .poll(() => fixture.inventory.stacks.map((one) => one.definition_id).length)
    .toBeGreaterThan(0)
  const given = fixture.inventory.stacks.at(-1)!
  expect(given.definition_id).not.toBe(ring.id)
  expect(fixture.inventory.definitions.find((one) => one.id === given.definition_id)).toMatchObject(
    { name: 'Cobre', rarity: 'common', properties: { unidentified: true } },
  )
})

test('the loot asks once about what is prepared or cursed, and hides the rest from its row', async ({
  page,
}, info) => {
  const { fixture, define } = await wardrobe(page, { player: false })
  const ring = define('ring-of-protection')
  define('ring-of-evasion')
  define('shield-of-missile-attraction')
  const { secrets } = fixture.inventory
  await page.goto(`${store}&do=loot`)
  const list = page.getByRole('list', { name: 'Objetos del almacén' })
  const row = (name: RegExp) => list.getByRole('listitem').filter({ hasText: name })
  // Magic without a secret goes as it is, with no question.
  await row(/Anillo de evasión/)
    .getByRole('button', { name: /añadir/ })
    .click()
  await expect(row(/Anillo de evasión/)).toContainText('Alijo 1')
  await expect(page.getByRole('dialog')).toHaveCount(1)
  // Hidden from its row, from then on it goes so.
  await page.getByRole('button', { name: 'Dar sin identificar: Anillo de protección' }).click()
  const asked = page.getByRole('dialog', { name: 'Anillo de protección' })
  await expect(asked.getByRole('switch', { name: 'Sin identificar' })).toBeChecked()
  await audit(page, info, 'loot')
  await asked.getByRole('button', { name: 'Añadir' }).click()
  await expect(asked).toHaveCount(0)
  const given = row(/Anillo de protección/)
  await expect(given).toContainText('Se da sin identificar, como Anillo')
  await given.getByRole('button', { name: /añadir/ }).click()
  await expect(given).toContainText('Alijo 2')
  expect(secrets.layers.size).toBe(1)
  expect(secrets.faces.get(String(ring.id))).toMatchObject({ hidden: true, name: 'Anillo' })
  // A curse is asked about by itself.
  await row(/Escudo de atraer/)
    .getByRole('button', { name: /añadir/ })
    .click()
  const cursed = page.getByRole('dialog', { name: 'Escudo de atraer proyectiles' })
  const told = cursed.getByRole('combobox', { name: 'La maldición se cuenta' })
  await expect(told).toHaveValue('acts')
  await told.selectOption('Solo la cuento yo')
  await cursed.getByRole('button', { name: 'Añadir' }).click()
  await expect(cursed).toHaveCount(0)
  if (page.viewportSize()!.width < 768)
    await page.getByRole('button', { name: 'Ver el carrito' }).click()
  await expect(page.locator('.cart-line', { hasText: 'Es: Anillo de protección' })).toBeVisible()
  await expect(
    page.locator('.cart-line', { hasText: 'Es: Escudo de atraer proyectiles' }),
  ).toContainText('Escudo contra proyectiles')
  await audit(page, info, 'cart')
})

test('a saved lot asks too, and nobody gets what it is', async ({ page }) => {
  const { fixture, define } = await wardrobe(page, { player: false })
  const ring = define('ring-of-protection')
  const shield = define('shield-of-missile-attraction')
  const { secrets, lootBatches } = fixture.inventory
  secrets.faces.set(String(ring.id), {
    hidden: true,
    name: 'Cobre',
    description: '',
    translations: null,
    looks: null,
    value_gp: null,
    sealed: true,
    by_rest: true,
    curse: 'acts',
  })
  lootBatches.push({
    id: crypto.randomUUID(),
    name: 'Tesoro',
    allocations: [ring, shield, define('ring-of-evasion')].map((one) => ({
      stash: true,
      definition_id: String(one.id),
      quantity: 1,
    })) as never,
  })
  await page.goto(`${store}&do=loot`)
  await page.getByRole('button', { name: 'Usar un lote guardado' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Tesoro', exact: true }).click()
  const asked = page.getByRole('dialog', { name: 'Anillo de protección' })
  await expect(asked).toContainText('Cobre')
  await asked.getByRole('button', { name: 'Añadir' }).click()
  // One question after another, each with its own answer.
  const next = page.getByRole('dialog', { name: 'Escudo de atraer proyectiles' })
  await next.getByRole('combobox', { name: 'La maldición se cuenta' }).selectOption('dm')
  await next.getByRole('button', { name: 'Añadir' }).click()
  await expect(next).toHaveCount(0)
  await expect(page.locator('.cart-line', { hasText: 'Es: Anillo de protección' })).toContainText(
    'Cobre',
  )
  await expect(
    page.locator('.cart-line', { hasText: 'Es: Escudo de atraer proyectiles' }),
  ).toBeVisible()
  await expect(page.locator('.cart-line', { hasText: /^Anillo de evasión/ })).toBeVisible()
})

test('the forge gives what it has just made as it seems', async ({ page }) => {
  const { fixture } = await wardrobe(page, { player: false })
  const { secrets, stacks, definitions } = fixture.inventory
  const named = (id: string) => definitions.find((one) => one.id === id)!.name
  await page.goto(`${store}&do=new`)
  const forge = page.getByRole('dialog').first()
  await forge.getByRole('button', { name: /^En blanco/ }).click()
  await forge.getByRole('textbox', { name: 'Nombre', exact: true }).first().fill('Yelmo del eco')
  await forge.getByRole('button', { name: 'Siguiente' }).click()
  await forge.getByRole('switch', { name: 'Está maldito' }).press('Space')
  await forge.getByRole('textbox', { name: 'Qué hace la maldición' }).fill('Oyes voces.')
  await forge.getByRole('textbox', { name: 'Cómo se llama hasta que se cuente' }).fill('Yelmo')
  await forge.getByRole('button', { name: 'Siguiente' }).click()
  await forge.getByRole('button', { name: /^Arin/ }).click()
  await forge.getByRole('button', { name: /^Forjar/ }).click()
  const how = page.getByRole('dialog', { name: 'Yelmo del eco' })
  await expect(how.getByRole('combobox', { name: 'La maldición se cuenta' })).toBeVisible()
  await how.getByRole('button', { name: 'Dar', exact: true }).click()
  await expect.poll(() => stacks.length).toBe(1)
  expect(named(stacks[0]!.definition_id)).toBe('Yelmo')
  expect(secrets.layers.has(stacks[0]!.definition_id)).toBe(true)
})

test('the DM is warned beside the button, and the keyboard stays after each step', async ({
  page,
}) => {
  const { fixture, hide } = await wardrobe(page, { player: false })
  const axe = hide('berserker-axe', { name: 'Hacha vieja' }, { attunement: 'attuned' })
  await page.goto(`${inventory}?character=${characterId}`)
  await page.getByRole('button', { name: /^Hacha vieja/ }).click()
  const card = page.getByRole('dialog')
  const layers = card.getByRole('region', { name: 'Lo que oculta' })
  await layers.getByRole('button', { name: 'Contárselo' }).press('Enter')
  const warning = layers.getByText('Cuando lo haya visto ya no hay vuelta atrás.')
  await expect(warning).toBeInViewport()
  await expect(layers.getByRole('button', { name: 'Sí, contárselo' })).toBeInViewport()
  // Escape lets it go without closing the card.
  await page.keyboard.press('Escape')
  await expect(warning).toHaveCount(0)
  await layers.getByRole('button', { name: 'Contárselo' }).press('Enter')
  await layers.getByRole('button', { name: 'Sí, contárselo' }).press('Enter')
  await expect(layers).toBeFocused()
  // Its curse is still hidden: lifting it tells it, and asks twice.
  await layers.getByRole('button', { name: 'Levantar maldición' }).press('Enter')
  await expect(layers).toContainText('También sabrá todo lo que oculta.')
  expect(axe.stack.definition_id).not.toBe(axe.truth.id)
  await layers.getByRole('button', { name: 'Sí, levantarla' }).press('Enter')
  await expect.poll(() => axe.stack.definition_id).toBe(axe.truth.id)
  await expect(layers).toBeFocused()
  expect(fixture.inventory.secrets.reveals.at(-1)?.layer).toBe('curse')
  // What opens over the card gives the keyboard back.
  const change = layers.getByRole('button', { name: 'Ocultar lo que es' })
  await change.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Lo que parece' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(change).toBeFocused()
})

test('on the place, whoever moves on after a step is not pulled back', async ({ page }) => {
  const { hide } = await wardrobe(page, { player: false })
  hide('cloak-of-protection', { name: 'Capa gris' }, { slot: 'cloak' })
  await page.goto(`${inventory}?character=${characterId}&view=equipment`)
  await page.getByRole('button', { name: /^Capa: Capa gris/ }).click()
  const layers = page.getByRole('dialog').getByRole('region', { name: 'Lo que oculta' })
  await layers.getByRole('button', { name: 'Contárselo' }).press('Enter')
  await layers.getByRole('button', { name: 'Sí, contárselo' }).press('Enter')
  await expect(layers).toBeFocused()
  await page.waitForTimeout(400)
  await page.keyboard.press('Tab')
  await page.waitForTimeout(600)
  await expect(layers).not.toBeFocused()
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY')
})

test('finding out with three attunements says why it cannot be attuned to, also lying down', async ({
  page,
}) => {
  const { fixture, put, hide } = await wardrobe(page)
  for (const key of ['ring-of-evasion', 'cloak-of-protection', 'amulet-of-health'])
    put(key, { attunement: 'attuned' })
  const ring = hide('ring-of-protection', { name: 'Cobre' })
  await page.goto(inventory)
  await expect(page.getByRole('button', { name: /^Cobre/ })).toBeVisible()
  fixture.inventory.secrets.open(ring.stack)
  const size = page.viewportSize()!
  await page.setViewportSize({ width: 844, height: 390 })
  await page.reload()
  const found = page.locator('.reveal')
  const attune = found.getByRole('button', { name: 'Sintonizar' })
  const later = found.getByRole('button', { name: 'Ahora no' })
  for (const font of ['100%', '150%']) {
    await page.addStyleTag({ content: `html { font-size: ${font}; }` })
    for (const button of [attune, later]) await expect(button).toBeInViewport({ ratio: 1 })
  }
  await page.setViewportSize(size)
  // A press that was for something else does not take it away.
  await page.mouse.click(4, 4)
  await expect(found).toBeVisible()
  await attune.press('Enter')
  await expect(found.getByRole('alert')).toContainText(/tres|3/)
  await expect(attune).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(found).toHaveCount(0)
})

test('a shop sells what has a secret as what it seems, and the DM reads what it is', async ({
  page,
}, info) => {
  const { fixture, define } = await wardrobe(page, { player: false })
  await shopsFixture(page, fixture)
  const shield = define('shield-plus1', { value_gp: 3500 })
  define('shield-of-missile-attraction', { value_gp: 2000 })
  const { secrets } = fixture.inventory
  secrets.faces.set(String(shield.id), {
    hidden: true,
    name: 'Escudo viejo',
    description: '',
    translations: null,
    looks: 'shield',
    value_gp: null,
    sealed: false,
    by_rest: true,
    curse: 'acts',
  })
  await page.goto(`./campaign/${campaignId}/shops`)
  await page.getByRole('button', { name: 'Añadir objeto' }).first().click()
  const picker = page.getByRole('dialog').first()
  for (const name of [/^Escudo \+1/, /^Escudo de atraer/])
    await picker
      .getByRole('checkbox', { name })
      .or(picker.getByRole('button', { name }))
      .first()
      .click()
  await picker.getByRole('button', { name: /^Añadir 2/ }).click()
  const first = page.getByRole('dialog', { name: 'Escudo +1' })
  await first.getByRole('button', { name: 'Añadir a tienda' }).click()
  const second = page.getByRole('dialog', { name: 'Escudo de atraer proyectiles' })
  // Thinking better of one leaves only that one out.
  await second.getByRole('button', { name: 'Cerrar' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const row = page.locator('.stock-row', { hasText: 'Escudo viejo' })
  await expect(row).toContainText('Es: Escudo +1')
  // The price of what it is would tell it: it waits hidden until the DM writes one.
  await expect(row).not.toContainText('3500')
  await expect(row.locator('.stock-row-seen')).toBeVisible()
  await expect(page.locator('.stock-row', { hasText: 'Escudo de atraer proyectiles' })).toHaveCount(
    0,
  )
  await audit(page, info, 'shop')
})
