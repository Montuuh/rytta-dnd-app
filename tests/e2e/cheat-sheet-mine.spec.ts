import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, dmId, identityFixture, otherCampaignId } from './fixtures/identity.ts'
import { cheatServer, type CheatServer } from './fixtures/cheat-sheet.ts'
import { searchTable } from './fixtures/table-search.ts'
import { expectNamesHoldText, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { enterPlayerView, leavePlayerView, profileMenu } from './fixtures/player-view.ts'

// RYT-268, D8 and D9: "Lo tuyo", the DM's own leaf: names, the paper and what they have pinned.
const base = `./campaign/${campaignId}`
const homebrewId = '50000000-0000-4000-8000-000000000001'
const fireball = { kind: 'rule', ref: 'spell.fireball', name: 'Bola de fuego' } as const
const hardRest = { kind: 'rule', ref: `homebrew.${homebrewId}`, name: 'Descanso duro' } as const
const bandit = { kind: 'creature', ref: 'srd:bandit', name: 'Bandido' } as const

const trigger = (page: Page) => page.locator('header [data-cheat-trigger]')
const sheet = (page: Page) => page.getByRole('dialog', { name: /^(Chuleta|Cheat sheet)$/ })
const mine = (page: Page) => page.locator('#cheat-sheet-panel-mine')
const paper = (page: Page) => mine(page).getByRole('textbox', { name: /^(Tu papel|Your paper)$/ })
const rows = (page: Page) => mine(page).locator('.chs-pin')
const row = (page: Page, name: string) => rows(page).filter({ hasText: name })
const people = (page: Page) => mine(page).locator('.chs-people li')
const notice = (page: Page) => page.locator('.mantine-Notifications-root').getByRole('alert')

const own = (server: CheatServer) => server.sheetOf(dmId, campaignId)
const saved = (server: CheatServer) => expect.poll(() => own(server).note)
const drafts = (page: Page) =>
  page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('rytta.cheat.note')))

async function openMine(page: Page) {
  await trigger(page).click()
  await sheet(page)
    .getByRole('tab', { name: /^(Lo tuyo|Yours)$/ })
    .click()
  await expect(mine(page)).toBeInViewport()
}
async function close(page: Page) {
  await sheet(page)
    .getByRole('button', { name: /^(Cerrar la chuleta|Close the cheat sheet)$/ })
    .click()
  await expect(sheet(page)).toHaveCount(0)
}
/** A campaign with something of every kind to pin. */
async function visit(page: Page, start: Partial<ReturnType<CheatServer['sheetOf']>> = {}) {
  const { fixture, combat } = await searchTable(page, { as: 'dm' })
  const server = cheatServer(page)
  Object.assign(own(server), start)
  await page.goto(`${base}/party`)
  await expect(trigger(page)).toBeVisible()
  return { server, fixture, combat }
}
async function axeClean(page: Page) {
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
}

