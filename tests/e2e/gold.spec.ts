import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { expectTouchTargets, limitMatrix, handOff } from './fixtures/audit.ts'
import { arinId } from './fixtures/economy.ts'
import { goldServer } from './fixtures/gold.ts'
import { questServer, lighthouseId } from './fixtures/quests.ts'

// RYT-211: gold with a purpose. Give gold and Charge gold (an amount split evenly or per character,
// a reason the journal keeps, a preview of every purse, Undo), the gold journal with its river,
// the gold line of the loot drawer, the reason on the gold editor, and promised rewards on quests
// and in the session close. The campaign and its numbers are invented test data
// (fixtures/gold.ts); the server's rules are tested in tests/database/gold-journal.test.ts.
const home = `./campaign/${campaignId}`
const drywellId = '60000000-0000-4000-8000-000000000004'

const size = (project: string) =>
  project === 'identity-mobile' ? 'mobile' : project === 'identity-tablet' ? 'tablet' : null
async function evidence(page: Page, project: string, name: string) {
  const s = size(project)
  if (s && process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `docs/evidence/RYT-211/${name}-${s}.png` })
}

async function prefer(page: Page, language: string, theme: string) {
  await page.addInitScript(
    ({ language, theme }) => {
      localStorage.setItem('rytta-language', language)
      localStorage.setItem('rytta-theme', theme)
    },
    { language, theme },
  )
}

/** No overflow, 44px targets and axe inside the open dialog, once its motion has settled. */
async function audit(page: Page, name: string | RegExp) {
  const dialog = page.getByRole('dialog', { name })
  await dialog.evaluate((node) =>
    Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
  )
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    await dialog.evaluate((node) => {
      const scroll = node.querySelector('.eco-scroll')
      return !scroll || scroll.scrollWidth <= node.clientWidth
    }),
  ).toBe(true)
  await expectTouchTargets(
    dialog,
    'button:visible, a:visible, label.mantine-Checkbox-label, summary:visible, select:visible',
  )
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('[role="dialog"]')
    .analyze()
  expect(axe.violations).toEqual([])
}

const give = (es: boolean) => (es ? 'Dar oro' : 'Give gold')
const charge = (es: boolean) => (es ? 'Cobrar oro' : 'Charge gold')
const digits = (value: number) => Math.round(value * 100) / 100

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-211 the DM gives gold evenly with a reason, sees every purse land and undoes it (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(
      info,
      (language === 'es' && theme === 'default') || (language === 'en' && theme === 'parchment'),
    )
    const es = language === 'es'
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await prefer(page, language, theme)
    await identityFixture(page, { modules: ['party'], party: true })
    const server = goldServer()
    await server.install(page)
    await page.goto(`${home}?do=give`)

    const dialog = page.getByRole('dialog', { name: give(es) })
    await expect(dialog).toBeVisible()
    // The one-time `?do=give` is consumed: reloading does not open it again.
    await expect(page).not.toHaveURL(/do=give/)
    // Everyone in play is ticked at the start; the absent character is not offered.
    for (const name of ['Arin', 'Bera', 'Tomás'])
      await expect(dialog.getByRole('checkbox', { name: new RegExp(name) })).toBeChecked()
    await expect(dialog.getByRole('checkbox', { name: /Lio/ })).toHaveCount(0)

    const total = dialog.getByRole('textbox', {
      name: es ? 'Total a repartir (po)' : 'Total to split (gp)',
    })
    await expect(total).toBeFocused()
    // An empty total asks for the total, not for an amount per character.
    await expect(dialog.getByRole('status')).toContainText(
      es ? 'Escribe el total.' : 'Write the total.',
    )
    await total.fill('100')
    // The preview: the cent left over goes to the first by name.
    await expect(dialog.locator('.gd-person', { hasText: 'Arin' })).toContainText(
      es ? /\+33,34 → 3\s?033,34 po/ : /\+33\.34 → 3,033\.34 gp/,
    )
    await expect(dialog.locator('.gd-person', { hasText: 'Bera' })).toContainText(
      es ? /\+33,33 → 643,33 po/ : /\+33\.33 → 643\.33 gp/,
    )
    // Why, not how much, is what is missing: the action waits and says so.
    const action = dialog.getByRole('button', {
      name: es ? 'Dar 100 po a 3 personajes' : 'Give 100 gp to 3 characters',
    })
    await expect(action).toBeDisabled()
    await expect(dialog.getByRole('status')).toContainText(es ? 'Escribe por qué.' : 'Write why.')
    await dialog
      .getByRole('textbox', { name: es ? /^Por qué/ : /^Why/ })
      .fill('The lighthouse quest')
    await expect(action).toBeEnabled()
    await audit(page, give(es))
    await evidence(page, info.project.name, `give-${language}-${theme}`)

    await action.click()
    await expect(dialog).toHaveCount(0)
    const sent = server.calls.find((call) => call.method === 'award_gold')!
    expect(sent.body.payload).toEqual({
      split: 'even',
      total: 100,
      characters: expect.arrayContaining([expect.any(String)]),
      reason: 'The lighthouse quest',
    })
    expect(((sent.body.payload as { characters: string[] }).characters ?? []).length).toBe(3)
    expect(server.purses().map((purse) => purse.gold)).toEqual([3033.34, 643.33, 273.33, 930])

    // The notification says what happened and offers Undo.
    const notice = page.getByRole('alert').filter({ hasText: 'The lighthouse quest' })
    await expect(notice).toContainText(es ? 'Diste' : 'Gave')
    await evidence(page, info.project.name, `give-done-${language}-${theme}`)
    await notice.getByRole('button', { name: es ? 'Deshacer' : 'Undo' }).click()
    await expect(
      page.getByText(
        es ? 'Deshecho: las bolsas están como estaban.' : 'Undone: the purses are as they were.',
      ),
    ).toBeVisible()
    expect(server.purses().map((purse) => purse.gold)).toEqual([3000, 610, 240, 930])
    expect(server.calls.filter((call) => call.method === 'undo_gold')).toHaveLength(1)
  })
}

