import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { adminServer } from './fixtures/admin.ts'
import { installAiHealth } from './fixtures/admin-ai.ts'

// RYT-196: the IA tab of Administration. A super admin reads what is left of the month, enables
// campaigns and their assistants, audits the requests, changes limits, turns all AI off and
// checks the connection. The server checks every call; tests/database/ai-admin-panel.test.ts.
async function audit(page: Page, scope = '#main-content') {
  await page
    .locator(scope)
    .first()
    .evaluate((node) =>
      Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
    )
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(
    page.locator(scope).first(),
    'button:visible, a:visible, [role="checkbox"]:visible',
  )
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include(scope)
    .analyze()
  expect(axe.violations).toEqual([])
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

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-196 the IA tab reads the month, the campaigns and the log (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    await prefer(page, language, theme)
    await identityFixture(page)
    await adminServer().install(page)
    await page.goto('./admin?tab=ai')
    await expect(page.getByRole('tab', { name: es ? 'IA' : 'AI', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(page.locator('.ai-sentence')).toContainText(es ? /Quedan .* de/ : /left until/)
    await expect(page).toHaveTitle(es ? 'Administración · Rytta' : 'Administration · Rytta')
    await expect(page.getByRole('img', { name: es ? /Gastado/ : /spent/ })).toBeVisible()
    await expect(page.getByText(es ? /Pruebas \(PRE\)/ : /Testing \(PRE\)/)).toBeVisible()
    await expect(page.getByRole('switch', { name: es ? 'IA encendida' : 'AI on' })).toBeChecked()
    const campaigns = page.locator('.ai-campaigns > li')
    await expect(campaigns).toHaveCount(2)
    await expect(
      campaigns.first().getByRole('checkbox', { name: es ? 'Forja' : 'Forge' }),
    ).toBeChecked()
    await expect(
      page.getByText(es ? /Rechazada 3 veces: tope alcanzado/ : /Refused 3 times: cap reached/),
    ).toBeVisible()
    await expect(
      page.getByText(es ? 'la respuesta llegó ilegible' : 'the answer arrived unreadable'),
    ).toBeVisible()
    await expect(
      page.getByText(es ? /Del crédito del proveedor quedan/ : /provider credit left/),
    ).toBeVisible()
    await audit(page)
    await capture(page, info.outputPath(`admin-ai-${language}-${theme}.png`), { fullPage: true })
  })
}

test('RYT-196 a super admin changes assistants, a cap, limits and the switch, and checks the connection', async ({
  page,
}, info) => {
  test.setTimeout(60_000)
  await identityFixture(page)
  const server = adminServer()
  await server.install(page)
  const health = await installAiHealth(page, server.ai)
  await page.goto('./admin?tab=ai')
  const calls = (method: string) => server.calls.filter((c) => c.method === method)

  // The switch comes before the month, and another month keeps the picker focused.
  const switchBox = await page.getByRole('switch', { name: 'IA encendida' }).boundingBox()
  const sentenceBox = await page.locator('.ai-sentence').boundingBox()
  expect(switchBox!.y).toBeLessThan(sentenceBox!.y)
  await page.locator('.ai-month-select input').first().click()
  await page.getByRole('option').nth(1).click()
  await expect(page.locator('.ai-sentence')).toContainText('Se gastaron')
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe('BODY')
  await page.locator('.ai-month-select input').first().click()
  await page.getByRole('option', { name: 'Este mes' }).click()
  await expect(page.locator('.ai-sentence')).toContainText('Quedan')

  // A check per assistant saves on tap, and keeps its focus.
  const ironwood = page.locator('.ai-campaigns > li').filter({ hasText: 'Ironwood Vale' })
  await ironwood.getByRole('checkbox', { name: 'Forja' }).click()
  await expect.poll(() => calls('admin_ai_set_access').length).toBe(1)
  expect(calls('admin_ai_set_access')[0]!.body).toMatchObject({
    p_assistants: ['importer', 'oracle'],
    p_monthly_cap_usd: 12,
  })
  await expect(ironwood.getByRole('checkbox', { name: 'Forja' })).not.toBeChecked()
  await expect(ironwood.getByRole('checkbox', { name: 'Forja' })).toBeFocused()

  // The detail sheet: spend by person, the campaign's own cap and its requests.
  await ironwood.getByRole('button', { name: /Ironwood Vale/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Ironwood Vale' })
  await expect(sheet.getByText('Gasto por persona')).toBeVisible()
  await expect(sheet.getByText(/bera/).first()).toBeVisible()
  await sheet.getByLabel('Tope de la campaña al mes (USD)').fill('20')
  await sheet.getByRole('button', { name: 'Guardar tope' }).click()
  await expect.poll(() => calls('admin_ai_set_access').length).toBe(2)
  expect(calls('admin_ai_set_access')[1]!.body).toMatchObject({ p_monthly_cap_usd: 20 })
  await page.waitForTimeout(400)
  await audit(page, '.ai-sheet')
  await capture(page, info.outputPath('admin-ai-sheet.png'))
  // Escape closes only the confirmation on top; the sheet stays.
  await sheet.getByRole('button', { name: 'Quitar la IA de Ironwood Vale' }).click()
  const removal = page.getByRole('dialog', { name: '¿Quitar la IA de Ironwood Vale?' })
  await expect(removal.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(removal).toBeHidden()
  await expect(sheet).toBeVisible()
  await sheet.getByRole('button', { name: 'Quitar la IA de Ironwood Vale' }).click()
  await page
    .getByRole('dialog', { name: '¿Quitar la IA de Ironwood Vale?' })
    .getByRole('button', { name: 'Quitar la IA' })
    .click()
  await expect.poll(() => calls('admin_ai_set_access').length).toBe(3)
  expect(calls('admin_ai_set_access')[2]!.body).toMatchObject({ p_assistants: [] })
  await expect(page.locator('.ai-campaigns > li')).toHaveCount(1)

  // Turning all AI off asks first, then says since when.
  await page.getByRole('switch', { name: 'IA encendida' }).click()
  const confirm = page.getByRole('dialog', { name: '¿Apagar toda la IA?' })
  await expect(confirm.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await capture(page, info.outputPath('admin-ai-off-confirm.png'))
  await confirm.getByRole('button', { name: 'Apagar la IA' }).click()
  await expect(page.getByRole('switch', { name: 'IA apagada' })).not.toBeChecked()
  await expect(page.getByText(/Apagada desde .* por admin/)).toBeVisible()
  expect(calls('admin_ai_set_budget').at(-1)!.body).toMatchObject({ p_enabled: false })
  await page.getByRole('switch', { name: 'IA apagada' }).click()
  await expect(page.getByRole('switch', { name: 'IA encendida' })).toBeChecked()

  // Limits and the declared credit save together.
  await page.getByLabel('Tope del mes (USD)').fill('60')
  await page.getByLabel('Crédito del proveedor al mes (USD)').fill('80')
  await page.getByRole('button', { name: 'Guardar límites' }).click()
  await expect(page.getByText('Guardado. Se aplica a la siguiente petición.')).toBeVisible()
  expect(calls('admin_ai_set_budget').at(-1)!.body).toMatchObject({
    p_enabled: true,
    p_monthly_cap_usd: 60,
  })
  expect(calls('admin_ai_set_credit').at(-1)!.body).toEqual({ p_credit_usd: 80 })
  await expect(page.locator('.ai-sentence')).toContainText(/de 60/)

  // The log filters problems and downloads as CSV.
  await page.getByText('Con problemas').click()
  // Both problems count across day groups: shortly after midnight they fall on two days.
  await expect(page.locator('.ai-log-list > li')).toHaveCount(2)
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Descargar CSV del mes' }).click()
  expect((await download).suggestedFilename()).toMatch(/^rytta-ai-\d{4}-\d{2}\.csv$/)

  await page.getByRole('button', { name: 'Comprobar conexión' }).click()
  await expect(page.getByText('Conexión correcta.')).toBeVisible()
  expect(health[0]).toMatchObject({ assistant: 'health', campaignId: null })
  await audit(page)
})

test('RYT-196 warnings near and at the cap show in the tab and above every tab', async ({
  page,
}, info) => {
  await identityFixture(page)
  await adminServer({ ai: { spend: 'over' } }).install(page)
  await page.goto('./admin?tab=campaigns')
  await expect(page.getByRole('status').filter({ hasText: /llegó al tope del mes/ })).toBeVisible()
  await page.getByRole('link', { name: 'Ver la IA' }).click()
  await expect(page).toHaveURL(/tab=ai/)
  await expect(page.locator('.ai-sentence')).toContainText('Se pasó el tope')
  // Past the cap the scale ends at the spend, not at the cap.
  await expect(page.locator('.ai-scale span').last()).not.toHaveText(/90,00/)
  await expect(page.locator('.ai-cap-tick')).toBeVisible()
  await capture(page, info.outputPath('admin-ai-over.png'))
})

test('RYT-196 with no campaigns and no requests the tab says what to do', async ({
  page,
}, info) => {
  await identityFixture(page)
  await adminServer({ ai: { empty: true, credit: null } }).install(page)
  await page.goto('./admin?tab=ai')
  await expect(page.getByText(/Ninguna campaña tiene IA/)).toBeVisible()
  await expect(page.getByText('Ninguna petición.', { exact: true })).toBeVisible()
  await expect(page.getByText(/Del crédito del proveedor/)).toHaveCount(0)
  await audit(page)
  await capture(page, info.outputPath('admin-ai-empty.png'))
})