test('a rule, a creature and a thing are pinned from their own page, and say so', async ({
  page,
}) => {
  const { server, fixture } = await visit(page)
  const item = fixture.inventory.definitions[0]!
  const pin = page.locator('main').getByRole('button', { name: /en la Chuleta$/ })
  const pinned = page.getByRole('button', { name: /^Fijado: quitar .+ de la Chuleta$/ })

  await page.goto(`${base}/glossary/spell.fireball`)
  await pin.click()
  await expect(pinned).toBeVisible()
  await expectTouchTargets(page, '.pin-button:visible')
  // Once more and it is off; what is said is what there is.
  await pinned.click()
  await expect(pin).toBeVisible()
  await expect.poll(() => own(server).pins).toEqual([])
  await pin.click()
  await expect.poll(() => own(server).pins.length).toBe(1)
  await page.goto(`${base}/glossary/homebrew.${homebrewId}`)
  await pin.click()
  await expect(pinned).toBeVisible()

  await page.goto(`${base}/members?panel=bestiary&creature=srd%3Abandit`)
  const head = page.locator('.sb-name-row')
  await head.locator('.pin-button').click()
  await expect(head.locator('.pin-button')).toHaveAccessibleName(
    'Fijado: quitar Bandido de la Chuleta',
  )

  await page.goto(`${base}/members?panel=items&item=${item.id}`)
  const actions = page.locator('.item-sheet-more')
  await actions.locator('.pin-button').click()
  await expect(actions.locator('.pin-button')).toHaveAccessibleName(/^Fijado/)
  await expect
    .poll(() => own(server).pins.map(({ kind }) => kind))
    .toEqual(['rule', 'rule', 'creature', 'item'])

  await page.goto(`${base}/party`)
  await openMine(page)
  await expect(rows(page)).toHaveCount(4)
  await expect(rows(page).nth(0)).toContainText('Conjuro')
  await expect(rows(page).nth(0)).toContainText('8d6')
  await expect(rows(page).nth(1)).toContainText('De la casa')
  await expect(rows(page).nth(2)).toContainText('CA 12')
  await expect(rows(page).nth(3)).toContainText(String(item.name))

  // A rule opens whole in the sheet and comes back to its line; a house rule too.
  for (const name of ['Bola de fuego', 'Descanso duro']) {
    await row(page, name).locator('.chs-pin-main').click()
    const whole = sheet(page).locator('.chs-rule')
    await expect(whole.getByRole('heading', { name })).toBeFocused()
    await expect(whole.getByRole('button', { name: `Fijado: quitar ${name}` })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(row(page, name).locator('.chs-pin-main')).toBeFocused()
  }
  // The others have a page.
  await row(page, 'Bandido').getByRole('link').click()
  await expect(page).toHaveURL(/panel=bestiary&creature=srd%3Abandit/)
  await expect(sheet(page)).toHaveCount(0)
  await page.goBack()
  await expect(page).toHaveURL(/\/party$/)
})

test('a definition and the best match of the search have it too', async ({ page }) => {
  const { server } = await visit(page)
  const field = page.locator('[data-search-field]')
  await page.locator('[data-search-trigger]').click()
  await field.fill('bandido')
  const pin = page.locator('.sx-pin').getByRole('button')
  await expect(pin).toHaveAccessibleName('Fijar Bandido en la Chuleta')
  await expectTouchTargets(page, '.sx-pin button', { height: 44, width: 44 })
  await pin.click()
  await expect(pin).toHaveAccessibleName('Fijado: quitar Bandido de la Chuleta')
  await expect(field).toBeFocused()
  await expect(page.getByRole('listbox').getByRole('button')).toHaveCount(0)
  await axeClean(page)
  // A quest cannot be pinned.
  await field.fill('luces en el faro')
  await expect(page.locator('.sx-headword')).toHaveText('Luces en el faro')
  await expect(pin).toHaveCount(0)

  await field.fill('derribado')
  await expect(pin).toHaveAccessibleName('Fijar Derribado en la Chuleta')
  await page.locator('.sx-option').first().click()
  const definition = page.locator('.gl-sheet-content')
  await definition.getByRole('button', { name: 'Fijar Derribado en la Chuleta' }).click()
  await expect(definition.getByText('Fijado', { exact: true })).toBeVisible()
  await expect
    .poll(() => own(server).pins.map(({ ref }) => ref))
    .toEqual(['srd:bandit', 'condition.prone'])
})

test('the search opens the sheet, and the sheet the search', async ({ page }) => {
  const { server } = await visit(page)
  await openMine(page)
  await mine(page).getByRole('button', { name: 'Fijar algo' }).click()
  const field = page.locator('[data-search-field]')
  await expect(field).toBeFocused()
  await expect(sheet(page)).toHaveCount(0)
  await page.keyboard.type('bola de fuego')
  await page.locator('.sx-pin button').click()
  await expect.poll(() => own(server).pins).toEqual([fireball])
  await field.fill('chuleta')
  await expect(page.locator('.sx-option').first()).toContainText('Abrir la Chuleta')
  await page.keyboard.press('Enter')
  await expect(sheet(page).locator('[data-cheat-title]')).toBeFocused()
  await expect(field).toHaveCount(0)
  await expect(row(page, 'Bola de fuego')).toBeInViewport()
  // Focus settles in the sheet: the search that left does not take it back.
  await page.waitForTimeout(500)
  await expect(sheet(page).locator(':focus')).toHaveCount(1)
  await close(page)
  await expect(page.locator('header :focus')).toHaveCount(1)
})

test('from the whole sheet in a fight, the search leaves it at the side', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 })
  const { combat } = await visit(page, { pins: [fireball] })
  combat.seedActive()
  await page.goto(`${base}/combat/${combat.encounters[0]!.id}?view=console`)
  await trigger(page).click()
  const side = page.getByRole('complementary', { name: 'Chuleta', exact: true })
  await expect(side).toBeVisible()
  await side.getByRole('button', { name: 'Entera', exact: true }).click()
  await page.locator('[data-cheat-mine]').click()
  await mine(page).getByRole('button', { name: 'Fijar algo' }).click()
  const field = page.locator('[data-search-field]')
  await expect(field).toBeFocused()
  await page.keyboard.type('derribado')
  await page.locator('.sx-pin button').click()
  await expect(field).toHaveValue('derribado')
  await page.keyboard.press('Escape')
  await expect(field).toHaveCount(0)
  await expect(side).toBeVisible()
  await expect(row(page, 'Derribado')).toBeVisible()
  await expect(row(page, 'Bola de fuego')).toBeVisible()
})