test('RYT-211 the DM gives each character their own amount and Escape returns focus', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party'], party: true })
  const server = goldServer()
  await server.install(page)
  await page.goto(`${home}/members`)
  // The command centre does not know the sheet yet; the address is the way in.
  await page.goto(`${home}?do=give`)
  const dialog = page.getByRole('dialog', { name: 'Dar oro' })
  await expect(dialog).toBeVisible()
  await dialog.getByText('Una cantidad cada uno', { exact: true }).click()
  await dialog.getByRole('checkbox', { name: /Tomás/ }).uncheck()
  const arin = dialog.getByRole('textbox', { name: 'Oro para Arin (po)' })
  await arin.fill('75')
  // Bera is ticked but has no amount yet.
  await expect(dialog.getByRole('status')).toContainText('Escribe una cantidad')
  await dialog.getByRole('textbox', { name: 'Oro para Bera (po)' }).fill('25,5')
  await dialog.getByRole('textbox', { name: /^Por qué/ }).fill('Botín del molino')
  await audit(page, 'Dar oro')
  await dialog.getByRole('button', { name: 'Dar 100,50 po a 2 personajes' }).click()
  await expect(dialog).toHaveCount(0)
  expect(server.calls.find((call) => call.method === 'award_gold')!.body.payload).toEqual({
    split: 'each',
    lines: [
      { character_id: expect.any(String), amount: 75 },
      { character_id: expect.any(String), amount: 25.5 },
    ],
    reason: 'Botín del molino',
  })
  expect(server.purses().map((purse) => purse.gold)).toEqual([3075, 635.5, 240, 930])

  // Escape closes the sheet without sending anything.
  await page.goto(`${home}?do=give`)
  const again = page.getByRole('dialog', { name: 'Dar oro' })
  await expect(again).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(again).toHaveCount(0)
  expect(server.calls.filter((call) => call.method === 'award_gold')).toHaveLength(1)
})

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-211 charging gold refuses a purse below zero before and after the server answers (${language}, ${theme})`, async ({
    page,
  }, info) => {
    const es = language === 'es'
    await prefer(page, language, theme)
    await identityFixture(page, { modules: ['party'], party: true })
    const server = goldServer()
    await server.install(page)
    await page.goto(`${home}?do=charge`)
    const dialog = page.getByRole('dialog', { name: charge(es) })
    await expect(dialog).toBeVisible()
    // Nobody is ticked at the start of a charge: the DM chooses who pays.
    await expect(dialog.getByRole('checkbox', { name: /Tomás/ })).not.toBeChecked()
    await dialog.getByRole('checkbox', { name: /Tomás/ }).check()
    await dialog
      .getByRole('textbox', { name: es ? 'Oro para Tomás (po)' : 'Gold for Tomás (gp)' })
      .fill('300')
    await dialog
      .getByRole('textbox', { name: es ? /^Por qué/ : /^Why/ })
      .fill('Raise dead at the temple')
    await expect(dialog.getByText(es ? /Le faltan 60 po/ : /Short by 60 gp/)).toBeVisible()
    const action = dialog.getByRole('button', {
      name: es ? 'Cobrar 300 po a 1 personaje' : 'Charge 300 gp to 1 character',
    })
    await expect(action).toBeDisabled()
    await expect(dialog.getByRole('status')).toContainText(
      es ? 'Tomás no puede pagar tanto' : 'Tomás cannot pay that',
    )
    await audit(page, charge(es))
    await evidence(page, info.project.name, `charge-short-${language}-${theme}`)

    // 200 fits; but the purse changed under the DM's feet: the server says no and nothing moves.
    await dialog
      .getByRole('textbox', { name: es ? 'Oro para Tomás (po)' : 'Gold for Tomás (gp)' })
      .fill('200')
    server.purses()[2]!.gold = 150
    await dialog
      .getByRole('button', {
        name: es ? 'Cobrar 200 po a 1 personaje' : 'Charge 200 gp to 1 character',
      })
      .click()
    await expect(dialog.getByRole('alert')).toContainText(
      es ? 'No se cobró a nadie' : 'Nobody was charged',
    )
    expect(server.rows().filter((row) => row.kind === 'charge')).toHaveLength(0)
    // The purses on screen are read again, so the preview now shows the truth and the way out.
    await expect(dialog.getByText(es ? /Le faltan 50 po/ : /Short by 50 gp/)).toBeVisible()
    await dialog
      .getByRole('textbox', { name: es ? 'Oro para Tomás (po)' : 'Gold for Tomás (gp)' })
      .fill('120')
    await dialog.getByRole('button', { name: /^(Cobrar|Charge) 120/ }).click()
    await expect(dialog).toHaveCount(0)
    expect(digits(server.purses()[2]!.gold)).toBe(30)
    await expect(
      page.getByRole('alert').filter({ hasText: es ? 'Cobraste' : 'Charged' }),
    ).toContainText('Raise dead at the temple')
  })
}

test('RYT-211 the gold journal shows the river per level, the movements, pages and what cannot be undone', async ({
  page,
}, info) => {
  await identityFixture(page, { modules: ['party'], party: true })
  const server = goldServer({ rebuilt: true, history: 45 })
  await server.install(page)
  await page.goto(`${home}?do=give`)
  const giveSheet = page.getByRole('dialog', { name: 'Dar oro' })
  await giveSheet.getByRole('textbox', { name: 'Total a repartir (po)' }).fill('60')
  await giveSheet.getByRole('textbox', { name: /^Por qué/ }).fill('Misión de la torre')
  await giveSheet.getByRole('button', { name: /^Dar 60 po/ }).click()
  await expect(giveSheet).toHaveCount(0)

  await page.goto(`${home}?do=journal`)
  const journal = page.getByRole('dialog', { name: 'Diario de oro' })
  await expect(journal).toBeVisible()
  await evidence(page, info.project.name, 'journal-top')
  // The river: the current level is open as a ledger, the previous one folds away.
  const current = journal.locator('details', { hasText: 'Nivel 5' })
  await expect(current).toHaveJSProperty('open', true)
  await expect(current.getByRole('row', { name: /Recompensas dadas.*\+60 po/ })).toBeVisible()
  await expect(current.getByRole('row', { name: /Saldo del nivel/ })).toBeVisible()
  const previous = journal.locator('details', { hasText: 'Nivel 4' })
  await expect(previous).toHaveJSProperty('open', false)
  await previous.locator('summary').click()
  await expect(previous.getByRole('row', { name: /Ventas a tiendas.*\+75,50 po/ })).toBeVisible()
  await expect(previous.getByText(/40 po pasaron entre personajes/)).toBeVisible()
  // The movements: the award shows its reason and Undo; a rebuilt row cannot be undone.
  const entry = journal.getByRole('listitem').filter({ hasText: 'Misión de la torre' })
  await expect(entry.getByRole('button', { name: 'Deshacer: Misión de la torre' })).toBeVisible()
  // Days have a header, and a run of sales to one character folds into one line that opens.
  await expect(journal.getByRole('heading', { level: 4 }).first()).toBeVisible()
  const run = journal.locator('.gd-run').first()
  await expect(run.locator('summary')).toContainText(/Bera · \d+ ventas\+\d+ po/)
  await run.locator('summary').click()
  await expect(journal.getByText('Venta 1', { exact: true })).toBeVisible()
  await entry.scrollIntoViewIfNeeded()
  await evidence(page, info.project.name, 'journal-entries')
  await expect(journal.getByText('Venta 45', { exact: true })).toHaveCount(0)
  // Each page holds 40 rows; the older ones are asked for until the button is gone.
  const older = journal.getByRole('button', { name: 'Ver movimientos anteriores' })
  await older.scrollIntoViewIfNeeded()
  await evidence(page, info.project.name, 'journal-older')
  await older.click()
  await expect(journal.getByText('Venta 45', { exact: true })).toBeVisible()
  await expect(run.locator('summary')).toContainText('Bera · 45 ventas')
  await expect(async () => {
    if ((await older.count()) > 0) await older.click({ timeout: 1000 })
    expect(await older.count()).toBe(0)
  }).toPass({ timeout: 15000 })
  await expect(journal.getByRole('button', { name: 'Ver movimientos anteriores' })).toHaveCount(0)
  await expect(
    journal.getByText('Reconstruido del historial', { exact: true }).first(),
  ).toBeVisible()
  await expect(journal.getByRole('button', { name: /^Deshacer: Reconstruido/ })).toHaveCount(0)
  await journal
    .getByText('Reconstruido del historial', { exact: true })
    .first()
    .scrollIntoViewIfNeeded()
  await evidence(page, info.project.name, 'journal-rebuilt')
  await audit(page, 'Diario de oro')
  await evidence(page, info.project.name, 'journal')

  // Filtering by character asks the server for that character only.
  await journal
    .getByRole('combobox', { name: 'Ver los movimientos de' })
    .selectOption({ label: 'Arin' })
  await expect
    .poll(() =>
      server.calls.some(
        (call) => call.method === 'list_gold_movements' && call.body.target_character !== null,
      ),
    )
    .toBe(true)

  // Undo from the journal marks the entry as undone and takes it off the undo list.
  await entry.getByRole('button', { name: 'Deshacer: Misión de la torre' }).click()
  await expect(
    journal.getByRole('listitem').filter({ hasText: 'Misión de la torre' }).first(),
  ).toBeVisible()
  await expect.poll(() => server.purses().map((purse) => purse.gold)).toEqual([3000, 610, 240, 930])
  // The Undo button left with the undo: focus moved to the entry's reason, not to the page.
  await expect(journal.locator('.gd-entry-reason:focus')).toHaveText('Misión de la torre')
  await evidence(page, info.project.name, 'journal-undone')
})

test('RYT-211 the journal says so when the server cannot be read, and when it is empty', async ({
  page,
}, info) => {
  await identityFixture(page, { modules: ['party'], party: true })
  const server = goldServer({ failing: true })
  await server.install(page)
  await page.goto(`${home}?do=journal`)
  const journal = page.getByRole('dialog', { name: 'Diario de oro' })
  await expect(journal.getByText('No se pudo leer el diario.')).toBeVisible()
  await expect(journal.getByRole('button', { name: 'Reintentar' })).toBeVisible()
  await evidence(page, info.project.name, 'journal-error')
})

test('RYT-211 the reward sheet hands its suggestion to Give gold', async ({ page }, info) => {
  await identityFixture(page, { modules: ['party'], party: true })
  // Arin is low, so the party sits under the curve and the reward has coin.
  const server = goldServer({ below: true })
  await server.install(page)
  await page.goto(`${home}?do=reward`)
  const reward = page.getByRole('dialog', { name: 'Recompensa' })
  await expect(reward).toBeVisible()
  const button = reward.getByRole('button', { name: /^Dar [\d\s  .,]+ po$/ })
  await expect(button).toBeVisible()
  await evidence(page, info.project.name, 'reward-give-button')
  await button.click()
  const sheet = page.getByRole('dialog', { name: 'Dar oro' })
  await expect(sheet).toBeVisible()
  await expect(reward).toHaveCount(0)
  // The amount and who is ticked come from the sheet; the moment is the reason, and the DM may change it.
  await expect(sheet.getByRole('textbox', { name: 'Total a repartir (po)' })).not.toHaveValue('')
  await expect(sheet.getByRole('textbox', { name: /^Por qué/ })).toHaveValue('Combate medio')
  await evidence(page, info.project.name, 'give-from-reward')
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
})

test('RYT-211 the gold line of the loot drawer delivers gold with or without items', async ({
  page,
}, info) => {
  const f = await identityFixture(page, { inventory: true, party: true })
  await goldServer().install(page)
  await page.goto(`${home}/items`)
  await page.getByRole('button', { name: 'Repartir botín', exact: true }).click()
  const loot = page.getByRole('dialog', { name: 'Repartir botín' })
  await expect(loot).toBeVisible()
  // Leave the item picker for the lines view, and add gold alone.
  // Back stands on a phone where the key that opened the view was.
  await handOff(page)
  await loot.getByRole('button', { name: 'Volver' }).click()
  await loot.getByRole('button', { name: 'Añadir oro' }).click()
  const deliver = loot.getByRole('button', { name: /^Entregar/ })
  await expect(deliver).toBeDisabled()
  await expect(loot.getByText('Escribe cuánto oro, o quítalo.')).toBeVisible()
  await loot.getByRole('textbox', { name: 'Cuánto oro (po)' }).fill('40')
  // RYT-265: until a face is touched it is for the stash.
  await expect(loot.locator('.loot-summary')).toHaveText('Al alijo: todo')
  await loot.getByRole('button', { name: 'Arin', exact: true }).click()
  await loot.getByRole('textbox', { name: 'Por qué (opcional)' }).fill('Tesoro del molino')
  await expect(deliver).toBeEnabled()
  await expect(deliver).toHaveText('Entregar 40 po')
  await evidence(page, info.project.name, 'loot-gold')
  await deliver.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const sent = f.calls.find((call) => call.method === 'distribute_loot')!
  expect(sent.body.allocations).toEqual([])
  expect(sent.body.gold).toMatchObject({
    lines: [{ amount: 40 }],
    reason: 'Tesoro del molino',
  })
})

test('RYT-244 the loot button names the gold it delivers with the items', async ({ page }) => {
  await identityFixture(page, { inventory: true, sheet: 'complete' })
  await goldServer().install(page)
  await page.goto(`${home}/items`)
  await page.getByRole('button', { name: 'Repartir botín', exact: true }).click()
  const loot = page.getByRole('dialog', { name: 'Repartir botín' })
  await loot.getByRole('button', { name: /Poción de curación/ }).click()
  const deliver = loot.getByRole('button', { name: /^Entregar/ })
  await expect(deliver).toHaveText('Entregar 1 objeto')
  await loot.getByRole('button', { name: 'Añadir oro' }).click()
  await loot.getByRole('textbox', { name: 'Cuánto oro (po)' }).fill('40')
  await expect(deliver).toHaveText('Entregar 1 objeto y el oro')
})

test('RYT-211 the gold editor takes an optional reason and sends it with the gold only', async ({
  page,
}) => {
  const f = await identityFixture(page)
  await page.goto(`${home}/party`)
  const arin = page.getByRole('article', { name: 'Arin', exact: true })
  // RYT-262: the purse unfolds from the character's line.
  await arin.getByRole('button', { name: 'Arin', exact: true }).click()
  await arin.getByRole('button', { name: /Editar oro de Arin/ }).click()
  const dialog = page.getByRole('dialog')
  const reason = dialog.getByRole('textbox', { name: 'Motivo (opcional)' })
  await dialog.getByRole('textbox', { name: 'Oro', exact: true }).fill('30')
  await reason.fill('Cobró una deuda')
  await dialog.getByRole('button', { name: 'Guardar oro' }).click()
  await expect(dialog).toHaveCount(0)
  expect(
    f.calls.filter((call) => call.method === 'set_character_resources').at(-1)!.body,
  ).toMatchObject({ new_gold: 30, gold_reason: 'Cobró una deuda' })
  // A reason on a change that leaves the gold as it was is not sent.
  const sentBefore = f.calls.filter((call) => call.method === 'set_character_resources').length
  await arin.getByRole('button', { name: /Editar oro de Arin/ }).click()
  await page.getByRole('textbox', { name: 'Motivo (opcional)' }).fill('Nada cambió')
  await page.getByRole('button', { name: 'Guardar oro' }).click()
  await page.waitForTimeout(500)
  const later = f.calls
    .filter((call) => call.method === 'set_character_resources')
    .slice(sentBefore)
  for (const call of later) expect(call.body.gold_reason ?? null).toBeNull()
})

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-211 a quest carries a promise, completing it raises Pay now, which pays it (${language}, ${theme})`, async ({
    page,
  }, info) => {
    const es = language === 'es'
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await prefer(page, language, theme)
    await identityFixture(page, { modules: ['party', 'quests'], party: true })
    const quests = questServer({ dm: true })
    await quests.install(page)
    const server = goldServer({
      quests: () => quests.quests(),
      promises: [
        { quest_id: drywellId, gold: 150, promised_by: 'Brannoc', items_note: 'A silver key' },
      ],
    })
    await server.install(page)

    // A completed quest with an open promise: it is owed, and says so.
    await page.goto(`${home}/quests?quest=${drywellId}`)
    const editor = page.getByRole('form', { name: 'The dry well' })
    const section = editor.getByRole('region', {
      name: es ? 'Recompensas prometidas' : 'Promised rewards',
    })
    await expect(section).toBeVisible()
    await expect(section).toContainText(es ? 'Prometida por Brannoc' : 'Promised by Brannoc')
    await expect(section).toContainText(
      es
        ? 'La misión está completada: págala o anúlala.'
        : 'The quest is completed: pay it or void it.',
    )

    // A new promise on an active quest is not owed yet.
    await page.goto(`${home}/quests?quest=${lighthouseId}`)
    const lighthouse = page.getByRole('form', { name: 'The dark lighthouse' })
    const promised = lighthouse.getByRole('region', {
      name: es ? 'Recompensas prometidas' : 'Promised rewards',
    })
    await promised
      .getByRole('button', { name: es ? 'Prometer una recompensa' : 'Promise a reward' })
      .click()
    const form = page.getByRole('dialog', {
      name: es ? 'Prometer una recompensa' : 'Promise a reward',
    })
    await form.getByRole('button', { name: es ? 'Guardar la promesa' : 'Save the promise' }).click()
    // Nothing promised yet: the form says what is missing and keeps focus in the dialog.
    await expect(
      form.getByText(
        es ? 'Promete oro, un objeto o un favor.' : 'Promise gold, an item or a favour.',
      ),
    ).toBeVisible()
    await form.getByRole('textbox', { name: es ? /^Oro prometido/ : /^Gold promised/ }).fill('200')
    await form
      .getByRole('textbox', { name: es ? 'Prometido por' : 'Promised by' })
      .fill('The mayor')
    await audit(page, es ? 'Prometer una recompensa' : 'Promise a reward')
    await evidence(page, info.project.name, `promise-editor-${language}-${theme}`)
    await form.getByRole('button', { name: es ? 'Guardar la promesa' : 'Save the promise' }).click()
    await expect(form).toHaveCount(0)
    // Saving the promise must not have saved or submitted the quest behind it.
    expect(quests.calls.filter((call) => call.method === 'save_quest')).toHaveLength(0)
    await expect(promised).toContainText('200')
    await expect(
      promised.getByText(es ? 'La misión está completada' : 'The quest is completed'),
    ).toHaveCount(0)

    // Completing the quest makes the promise owed: Pay now leads.
    await lighthouse.getByText(es ? 'Cumplida' : 'Completed', { exact: true }).click()
    await lighthouse.getByRole('button', { name: es ? 'Guardar' : 'Save', exact: true }).click()
    await expect(
      promised.getByText(
        es
          ? 'La misión está completada: págala o anúlala.'
          : 'The quest is completed: pay it or void it.',
      ),
    ).toBeVisible()
    await evidence(page, info.project.name, `promise-owed-${language}-${theme}`)
    await promised.getByRole('button', { name: es ? /^Pagar ahora/ : /^Pay now/ }).click()

    // Give gold opens with the promise's amount, its quest and a reason; focus is in the sheet.
    const sheet = page.getByRole('dialog', { name: give(es) })
    await expect(sheet).toBeVisible()
    await expect(sheet).toContainText(es ? 'marca como pagada' : 'marks it paid')
    await expect(
      sheet.getByRole('textbox', { name: es ? 'Total a repartir (po)' : 'Total to split (gp)' }),
    ).toHaveValue('200')
    await expect(sheet.getByRole('textbox', { name: es ? /^Por qué/ : /^Why/ })).toHaveValue(
      es ? 'Recompensa prometida: The dark lighthouse' : 'Promised reward: The dark lighthouse',
    )
    await audit(page, give(es))
    // Escape belongs to the sheet: the quest panel behind it stays open.
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    await expect(lighthouse).toBeVisible()

    await promised.getByRole('button', { name: es ? /^Pagar ahora/ : /^Pay now/ }).click()
    await sheet.getByRole('button', { name: /^(Dar|Give) 200/ }).click()
    await expect(sheet).toHaveCount(0)
    const sent = server.calls.find((call) => call.method === 'award_gold')!
    expect(sent.body.payload).toMatchObject({
      split: 'even',
      total: 200,
      quest_id: lighthouseId,
      promise_id: expect.any(String),
    })
    // The promise is paid and out of the open list; focus returns to the section it left.
    await expect(
      promised.getByRole('button', { name: es ? /^Pagar ahora/ : /^Pay now/ }),
    ).toHaveCount(0)
    await expect(promised.getByText(es ? /Saldadas \(1\)/ : /Settled \(1\)/)).toBeVisible()
    await expect(
      promised.getByRole('heading', { name: es ? 'Recompensas prometidas' : 'Promised rewards' }),
    ).toBeFocused()
    expect(server.promises().find((p) => p.status === 'paid')?.quest_id).toBe(lighthouseId)
  })
}

