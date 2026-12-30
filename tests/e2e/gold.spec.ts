import { test, expect, type Locator, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { expectTouchTargets, limitMatrix, handOff } from './fixtures/audit.ts'
import { arinId } from './fixtures/economy.ts'
import { goldServer } from './fixtures/gold.ts'
import { questServer, lighthouseId } from './fixtures/quests.ts'

// RYT-211: gold with a purpose. Give gold and Charge gold (an amount split evenly or per character,
// a reason the journal keeps, a preview of every purse, Undo), the gold journal with its river,
// the reason on the gold editor, and promised rewards on quests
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
async function audit(page: Page, name: string | Locator) {
  const dialog = typeof name === 'string' ? page.getByRole('dialog', { name }) : name
  await dialog.evaluate((node) =>
    Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
  )
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    await dialog.evaluate((node) => {
      const scroll = node.querySelector('.eco-scroll, .cart-scroll')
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

/** RYT-273: giving gold is the loot cart, open on the gold. */
const cart = (page: Page) => page.locator('[role="dialog"].cart-drawer')
const totalOf = (page: Page, es = true) =>
  cart(page).getByRole('textbox', {
    name: es ? 'Total a repartir (po)' : 'Total to share out (gp)',
  })
async function deliverGold(page: Page, es = true) {
  await cart(page)
    .getByRole('button', { name: es ? /^Echar .+ al carrito$/ : /^Put .+ in the cart$/ })
    .click()
  await handOff(page)
  await cart(page)
    .getByRole('button', { name: es ? /^Entregar / : /^Hand out / })
    .click()
  await expect(cart(page)).toHaveCount(0)
}
const delivered = (server: ReturnType<typeof goldServer>) =>
  server.calls.filter((call) => call.method === 'distribute_loot').map((call) => call.body)
const charge = (es: boolean) => (es ? 'Cobrar oro' : 'Charge gold')
const digits = (value: number) => Math.round(value * 100) / 100

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-211 the DM shares gold out with a reason, sees every purse land and undoes it (${language}, ${theme})`, async ({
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

    const dialog = cart(page)
    await expect(dialog).toBeVisible()
    // The one-time `?do=give` is consumed: reloading does not open it again.
    await expect(page).not.toHaveURL(/do=give/)
    // Whoever came is ticked at the start; the absent character is offered, not ticked.
    const among = (name: string) => dialog.getByRole('checkbox', { name: new RegExp(`${name}$`) })
    for (const name of ['Arin', 'Bera', 'Tomás']) await expect(among(name)).toBeChecked()
    await expect(among('Lio')).not.toBeChecked()
    const total = totalOf(page, es)
    await expect(total).toBeFocused()
    await total.fill('100')
    // Whole gold each, and what is left over for the stash.
    await expect(dialog.locator('.cart-coins', { hasText: 'Bera' })).toContainText(
      es ? '610 po, tendrá 643' : '610 gp, will have 643',
    )
    await dialog
      .getByRole('textbox', { name: es ? /^Por qué/ : /^Why/ })
      .fill('The lighthouse quest')
    await audit(page, cart(page))
    await evidence(page, info.project.name, `give-${language}-${theme}`)
    await deliverGold(page, es)
    const [sent] = delivered(server)
    expect(sent!.allocations).toEqual([])
    expect(sent!.gold).toMatchObject({ stash: 1, award: true, reason: 'The lighthouse quest' })
    expect((sent!.gold as { lines: unknown[] }).lines).toHaveLength(3)
    expect(server.purses().map((purse) => purse.gold)).toEqual([3033, 643, 273, 930])

    // The notification says what happened and offers Undo.
    const notice = page.locator('[role="alert"][id^="gold-"]')
    await expect(notice).toContainText(es ? 'Oro entregado' : 'Gold delivered')
    await expect(notice).toContainText('Bera')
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
  const dialog = cart(page)
  await dialog.getByRole('textbox', { name: 'Oro para Arin (po)' }).fill('75')
  await dialog.getByRole('textbox', { name: 'Oro para Bera (po)' }).fill('25,5')
  await dialog.getByRole('textbox', { name: /^Por qué/ }).fill('Botín del molino')
  await audit(page, cart(page))
  await deliverGold(page)
  expect(delivered(server)[0]!.gold).toEqual({
    lines: expect.arrayContaining([
      { character_id: expect.any(String), amount: 75 },
      { character_id: expect.any(String), amount: 25.5 },
    ]),
    award: true,
    reason: 'Botín del molino',
  })
  expect(server.purses().map((purse) => purse.gold)).toEqual([3075, 635.5, 240, 930])

  // Escape closes what was only opened, without sending anything.
  await page.goto(`${home}?do=give`)
  await expect(totalOf(page)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(cart(page)).toHaveCount(0)
  expect(delivered(server)).toHaveLength(1)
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
  await totalOf(page).fill('60')
  await cart(page)
    .getByRole('textbox', { name: /^Por qué/ })
    .fill('Misión de la torre')
  await deliverGold(page)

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
  const sheet = cart(page)
  await expect(totalOf(page)).toBeVisible()
  await expect(reward).toHaveCount(0)
  // The amount and who is ticked come from the sheet; the moment is the reason, and the DM may change it.
  await expect(sheet.getByRole('textbox', { name: 'Total a repartir (po)' })).not.toHaveValue('')
  await expect(sheet.getByRole('textbox', { name: /^Por qué/ })).toHaveValue('Combate medio')
  await evidence(page, info.project.name, 'give-from-reward')
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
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
    const sheet = cart(page)
    await expect(sheet).toContainText(es ? 'marca como pagada' : 'marks it paid')
    await expect(totalOf(page, es)).toHaveValue(/^200/)
    await expect(sheet.getByRole('textbox', { name: es ? /^Por qué/ : /^Why/ })).toHaveValue(
      es ? 'Recompensa prometida: The dark lighthouse' : 'Promised reward: The dark lighthouse',
    )
    await audit(page, cart(page))
    // Escape belongs to the sheet: the quest panel behind it stays open.
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    await expect(lighthouse).toBeVisible()

    await promised.getByRole('button', { name: es ? /^Pagar ahora/ : /^Pay now/ }).click()
    await deliverGold(page, es)
    expect(delivered(server)[0]!.gold).toMatchObject({
      stash: 2,
      award: true,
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

test('RYT-273 paying a promise keeps the gold already in the cart, and the cart says what it pays', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party', 'quests'], party: true })
  const quests = questServer({ dm: true })
  await quests.install(page)
  const server = goldServer({
    quests: () => quests.quests(),
    promises: [{ quest_id: drywellId, gold: 150, promised_by: 'Brannoc' }],
  })
  await server.install(page)
  await page.goto(`${home}?do=loot`)
  await cart(page).getByRole('button', { name: /^Oro/ }).first().click()
  await cart(page).getByRole('textbox', { name: 'Oro para Lio (po)' }).fill('30')
  await page.keyboard.press('Enter')
  await cart(page).getByRole('button', { name: 'Cerrar' }).click()
  await page.goto(`${home}/members?panel=treasury`)
  await page
    .getByRole('article', { name: /misión completada aún debe/ })
    .getByRole('button', { name: 'Pagar ahora' })
    .click()
  await expect(cart(page).getByRole('textbox', { name: 'Oro para Lio (po)' })).toHaveValue('30')
  await cart(page).getByRole('button', { name: 'Echar 180 po al carrito' }).click()
  await handOff(page)
  await expect(cart(page).locator('.cart-tie')).toContainText('Paga la promesa 150 po')
  await expect(cart(page).getByText(/^Por qué: Recompensa prometida/)).toBeVisible()
  // Untied, it is gold as any other.
  await cart(page).getByRole('button', { name: 'No pagar esa promesa con esto' }).click()
  await expect(cart(page).locator('.cart-tie')).toHaveCount(0)
  await cart(page).getByRole('button', { name: 'Entregar 180 po' }).click()
  await expect(cart(page)).toHaveCount(0)
  expect(delivered(server)[0]!.gold).not.toHaveProperty('promise_id')
  expect(server.promises()[0]!.status).toBe('open')
})

test('RYT-273 a promise is paid once, one at a time, whatever is pressed on the way', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party', 'quests'], party: true })
  const quests = questServer({ dm: true })
  await quests.install(page)
  const server = goldServer({
    quests: () => quests.quests(),
    promises: [
      { quest_id: drywellId, gold: 150, promised_by: 'Brannoc' },
      { quest_id: drywellId, gold: 90, promised_by: 'Mara' },
    ],
  })
  await server.install(page)
  const pay = async (by: string) => {
    await page.goto(`${home}/quests?quest=${drywellId}`)
    await page
      .getByRole('form', { name: 'The dry well' })
      .getByRole('listitem')
      .filter({ hasText: by })
      .getByRole('button', { name: /^Pagar ahora/ })
      .click()
  }
  await pay('Brannoc')
  await cart(page).getByRole('button', { name: 'Echar 150 po al carrito' }).click()
  await expect(cart(page).locator('.cart-tie')).toContainText('150 po')
  // Asked again, it is the gold that is already there.
  await pay('Brannoc')
  await expect(cart(page).getByRole('button', { name: 'Echar 150 po al carrito' })).toBeVisible()
  await expect(cart(page).locator('.cart-promise')).toContainText('150 po')
  // Another promise waits for this one.
  await pay('Mara')
  await expect(cart(page).getByRole('alert')).toContainText('ya paga otra promesa')
  await expect(cart(page).getByRole('button', { name: 'Entregar 150 po' })).toBeEnabled()
  // One Escape is one step: on a tablet the cart is no step of its own.
  await page.keyboard.press('Escape')
  if (page.viewportSize()!.width < 768) {
    await expect(cart(page).getByRole('button', { name: 'Ver el carrito' })).toBeVisible()
    await page.keyboard.press('Escape')
  }
  await expect(cart(page)).toHaveCount(0)
  // "Dar oro" over it keeps what it pays.
  await page.goto(`${home}?do=give`)
  await expect(cart(page).locator('.cart-promise')).toContainText('150 po')
  await cart(page).getByRole('textbox', { name: 'Oro para Lio (po)' }).fill('10')
  await page.keyboard.press('Escape')
  // Untied while that was being written, it stays untied.
  if (page.viewportSize()!.width < 768)
    await cart(page).getByRole('button', { name: 'Ver el carrito' }).click()
  await expect(
    cart(page).getByText('Faltan 10 po que has escrito y no has echado al carrito.'),
  ).toBeVisible()
  await cart(page).getByRole('button', { name: 'No pagar esa promesa con esto' }).click()
  await cart(page)
    .getByRole('button', { name: /^Oro de Arin/ })
    .click()
  await expect(cart(page).getByRole('button', { name: 'Echar 160 po al carrito' })).toBeVisible()
  await expect(cart(page).locator('.cart-promise')).toHaveCount(0)
  await deliverGold(page)
  expect(delivered(server)[0]!.gold).not.toHaveProperty('promise_id')
})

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
  await expect(totalOf(page)).toHaveValue(/^80/)
  await deliverGold(page)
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
  await totalOf(page).fill('90')
  await deliverGold(page)
  const notice = page.locator('[role="alert"][id^="gold-"]')
  await expect(notice).toContainText('30 po')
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
  const dialog = cart(page)
  const link = dialog.getByRole('combobox', { name: /Ligado a/ })
  await link.scrollIntoViewIfNeeded()
  await link.selectOption({ label: 'The dark lighthouse' })
  await evidence(page, info.project.name, 'give-linked')
  await totalOf(page).fill('30')
  await deliverGold(page)
  expect(delivered(server)[0]!.gold).toMatchObject({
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
  await expect(totalOf(page)).toHaveValue(/^150/)
  await expect(cart(page)).toContainText('marca como pagada')
  // Paying takes the slip away: the keyboard stays in the panel, never on the page body.
  await deliverGold(page)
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
    [give, /^(Oro|Repartir botín)$/],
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
  const dialog = cart(page)
  await totalOf(page).fill('60')
  await dialog.getByRole('textbox', { name: /^Por qué/ }).press('Enter')
  await dialog.getByRole('button', { name: 'Entregar 60 po' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(give).toBeFocused()
  expect(delivered(server)).toHaveLength(1)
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

test('RYT-211 the side drawer fills the height at 820 and the sheet stops short on a phone', async ({
  page,
}, info) => {
  await identityFixture(page, { modules: ['party'], party: true })
  await goldServer().install(page)
  await page.goto(`${home}?do=charge`)
  const dialog = page.getByRole('dialog', { name: 'Cobrar oro' })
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