test('the names do not wait for the next one who signs in', async ({ page }) => {
  await visit(page)
  await openMine(page)
  const names = () => people(page).locator('b').allTextContents()
  const first = await names()
  await close(page)
  // The Player view takes the sheet away as signing out does: nothing of it stays.
  await enterPlayerView(page)
  await leavePlayerView(page)
  await openMine(page)
  await expect(people(page)).toHaveCount(6)
  expect(await names()).not.toEqual(first)
})

test('taking a pin off is one touch, and "Deshacer" waits where it was', async ({ page }) => {
  const { server } = await visit(page, { pins: [fireball, hardRest, bandit] })
  await openMine(page)
  await expect(rows(page)).toHaveCount(3)
  await row(page, 'Descanso duro').getByRole('button', { name: 'Quitar Descanso duro' }).click()
  const undo = rows(page)
    .nth(1)
    .getByRole('button', { name: /^Deshacer/ })
  await expect(undo).toBeFocused()
  await expect.poll(() => own(server).pins).toEqual([fireball, bandit])
  await undo.click()
  await expect(
    rows(page).nth(1).getByRole('button', { name: 'Quitar Descanso duro' }),
  ).toBeFocused()
  await expect.poll(() => own(server).pins).toEqual([fireball, bandit, hardRest])
  await rows(page).nth(1).locator('.chs-pin-set').click()
  await expect(undo).toBeVisible()
  await sheet(page).getByRole('tab', { name: 'Camino' }).click()
  await sheet(page).getByRole('tab', { name: 'Lo tuyo' }).click()
  await expect(rows(page)).toHaveCount(2)

  // Refused, it comes back and says so. A sheet being pruned is asked for again by itself.
  server.fail('set_cheat_pin', 'refused', { times: 1 })
  await row(page, 'Bandido').locator('.chs-pin-set').click()
  await expect(notice(page)).toContainText('No se ha podido quitar «Bandido»')
  await expect(row(page, 'Bandido').getByRole('button', { name: 'Quitar Bandido' })).toBeVisible()
  server.fail('set_cheat_pin', 'refused', { times: 1, message: 'Stale revision' })
  await row(page, 'Bandido').locator('.chs-pin-set').click()
  await expect.poll(() => own(server).pins).toEqual([fireball])
})