test('RYT-211 a promise can be edited and voided, and reopened', async ({ page }) => {
  await identityFixture(page, { modules: ['party', 'quests'], party: true })
  const quests = questServer({ dm: true })
  await quests.install(page)
  const server = goldServer({
    quests: () => quests.quests(),
    promises: [{ quest_id: lighthouseId, gold: 90, promised_by: 'Mara' }],
  })
  await server.install(page)
  await page.goto(`${home}/quests?quest=${lighthouseId}`)
  const section = page
    .getByRole('form', { name: 'The dark lighthouse' })
    .getByRole('region', { name: 'Recompensas prometidas' })
  await section.getByRole('button', { name: /^Editar la promesa/ }).click()
  const form = page.getByRole('dialog', { name: 'Editar la promesa' })
  await form.getByRole('textbox', { name: /^Oro prometido/ }).fill('120')
  await form.getByRole('button', { name: 'Guardar la promesa' }).click()
  await expect(form).toHaveCount(0)
  await expect(section).toContainText('120')
  // The row is one button that edits; voiding lives in that form, so the row keeps one action.
  await expect(section.getByRole('button')).toHaveCount(3)
  await section.getByRole('button', { name: /^Editar la promesa/ }).click()
  await page
    .getByRole('dialog', { name: 'Editar la promesa' })
    .getByRole('button', { name: /^Anular la promesa/ })
    .click()
  await expect(page.getByRole('dialog', { name: 'Editar la promesa' })).toHaveCount(0)
  await section.getByText('Saldadas (1)').click()
  await expect(section.getByText('Anulada')).toBeVisible()
  await section.getByRole('button', { name: /^Reabrir la promesa/ }).click()
  await expect(section.getByRole('button', { name: /^Editar la promesa/ })).toBeVisible()
  expect(server.promises()[0]).toMatchObject({ status: 'open', gold: 120 })
})

