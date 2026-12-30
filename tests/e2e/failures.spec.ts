import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { adminServer } from './fixtures/admin.ts'
import { brokenId, toldId } from './fixtures/admin-failures.ts'

// RYT-276: what fails on a person's device is told by itself, a problem is told by hand, and a super
// admin reads both. A screen is broken here by taking from the browser something it draws with.
const looks = [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const

async function prefer(page: Page, language: string, theme: string) {
  await page.addInitScript(
    ([language, theme]) => {
      localStorage.setItem('rytta-language', language!)
      localStorage.setItem('rytta-theme', theme!)
    },
    [language, theme],
  )
}
async function audit(page: Page, scope: string) {
  await page
    .locator(scope)
    .first()
    .evaluate((node) =>
      Promise.all(
        node
          .getAnimations({ subtree: true })
          .filter((a) => a.timeline === document.timeline)
          .map((a) => a.finished.catch(() => null)),
      ),
    )
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(
    page.locator(scope).first(),
    'button:visible, a:visible, summary:visible',
  )
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include(scope)
    .analyze()
  expect(axe.violations).toEqual([])
}
/** From the next screen on, a date cannot be written: whatever shows one breaks. */
const breakDates = (page: Page) =>
  page.evaluate(() => {
    Object.defineProperty(Intl, 'DateTimeFormat', {
      value: function () {
        throw new TypeError("Cannot read properties of undefined (reading 'era')")
      },
    })
  })
const openMenu = (page: Page) => page.getByRole('button', { name: /Perfil|Profile/ }).click()

for (const [language, theme] of looks)
  test(`RYT-276 a screen that breaks says so by itself, with the words of whoever was there (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    await prefer(page, language, theme)
    const server = await identityFixture(page)
    await adminServer().install(page)
    await page.goto('./admin?tab=campaigns')
    await expect(page.getByRole('list', { name: es ? 'Campañas' : 'Campaigns' })).toBeVisible()
    await breakDates(page)
    await page.getByRole('tab', { name: es ? 'Auditoría' : 'Audit' }).click()

    const title = page.getByRole('heading', {
      name: es ? 'Esta pantalla ha fallado' : 'This screen has failed',
    })
    await expect(title).toBeFocused()
    await expect(page.getByRole('status')).toHaveText(es ? 'Aviso enviado' : 'Report sent')
    expect(server.failures).toHaveLength(1)
    expect(server.failures[0]).toMatchObject({
      kind: 'crash',
      place: '/admin',
      cause: 'TypeError:era',
      error: 'TypeError: cannot read era, there is no value',
      by: expect.any(String) as unknown,
      note: null,
    })
    expect(server.failures[0]!.trace).toMatch(/^.*[\w-]+\.js:\d+:\d+/)
    await audit(page, 'main')
    await capture(page, info.outputPath(`failed-${language}-${theme}.png`))

    const words = page.getByRole('textbox')
    await words.fill('Miraba la auditoría')
    await page.getByRole('button', { name: es ? 'Añadir al aviso' : 'Add to the report' }).click()
    await expect(words).toHaveCount(0)
    await expect.poll(() => server.failures.length).toBe(2)
    expect(server.failures[1]).toMatchObject({
      id: server.failures[0]!.id,
      note: 'Miraba la auditoría',
    })
    await page.getByRole('button', { name: es ? 'Recargar' : 'Reload' }).click()
    await expect(page.getByRole('tab', { name: es ? 'Auditoría' : 'Audit' })).toBeVisible()
  })

test('RYT-276 what was written and not added goes with Reload, and a report waits for the connection', async ({
  page,
}) => {
  await prefer(page, 'es', 'default')
  const server = await identityFixture(page)
  await adminServer().install(page)
  let down = true
  await page.route(/\/rpc\/report_failure$/, (route) => (down ? route.abort() : route.fallback()))
  await page.goto('./admin?tab=campaigns')
  await expect(page.getByRole('list', { name: 'Campañas' })).toBeVisible()
  await breakDates(page)
  await page.getByRole('tab', { name: 'Auditoría' }).click()
  await expect(page.getByRole('status')).toHaveText('El aviso saldrá cuando haya conexión')
  await page.getByRole('textbox').fill('Miraba la auditoría')
  down = false
  await page.getByRole('button', { name: 'Recargar' }).click()
  await expect(page.getByRole('tab', { name: 'Auditoría' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('rytta.failures'))).toBeNull()
  // The reload may cut the answer to the first try: it goes again, and it is the same one.
  expect(new Set(server.failures.map(({ id }) => id)).size).toBe(1)
  expect(server.failures.at(-1)).toMatchObject({ kind: 'crash', note: 'Miraba la auditoría' })
})

test('RYT-276 a refusal and a lost connection are not failures; a broken answer and strange data are', async ({
  page,
}) => {
  await prefer(page, 'es', 'default')
  const server = await identityFixture(page)
  await adminServer().install(page)
  let answer: { status: number; body: unknown } | null = null
  await page.route(/\/rpc\/admin_usage$/, (route) =>
    answer
      ? route.fulfill({
          status: answer.status,
          contentType: 'application/json',
          body: JSON.stringify(answer.body),
        })
      : route.abort(),
  )
  const read = async (next: typeof answer) => {
    answer = next
    await page.goto('./admin?tab=usage')
    await expect(page.getByRole('alert')).toBeVisible()
  }
  await read(null)
  await read({ status: 403, body: { code: '42501', message: 'Forbidden' } })
  expect(server.failures).toEqual([])
  await read({ status: 500, body: { code: '57014', message: 'canceling statement: "Ilse"' } })
  await expect.poll(() => server.failures.length).toBe(1)
  await read({ status: 200, body: [{ cohort_week: 7, campaigns: 'Ilse' }] })
  await expect.poll(() => server.failures.length).toBe(2)
  expect(server.failures).toMatchObject([
    { kind: 'server', operation: 'rpc/admin_usage', code: '57014', place: '/admin' },
    { kind: 'data', operation: 'read/private/admin/usage', place: '/admin' },
  ])
  expect(JSON.stringify(server.failures)).not.toContain('Ilse')
})

for (const [language, theme] of looks)
  test(`RYT-276 anybody tells a problem from their profile (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    await prefer(page, language, theme)
    const server = await identityFixture(page, { player: true, party: true })
    await page.goto(`./campaign/${campaignId}/party`)
    await openMenu(page)
    const item = page.getByRole('menuitem', {
      name: es ? 'Contar un problema' : 'Tell us about a problem',
    })
    await item.click()
    const sheet = page.getByRole('dialog', {
      name: es ? 'Contar un problema' : 'Tell us about a problem',
    })
    const words = sheet.getByRole('textbox', { name: es ? '¿Qué ha pasado?' : 'What happened?' })
    const send = sheet.getByRole('button', { name: es ? 'Enviar' : 'Send' })
    await expect(send).toBeDisabled()
    await words.fill('El veneno no se quita al descansar')
    await audit(page, '[role="dialog"]')
    await capture(page, info.outputPath(`tell-${language}-${theme}.png`))
    // Looking at the screen again does not lose what was written, and focus goes back to the menu's button.
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    await expect(page.getByRole('button', { name: /Perfil|Profile/ })).toBeFocused()
    await openMenu(page)
    await item.click()
    await expect(words).toHaveValue('El veneno no se quita al descansar')
    await send.click()
    await expect(sheet).toHaveCount(0)
    await expect(
      page.getByText(es ? 'Enviado. Gracias por contarlo.' : 'Sent. Thank you for telling us.'),
    ).toBeVisible()
    expect(server.failures).toMatchObject([
      {
        kind: 'told',
        place: '/campaign/:id/party',
        campaign: campaignId,
        note: 'El veneno no se quita al descansar',
        by: expect.any(String) as unknown,
      },
    ])
    await openMenu(page)
    await item.click()
    await expect(words).toHaveValue('')
  })

for (const [language, theme] of looks)
  test(`RYT-276 a super admin reads the failures, copies one and resolves it (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    await prefer(page, language, theme)
    await page.addInitScript(() => {
      navigator.clipboard.writeText = (text) => {
        ;(window as unknown as { copied: string }).copied = text
        return Promise.resolve()
      }
    })
    await identityFixture(page)
    const server = adminServer({ failures: 'some' })
    await server.install(page)
    await page.goto('./')
    const profile = page.getByRole('button', {
      name: es ? /Perfil.*3 fallos sin resolver/ : /Profile.*3 open failures/,
    })
    await expect(profile).toBeVisible()
    await profile.click()
    await capture(page, info.outputPath(`failures-menu-${language}-${theme}.png`))
    await page.getByRole('menuitem', { name: es ? /^Administración/ : /^Administration/ }).click()
    await expect(page.getByRole('tab', { selected: true })).toHaveText(
      es ? /^Fallos\s*3$/ : /^Failures\s*3$/,
    )
    const open = page.getByRole('list', { name: es ? 'Sin resolver' : 'Open' })
    await expect(open.getByRole('listitem')).toHaveCount(3)
    await audit(page, '#main-content')
    await capture(page, info.outputPath(`failures-${language}-${theme}.png`))

    await open
      .getByRole('button', {
        name: es ? /Se rompe la pantalla Inventario/ : /The Inventory screen breaks/,
      })
      .click()
    await expect(page).toHaveURL(new RegExp(`failure=${brokenId}`))
    const failure = page.getByRole('region', {
      name: es ? 'Se rompe la pantalla Inventario' : 'The Inventory screen breaks',
    })
    await expect(failure.getByRole('heading')).toBeFocused()
    await expect(failure).toContainText(es ? 'ilse, 2 veces' : 'ilse, 2 times')
    await expect(failure).toContainText('The Sunken Coast')
    await expect(failure).toContainText('Había tocado el arco para equiparlo')
    await failure.getByText(es ? 'Rastro técnico' : 'Technical trace').click()
    await expect(failure.getByText('renderWithHooks')).toBeVisible()
    await audit(page, '#main-content')
    await capture(page, info.outputPath(`failure-${language}-${theme}.png`))

    await failure
      .getByRole('button', { name: es ? 'Copiar el informe' : 'Copy the report' })
      .click()
    await expect(failure.getByRole('button', { name: es ? 'Copiado' : 'Copied' })).toBeVisible()
    const copied = await page.evaluate(() => (window as unknown as { copied: string }).copied)
    expect(copied).toContain('Screen: /campaign/:id/inventory')
    expect(copied).toContain('Xe (inventory-Bx12ab_9.js:12:3456)')
    for (const name of ['ilse', 'tomas', 'Sunken']) expect(copied).not.toContain(name)

    await failure
      .getByRole('button', { name: es ? 'Marcar como resuelto' : 'Mark as resolved' })
      .click()
    await expect(open.getByRole('listitem')).toHaveCount(2)
    await expect(
      page.getByRole('list', { name: es ? 'Resueltos' : 'Resolved' }).getByRole('listitem'),
    ).toHaveCount(2)
    await expect(
      failure.getByRole('button', { name: es ? 'Volver a abrir' : 'Open again' }),
    ).toBeFocused()
    await expect(failure.getByRole('status')).toHaveText(es ? 'Resuelto' : 'Resolved')
    await expect(page.getByRole('tab', { selected: true })).toHaveText(/2$/)
  })

test('RYT-276 the mail’s address opens its failure, and one that has gone says so', async ({
  page,
}) => {
  await prefer(page, 'es', 'default')
  await identityFixture(page)
  await adminServer({ failures: 'some' }).install(page)
  await page.goto(`./admin?tab=failures&failure=${toldId}`)
  const told = page.getByRole('region', { name: 'Te cuentan un problema en Ficha de personaje' })
  await expect(told).toContainText('Lo cuenta')
  await expect(told).toContainText('tomas')
  await expect(told.getByText('El veneno no se quita al descansar')).toHaveCount(1)
  await page.goto('./admin?failure=70000000-0000-4000-8000-0000000000ff')
  await expect(page.getByRole('alert')).toHaveText('Este fallo ya no está.')
  await expect(page.getByRole('alert')).toBeInViewport()
})

test('RYT-276 a failure is brought into view from the mail, from its row and when it cannot be read', async ({
  page,
}) => {
  await prefer(page, 'es', 'default')
  await identityFixture(page)
  const server = adminServer({ failures: 'many' })
  await server.install(page)
  let fail = false
  await page.route(/\/rpc\/admin_get_failure$/, (route) =>
    fail
      ? route.fulfill({ status: 503, contentType: 'application/json', body: '{}' })
      : route.fallback(),
  )
  await page.goto(`./admin?tab=failures&failure=${brokenId}`)
  const heading = page.getByRole('heading', { level: 2, name: /Se rompe la pantalla/ })
  await expect(heading).toBeInViewport({ ratio: 1 })
  await expect(heading).toBeFocused()
  // The number is the number, however large, and is heard as it is seen.
  await expect(page.getByRole('button', { name: /Perfil.*102 fallos/ })).toContainText('102')
  await expect(page.getByRole('tab', { selected: true })).toHaveText(/102$/)
  // Back at the list, the row that is chosen already leads there again.
  await page.evaluate(() => scrollTo(0, 0))
  await expect(heading).not.toBeInViewport()
  const rows = page.getByRole('list', { name: 'Sin resolver' }).getByRole('button')
  await rows.first().click()
  await expect(heading).toBeInViewport({ ratio: 1 })
  fail = true
  await page.evaluate(() => scrollTo(0, 0))
  await rows.nth(1).click()
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 })
  fail = false
  await page.getByRole('button', { name: 'Reintentar' }).click()
  await expect(
    page.getByRole('heading', { level: 2, name: 'El servidor falla en Tiendas' }),
  ).toBeInViewport()
})

test('RYT-276 a problem that is on its way when its sheet closes is said all the same, and once', async ({
  page,
}) => {
  await prefer(page, 'es', 'default')
  const server = await identityFixture(page)
  let answer: { accepted: boolean } = { accepted: true }
  await page.route(/\/rpc\/report_failure$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1200))
    if (answer.accepted) return route.fallback()
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify(answer) })
  })
  await page.goto('./')
  const sheet = page.getByRole('dialog', { name: 'Contar un problema' })
  const words = sheet.getByRole('textbox')
  const send = sheet.getByRole('button', { name: 'Enviar' })
  const open = async () => {
    await openMenu(page)
    await page.getByRole('menuitem', { name: 'Contar un problema' }).click()
  }
  await open()
  await words.fill('El veneno no se quita')
  await send.click()
  await expect(send).toHaveAttribute('aria-busy', 'true')
  await expect(send).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(page.getByText('Enviado. Gracias por contarlo.')).toBeVisible()
  await open()
  await expect(words).toHaveValue('')
  expect(server.failures).toHaveLength(1)
  // One that is refused gives the words back.
  answer = { accepted: false }
  await words.fill('Otra cosa')
  await send.click()
  await expect(sheet.getByRole('alert')).toHaveText('No se ha podido enviar. Inténtalo más tarde.')
  await expect(words).toHaveValue('Otra cosa')
  await send.click()
  await page.keyboard.press('Escape')
  await expect(page.getByText('No se ha podido enviar. Inténtalo más tarde.')).toBeVisible()
  await open()
  await expect(words).toHaveValue('Otra cosa')
})

test('RYT-276 a report that is refused is said, and nobody writing is left nowhere', async ({
  page,
}) => {
  await prefer(page, 'es', 'default')
  await identityFixture(page)
  await adminServer().install(page)
  await page.route(/\/rpc\/report_failure$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500))
    await route.fulfill({ contentType: 'application/json', body: '{"accepted":false}' })
  })
  await page.goto('./admin?tab=campaigns')
  await expect(page.getByRole('list', { name: 'Campañas' })).toBeVisible()
  await breakDates(page)
  await page.getByRole('tab', { name: 'Auditoría' }).click()
  await page.getByRole('textbox').fill('Miraba')
  await expect(page.getByRole('status')).toHaveText('No se ha podido enviar el aviso')
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Esta pantalla ha fallado' })).toBeFocused()
})

test('RYT-276 nobody else sees the number, the panel or the failures', async ({ page }) => {
  await prefer(page, 'es', 'default')
  const server = await identityFixture(page)
  await page.goto('./')
  await openMenu(page)
  await expect(page.getByRole('menuitem', { name: 'Contar un problema' })).toBeVisible()
  await expect(page.getByRole('menuitem', { name: /Administración/ })).toHaveCount(0)
  await page.goto('./admin?tab=failures')
  await expect(page).toHaveURL(/\/rytta-dnd-app\/$/)
  expect(server.calls.filter(({ method }) => method.includes('failure'))).toEqual([])
})