test('a pin follows its thing: renamed, changed for the campaign, hidden or gone', async ({
  page,
}) => {
  const lost = '90000000-0000-4000-8000-000000000001'
  const { server, fixture } = await visit(page, {
    pins: [
      hardRest,
      { kind: 'creature', ref: `hb:${lost}`, name: 'Cangrejo de sal' },
      { kind: 'item', ref: lost, name: 'Farol de niebla' },
      { kind: 'rule', ref: `homebrew.${lost}`, name: 'Marea muerta' },
      { kind: 'rule', ref: 'spell.salt-rain', name: 'Lluvia de sal' },
    ],
  })
  fixture.changeHomebrew(homebrewId, { name: 'Descanso de la costa' })
  await page.reload()
  await openMine(page)
  await expect(rows(page).first()).toContainText('Descanso de la costa')
  for (const name of ['Cangrejo de sal', 'Farol de niebla', 'Marea muerta', 'Lluvia de sal']) {
    await expect(row(page, name)).toContainText('Ya no está en la campaña.')
    await expect(row(page, name).getByRole('link')).toHaveCount(0)
    await expect(row(page, name).getByRole('button')).toHaveCount(1)
  }
  await axeClean(page)
  await row(page, 'Marea muerta').getByRole('button', { name: 'Quitar Marea muerta' }).click()
  await expect.poll(() => own(server).pins).toHaveLength(4)
})

test('while a list loads or fails nothing is said to be gone', async ({ page }) => {
  const { fixture } = await visit(page)
  const item = fixture.inventory.definitions[0]!
  Object.assign(own(cheatServer(page)), {
    pins: [{ kind: 'item', ref: item.id, name: 'Como se llamaba' }, bandit],
  })
  await page.route(/item_definitions|get_campaign_creature|creature_packs/, (route) =>
    route.fulfill({ status: 503, json: { message: 'Unavailable' } }),
  )
  await openMine(page)
  await expect(row(page, 'Como se llamaba')).toBeVisible()
  await expect(row(page, 'Bandido')).toBeVisible()
  await page.waitForTimeout(3500)
  await expect(mine(page).getByText('Ya no está en la campaña.')).toHaveCount(0)
})

test('forty pins fit, and the next one says why it does not', async ({ page }) => {
  const { fixture } = await visit(page)
  const catalogue = JSON.parse(
    await (
      await import('node:fs/promises')
    ).readFile('tests/fixtures/srd/glossary/index.json', 'utf8'),
  ) as { id: string; cat: string }[]
  const spells = catalogue.filter(({ cat, id }) => cat === 'spell' && id !== fireball.ref)
  own(cheatServer(page)).pins = spells
    .slice(0, 40)
    .map(({ id }) => ({ kind: 'rule', ref: id, name: id }))
  expect(fixture).toBeTruthy()
  await openMine(page)
  await expect(rows(page)).toHaveCount(40)
  await expect(rows(page).last()).not.toContainText('spell.')
  await expectTouchTargets(mine(page), 'button:visible, a:visible')
  await close(page)
  await page.goto(`${base}/glossary/spell.fireball`)
  await page.locator('main .pin-button').click()
  await expect(notice(page)).toContainText('Ya hay 40 cosas fijadas')
  await expect(page.locator('main .pin-button')).toHaveAccessibleName(/^Fijar Bola de fuego/)
})

test('the paper saves by itself and joins what another device wrote', async ({ page }) => {
  const { server } = await visit(page, { note: 'El farero se llama Odo.', note_revision: 3 })
  await openMine(page)
  await expect(paper(page)).toHaveValue('El farero se llama Odo.')
  await paper(page).press('Control+End')
  await page.keyboard.type('\nNo dice que vio la barca.')
  await saved(server).toBe('El farero se llama Odo.\nNo dice que vio la barca.')
  await expect.poll(() => drafts(page)).toEqual([])
  expect(server.of('save_cheat_note').length).toBeLessThan(4)

  // Another device adds a line above while this one goes on writing: nobody is asked.
  server.write(
    dmId,
    campaignId,
    'Bruna debe tres monedas.\nEl farero se llama Odo.\nNo dice que vio la barca.',
  )
  await page.keyboard.type(' Miente')
  const joined =
    'Bruna debe tres monedas.\nEl farero se llama Odo.\nNo dice que vio la barca. Miente'
  await saved(server).toBe(joined)
  await expect(paper(page)).toHaveValue(joined)
  // The caret stayed with its words.
  await page.keyboard.type('.')
  await saved(server).toBe(`${joined}.`)

  // Read again on opening; and a row that the server had taken away loses nothing.
  await close(page)
  server.write(dmId, campaignId, 'Sael sabe nadar.\nIlse no.')
  await openMine(page)
  await expect(paper(page)).toHaveValue('Sael sabe nadar.\nIlse no.')
  server.prune(dmId, campaignId)
  await paper(page).press('Control+End')
  await page.keyboard.type('\nTomas tampoco.')
  await saved(server).toBe('Sael sabe nadar.\nIlse no.\nTomas tampoco.')
  await expect(mine(page).locator('.chs-unsaved')).toBeEmpty()
})