test('RYT-211 the session close lists promises, adds one and pays it', async ({ page }, info) => {
  const saved = {
    lastEncounter: null,
    privateNote: '',
    nextScene: '',
    pendingReward: '',
    sharedRecap: '',
    revision: 0,
  }
  await identityFixture(page, { inventory: true, party: true })
  const server = goldServer({
    promises: [{ gold: 80, promised_by: 'Mara', items_note: 'Un favor' }],
  })
  await server.install(page)
  await page.route('**/rpc/list_encounters', (r) => r.fulfill({ json: [] }))
  await page.route('**/rpc/get_session_continuity', (r) => r.fulfill({ json: saved }))
  await page.goto(`${home}/session?close=1`)
  await page.getByRole('button', { name: 'Omitir', exact: true }).click()
  const heading = page.getByRole('heading', { name: 'Prometido al grupo' })
  await expect(heading).toBeVisible()
  // The free-text pending reward is gone: promises replace it.
  await expect(page.getByLabel('Recompensas pendientes')).toHaveCount(0)
  await expect(page.getByText('Un favor', { exact: true })).toBeVisible()
  await expect(page.getByText('Prometida por Mara')).toBeVisible()
  await expect(page.getByText('Sin misión')).toBeVisible()
  await evidence(page, info.project.name, 'session-promises')
  await page.getByRole('button', { name: /^Pagar ahora/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Dar oro' })
  await expect(sheet.getByRole('textbox', { name: 'Total a repartir (po)' })).toHaveValue('80')
  await sheet.getByRole('button', { name: /^Dar 80/ }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.getByText('Prometida por Mara')).toHaveCount(0)
  await expect(heading).toBeFocused()
  await expect(
    page.getByText('No queda nada prometido sin saldar. Añade lo que dijiste a la mesa.'),
  ).toBeVisible()
})

test('RYT-211 the journal shows its loading state while the server answers', async ({
  page,
}, info) => {
  await identityFixture(page, { modules: ['party'], party: true })
  const server = goldServer()
  await server.install(page)
  await page.route('**/rpc/list_gold_movements', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 4000))
    await route.fallback()
  })
  await page.goto(`${home}?do=journal`)
  const journal = page.getByRole('dialog', { name: 'Diario de oro' })
  await expect(journal.getByRole('status').filter({ hasText: 'Leyendo el diario' })).toBeAttached()
  await evidence(page, info.project.name, 'journal-loading')
  await expect(journal.getByText('El diario está vacío')).toBeVisible()
  await evidence(page, info.project.name, 'journal-empty')
})

