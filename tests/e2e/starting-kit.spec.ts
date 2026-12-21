import { test, expect, type Locator, type Page, type TestInfo } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import {
  campaignId,
  characterId,
  identityFixture,
  rulePackState,
  storageKey,
} from './fixtures/identity.ts'
import { expectTouchTargets } from './fixtures/audit.ts'
import { resetStartingKits, startingKitState } from './fixtures/starting-kit.ts'

// RYT-247: the quick sheet ends in "Equipo y conjuros": the class's and the background's starting
// equipment, the gold and the suggested spells, each with "Cambiar"; creating saves the sheet and
// claims the kit once.
const evidence = 'docs/evidence/ui-review/ryt-247'

test.afterEach(() => resetStartingKits())

async function audit(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await expectTouchTargets(
    page,
    'main button:visible, main a.mantine-Button-root:visible, [role="dialog"] button:visible',
  )
}
async function shot(page: Page, info: TestInfo, name: string) {
  if (process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `${evidence}/${name}-${info.project.name}.png`, fullPage: true })
}
/** Requests of one RPC, with their bodies. */
function rpcCalls(page: Page, method: string) {
  const calls: Record<string, unknown>[] = []
  page.on('request', (request) => {
    if (request.url().includes(`/rpc/${method}`)) calls.push(request.postDataJSON())
  })
  return calls
}
/** Two clicks in the same tick, before React can re-render a disabled state. */
const tapTwice = (button: Locator) =>
  button.evaluate((element: HTMLElement) => {
    element.click()
    element.click()
  })
const heading = (page: Page) => page.getByRole('heading', { level: 1 })