test('without connection the words wait on the device, also with the tab closed', async ({
  page,
  context,
}) => {
  const { server } = await visit(page, { note: 'Odo', note_revision: 1 })
  await openMine(page)
  await expect(paper(page)).toHaveValue('Odo')
  server.fail('save_cheat_note', 'cut')
  server.fail('get_cheat_sheet', 'cut')
  await context.setOffline(true)
  await paper(page).press('Control+End')
  await page.keyboard.type('\nLa barca sale con la marea.')
  await expect(mine(page).getByRole('status').filter({ hasText: 'Sin guardar' })).toHaveText(
    'Sin guardar: se guardará al volver la conexión',
  )
  await axeClean(page)
  expect(own(server).note).toBe('Odo')
  expect(await drafts(page)).toEqual([`rytta.cheat.note.${dmId}.${campaignId}`])
  // The sheet closed and opened again: they are there.
  await close(page)
  await openMine(page)
  await expect(paper(page)).toHaveValue('Odo\nLa barca sale con la marea.')

  // The tab is closed; another device writes; the next visit sends them without opening the leaf.
  await context.setOffline(false)
  await page.evaluate(() => window.stop())
  await page.goto('about:blank')
  if (own(server).note === 'Odo') {
    server.write(dmId, campaignId, 'Odo\nBruna espera.')
    server.mend()
    await page.goto(`${base}/party`)
    await saved(server).toBe('Odo\nBruna espera.\nLa barca sale con la marea.')
  }
  await expect.poll(() => drafts(page)).toEqual([])
})

test('a refused save says so with Retry, and signing out asks before losing the words', async ({
  page,
}) => {
  const { server } = await visit(page)
  await openMine(page)
  server.fail('save_cheat_note')
  await paper(page).fill('Tomas tiene la llave.')
  const failure = mine(page).getByRole('alert')
  await expect(failure).toContainText('No se ha guardado')
  await expectTouchTargets(failure, 'button')
  await axeClean(page)
  await close(page)
  await profileMenu(page).click()
  await page.getByRole('menuitem', { name: 'Cerrar sesión', exact: true }).click()
  const question = page.getByRole('dialog', { name: 'Hay cosas sin enviar' })
  await question.getByRole('button', { name: 'Cancelar' }).click()
  await expect(question).toHaveCount(0)
  await openMine(page)
  server.mend()
  await failure.getByRole('button', { name: 'Reintentar' }).click()
  await saved(server).toBe('Tomas tiene la llave.')
  await expect(failure).toHaveCount(0)

  server.fail('save_cheat_note', 'cut')
  await paper(page).fill('Esto se pierde a sabiendas.')
  await close(page)
  await profileMenu(page).click()
  await page.getByRole('menuitem', { name: 'Cerrar sesión', exact: true }).click()
  await question.getByRole('button', { name: 'Cerrar sesión y perderlos' }).click()
  await expect(page.locator('.app-header [data-cheat-trigger]')).toHaveCount(0)
  await page.waitForTimeout(1500)
  expect(await drafts(page)).toEqual([])
  const sent = server.of('save_cheat_note').length
  await page.waitForTimeout(1000)
  expect(server.of('save_cheat_note')).toHaveLength(sent)
})