test('RYT-211 an undo the server refuses says why and keeps Undo available', async ({
  page,
}, info) => {
  await identityFixture(page, { modules: ['party'], party: true })
  const server = goldServer()
  await server.install(page)
  await page.goto(`${home}?do=give`)
  const dialog = page.getByRole('dialog', { name: 'Dar oro' })
  await dialog.getByRole('textbox', { name: 'Total a repartir (po)' }).fill('90')
  await dialog.getByRole('textbox', { name: /^Por qué/ }).fill('Botín del faro')
  await dialog.getByRole('button', { name: /^Dar 90/ }).click()
  const notice = page.locator('[role="alert"][id^="gold-"]')
  await expect(notice).toContainText('Botín del faro')
  // Arin spent it before the DM changed their mind.
  server.purses()[0]!.gold = 5
  await notice.getByRole('button', { name: 'Deshacer' }).click()
  await expect(notice).toContainText('No se puede deshacer: una bolsa ya no tiene ese oro.')
  await expect(notice.getByRole('button', { name: 'Deshacer' })).toBeVisible()
  await evidence(page, info.project.name, 'undo-refused')
})

test('RYT-211 Give gold can tie the movement to a quest', async ({ page }, info) => {
  await identityFixture(page, { modules: ['party', 'quests'], party: true })
  const quests = questServer({ dm: true })
  await quests.install(page)
  const server = goldServer({ quests: () => quests.quests() })
  await server.install(page)
  await page.goto(`${home}?do=give`)
  const dialog = page.getByRole('dialog', { name: 'Dar oro' })
  const link = dialog.getByRole('combobox', { name: /Ligado a/ })
  await link.scrollIntoViewIfNeeded()
  await link.selectOption({ label: 'The dark lighthouse' })
  await evidence(page, info.project.name, 'give-linked')
  await dialog.getByRole('textbox', { name: 'Total a repartir (po)' }).fill('30')
  await dialog.getByRole('textbox', { name: /^Por qué/ }).fill('Pista del faro')
  await dialog.getByRole('button', { name: /^Dar 30/ }).click()
  await expect(dialog).toHaveCount(0)
  expect(server.calls.find((call) => call.method === 'award_gold')!.body.payload).toMatchObject({
    quest_id: lighthouseId,
  })
})