/** Opens the quick sheet as the Player and walks to step 4 with this class. */
async function toKitStep(page: Page, className: string) {
  await identityFixture(page, { player: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/party`)
  await page.getByRole('button', { name: 'Terminar ficha' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Empezar' }).click()
  await page
    .getByRole('radiogroup', { name: 'Clase' })
    .getByText(className, { exact: true })
    .click()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await page
    .getByRole('radiogroup', { name: 'Especie' })
    .getByText('Humano', { exact: true })
    .click()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(heading(page)).toHaveText('Retrato')
  await page.getByRole('button', { name: 'Siguiente' }).click()
}
/** A review row by its title (which may carry a count: "Conjuros 2 de 2"). */
const row = (page: Page, label: string) =>
  page.getByRole('listitem').filter({
    has: page.locator('[data-slot="item-title"]', { hasText: new RegExp(`^${label}( \\d|$)`) }),
  })

test('RYT-247 a Ranger ends with the kit claimed: one save and one claim on a double tap', async ({
  page,
}, info) => {
  const saves = rpcCalls(page, 'save_character_sheet')
  const claims = rpcCalls(page, 'claim_starting_kit')
  await toKitStep(page, 'Explorador')
  await expect(heading(page)).toHaveText('Equipo y conjuros')
  await expect(page.getByText('Paso 4 de 4')).toBeVisible()
  const equipment = row(page, 'Equipo')
  await expect(equipment).toContainText('Armadura de cuero tachonado')
  await expect(equipment).toContainText('De Explorador y de Soldado')
  await expect(row(page, 'Oro')).toContainText('21 po')
  await expect(row(page, 'Oro')).toContainText('7 de la clase y 14 del trasfondo')
  const spells = row(page, 'Conjuros')
  await expect(spells).toContainText('2 de 2')
  await expect(spells).toContainText('Curar heridas')
  await expect(spells).toContainText('Sugeridos para Explorador')
  await audit(page)
  await shot(page, info, 'step4-ranger')
  await tapTwice(page.getByRole('button', { name: 'Crear ficha' }))
  await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible()
  expect(saves).toHaveLength(1)
  expect(claims).toHaveLength(1)
  expect(claims[0]!.choice).toEqual({
    class_option: 'A',
    background_option: 'A',
    picks: { class: {}, background: {} },
  })
  const build = saves[0]!.new_build as { spells: { ref: string; prepared: boolean }[] }
  expect(build.spells.map((spell) => [spell.ref, spell.prepared])).toEqual([
    ['spell.cure-wounds', true],
    ['spell.ensnaring-strike', true],
  ])
  await shot(page, info, 'sheet-ranger')
})

test('RYT-247 the equipment sheet swaps the class kit for gold and picks the gaming set; Escape closes it', async ({
  page,
}, info) => {
  const claims = rpcCalls(page, 'claim_starting_kit')
  await toKitStep(page, 'Explorador')
  const change = page.getByRole('button', { name: 'Cambiar el equipo' })
  await change.focus()
  await page.keyboard.press('Enter')
  const sheet = page.getByRole('dialog', { name: 'Equipo inicial' })
  await expect(sheet).toBeVisible()
  const classKit = sheet.getByRole('radiogroup', { name: 'Clase: Explorador' })
  await expect(classKit.getByRole('radio', { name: 'Equipo de la clase' })).toBeChecked()
  // Arrow keys move the choice, as in any radio group.
  await classKit.getByRole('radio', { name: 'Equipo de la clase' }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(classKit.getByRole('radio', { name: 'Oro: 150 po' })).toBeChecked()
  // A phone gets the system's own picker; wider screens the list of the sheet.
  if (info.project.name.endsWith('mobile'))
    await sheet.getByLabel('Juego').selectOption('gamingSetPlayingCards')
  else {
    await sheet.getByRole('combobox', { name: 'Juego' }).click()
    await page.getByRole('option', { name: 'Naipes' }).click()
  }
  await expect(sheet.getByRole('radiogroup', { name: 'Trasfondo: Soldado' })).toContainText(
    'Naipes',
  )
  await audit(page)
  await shot(page, info, 'sheet-equipment')
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(change).toBeFocused()
  await expect(row(page, 'Oro')).toContainText('164 po')
  await expect(row(page, 'Equipo')).toContainText('De Soldado')
  await page.getByRole('button', { name: 'Crear ficha' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible()
  expect(claims[0]!.choice).toEqual({
    class_option: 'B',
    background_option: 'A',
    picks: { class: {}, background: { gamingSet: 'gamingSetPlayingCards' } },
  })
})

test('RYT-247 a Wizard starts with suggested spells, counted, and swaps one', async ({
  page,
}, info) => {
  const saves = rpcCalls(page, 'save_character_sheet')
  await toKitStep(page, 'Mago')
  await expect(heading(page)).toHaveText('Equipo y conjuros')
  await expect(row(page, 'Trucos')).toContainText('3 de 3')
  await expect(row(page, 'Trucos')).toContainText('Luz, Mano de mago y Rayo de escarcha')
  const prepared = row(page, 'Conjuros preparados')
  await expect(prepared).toContainText('4 de 4')
  await expect(prepared).toContainText('Tu libro tiene 6: también Detectar magia y Caída de pluma')
  await shot(page, info, 'step4-wizard')
  const change = page.getByRole('button', { name: 'Cambiar los trucos' })
  await change.click()
  const sheet = page.getByRole('dialog', { name: 'Elegir conjuros' })
  const counter = sheet.locator('.kit-spell-count')
  await expect(counter).toContainText('3 de 3 trucos · 6 de 6 en el libro · 4 de 4 preparados')
  await expect(counter).toContainText('Para cambiar uno, quítalo primero.')
  // Full: another cantrip is refused until one leaves.
  const prestidigitation = sheet.getByRole('button', { name: 'Elegir Prestidigitación' })
  await expect(prestidigitation).toHaveAttribute('aria-disabled', 'true')
  await sheet.getByRole('button', { name: 'Elegir Luz' }).click()
  await expect(counter).toContainText('2 de 3 trucos')
  await prestidigitation.click()
  await expect(prestidigitation).toHaveAttribute('aria-pressed', 'true')
  await expect(counter).toContainText('3 de 3 trucos')
  await audit(page)
  await shot(page, info, 'sheet-spells')
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(change).toBeFocused()
  await expect(row(page, 'Trucos')).toContainText('Prestidigitación')
  await expect(row(page, 'Trucos')).not.toContainText('Sugeridos para Mago')
  await page.getByRole('button', { name: 'Crear ficha' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible()
  const build = saves[0]!.new_build as { spells: { ref: string; prepared: boolean }[] }
  const refs = build.spells.map((spell) => spell.ref)
  expect(refs).toContain('spell.prestidigitation')
  expect(refs).not.toContain('spell.light')
  expect(build.spells.filter((spell) => spell.prepared)).toHaveLength(4)
  // Three cantrips and a book of six.
  expect(build.spells).toHaveLength(9)
})

test('RYT-247 an item missing from the campaign is named before creating', async ({ page }) => {
  startingKitState.missing = ['druidicFocusSprigOfMistletoe']
  const claims = rpcCalls(page, 'claim_starting_kit')
  await toKitStep(page, 'Explorador')
  await expect(row(page, 'Equipo')).toContainText(
    'No está en tu campaña: Rama de muérdago (canalizador druídico)',
  )
  await page.getByRole('button', { name: 'Cambiar el equipo' }).click()
  const sheet = page.getByRole('dialog', { name: 'Equipo inicial' })
  await expect(sheet.getByRole('radiogroup', { name: 'Clase: Explorador' })).toContainText(
    'No está en tu campaña',
  )
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Crear ficha' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible()
  expect(claims).toHaveLength(1)
})

test('RYT-247 a class without a kit says so and offers the background kit', async ({ page }) => {
  startingKitState.noKit = ['ranger']
  const claims = rpcCalls(page, 'claim_starting_kit')
  await toKitStep(page, 'Explorador')
  const equipment = row(page, 'Equipo')
  await expect(equipment).toContainText('Esta clase no trae equipo inicial')
  await expect(equipment).toContainText('Lanza')
  await expect(row(page, 'Oro')).toContainText('14 po')
  await page.getByRole('button', { name: 'Cambiar el oro' }).click()
  const sheet = page.getByRole('dialog', { name: 'Equipo inicial' })
  await expect(sheet).toContainText('Esta clase no trae equipo inicial')
  await sheet.getByRole('button', { name: 'Listo' }).click()
  await expect(sheet).toBeHidden()
  await page.getByRole('button', { name: 'Crear ficha' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible()
  expect(claims[0]!.choice).toEqual({
    class_option: null,
    background_option: 'A',
    picks: { background: {} },
  })
})

test('RYT-247 a claim lost after the save leaves the sheet created and the kit pending with its request', async ({
  page,
}) => {
  startingKitState.failClaims = 1
  const saves = rpcCalls(page, 'save_character_sheet')
  const claims = rpcCalls(page, 'claim_starting_kit')
  await toKitStep(page, 'Explorador')
  await page.getByRole('button', { name: 'Crear ficha' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible()
  await expect.poll(() => claims.length).toBe(1)
  expect(saves).toHaveLength(1)
  // The sheet asks again later with the same request id, so a claim that did arrive is replayed.
  const pending = await page.evaluate(() =>
    Object.entries(localStorage).find(([key]) => key.startsWith('rytta-pending-kit:')),
  )
  expect(JSON.parse(pending![1])).toEqual({
    requestId: claims[0]!.request_id,
    choice: claims[0]!.choice,
  })
})

// ---------------------------------------------------------------------------------------------
// RYT-247 (S9): the full wizard gets the same equipment and gold step after "Conjuros", and its
// spells step starts from the class's suggestions, counted. Finishing a new character claims the
// kit once; editing a finished sheet shows the step read-only and claims nothing.
// ---------------------------------------------------------------------------------------------
test.describe('the full wizard', () => {
  test.afterEach(() => {
    rulePackState.books = false
  })

  async function wizardShot(page: Page, info: TestInfo, name: string) {
    if (process.env.RYT_EVIDENCE)
      await page.screenshot({
        path: `${evidence}/wizard-${name}-${info.project.name}.png`,
        fullPage: true,
      })
  }
  async function openWizard(page: Page, theme = 'default') {
    await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
    await identityFixture(page, { player: true })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`./campaign/${campaignId}/party`)
    await page.getByRole('button', { name: 'Terminar ficha' }).click()
    const doors = page.getByRole('dialog', { name: 'Nueva ficha para Arin' })
    await doors.getByText('Completa', { exact: true }).click()
    await doors.getByRole('button', { name: 'Empezar' }).click()
    await expect(heading(page)).toHaveText('Clase y nivel')
  }
  /** "Siguiente" until the step called `title`, past the question about choices left open. */
  async function advanceTo(page: Page, title: string) {
    await page.getByRole('button', { name: 'Siguiente' }).click()
    const skip = page.getByRole('button', { name: 'Continuar sin elegir' })
    await expect(
      page.getByRole('heading', { level: 1, name: title, exact: true }).or(skip),
    ).toBeVisible()
    if (await skip.isVisible()) await skip.click()
    await expect(heading(page)).toHaveText(title)
  }
  /** Class, species and background, then forward to the spells step (or the equipment step). */
  async function walk(page: Page, className: RegExp, background: string, to: string) {
    await page.locator('label.class-pick').filter({ hasText: className }).click()
    await advanceTo(page, 'Origen')
    await page.getByLabel('Especie').selectOption('human')
    await page.getByLabel('Trasfondo').selectOption(background)
    for (const step of ['Características', 'Habilidades', 'Combate', to])
      await advanceTo(page, step)
  }
  async function finish(page: Page) {
    await page.getByRole('button', { name: 'Terminar personaje' }).click()
    const anyway = page.getByRole('button', { name: 'Terminar así' })
    await expect(page.getByRole('heading', { level: 1, name: 'Arin' }).or(anyway)).toBeVisible()
    if (await anyway.isVisible()) await anyway.click()
    await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible()
  }

  test('RYT-247 a Cleric starts with the suggested spells, picks a holy symbol and gets the kit once', async ({
    page,
  }, info) => {
    const saves = rpcCalls(page, 'save_character_sheet')
    const claims = rpcCalls(page, 'claim_starting_kit')
    await openWizard(page)
    await walk(page, /Clérigo/, 'acolyte', 'Conjuros')
    await expect(page.getByText('Paso 6 de 8')).toBeVisible()
    // The class's three cantrips and four prepared spells, offered once and counted.
    await expect(page.getByText('3 de 3 trucos · 4 de 4 conjuros')).toBeVisible()
    await expect(page.getByLabel('Nombre del conjuro')).toHaveCount(7)
    await audit(page)
    await wizardShot(page, info, 'spells')
    // Emptying the list leaves it empty: the suggestions are not offered again.
    for (let left = 7; left > 0; left--)
      await page
        .getByRole('button', { name: /^Quitar / })
        .first()
        .click()
    await expect(page.getByText('0 de 3 trucos · 0 de 4 conjuros')).toBeVisible()
    await page.getByRole('button', { name: 'Anterior' }).click()
    await expect(heading(page)).toHaveText('Combate')
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await expect(heading(page)).toHaveText('Conjuros')
    await expect(page.getByLabel('Nombre del conjuro')).toHaveCount(0)
    // The open spells are named before moving on.
    await page.getByRole('button', { name: 'Siguiente' }).click()
    const gap = page.getByRole('alert').filter({ hasText: 'elecciones sin hacer' })
    await expect(gap).toContainText('Te faltan 3 trucos por elegir.')
    await expect(gap).toContainText('Te faltan 4 conjuros por elegir.')
    await gap.getByRole('button', { name: 'Continuar sin elegir' }).click()
    await expect(heading(page)).toHaveText('Equipo')
    await expect(page.getByText('Paso 7 de 8')).toBeVisible()
    await expect(row(page, 'Equipo')).toContainText('De Clérigo y de Acólito')
    await expect(row(page, 'Oro')).toContainText('15 po')
    // The holy symbol is one of three; the class's is changed here.
    await page.getByRole('button', { name: 'Cambiar el equipo' }).click()
    const sheet = page.getByRole('dialog', { name: 'Equipo inicial' })
    const classKit = sheet.locator('section').filter({ hasText: 'Clase: Clérigo' })
    if (info.project.name.endsWith('mobile'))
      await classKit.getByLabel('Símbolo sagrado').selectOption('holySymbolEmblem')
    else {
      await classKit.getByRole('combobox', { name: 'Símbolo sagrado' }).click()
      await page.getByRole('option', { name: 'Emblema (símbolo sagrado)' }).click()
    }
    await expect(classKit.getByRole('radiogroup')).toContainText('Emblema (símbolo sagrado)')
    await audit(page)
    await sheet.getByRole('button', { name: 'Listo' }).click()
    await expect(sheet).toBeHidden()
    await audit(page)
    await wizardShot(page, info, 'equipment')
    await advanceTo(page, 'Detalles y revisión')
    // The review names the open spells with the other choices left open.
    const pending = page.getByRole('region', { name: 'Elecciones pendientes' })
    await expect(pending).toContainText('Te faltan 3 trucos por elegir.')
    await tapTwice(page.getByRole('button', { name: 'Terminar personaje' }))
    const anyway = page.getByRole('button', { name: 'Terminar así' })
    await expect(anyway).toBeVisible()
    await tapTwice(anyway)
    await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible()
    // A double tap finishes once: one complete save and one claim, after it.
    expect(saves.filter((body) => body.mark_complete === true)).toHaveLength(1)
    expect(claims).toHaveLength(1)
    expect(claims[0]!.choice).toEqual({
      class_option: 'A',
      background_option: 'A',
      picks: { class: { holySymbol: 'holySymbolEmblem' }, background: {} },
    })
  })

  test('RYT-247 a Fighter swaps the class kit for gold by keyboard, then editing claims nothing more', async ({
    page,
  }, info) => {
    const claims = rpcCalls(page, 'claim_starting_kit')
    await openWizard(page)
    await walk(page, /Guerrero/, 'soldier', 'Equipo')
    await expect(page.getByText('Paso 6 de 7')).toBeVisible()
    await expect(row(page, 'Oro')).toContainText('18 po')
    const change = page.getByRole('button', { name: 'Cambiar el equipo' })
    await change.focus()
    await page.keyboard.press('Enter')
    const sheet = page.getByRole('dialog', { name: 'Equipo inicial' })
    const classKit = sheet.getByRole('radiogroup', { name: 'Clase: Guerrero' })
    await classKit.getByRole('radio', { name: 'Equipo de la clase A' }).focus()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await expect(classKit.getByRole('radio', { name: /^Oro: / })).toBeChecked()
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    await expect(change).toBeFocused()
    await expect(row(page, 'Oro')).toContainText('169 po')
    await expect(row(page, 'Equipo')).toContainText('De Soldado')
    await wizardShot(page, info, 'equipment-gold')
    await advanceTo(page, 'Detalles y revisión')
    await finish(page)
    expect(claims).toHaveLength(1)
    expect(claims[0]!.choice).toEqual({
      class_option: 'C',
      background_option: 'A',
      picks: { class: {}, background: {} },
    })
    // Editing the finished sheet saves it again and never claims a second kit.
    const saves = rpcCalls(page, 'save_character_sheet')
    await page.goto(`./campaign/${campaignId}/party/${characterId}/create?mode=full`)
    await expect(heading(page)).toHaveText('Clase y nivel')
    const steps = page.getByRole('navigation', { name: /^Paso/ })
    await steps.getByRole('button', { name: 'Equipo' }).click()
    await expect(page.getByText('Equipo y oro iniciales')).toBeVisible()
    // The server says the kit came: the step says so, with its gold.
    await expect(page.getByText('Recibido, con 169 po.')).toBeVisible()
    await steps.getByRole('button', { name: 'Detalles y revisión' }).click()
    await page.getByRole('button', { name: 'Guardar cambios' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible()
    expect(saves.filter((body) => body.mark_complete === true)).toHaveLength(1)
    expect(claims).toHaveLength(1)
  })

  test('RYT-247 a pack class without a kit says so and claims the background kit', async ({
    page,
  }) => {
    rulePackState.books = true
    const claims = rpcCalls(page, 'claim_starting_kit')
    await openWizard(page)
    await walk(page, /Caballero rúnico/, 'soldier', 'Equipo')
    await expect(row(page, 'Equipo')).toContainText('Esta clase no trae equipo inicial')
    await expect(row(page, 'Oro')).toContainText('14 po')
    await audit(page)
    await advanceTo(page, 'Detalles y revisión')
    await finish(page)
    expect(claims).toHaveLength(1)
    expect(claims[0]!.choice).toEqual({
      class_option: null,
      background_option: 'A',
      picks: { background: {} },
    })
  })

  for (const theme of ['default', 'parchment'])
    test(`RYT-247 editing a finished sheet shows the kit read-only and previews nothing (${theme})`, async ({
      page,
    }, info) => {
      const previews = rpcCalls(page, 'preview_starting_kit')
      const claims = rpcCalls(page, 'claim_starting_kit')
      await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
      await identityFixture(page, { player: true, sheet: 'complete' })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto(`./campaign/${campaignId}/party/${characterId}/create?mode=full`)
      await expect(heading(page)).toHaveText('Clase y nivel')
      const steps = page.getByRole('navigation', { name: /^Paso/ })
      await steps.getByRole('button', { name: 'Conjuros' }).click()
      // A finished sheet keeps its own spells: nothing is suggested over them.
      await expect(page.getByText(/trucos · /)).toBeVisible()
      await themeShot(page, info, theme, 'spells-edit')
      await steps.getByRole('button', { name: 'Equipo' }).click()
      await expect(heading(page)).toHaveText('Equipo')
      await expect(page.getByText('Equipo y oro iniciales')).toBeVisible()
      await expect(page.getByRole('button', { name: /^Cambiar el (equipo|oro)$/ })).toHaveCount(0)
      await audit(page)
      await themeShot(page, info, theme, 'equipment-settled')
      await steps.getByRole('button', { name: 'Detalles y revisión' }).click()
      await expect(heading(page)).toHaveText('Detalles y revisión')
      expect(claims).toHaveLength(0)
      expect(previews).toHaveLength(0)
    })

  test('RYT-247 the new steps read in the light scheme', async ({ page }, info) => {
    await openWizard(page, 'parchment')
    await walk(page, /Clérigo/, 'acolyte', 'Conjuros')
    await expect(page.getByText('3 de 3 trucos · 4 de 4 conjuros')).toBeVisible()
    await audit(page)
    await wizardShot(page, info, 'spells-light')
    await advanceTo(page, 'Equipo')
    await expect(row(page, 'Oro')).toContainText('15 po')
    await audit(page)
    await wizardShot(page, info, 'equipment-light')
  })

  async function themeShot(page: Page, info: TestInfo, theme: string, name: string) {
    await wizardShot(page, info, theme === 'default' ? name : `${name}-light`)
  }
})

// ---------------------------------------------------------------------------------------------
// RYT-247 (S5–S7, S3, L5–L7): on the sheet, "Te falta" lists what keeps the character from
// playing, each line leading to where it is done, and one quiet line after creating says it is
// ready or what is left. The DM takes a starting kit back from the gold journal or the Bitácora,
// once, and hears what came back and what was gone. A Player never gets that control.
// ---------------------------------------------------------------------------------------------
test.describe('the sheet after the kit', () => {
  const card = (page: Page) => page.getByRole('region', { name: 'Te falta' })
  /** The one quiet line under the name (ready, what is left, or the kit's trouble). */
  // The line shown now (the slot also holds invisible copies of the lines that may replace it).
  const quiet = (page: Page) =>
    page.locator('.panel-hero .sheet-plate-identity .quiet-now .quiet-line')
  /** It sits in the first screen, above a phone's tab bar. */
  async function inFirstScreen(page: Page, info: TestInfo) {
    const box = await quiet(page).boundingBox()
    const bar = info.project.name.endsWith('mobile') ? 80 : 0
    expect(box!.y + box!.height).toBeLessThan(page.viewportSize()!.height - bar)
  }
  /** A viewport capture with the thing under review in the middle (a full-page one paints the
   * phone's fixed tab bar over the page). */
  async function capture(
    page: Page,
    info: TestInfo,
    name: string,
    theme = 'default',
    target?: Locator,
  ) {
    if (!process.env.RYT_EVIDENCE) return
    const focus =
      target ??
      page
        .locator(
          '[role="dialog"] .kit-undo, [role="dialog"]:visible, .kit-notice, .quiet-line, .missing-card',
        )
        .first()
    if (await focus.count())
      await focus.evaluate((node) => node.scrollIntoView({ block: 'center' }))
    await page.screenshot({
      path: `${evidence}/${name}${theme === 'default' ? '' : '-light'}-${info.project.name}.png`,
    })
  }
  /** The lines, the trouble line, the notice and the undo meet the touch target too. */
  async function auditAll(page: Page) {
    await audit(page)
    await expectTouchTargets(
      page,
      '.missing-line:visible, .quiet-line button:visible, .quiet-line a:visible, .kit-undo button:visible, .kit-notice button:visible',
    )
  }
  /** The quick sheet as the Player, up to step 4, with the inventory open to Players. */
  async function quickTo(page: Page, className: string, theme = 'default') {
    await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
    await identityFixture(page, { player: true, modules: ['party', 'inventory'] })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`./campaign/${campaignId}/party`)
    await page.getByRole('button', { name: 'Terminar ficha' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Empezar' }).click()
    await page
      .getByRole('radiogroup', { name: 'Clase' })
      .getByText(className, { exact: true })
      .click()
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await page
      .getByRole('radiogroup', { name: 'Especie' })
      .getByText('Humano', { exact: true })
      .click()
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await expect(heading(page)).toHaveText('Retrato')
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await expect(heading(page)).toHaveText('Equipo y conjuros')
  }
  const create = async (page: Page) => {
    await page.getByRole('button', { name: 'Crear ficha' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible()
  }

  for (const theme of ['default', 'parchment'])
    test(`RYT-247 a quick Wizard lists what is left, each line leads to its place and leaves (${theme})`, async ({
      page,
    }, info) => {
      await quickTo(page, 'Mago', theme)
      // One cantrip less than the class has, and gold instead of the kit: nothing in hand.
      await page.getByRole('button', { name: 'Cambiar los trucos' }).click()
      const spells = page.getByRole('dialog', { name: 'Elegir conjuros' })
      await spells.getByRole('button', { name: 'Elegir Luz' }).click()
      await page.keyboard.press('Escape')
      await expect(spells).toBeHidden()
      await page.getByRole('button', { name: 'Cambiar el equipo' }).click()
      const kit = page.getByRole('dialog', { name: 'Equipo inicial' })
      await kit.getByRole('radiogroup', { name: 'Clase: Mago' }).getByText('Oro: 55 po').click()
      await kit
        .getByRole('radiogroup', { name: 'Trasfondo: Sabio' })
        .getByText('Oro: 50 po')
        .click()
      await kit.getByRole('button', { name: 'Listo' }).click()
      await create(page)

      // Under the name, in the first screen and focused: how many things are left, which leads to
      // the card (whose header no longer counts them).
      const count = quiet(page).getByRole('button', { name: 'Te faltan 2 cosas' })
      await expect(count).toBeFocused()
      await inFirstScreen(page, info)
      await auditAll(page)
      await capture(page, info, 'quiet-count', theme, page.locator('.panel-hero'))
      const list = card(page)
      await expect(list).not.toContainText('2 cosas')
      await expect(list.getByRole('listitem')).toHaveText(['Elegir 1 truco', 'Equipar un arma'])
      await page.keyboard.press('Enter')
      await expect(list.getByRole('heading', { name: 'Te falta' })).toBeFocused()
      await capture(page, info, 'card-two', theme)
      if (theme !== 'default') return

      // The cantrip line opens the library; choosing one there makes the line leave.
      const cantrip = list.getByRole('button', { name: 'Elegir 1 truco' })
      await cantrip.focus()
      await page.keyboard.press('Enter')
      const library = page.getByRole('dialog', { name: 'Biblioteca' })
      await library.getByRole('textbox', { name: 'Buscar' }).fill('Prestidigitación')
      await library.getByRole('button', { name: 'Añadir Prestidigitación' }).click()
      await expect(
        library
          .getByRole('button', { name: 'Prestidigitación ya está en la ficha' })
          .or(library.getByText('Añadido a la ficha.')),
      ).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(library).toBeHidden()
      await expect(list.getByRole('listitem')).toHaveText(['Equipar un arma'])
      // The line left: focus goes to the line now in its place, and stays.
      await focusSettlesOn(page, list.getByRole('link', { name: 'Equipar un arma' }))
      await expect(quiet(page)).toHaveText('Te falta 1 cosa')
      await capture(page, info, 'card-one')

      // The weapon line leads to the character's equipment.
      const weapon = list.getByRole('link', { name: 'Equipar un arma' })
      await expect(weapon).toHaveAttribute('href', /inventory\?character=.+&view=equipment$/)
      await weapon.click()
      await expect(page.getByRole('heading', { level: 1, name: 'Inventario' })).toBeVisible()
      await expect(page.getByRole('radio', { name: 'Equipo' })).toBeChecked()
      await page.goBack()
      await expect(card(page)).toBeVisible()
    })

  /** Waits for the library to be gone, then for focus to land on `target` and stay there for 45
   * frames (about three quarters of a second): never on `body`, never a moment later elsewhere. */
  async function focusSettlesOn(page: Page, target: Locator) {
    await expect(page.getByRole('dialog', { name: 'Biblioteca' })).toHaveCount(0)
    await expect(target).toBeFocused()
    const stayed = await target.evaluate(
      (element) =>
        new Promise<boolean>((resolve) => {
          let frames = 0
          let held = true
          const check = () => {
            if (document.activeElement !== element) held = false
            if (++frames < 45) requestAnimationFrame(check)
            else resolve(held)
          }
          requestAnimationFrame(check)
        }),
    )
    expect(stayed).toBe(true)
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false)
  }
  type Close = 'escape' | 'button' | 'back'
  /** Opens a "Te falta" line (by keyboard when closing by Escape, by pointer otherwise), adds one
   * spell in the library, then closes it the given way. */
  async function resolveLine(page: Page, line: string, spell: string, close: Close) {
    const opener = card(page).getByRole('button', { name: line })
    if (close === 'escape') {
      await opener.focus()
      await page.keyboard.press('Enter')
    } else await opener.click()
    const library = page.getByRole('dialog', { name: 'Biblioteca' })
    await library.getByRole('textbox', { name: 'Buscar' }).fill(spell)
    await library.getByRole('button', { name: `Añadir ${spell}`, exact: true }).click()
    await expect(
      library.getByRole('button', { name: `${spell} ya está en la ficha` }),
    ).toBeVisible()
    if (close === 'escape') await page.keyboard.press('Escape')
    else if (close === 'button') await library.getByRole('button', { name: 'Cerrar' }).click()
    else await page.goBack()
  }
  /** A quick Wizard missing one cantrip and one book spell; `gold` takes the class's gold, so no
   * weapon is in hand either. */
  async function wizardMissing(page: Page, gold: boolean) {
    await quickTo(page, 'Mago')
    await page.getByRole('button', { name: 'Cambiar los trucos' }).click()
    const spells = page.getByRole('dialog', { name: 'Elegir conjuros' })
    await spells.getByRole('button', { name: 'Elegir Luz' }).click()
    await spells.getByRole('button', { name: 'Elegir Dormir' }).click()
    await page.keyboard.press('Escape')
    await expect(spells).toBeHidden()
    if (gold) {
      await page.getByRole('button', { name: 'Cambiar el equipo' }).click()
      const kit = page.getByRole('dialog', { name: 'Equipo inicial' })
      await kit.getByRole('radiogroup', { name: 'Clase: Mago' }).getByText('Oro: 55 po').click()
      await kit.getByRole('button', { name: 'Listo' }).click()
      await expect(kit).toBeHidden()
    }
    await create(page)
  }

  for (const motion of ['reduce', 'no-preference'] as const)
    for (const close of ['escape', 'button', 'back'] as const)
      test(`RYT-247 focus after a line leaves: heading, then the line under the name (${close}, ${motion} motion)`, async ({
        page,
      }) => {
        await wizardMissing(page, false)
        await page.emulateMedia({ reducedMotion: motion })
        const list = card(page)
        await expect(list.getByRole('listitem')).toHaveText(['Elegir 1 truco', 'Elegir 1 conjuro'])
        // The last line left and another stays: the card's heading.
        await resolveLine(page, 'Elegir 1 conjuro', 'Dormir', close)
        await expect(list.getByRole('listitem')).toHaveText(['Elegir 1 truco'])
        await focusSettlesOn(page, list.getByRole('heading', { name: 'Te falta' }))
        // The only line left: the card goes, and focus goes to the line under the name.
        await resolveLine(page, 'Elegir 1 truco', 'Luz', close)
        await expect(list).toHaveCount(0)
        await expect(quiet(page)).toContainText('Arin está listo')
        await focusSettlesOn(page, quiet(page))
      })

  for (const motion of ['reduce', 'no-preference'] as const)
    for (const close of ['escape', 'button', 'back'] as const)
      test(`RYT-247 focus after a line leaves: the line now in its place (${close}, ${motion} motion)`, async ({
        page,
      }) => {
        await wizardMissing(page, true)
        await page.emulateMedia({ reducedMotion: motion })
        const list = card(page)
        await expect(list.getByRole('listitem')).toHaveText([
          'Elegir 1 truco',
          'Elegir 1 conjuro',
          'Equipar un arma',
        ])
        await resolveLine(page, 'Elegir 1 truco', 'Luz', close)
        await expect(list.getByRole('listitem')).toHaveText(['Elegir 1 conjuro', 'Equipar un arma'])
        await focusSettlesOn(page, list.getByRole('button', { name: 'Elegir 1 conjuro' }))
        await resolveLine(page, 'Elegir 1 conjuro', 'Dormir', close)
        await expect(list.getByRole('listitem')).toHaveText(['Equipar un arma'])
        await focusSettlesOn(page, list.getByRole('link', { name: 'Equipar un arma' }))
      })

  for (const theme of ['default', 'parchment'])
    test(`RYT-247 a quick Ranger is ready: one line under the name with its gold, once (${theme})`, async ({
      page,
    }, info) => {
      await quickTo(page, 'Explorador', theme)
      await create(page)
      // Under the name, on the portrait plate, before the stat tiles, focused on arrival. The kit's
      // weight slows the Ranger, and the line says so, leading to the load in the inventory.
      await expect(quiet(page)).toContainText(/Arin está listo\s*21 po en la mochila/)
      await expect(quiet(page)).toBeFocused()
      const load = quiet(page).getByRole('link', { name: 'va cargado' })
      await expect(load).toHaveAttribute('href', /inventory\?character=/)
      await inFirstScreen(page, info)
      await expect(card(page)).toHaveCount(0)
      await auditAll(page)
      await capture(page, info, 'ready-note', theme, page.locator('.panel-hero'))
      await page.reload()
      await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible()
      await expect(quiet(page)).toHaveCount(0)
      await expect(card(page)).toHaveCount(0)
    })

  test('RYT-247 a claim that failed after the save is offered again and arrives once', async ({
    page,
  }, info) => {
    startingKitState.failClaims = 1
    const claims = rpcCalls(page, 'claim_starting_kit')
    await quickTo(page, 'Explorador')
    await create(page)
    const line = quiet(page)
    await expect(line).toHaveText('El equipo inicial no llegó. No se cambió nada.Pedirlo otra vez')
    await expect(line).toBeFocused()
    await inFirstScreen(page, info)
    // Offered once: the card does not repeat the line's action.
    await expect(page.getByRole('button', { name: 'Recibir el equipo inicial' })).toHaveCount(0)
    await auditAll(page)
    await capture(page, info, 'retry', 'default', page.locator('.panel-hero'))
    // It stays on every visit until the kit arrives.
    await page.reload()
    await expect(line).toContainText('El equipo inicial no llegó.')
    await line.getByRole('button', { name: 'Pedirlo otra vez' }).click()
    await expect(line).toContainText(/Arin está listo\s*21 po en la mochila/)
    await expect(line).toBeFocused()
    await expect(card(page)).toHaveCount(0)
    expect(claims).toHaveLength(2)
    expect(claims[1]!.request_id).toBe(claims[0]!.request_id)
  })

  test('RYT-247 a final refusal is said in plain words and never offered again', async ({
    page,
  }) => {
    startingKitState.refuseClaim = 'Starting kit limit'
    await quickTo(page, 'Explorador')
    await create(page)
    await expect(quiet(page)).toHaveText(
      'Ya has recibido cuatro equipos iniciales en esta campaña. Pídele este al DM.',
    )
    await expect(quiet(page).getByRole('button')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Recibir el equipo inicial' })).toHaveCount(0)
    // Another visit: nothing is offered and nothing is left pending on this device.
    await page.reload()
    await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Recibir el equipo inicial' })).toHaveCount(0)
    expect(
      await page.evaluate(() =>
        Object.keys(localStorage).some((key) => key.startsWith('rytta-pending-kit:')),
      ),
    ).toBe(false)
  })

  test('RYT-247 a character without items or gold gets its kit from the list, by keyboard', async ({
    page,
  }, info) => {
    startingKitState.purses = { [characterId]: 0 }
    const claims = rpcCalls(page, 'claim_starting_kit')
    await identityFixture(page, { player: true, sheet: 'complete' })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`./campaign/${campaignId}/party/${characterId}`)
    const line = card(page).getByRole('button', { name: 'Recibir el equipo inicial' })
    await expect(line).toBeVisible()
    await auditAll(page)
    await capture(page, info, 'card-kit')
    await line.focus()
    await page.keyboard.press('Enter')
    const review = page.getByRole('dialog', { name: 'Equipo inicial de Arin' })
    await expect(review).toBeVisible()
    await expect(row(page, 'Equipo')).toContainText('De Bardo y de Sabio')
    await expect(row(page, 'Oro')).toContainText('27 po')
    await auditAll(page)
    await capture(page, info, 'kit-claim')
    // The options are the creation's own sheet, each titled by what it holds.
    await review.getByRole('button', { name: 'Cambiar el equipo' }).click()
    const options = page.getByRole('dialog', { name: 'Equipo inicial', exact: true })
    const classKit = options.getByRole('radiogroup', { name: 'Clase: Bardo' })
    const equipment = classKit.getByRole('radio', { name: 'Equipo de la clase' })
    await expect(equipment).toBeChecked()
    await expect(classKit.getByRole('radio', { name: 'Oro: 90 po' })).not.toBeChecked()
    // The hidden radio's keyboard focus shows on its card.
    await equipment.focus()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowUp')
    await expect(equipment).toBeFocused()
    expect(
      await classKit
        .locator('.kit-card')
        .first()
        .evaluate((node) => getComputedStyle(node).outlineStyle),
    ).toBe('solid')
    await capture(page, info, 'kit-options', 'default', options)
    await options.getByRole('button', { name: 'Listo' }).click()
    await expect(review).toBeVisible()
    await expect(review.getByRole('button', { name: 'Cambiar el equipo' })).toBeFocused()
    await review.getByRole('button', { name: 'Recibir el equipo' }).click()
    await expect(review).toBeHidden()
    await expect(page.getByText('Equipo inicial recibido, con 27 po.')).toBeAttached()
    // The bard still has spells to choose: the line under the name says how many, focused.
    await expect(quiet(page).getByRole('button', { name: /^Te faltan \d cosas$/ })).toBeFocused()
    await expect(page.getByRole('button', { name: 'Recibir el equipo inicial' })).toHaveCount(0)
    expect(claims).toHaveLength(1)
    expect(claims[0]!.choice).toEqual({
      class_option: 'A',
      background_option: 'A',
      picks: { class: {}, background: {} },
    })
  })

  test('RYT-247 at 150% text the list and the stat tiles wrap inside a phone', async ({
    page,
  }, info) => {
    test.skip(!info.project.name.endsWith('mobile'), '150% text is checked at 390px')
    startingKitState.purses = { [characterId]: 0 }
    await identityFixture(page, { player: true, sheet: 'complete' })
    await page.goto(`./campaign/${campaignId}/party/${characterId}`)
    await expect(card(page)).toBeVisible()
    await page.addStyleTag({ content: 'html { font-size: 150% }' })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const inside = (selector: string) =>
      page.locator(selector).evaluateAll((items) =>
        items.every((item) => {
          const box = item.getBoundingClientRect()
          const cell = (item.closest('.sheet-statcell') ?? item).getBoundingClientRect()
          return box.right <= Math.min(innerWidth, cell.right + 1) && box.left >= cell.left - 1
        }),
      )
    expect(await inside('.missing-line')).toBe(true)
    expect(await inside('.sheet-statcell dt')).toBe(true)
    await capture(page, info, 'card-150', 'default', page.locator('.sheet-statline'))
  })

  test('RYT-247 a Player cannot change class while the kit is granted; the edit stays open', async ({
    page,
  }) => {
    await quickTo(page, 'Explorador')
    await create(page)
    await page.getByRole('button', { name: 'Editar la ficha' }).click()
    const bar = page.getByRole('region', { name: 'Editando la ficha' })
    await page.getByRole('combobox', { name: 'Clase', exact: true }).click()
    await page.getByRole('option', { name: 'Guerrero' }).click()
    await bar.getByRole('button', { name: 'Guardar cambios' }).click()
    await expect(page.getByRole('alert').filter({ hasText: 'El DM puede deshacerlo' })).toHaveText(
      'La clase y el trasfondo se quedan como están: el equipo inicial llegó con ellos. El DM puede deshacerlo para que los cambies.',
    )
    await expect(bar).toBeVisible()
    await expect(page.getByRole('combobox', { name: 'Clase', exact: true })).toHaveValue('Guerrero')
  })

  test('RYT-247 a level up alone keeps its own prompt; anything else and the card holds it', async ({
    page,
  }) => {
    // A level 4 bard with its three cantrips and seven spells: only the level up is left.
    const spell = (id: string, level: number) => ({
      id,
      name: `Conjuro ${id}`,
      level,
      concentration: false,
      ritual: false,
      prepared: true,
      notes: '',
    })
    const full = [
      ...['c1', 'c2', 'c3'].map((id) => spell(id, 0)),
      ...['s1', 's2', 's3', 's4', 's5', 's6', 's7'].map((id) => spell(id, 1)),
    ]
    await identityFixture(page, {
      player: true,
      sheet: 'complete',
      sheetLevel: 4,
      partyLevel: 5,
      sheetSpells: full,
    })
    await page.goto(`./campaign/${campaignId}/party/${characterId}`)
    await expect(page.getByRole('region', { name: 'El grupo es de nivel 5' })).toBeVisible()
    await expect(card(page)).toHaveCount(0)
  })

  test('RYT-247 a Wizard prepares and unprepares spells of the book while creating', async ({
    page,
  }) => {
    const saves = rpcCalls(page, 'save_character_sheet')
    await quickTo(page, 'Mago')
    await page.getByRole('button', { name: 'Cambiar los conjuros' }).click()
    const sheet = page.getByRole('dialog', { name: 'Elegir conjuros' })
    const counter = sheet.locator('.kit-spell-count')
    await expect(counter).toContainText('4 de 4 preparados')
    const sleep = sheet.getByRole('button', { name: 'Preparar Dormir' })
    await expect(sleep).toHaveAttribute('aria-pressed', 'true')
    await expect(sleep).toHaveText('Preparado')
    // Full: an unprepared spell of the book waits until another one is unprepared.
    const feather = sheet.getByRole('button', { name: 'Preparar Caída de pluma' })
    await expect(feather).toHaveAttribute('aria-pressed', 'false')
    await expect(feather).toHaveAttribute('aria-disabled', 'true')
    await sleep.click()
    await expect(sleep).toHaveAttribute('aria-pressed', 'false')
    await expect(sleep).toHaveText('Preparar')
    // A prepared slot is free: the hint about removing one first is not shown.
    await expect(sheet.getByText('Para cambiar uno, quítalo primero.')).toHaveCount(0)
    await expect(counter).toContainText('3 de 4 preparados')
    await feather.focus()
    await page.keyboard.press('Enter')
    await expect(feather).toHaveAttribute('aria-pressed', 'true')
    await expect(counter).toContainText('4 de 4 preparados')
    if (test.info().project.name.endsWith('mobile')) {
      // At 150% text the counter bar leaves the list in view (under a sixth of the screen).
      await page.addStyleTag({ content: 'html { font-size: 150% }' })
      const bar = await sheet.locator('.kit-spell-bar').boundingBox()
      expect(bar!.height).toBeLessThan(page.viewportSize()!.height * 0.15)
      await capture(page, test.info(), 'spell-bar-150', 'default', sheet)
      await page.addStyleTag({ content: 'html { font-size: 100% }' })
    }
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    // Step 3 says its armour class is without armour, so the sheet's never contradicts it.
    await page.getByRole('button', { name: 'Anterior' }).click()
    await expect(heading(page)).toHaveText('Retrato')
    await expect(page.locator('.quick-facts')).toContainText('sin armadura')
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await create(page)
    const build = saves[0]!.new_build as { spells: { ref: string; prepared: boolean }[] }
    const prepared = new Map(build.spells.map((spell) => [spell.ref, spell.prepared]))
    expect(prepared.get('spell.sleep')).toBe(false)
    expect(prepared.get('spell.feather-fall')).toBe(true)
  })

  test('RYT-247 a wizard draft whose spells were emptied stays empty when opened again', async ({
    page,
  }) => {
    await identityFixture(page, { player: true })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`./campaign/${campaignId}/party`)
    await page.getByRole('button', { name: 'Terminar ficha' }).click()
    const doors = page.getByRole('dialog', { name: 'Nueva ficha para Arin' })
    await doors.getByText('Completa', { exact: true }).click()
    await doors.getByRole('button', { name: 'Empezar' }).click()
    const next = async (title: string) => {
      await page.getByRole('button', { name: 'Siguiente' }).click()
      const skip = page.getByRole('button', { name: 'Continuar sin elegir' })
      await expect(
        page.getByRole('heading', { level: 1, name: title, exact: true }).or(skip),
      ).toBeVisible()
      if (await skip.isVisible()) await skip.click()
      await expect(heading(page)).toHaveText(title)
    }
    await page
      .locator('label.class-pick')
      .filter({ hasText: /Clérigo/ })
      .click()
    await next('Origen')
    await page.getByLabel('Especie').selectOption('human')
    await page.getByLabel('Trasfondo').selectOption('acolyte')
    for (const step of ['Características', 'Habilidades', 'Combate', 'Conjuros']) await next(step)
    await expect(page.getByLabel('Nombre del conjuro')).toHaveCount(7)
    for (let left = 7; left > 0; left--)
      await page
        .getByRole('button', { name: /^Quitar / })
        .first()
        .click()
    await expect(page.getByLabel('Nombre del conjuro')).toHaveCount(0)
    await page.getByRole('button', { name: 'Guardar y salir' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible()
    await page.goto(`./campaign/${campaignId}/party/${characterId}/create?mode=full`)
    // The draft opens where it was left; the spells step is a few steps back.
    for (let back = 0; back < 4 && (await heading(page).textContent()) !== 'Conjuros'; back++)
      await page.getByRole('button', { name: 'Anterior' }).click()
    await expect(heading(page)).toHaveText('Conjuros')
    await expect(page.getByText('0 de 3 trucos · 0 de 4 conjuros')).toBeVisible()
    await expect(page.getByLabel('Nombre del conjuro')).toHaveCount(0)
  })

  /** The DM, with Arin played by the Player, after Arin received the starting kit (sent as the DM,
   * which the server allows; the sheet leaves a Player's own kit to the Player). */
  async function dmWithKit(page: Page, theme = 'default', to = `./campaign/${campaignId}/party`) {
    startingKitState.purses = { [characterId]: 0 }
    await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
    await identityFixture(page, { sheet: 'complete', linkedPlayer: true })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(to)
    const status = await page.evaluate(
      async ({ key, campaign, character }) => {
        const token = (JSON.parse(localStorage.getItem(key)!) as { access_token: string })
          .access_token
        const reply = await fetch('https://rytta-test.supabase.co/rest/v1/rpc/claim_starting_kit', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            target_campaign: campaign,
            target_character: character,
            choice: { class_option: 'A', background_option: 'A', picks: {} },
            request_id: crypto.randomUUID(),
          }),
        })
        return reply.status
      },
      { key: storageKey, campaign: campaignId, character: characterId },
    )
    expect(status).toBe(200)
    // Arin spends 6 gp and loses both daggers before the DM changes their mind.
    startingKitState.spent = { gold: 6, refs: ['dagger'] }
    await page.reload()
  }

  /** The real order of a session: the party and the inventory are read first, so their queries
   * are warm (and the inventory of the new character is cached empty) before the kit arrives. The
   * claim answers after a pause, as over a real network. */
  async function warmCaches(page: Page) {
    // Over a real network the claim takes a while, and so does each read of the inventory: the
    // sheet opens (the creation leaves once the sheet is saved) before the kit has arrived.
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
    await page.route('**/rest/v1/rpc/claim_starting_kit', async (route) => {
      await pause(900)
      await route.fallback()
    })
    await page.route('**/rest/v1/inventory_items?*', async (route) => {
      await pause(700)
      await route.fallback()
    })
    await page.goto(`./campaign/${campaignId}/party`)
    await expect(page.getByRole('heading', { level: 1, name: 'Grupo' })).toBeVisible()
    await page.goto(`./campaign/${campaignId}/inventory`)
    await expect(page.getByRole('heading', { level: 1, name: 'Inventario' })).toBeVisible()
    await expect(page.locator('.inventory-page')).toBeVisible()
    await page.goto(`./campaign/${campaignId}/party`)
  }
  /** Every text the line under the name and the "Te falta" card show from now on, in order. */
  async function watchLines(page: Page) {
    await page.evaluate(() => {
      const seen: string[] = []
      ;(window as unknown as { kitLines: string[] }).kitLines = seen
      const note = () => {
        const line = document.querySelector('.panel-hero .quiet-now .quiet-line')?.textContent ?? ''
        const card = [...document.querySelectorAll('.missing-card .missing-line')]
          .map((item) => item.textContent ?? '')
          .join(' | ')
        const now = `${line} || ${card}`
        if (seen.at(-1) !== now) seen.push(now)
      }
      new MutationObserver(note).observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
      })
    })
  }
  const seenLines = (page: Page) =>
    page.evaluate(() => (window as unknown as { kitLines: string[] }).kitLines)
  /** From now on, every frame: the page position of the first stat tile (the AC/initiative row)
   * and what holds focus. `stopWatch` ends it and returns what was seen. */
  async function watchFrames(page: Page) {
    await page.evaluate(() => {
      const frames: { top: number | null; active: string }[] = []
      const box = window as unknown as { kitFrames: typeof frames; kitWatch: boolean }
      box.kitFrames = frames
      box.kitWatch = true
      const tick = () => {
        const tile = document.querySelector('.panel-hero .sheet-vitals')
        const active = document.activeElement
        frames.push({
          top: tile ? Math.round(tile.getBoundingClientRect().top + window.scrollY) : null,
          active:
            active === document.body || !active
              ? 'body'
              : `${active.tagName}:${active.textContent?.trim().slice(0, 30) ?? ''}`,
        })
        if (box.kitWatch) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
  }
  const stopWatch = (page: Page) =>
    page.evaluate(() => {
      const box = window as unknown as {
        kitFrames: { top: number | null; active: string }[]
        kitWatch: boolean
      }
      box.kitWatch = false
      return box.kitFrames
    })
  /** How far the first stat tile moved over the frames in which it was on the page. */
  const drift = (frames: { top: number | null }[]) => {
    const tops = frames.map((frame) => frame.top).filter((top): top is number => top !== null)
    return tops.length ? Math.max(...tops) - Math.min(...tops) : 0
  }
  /** What the sheet shows of a Ranger's kit, read without any reload. */
  async function expectRangerKit(page: Page) {
    await expect(page.getByRole('button', { name: /Clase de Armadura 15/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /Velocidad 20 pies/ })).toBeVisible()
    await expect(page.locator('.panel-tile').filter({ hasText: 'Ataques' })).toContainText(
      'Cimitarra +5',
    )
    await expect(card(page)).toHaveCount(0)
  }

  test('RYT-247 with warm caches, the new Ranger arrives with its kit on the sheet, no reload', async ({
    page,
  }) => {
    await identityFixture(page, { player: true, modules: ['party', 'inventory'] })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await warmCaches(page)
    await page.getByRole('button', { name: 'Terminar ficha' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Empezar' }).click()
    await page
      .getByRole('radiogroup', { name: 'Clase' })
      .getByText('Explorador', { exact: true })
      .click()
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await page
      .getByRole('radiogroup', { name: 'Especie' })
      .getByText('Humano', { exact: true })
      .click()
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await expect(heading(page)).toHaveText('Equipo y conjuros')
    await watchLines(page)
    await watchFrames(page)
    await create(page)
    await expect(quiet(page)).toContainText(/Arin está listo\s*21 po en la mochila\s*va cargado/)
    // The line's place was held while the kit came: nothing under it moved when it arrived.
    expect(drift(await stopWatch(page))).toBeLessThanOrEqual(2)
    await expectRangerKit(page)
    // Never, on the way, a line from the sheet as it was before the kit: no "missing", no failed
    // kit, no weapon to equip.
    const seen = await seenLines(page)
    expect(
      seen.filter((text) => /Te falta|no llegó|Equipar un arma|Recibir el equipo/.test(text)),
    ).toEqual([])
  })

  test('RYT-247 with warm caches, asking again keeps the button, busy and focused, and nothing moves', async ({
    page,
  }) => {
    startingKitState.failClaims = 1
    await identityFixture(page, { player: true, modules: ['party', 'inventory'] })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await warmCaches(page)
    await page.getByRole('button', { name: 'Terminar ficha' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Empezar' }).click()
    await page
      .getByRole('radiogroup', { name: 'Clase' })
      .getByText('Explorador', { exact: true })
      .click()
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await page
      .getByRole('radiogroup', { name: 'Especie' })
      .getByText('Humano', { exact: true })
      .click()
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await create(page)
    const retry = quiet(page).getByRole('button', { name: 'Pedirlo otra vez' })
    await expect(retry).toBeVisible()
    await retry.focus()
    await watchFrames(page)
    await page.keyboard.press('Enter')
    // While it asks: the same button, still focused, says it is asking; the line's text stays.
    const busy = quiet(page).getByRole('button', { name: 'Pidiéndolo…' })
    await expect(busy).toHaveAttribute('aria-busy', 'true')
    await expect(busy).toBeFocused()
    await expect(quiet(page)).toContainText('El equipo inicial no llegó.')
    await expect(quiet(page)).toContainText(/Arin está listo\s*21 po en la mochila/)
    await expect(quiet(page)).toBeFocused()
    const frames = await stopWatch(page)
    // Focus never fell to the page on the way, and the stat tiles never moved.
    expect(frames.filter((frame) => frame.active === 'body')).toEqual([])
    expect(drift(frames)).toBeLessThanOrEqual(2)
    await expectRangerKit(page)
  })

  test('RYT-247 with warm caches, a kit claimed from the list shows on the sheet, no reload', async ({
    page,
  }) => {
    startingKitState.purses = { [characterId]: 0 }
    await identityFixture(page, {
      player: true,
      sheet: 'complete',
      modules: ['party', 'inventory'],
    })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await warmCaches(page)
    await page.goto(`./campaign/${campaignId}/party/${characterId}`)
    await card(page).getByRole('button', { name: 'Recibir el equipo inicial' }).click()
    const review = page.getByRole('dialog', { name: 'Equipo inicial de Arin' })
    await watchLines(page)
    await review.getByRole('button', { name: 'Recibir el equipo' }).click()
    await expect(review).toBeHidden()
    await expect(quiet(page).getByRole('button', { name: /^Te faltan? \d cosas?$/ })).toBeVisible()
    // On the way, the kit line never comes back and no weapon line appears from old reads.
    const seen = await seenLines(page)
    const after = seen.slice(seen.findIndex((text) => /Te faltan? \d/.test(text)))
    expect(after.filter((text) => /Equipar un arma|Recibir el equipo|no llegó/.test(text))).toEqual(
      [],
    )
    // The bard's daggers are in hand: the attack line follows, and the kit line left.
    await expect(page.locator('.panel-tile').filter({ hasText: 'Ataques' })).toContainText('Daga')
    await expect(page.getByRole('button', { name: 'Recibir el equipo inicial' })).toHaveCount(0)
    await expect(quiet(page).getByRole('button', { name: /^Te faltan? \d cosas?$/ })).toBeVisible()
  })

  // ---------------------------------------------------------------------------------------------
  // The line under the name, path by path, with slow answers (claim 2 s, inventory 1.2 s, kit
  // status 1 s, sheet 0.8 s) and warm caches: on every frame its text, the focused element and
  // the first stat tile's top. Each path may show only the texts the line model allows, in order.
  // ---------------------------------------------------------------------------------------------
  const READY = /^Arin está listo21 po en la mochila(va cargado)?$/
  const FAILED = 'El equipo inicial no llegó. No se cambió nada.Pedirlo otra vez'
  const ASKING = 'El equipo inicial no llegó. No se cambió nada.Pidiéndolo…'
  async function slowSession(page: Page) {
    const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
    const slow = async (pattern: string, ms: number) =>
      page.route(pattern, async (route) => {
        await pause(ms)
        await route.fallback()
      })
    await slow('**/rest/v1/rpc/claim_starting_kit', 2000)
    await slow('**/rest/v1/inventory_items?*', 1200)
    await slow('**/rest/v1/rpc/starting_kit_status', 1000)
    await slow('**/rest/v1/character_sheets?*', 800)
    await page.goto(`./campaign/${campaignId}/party`)
    await expect(page.getByRole('heading', { level: 1, name: 'Grupo' })).toBeVisible()
    await page.goto(`./campaign/${campaignId}/inventory`)
    await expect(page.locator('.inventory-page')).toBeVisible()
  }
  /** From now on, on every frame: the line's text (null without a sheet), the focused element and
   * the first stat tile's page position. */
  async function recordLine(page: Page) {
    await page.evaluate(() => {
      type Frame = { line: string | null; active: string; top: number | null }
      const frames: Frame[] = []
      const box = window as unknown as { lineFrames: Frame[]; lineWatch: boolean }
      box.lineFrames = frames
      box.lineWatch = true
      const tick = () => {
        const slot = document.querySelector('.panel-hero .quiet-slot')
        const tile = document.querySelector('.panel-hero .sheet-vitals')
        const active = document.activeElement
        frames.push({
          line: slot ? (slot.querySelector('.quiet-now')?.textContent ?? '').trim() : null,
          active:
            !active || active === document.body
              ? 'body'
              : `${active.tagName}:${(active.textContent ?? '').trim().slice(0, 40)}`,
          top: tile ? Math.round(tile.getBoundingClientRect().top + window.scrollY) : null,
        })
        if (box.lineWatch) requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
  }
  async function stopLine(page: Page) {
    const frames = await page.evaluate(() => {
      const box = window as unknown as {
        lineFrames: { line: string | null; active: string; top: number | null }[]
        lineWatch: boolean
      }
      box.lineWatch = false
      return box.lineFrames
    })
    const sheet = frames.filter((frame) => frame.line !== null)
    const texts = sheet
      .map((frame) => frame.line!)
      .filter((text, index, all) => index === 0 || text !== all[index - 1])
    return { frames: sheet, texts, drift: drift(sheet) }
  }
  /** The texts seen match the allowed ones, in order (each may be a pattern). */
  const expectTexts = (texts: string[], allowed: (string | RegExp)[]) => {
    expect(texts.length, texts.join(' → ')).toBe(allowed.length)
    allowed.forEach((want, index) =>
      typeof want === 'string'
        ? expect(texts[index]).toBe(want)
        : expect(texts[index]).toMatch(want),
    )
  }
  /** The quick Ranger to step 4 and "Crear ficha", in a slow session. */
  async function createRangerSlowly(page: Page, textSize = '100%') {
    await identityFixture(page, { player: true, modules: ['party', 'inventory'] })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await slowSession(page)
    await page.goto(`./campaign/${campaignId}/party`)
    await page.addStyleTag({ content: `html { font-size: ${textSize} }` })
    await page.getByRole('button', { name: 'Terminar ficha' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Empezar' }).click()
    await page
      .getByRole('radiogroup', { name: 'Clase' })
      .getByText('Explorador', { exact: true })
      .click()
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await page
      .getByRole('radiogroup', { name: 'Especie' })
      .getByText('Humano', { exact: true })
      .click()
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await expect(heading(page)).toHaveText('Equipo y conjuros')
    await recordLine(page)
    await page.getByRole('button', { name: 'Crear ficha' }).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible({
      timeout: 20_000,
    })
  }

  test.describe('the line under the name, with slow answers', () => {
    test.describe.configure({ timeout: 120_000 })

    test('RYT-247 arrival from creation, kit arrives: an empty place, then ready', async ({
      page,
    }) => {
      await createRangerSlowly(page)
      await expect(quiet(page)).toHaveText(READY, { timeout: 20_000 })
      await expect(quiet(page)).toBeFocused()
      const seen = await stopLine(page)
      expectTexts(seen.texts, ['', READY])
      expect(seen.drift).toBeLessThanOrEqual(2)
    })

    test('RYT-247 arrival from creation, kit fails: an empty place, then the trouble line', async ({
      page,
    }) => {
      startingKitState.failClaims = 1
      await createRangerSlowly(page)
      await expect(quiet(page)).toHaveText(FAILED, { timeout: 20_000 })
      await expect(quiet(page)).toBeFocused()
      const seen = await stopLine(page)
      expectTexts(seen.texts, ['', FAILED])
      expect(seen.drift).toBeLessThanOrEqual(2)
    })

    for (const outcome of ['succeeds', 'fails again'] as const)
      test(`RYT-247 asking again ${outcome}: the button stays, busy and focused`, async ({
        page,
      }) => {
        startingKitState.failClaims = outcome === 'succeeds' ? 1 : 2
        await createRangerSlowly(page)
        const retry = quiet(page).getByRole('button', { name: 'Pedirlo otra vez' })
        await expect(retry).toBeVisible({ timeout: 20_000 })
        await stopLine(page)
        await retry.focus()
        await recordLine(page)
        await page.keyboard.press('Enter')
        if (outcome === 'succeeds') {
          await expect(quiet(page)).toHaveText(READY, { timeout: 20_000 })
          await expect(quiet(page)).toBeFocused()
        } else {
          await expect(quiet(page)).toHaveText(ASKING)
          await expect(quiet(page)).toHaveText(FAILED, { timeout: 20_000 })
          await expect(retry).toBeFocused()
        }
        const seen = await stopLine(page)
        // The first frame may already show the button asking.
        const texts = seen.texts[0] === FAILED ? seen.texts.slice(1) : seen.texts
        expectTexts(texts, [ASKING, outcome === 'succeeds' ? READY : FAILED])
        expect(seen.frames.filter((frame) => frame.active === 'body')).toEqual([])
        expect(seen.drift).toBeLessThanOrEqual(2)
      })

    for (const outcome of ['succeeds', 'fails'] as const)
      test(`RYT-247 a claim from the list that ${outcome}: the line waits, the button asks`, async ({
        page,
      }) => {
        startingKitState.purses = { [characterId]: 0 }
        if (outcome === 'fails') startingKitState.failClaims = 1
        await identityFixture(page, {
          player: true,
          sheet: 'complete',
          modules: ['party', 'inventory'],
        })
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await slowSession(page)
        await page.goto(`./campaign/${campaignId}/party/${characterId}`)
        const kitLine = card(page).getByRole('button', { name: 'Recibir el equipo inicial' })
        await expect(kitLine).toBeVisible({ timeout: 20_000 })
        await kitLine.click()
        const review = page.getByRole('dialog', { name: 'Equipo inicial de Arin' })
        const claimButton = review.getByRole('button', { name: 'Recibir el equipo' })
        await expect(claimButton).toBeVisible({ timeout: 20_000 })
        await claimButton.focus()
        await recordLine(page)
        await page.keyboard.press('Enter')
        // The pressed button asks, busy and focused; the line under the name does not change.
        const asking = review.getByRole('button', { name: 'Pidiéndolo…' })
        await expect(asking).toHaveAttribute('aria-busy', 'true')
        await expect(asking).toBeFocused()
        if (outcome === 'succeeds') {
          await expect(review).toBeHidden({ timeout: 20_000 })
          await expect(quiet(page)).toHaveText(/^Te faltan \d cosas$/, { timeout: 20_000 })
          await expect(quiet(page).getByRole('button')).toBeFocused()
        } else {
          await expect(review.getByRole('alert')).toContainText('El equipo inicial no llegó', {
            timeout: 20_000,
          })
          await expect(claimButton).toBeFocused()
          // While the sheet is open it alone says so; closed, the line behind takes it over.
          await expect(quiet(page)).toHaveCount(0)
          await page.keyboard.press('Escape')
          await expect(review).toBeHidden()
          await expect(quiet(page)).toHaveText(FAILED)
          await expect(quiet(page).getByRole('button', { name: 'Pedirlo otra vez' })).toBeFocused()
        }
        const seen = await stopLine(page)
        expectTexts(seen.texts, ['', outcome === 'succeeds' ? /^Te faltan \d cosas$/ : FAILED])
        expect(seen.frames.filter((frame) => frame.active === 'body')).toEqual([])
        expect(seen.drift).toBeLessThanOrEqual(2)
      })

    test('RYT-247 at 150% text: failure, asking again and success keep a readable line and still tiles', async ({
      page,
    }, info) => {
      startingKitState.failClaims = 1
      await createRangerSlowly(page, '150%')
      const line = quiet(page)
      await expect(line).toHaveText(FAILED, { timeout: 20_000 })
      // The text keeps a readable measure: at least twelve average characters per line.
      const measure = await line.locator('.quiet-line-text').evaluate((text) => {
        const size = parseFloat(getComputedStyle(text).fontSize)
        return text.getBoundingClientRect().width / (size * 0.5)
      })
      expect(measure).toBeGreaterThanOrEqual(12)
      const retry = line.getByRole('button', { name: 'Pedirlo otra vez' })
      const box = await retry.boundingBox()
      expect(box!.height).toBeGreaterThanOrEqual(44)
      expect(box!.width).toBeGreaterThanOrEqual(44)
      // Nothing is cut and nothing runs out of the page.
      expect(
        await line.evaluate(
          (node) =>
            node.scrollWidth <= node.clientWidth + 1 &&
            node.getBoundingClientRect().right <= document.documentElement.clientWidth,
        ),
      ).toBe(true)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      const axe = async () =>
        expect(
          (
            await new AxeBuilder({ page })
              .include('.panel-hero .quiet-slot')
              .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
              .analyze()
          ).violations,
        ).toEqual([])
      await axe()
      await capture(page, info, 'trouble-150', 'default', page.locator('.panel-hero'))
      // Tab never lands on an invisible copy of a line.
      await page.locator('#sheet-name').focus()
      for (let step = 0; step < 12; step++) {
        await page.keyboard.press('Tab')
        expect(await page.evaluate(() => !!document.activeElement?.closest('.quiet-ghost'))).toBe(
          false,
        )
      }
      await retry.focus()
      await page.keyboard.press('Enter')
      await expect(line.getByRole('button', { name: 'Pidiéndolo…' })).toBeFocused()
      await axe()
      await expect(line).toHaveText(READY, { timeout: 20_000 })
      await axe()
      // Arrival, failure, asking again and success: the first stat tile never moved.
      const seen = await stopLine(page)
      expect(seen.drift).toBeLessThanOrEqual(2)
      expect(seen.texts.filter((text) => text !== '')).toEqual([FAILED, ASKING, seen.texts.at(-1)])
      expect(seen.texts.at(-1)).toMatch(READY)
    })

    test('RYT-247 a later visit with a failure kept: the trouble line, in its held place', async ({
      page,
    }) => {
      startingKitState.failClaims = 1
      await createRangerSlowly(page)
      await expect(quiet(page)).toHaveText(FAILED, { timeout: 20_000 })
      await stopLine(page)
      await page.reload()
      await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible({
        timeout: 20_000,
      })
      await recordLine(page)
      await expect(quiet(page)).toHaveText(FAILED, { timeout: 20_000 })
      const seen = await stopLine(page)
      expect(seen.texts.filter((text) => text !== '')).toEqual([FAILED])
      expect(seen.drift).toBeLessThanOrEqual(2)
    })
  })

  test('RYT-247 with warm caches, the DM undo empties the inventory and the purse, no reload', async ({
    page,
  }) => {
    await dmWithKit(page, 'default', `./campaign/${campaignId}/inventory?character=${characterId}`)
    await expect(page.locator('.inventory-page')).toContainText('Daga')
    await page.locator('.view-switch').getByText('Bitácora').click()
    const kitLine = page.locator('.ledger-entry.kind-kit').filter({ hasText: 'equipo inicial' })
    await kitLine.getByRole('button', { name: 'Deshacer el equipo inicial de Arin' }).click()
    await kitLine.getByRole('button', { name: 'Quitar el equipo inicial' }).click()
    await expect(kitLine.locator('.kit-undo-outcome')).toBeVisible()
    await page.locator('.view-switch').getByText('Mochila').click()
    await expect(page.locator('.inventory-page')).not.toContainText('Laúd')
    await page.goto(`./campaign/${campaignId}/party/${characterId}`)
    await expect(page.locator('.panel-tile').filter({ hasText: 'Ataques' })).not.toContainText(
      'Daga',
    )
  })

  for (const theme of ['default', 'parchment'])
    test(`RYT-247 the DM undoes a spent kit from the gold journal, once (${theme})`, async ({
      page,
    }, info) => {
      const undos = rpcCalls(page, 'undo_starting_kit')
      await dmWithKit(page, theme)
      await page.goto(`./campaign/${campaignId}/party?do=journal`)
      const journal = page.getByRole('dialog', { name: 'Diario de oro' })
      const entry = journal
        .locator('.gd-entry')
        .filter({ hasText: 'Equipo inicial: Bardo · Sabio' })
      await expect(entry).toContainText('+27 po')
      await expect(journal.getByText('Aún no se ha movido oro')).toHaveCount(0)
      const undo = entry.getByRole('button', { name: 'Deshacer el equipo inicial de Arin' })
      await undo.focus()
      await page.keyboard.press('Enter')
      const ask = entry.getByRole('group')
      await expect(ask).toContainText(
        /Se le quita a Arin lo que le quede del equipo inicial \(\d+ objetos\) y hasta 27 po\./,
      )
      // Escape steps back without closing the journal.
      await page.keyboard.press('Escape')
      await expect(ask).toHaveCount(0)
      await expect(journal).toBeVisible()
      await expect(undo).toBeFocused()
      await page.keyboard.press('Enter')
      await expect(entry.getByRole('button', { name: 'Cancelar' })).toBeFocused()
      await auditAll(page)
      await capture(page, info, 'undo-ask', theme)
      await page.keyboard.press('Tab')
      await page.keyboard.press('Enter')
      const outcome = entry.locator('.kit-undo-outcome')
      await expect(outcome).toHaveText(
        /^Equipo inicial deshecho: vuelven \d+ objetos y 21 po\. Faltan 6 po y Daga ×2\.$/,
      )
      await expect(outcome).toBeFocused()
      await expect(entry.getByRole('button', { name: /Deshacer/ })).toHaveCount(0)
      await auditAll(page)
      await capture(page, info, 'undo-outcome', theme)
      expect(undos).toHaveLength(1)
    })

  test('RYT-247 the DM undoes a kit from its Bitácora line, and it is never offered twice', async ({
    page,
  }) => {
    const undos = rpcCalls(page, 'undo_starting_kit')
    await dmWithKit(page, 'default', `./campaign/${campaignId}/inventory?character=${characterId}`)
    await page.locator('.view-switch').getByText('Bitácora').click()
    const kitLine = page.locator('.ledger-entry.kind-kit').filter({ hasText: 'equipo inicial' })
    await expect(kitLine).toHaveCount(1)
    await expect(kitLine).toContainText(/Tú: equipo inicial, \d+ objetos/)
    await kitLine.getByRole('button', { name: 'Deshacer el equipo inicial de Arin' }).click()
    await kitLine.getByRole('button', { name: 'Quitar el equipo inicial' }).click()
    await expect(kitLine.locator('.kit-undo-outcome')).toContainText('Faltan 6 po y Daga ×2.')
    await expect(
      page.locator('.ledger-entry.kind-kit').filter({ hasText: 'deshace el equipo inicial' }),
    ).toBeVisible()
    await audit(page)
    // The server says it cannot be undone again: nothing offers it, here or in the journal.
    await page.reload()
    await page.locator('.view-switch').getByText('Bitácora').click()
    const settled = page.locator('.ledger-entry.kind-kit').filter({ hasText: 'Tú: equipo inicial' })
    await expect(settled).toContainText('deshecho')
    await expect(page.getByRole('button', { name: /Deshacer el equipo inicial/ })).toHaveCount(0)
    await page.goto(`./campaign/${campaignId}/party?do=journal`)
    await expect(page.getByRole('dialog', { name: 'Diario de oro' })).toContainText(
      'Equipo inicial: Bardo · Sabio',
    )
    await expect(page.getByRole('button', { name: /Deshacer el equipo inicial/ })).toHaveCount(0)
    expect(undos).toHaveLength(1)
  })

  for (const theme of ['default', 'parchment'])
    test(`RYT-247 the DM hears on the party view that a new character got its kit (${theme})`, async ({
      page,
    }, info) => {
      await dmWithKit(page, theme)
      const notice = page.locator('.kit-notice')
      await expect(notice).toContainText('Arin ha recibido su equipo inicial y 27 po')
      await expect(
        notice.getByRole('button', { name: 'Deshacer el equipo inicial de Arin' }),
      ).toBeVisible()
      await auditAll(page)
      await capture(page, info, 'party-notice', theme)
      if (theme !== 'default') return
      await notice.getByRole('button', { name: 'Ocultar el aviso de Arin' }).click()
      await expect(notice).toHaveCount(0)
      await page.reload()
      await expect(page.getByRole('heading', { level: 1, name: 'Grupo' })).toBeVisible()
      await expect(page.locator('.kit-notice')).toHaveCount(0)
    })

  test('RYT-247 a Player sees the kit in the Bitácora and never the undo', async ({ page }) => {
    await quickTo(page, 'Explorador')
    await create(page)
    await page.goto(`./campaign/${campaignId}/inventory`)
    await page.locator('.view-switch').getByText('Bitácora').click()
    const kitLine = page.locator('.ledger-entry.kind-kit')
    await expect(kitLine).toContainText(/Tú: equipo inicial, \d+ objetos/)
    await expect(page.locator('.kit-undo')).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Deshacer el equipo inicial/ })).toHaveCount(0)
    await audit(page)
  })
})