test('four thousand characters fit, and one more stays until it does', async ({ page }) => {
  const long = Array.from({ length: 80 }, (_, at) => `${at} `.padEnd(49, 'x')).join('\n')
  const { server } = await visit(page, { note: long, note_revision: 1 })
  expect(long).toHaveLength(3999)
  await openMine(page)
  await expect(paper(page)).toHaveValue(long)
  await expect(mine(page).locator('.chs-count')).toHaveText('3999 de 4000')
  // The pins and the names are not at the other end of it.
  expect((await paper(page).boundingBox())!.height).toBeLessThan(480)
  await paper(page).press('Control+End')
  await page.keyboard.type('yz')
  await expect(mine(page).locator('.chs-count')).toHaveText('Sobra 1 carácter para poder guardar')
  await page.keyboard.type('z')
  await expect(mine(page).locator('.chs-count')).toHaveText(
    'Sobran 2 caracteres para poder guardar',
  )
  await page.keyboard.press('Backspace')
  await expect(mine(page).locator('.chs-count')).toHaveText('Sobra 1 carácter para poder guardar')
  const apuntar = people(page).first().getByRole('button')
  await apuntar.click()
  await expect(mine(page).getByRole('alert')).toContainText('No cabe en el papel')
  await axeClean(page)
  expect((await paper(page).inputValue()).length).toBe(4001)
  await paper(page).press('Control+End')
  await page.keyboard.press('Backspace')
  await saved(server).toBe(`${long}y`)
})

test('it is of this DM in this campaign, and leaves with them', async ({ page }) => {
  const { server, fixture } = await visit(page, {
    note: 'El traidor es Tomas.',
    note_revision: 1,
  })
  fixture.campaignRows().find(({ id }) => id === otherCampaignId)!.role = 'dm'
  await page.reload()
  server.sheetOf(dmId, otherCampaignId).note = 'Notas de la otra mesa'
  await openMine(page)
  await expect(paper(page)).toHaveValue('El traidor es Tomas.')
  // Leaving with the words on their way: they arrive, and the other campaign has its own.
  await paper(page).press('Control+End')
  const release = server.hold()
  await page.keyboard.type(' Y Bruna.')
  await close(page)
  const go = (id: string) =>
    page.evaluate((id) => {
      history.pushState({}, '', location.pathname.replace(/campaign\/[^/]+/, `campaign/${id}`))
      dispatchEvent(new PopStateEvent('popstate'))
    }, id)
  await go(otherCampaignId)
  await expect(page.locator('.app-header')).toContainText('Winter at the Keep')
  release()
  await saved(server).toBe('El traidor es Tomas. Y Bruna.')
  await expect.poll(() => drafts(page)).toEqual([])
  await openMine(page)
  await expect(paper(page)).toHaveValue('Notas de la otra mesa')
  await expect(rows(page)).toHaveCount(0)
  await close(page)
  await go(campaignId)
  await expect(trigger(page)).toBeVisible()

  // The Player view has none of it, not even the control.
  await enterPlayerView(page)
  await expect(trigger(page)).toHaveCount(0)
  const asked = server.calls.length
  await page.locator('[data-search-trigger]').click()
  await page.locator('[data-search-field]').fill('derribado')
  await expect(page.locator('.sx-headword')).toHaveText('Derribado')
  await expect(page.locator('.pin-button')).toHaveCount(0)
  await page.locator('[data-search-field]').fill('chuleta')
  await expect(page.getByText('Abrir la Chuleta')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await leavePlayerView(page)
  expect(server.calls.length).toBe(asked)
  await expect(page.locator('body')).not.toContainText('traidor')
})

test('a Player asks for nothing of it and sees no pin', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { player: true, party: true, modules: ['party', 'glossary'] })
  await page.goto(`${base}/glossary/condition.prone`)
  await expect(page.locator('.gl-headword')).toHaveText('Derribado')
  await expect(page.locator('.pin-button')).toHaveCount(0)
  expect(cheatServer(page).calls).toEqual([])
})

test('nothing is asked for until the leaf is read, and what fails comes with Retry', async ({
  page,
}) => {
  const { server } = await visit(page, { pins: [fireball] })
  await trigger(page).click()
  await sheet(page).getByRole('tab', { name: 'Camino' }).click()
  await page.waitForTimeout(400)
  expect(server.calls).toEqual([])
  server.fail('get_cheat_sheet')
  await sheet(page).getByRole('tab', { name: 'Lo tuyo' }).click()
  // The names do not wait for anybody, and without a paper there is nowhere to write them.
  await expect(people(page)).toHaveCount(6)
  await expect(people(page).getByRole('button')).toHaveCount(0)
  const failure = mine(page).getByRole('alert')
  await expect(failure).toContainText('No se ha podido cargar tu papel')
  server.mend()
  await failure.getByRole('button', { name: 'Reintentar' }).click()
  await expect(row(page, 'Bola de fuego')).toBeVisible()
  await expect(people(page).first().getByRole('button')).toBeVisible()
  // Whoever is inside with administrator access has no leaf of their own: only the names.
  server.stranger = true
  await close(page)
  await openMine(page)
  await expect(paper(page)).toHaveCount(0)
  await expect(people(page)).toHaveCount(6)
  await expect(mine(page).getByRole('alert')).toHaveCount(0)
})