test('RYT-211 the Treasury raises the promise and hand-edit findings with their action', async ({
  page,
}, info) => {
  await identityFixture(page, { modules: ['party', 'quests'], party: true })
  const quests = questServer({ dm: true })
  await quests.install(page)
  const server = goldServer({
    quests: () => quests.quests(),
    promises: [{ quest_id: drywellId, gold: 150, promised_by: 'Brannoc' }],
    manual: [{ character_id: arinId, count: 4, unreasoned_count: 4, unreasoned_net: 1500 }],
  })
  await server.install(page)
  await page.goto(`${home}/members?panel=treasury`)
  const region = page.getByRole('region', { name: 'Tesorería' })
  const owed = region.getByRole('article', { name: /misión completada aún debe/ })
  await expect(owed).toBeVisible()
  await owed.scrollIntoViewIfNeeded()
  await evidence(page, info.project.name, 'findings-c6')
  // The housekeeping note sits behind "Y N por ordenar".
  await region.getByRole('button', { name: /por ordenar/ }).click()
  const hand = region.getByRole('article', { name: /Arin se cambió a mano/ })
  await expect(hand).toBeVisible()
  await hand.scrollIntoViewIfNeeded()
  await evidence(page, info.project.name, 'findings-h2')
  // One owed promise with gold: the slip's action pays it, with the promise filled in.
  await owed.getByRole('button', { name: 'Pagar ahora' }).click()
  const sheet = page.getByRole('dialog', { name: 'Dar oro' })
  await expect(sheet.getByRole('textbox', { name: 'Total a repartir (po)' })).toHaveValue('150')
  await expect(sheet).toContainText('marca como pagada')
  // Paying takes the slip away: the keyboard stays in the panel, never on the page body.
  await sheet.getByRole('button', { name: /^Dar 150/ }).click()
  await expect(sheet).toHaveCount(0)
  await expect(owed).toHaveCount(0)
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest('.tr-panel') !== null))
    .toBe(true)
})

test('RYT-211 the character gold editors show the optional reason', async ({ page }, info) => {
  await identityFixture(page)
  await page.goto(`${home}/party`)
  const arin = page.getByRole('article', { name: 'Arin', exact: true })
  // RYT-262: the purse unfolds from the character's line.
  await arin.getByRole('button', { name: 'Arin', exact: true }).click()
  await arin.getByRole('button', { name: /Editar oro de Arin/ }).click()
  await expect(page.getByRole('textbox', { name: 'Motivo (opcional)' })).toBeVisible()
  await evidence(page, info.project.name, 'reason-gold-editor')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Más acciones para Arin' }).click()
  await page.getByRole('menuitem', { name: 'Editar recursos', exact: true }).click()
  await expect(
    page.getByRole('textbox', { name: 'Motivo del cambio de oro (opcional)' }),
  ).toBeVisible()
  await evidence(page, info.project.name, 'reason-resources-editor')
})

test('RYT-211 focus goes back to the control that opened a gold sheet, on Escape, confirm and close', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party'], party: true })
  const server = goldServer()
  await server.install(page)
  await page.goto(`${home}/members?panel=treasury`)
  const desk = page.getByRole('region', { name: 'Tesorería' }).getByRole('region', {
    name: 'Oro del grupo',
  })
  const give = desk.getByRole('button', { name: 'Dar oro' })
  const chargeButton = desk.getByRole('button', { name: 'Cobrar oro' })
  const journalButton = desk.getByRole('button', { name: 'Diario de oro' })

  // Escape on each sheet.
  for (const [trigger, name] of [
    [give, 'Dar oro'],
    [chargeButton, 'Cobrar oro'],
    [journalButton, 'Diario de oro'],
  ] as const) {
    await trigger.click()
    await expect(page.getByRole('dialog', { name })).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name })).toHaveCount(0)
    await expect(trigger).toBeFocused()
  }

  // The journal's close button.
  await journalButton.click()
  await page
    .getByRole('dialog', { name: 'Diario de oro' })
    .getByRole('button', { name: 'Cerrar' })
    .click()
  await expect(journalButton).toBeFocused()

  // Enter sends the form once everything is filled, and focus is back on "Dar oro" for the notice.
  await give.click()
  const dialog = page.getByRole('dialog', { name: 'Dar oro' })
  await dialog.getByRole('textbox', { name: 'Total a repartir (po)' }).fill('60')
  await dialog.getByRole('textbox', { name: /^Por qué/ }).fill('Botín')
  await dialog.getByRole('textbox', { name: /^Por qué/ }).press('Enter')
  await expect(dialog).toHaveCount(0)
  await expect(give).toBeFocused()
  expect(server.calls.filter((call) => call.method === 'award_gold')).toHaveLength(1)
  // The Undo notice is not closed while it has focus.
  const notice = page.locator('[role="alert"][id^="gold-"]')
  await notice.getByRole('button', { name: 'Deshacer' }).focus()
  await expect(notice.getByRole('button', { name: 'Deshacer' })).toBeFocused()
})