test('six names by place; one written on the paper is not offered again', async ({ page }) => {
  const { server } = await visit(page)
  await openMine(page)
  const names = () => people(page).locator('b').allTextContents()
  await expect(people(page)).toHaveCount(6)
  const first = await names()
  const apuntar = people(page).first().getByRole('button')
  await expect(apuntar).toHaveText('Apuntar')
  await apuntar.click()
  await expect(apuntar).toHaveText(/^Apuntad[ao]$/)
  await expect(apuntar).toBeFocused()
  await page.keyboard.press('Enter')
  await saved(server).toMatch(new RegExp(`^${first[0]}, .+\\.$`))
  await expect(paper(page)).toHaveValue(own(server).note)

  // The other places, by touch and by the arrows; each keeps its six, also with the sheet closed.
  await mine(page).getByRole('tab', { name: 'Enanos' }).click()
  await expect.poll(names).not.toEqual(first)
  await page.keyboard.press('ArrowRight')
  await expect(mine(page).getByRole('tab', { name: 'Puerto' })).toBeFocused()
  expect(await names()).toEqual(first)
  await close(page)
  await openMine(page)
  expect(await names()).toEqual(first)

  const seen = new Set(first)
  for (let time = 0; time < 12; time += 1) {
    await mine(page).getByRole('button', { name: 'Otros seis' }).click()
    const six = await names()
    expect(six).toHaveLength(6)
    expect(six).not.toContain(first[0])
    six.forEach((name) => seen.add(name))
  }
  expect(seen.size).toBeGreaterThan(40)
  // Rubbed out of the paper, it can be written again.
  const next = people(page).nth(1).getByRole('button')
  await next.click()
  await expect(next).toHaveText(/^Apuntad[ao]$/)
  await paper(page).fill('')
  await expect(next).toHaveText('Apuntar')
})

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'parchment'],
  ['es', 'parchment'],
  ['en', 'default'],
] as const)
  test(`the leaf holds at 360 and at 150% text (${language}, ${theme})`, async ({ page }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    await page.addInitScript(
      ({ language, theme }) => {
        localStorage.setItem('rytta-language', language)
        localStorage.setItem('rytta-theme', theme)
      },
      { language, theme },
    )
    await visit(page, {
      note: 'El farero se llama Odo.',
      note_revision: 1,
      pins: [
        fireball,
        hardRest,
        bandit,
        { kind: 'item', ref: homebrewId, name: 'Farol de niebla del contrabandista' },
      ],
    })
    if (info.project.name.endsWith('mobile'))
      await page.setViewportSize({ width: 360, height: 740 })
    await openMine(page)
    await expect(rows(page)).toHaveCount(4)
    await expect(rows(page).first()).toContainText('8d6')
    const holds = async () => {
      await expectTouchTargets(sheet(page), 'button:visible, a:visible, textarea:visible')
      await expectNamesHoldText(page, '.chs-content')
      await axeClean(page)
      const box = await mine(page).evaluate((el) => ({
        sideways: el.scrollWidth > el.clientWidth,
        cut: [...el.querySelectorAll<HTMLElement>('b, .chs-kind, .chs-place, .chs-person, button')]
          .filter((part) => part.scrollWidth > part.clientWidth + 1 && part.clientWidth > 0)
          .map((part) => part.textContent),
        text: el.textContent,
      }))
      expect(box).toMatchObject({ sideways: false, cut: [] })
      expect(box.text).not.toMatch(/cheat\.|search\.|glossary\.|[{}]|undefined/)
    }
    await holds()
    await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
    await holds()
  })