test('RYT-211 two characters who cannot pay are named in the plural', async ({ page }) => {
  await identityFixture(page, { modules: ['party'], party: true })
  await goldServer().install(page)
  await page.goto(`${home}?do=charge`)
  const dialog = page.getByRole('dialog', { name: 'Cobrar oro' })
  await dialog.getByRole('checkbox', { name: /Tomás/ }).check()
  await dialog.getByRole('checkbox', { name: /Bera/ }).check()
  await dialog.getByRole('textbox', { name: 'Oro para Tomás (po)' }).fill('300')
  await dialog.getByRole('textbox', { name: 'Oro para Bera (po)' }).fill('9000')
  await dialog.getByRole('textbox', { name: /^Por qué/ }).fill('Multa')
  await expect(dialog.getByRole('status')).toContainText('Bera y Tomás no pueden pagar tanto')
})

test('RYT-211 the promise form returns focus to its row on Escape', async ({ page }) => {
  await identityFixture(page, { modules: ['party', 'quests'], party: true })
  const quests = questServer({ dm: true })
  await quests.install(page)
  await goldServer({
    quests: () => quests.quests(),
    promises: [{ quest_id: lighthouseId, gold: 90, promised_by: 'Mara' }],
  }).install(page)
  await page.goto(`${home}/quests?quest=${lighthouseId}`)
  const section = page
    .getByRole('form', { name: 'The dark lighthouse' })
    .getByRole('region', { name: 'Recompensas prometidas' })
  const row = section.getByRole('button', { name: /^Editar la promesa/ })
  await row.click()
  await expect(page.getByRole('dialog', { name: 'Editar la promesa' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Editar la promesa' })).toHaveCount(0)
  await expect(row).toBeFocused()
  const add = section.getByRole('button', { name: 'Prometer una recompensa' })
  await add.click()
  await page.keyboard.press('Escape')
  await expect(add).toBeFocused()
})

test('RYT-211 the loot gold line keeps focus: the amount on add, "Añadir oro" on remove', async ({
  page,
}) => {
  await identityFixture(page, { inventory: true, party: true })
  await goldServer().install(page)
  await page.goto(`${home}/items`)
  await page.getByRole('button', { name: 'Repartir botín', exact: true }).click()
  const loot = page.getByRole('dialog', { name: 'Repartir botín' })
  // Back stands on a phone where the key that opened the view was.
  await handOff(page)
  await loot.getByRole('button', { name: 'Volver' }).click()
  await loot.getByRole('button', { name: 'Añadir oro' }).click()
  await expect(loot.getByRole('textbox', { name: 'Cuánto oro (po)' })).toBeFocused()
  await loot.getByRole('button', { name: 'Quitar el oro' }).click()
  await expect(loot.getByRole('button', { name: 'Añadir oro' })).toBeFocused()
})

test('RYT-211 at 150 % text the split control wraps instead of cutting a label', async ({
  page,
}, info) => {
  await identityFixture(page, { modules: ['party'], party: true })
  await goldServer().install(page)
  await page.goto(`${home}?do=give`)
  await page.addStyleTag({ content: 'html { font-size: 150% !important; }' })
  const dialog = page.getByRole('dialog', { name: 'Dar oro' })
  await expect(dialog.getByText('Una cantidad cada uno')).toBeVisible()
  const clipped = await dialog.evaluate(
    (node) =>
      [...node.querySelectorAll('.gd-split label')].filter(
        (label) => label.scrollWidth > label.clientWidth + 1,
      ).length,
  )
  expect(clipped).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await evidence(page, info.project.name, 'give-text-150')
})

test('RYT-211 the side drawer fills the height at 820 and the sheet stops short on a phone', async ({
  page,
}, info) => {
  await identityFixture(page, { modules: ['party'], party: true })
  await goldServer().install(page)
  await page.goto(`${home}?do=give`)
  const dialog = page.getByRole('dialog', { name: 'Dar oro' })
  await expect(dialog).toBeVisible()
  await dialog.evaluate((node) =>
    Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
  )
  const box = (await page.locator('.eco-drawer').boundingBox())!
  const viewport = page.viewportSize()!
  if (info.project.name === 'identity-tablet') {
    expect(Math.round(box.y + box.height)).toBeGreaterThanOrEqual(viewport.height - 1)
    expect(box.y).toBeLessThanOrEqual(1)
  } else {
    expect(box.height).toBeLessThanOrEqual(viewport.height * 0.92 + 1)
  }
})

for (const language of ['es', 'en'] as const)
  test(`RYT-250 the gold title of the loot drawer stays on one line at 150% text (${language})`, async ({
    page,
  }) => {
    await page.addInitScript((to) => localStorage.setItem('rytta-language', to), language)
    await identityFixture(page, { inventory: true, party: true })
    await goldServer().install(page)
    await page.goto(`${home}/items`)
    await page.getByRole('button', { name: /^(Repartir botín|Distribute loot)$/ }).click()
    const loot = page.getByRole('dialog')
    // Back stands on a phone where the key that opened the view was.
    await handOff(page)
    await loot.getByRole('button', { name: /^(Volver|Back)$/ }).click()
    await loot.getByRole('button', { name: /^(Añadir oro|Add gold)$/ }).click()
    await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
    const title = loot.locator('.loot-gold .loot-line-name')
    await expect(title).toHaveText(language === 'es' ? 'Oro' : 'Gold')
    const lines = await title.evaluate(
      (node) => node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight),
    )
    expect(Math.round(lines)).toBe(1)
    expect(await loot.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
  })
