import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { aiServer, authorizationId } from './fixtures/ai-connections.ts'
import { adminServer } from './fixtures/admin.ts'

// RYT-233 to RYT-237: a member's own AI app in Rytta. The consent page, "Your AI" in Settings, the
// DM's External AI panel, the changes waiting for approval, and the guide. Data is invented test
// data (fixtures/ai-connections.ts); the rules are verified in tests/database/mcp-*.test.ts.

async function audit(page: Page, scope: string) {
  await page
    .locator(scope)
    .first()
    .evaluate((node) =>
      Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
    )
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(
    page.locator(scope).first(),
    'button:visible, a:visible, [role="tab"]:visible',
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
  test(`RYT-233 a DM allows Claude in one campaign with the toolsets that prepare content (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await prefer(page, language, theme)
    await identityFixture(page, {})
    const server = aiServer()
    await server.install(page)
    await page.goto(`./oauth/consent?authorization_id=${authorizationId}`)

    await expect(
      page.getByRole('heading', {
        name: es ? 'Claude quiere usar Rytta como tú' : 'Claude wants to use Rytta as you',
      }),
    ).toBeVisible()
    await expect(page.getByText('claude.ai', { exact: true })).toBeVisible()
    // The only campaign whose DM switched the AI on is ticked; the other stays off with its reason.
    const astyr = page.getByRole('checkbox', { name: 'Astyr' })
    await expect(astyr).toBeChecked()
    const eryndor = page.getByRole('checkbox', { name: 'Las Crónicas de Eryndor' })
    await expect(eryndor).toBeDisabled()
    await expect(
      page.getByText(
        es
          ? 'El DM no ha activado la IA para jugadores'
          : 'The DM has not switched the AI on for Players',
      ),
    ).toBeVisible()

    // The DM toolsets fold away; what prepares content comes ticked, what moves the game does not.
    const sets = page.getByRole('button', { name: es ? /Paquetes del DM/ : /DM toolsets/ })
    await expect(sets).toHaveAttribute('aria-expanded', 'false')
    await sets.click()
    await expect(sets).toHaveAttribute('aria-expanded', 'true')
    await expect(
      page.getByRole('checkbox', {
        name: es ? 'Bestiario y encuentros' : 'Bestiary and encounters',
      }),
    ).toBeChecked()
    const economy = page.getByRole('checkbox', { name: es ? 'Economía' : 'Economy' })
    await expect(economy).not.toBeChecked()
    await economy.check()
    await audit(page, '#main-content')
    await capture(page, info.outputPath(`consent-${language}-${theme}.png`))

    await page.getByRole('button', { name: es ? 'Permitir' : 'Allow', exact: true }).click()
    await page.waitForURL(/claude\.ai\/api\/mcp\/auth_callback\?code=granted/)
    expect(server.state.saved).toEqual({
      campaigns: [campaignId],
      toolsets: ['bestiary', 'encounters', 'items', 'homebrew', 'story', 'economy'],
    })
    expect(errors).toEqual([])
  })
}

test('RYT-233 an unknown app and an old request are refused with a way forward', async ({
  page,
}) => {
  await prefer(page, 'es', 'default')
  await identityFixture(page, {})
  await aiServer({ refused: true }).install(page)
  await page.goto(`./oauth/consent?authorization_id=${authorizationId}`)
  await expect(page.getByRole('heading', { name: 'Rytta no acepta esta app' })).toBeVisible()
  await expect(page.getByText(/evil\.example/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Permitir', exact: true })).toHaveCount(0)

  const other = await page.context().newPage()
  await prefer(other, 'es', 'default')
  await identityFixture(other, {})
  await aiServer({ expired: true }).install(other)
  await other.goto(`./oauth/consent?authorization_id=${authorizationId}`)
  await expect(other.getByRole('heading', { name: 'Esta petición ya no vale' })).toBeVisible()
})

test('RYT-233 a member changes and then disconnects an AI app from Settings', async ({ page }) => {
  await prefer(page, 'es', 'default')
  await identityFixture(page, {})
  const server = aiServer()
  await server.install(page)
  await page.goto('./')
  await page.getByRole('button', { name: /Perfil/ }).click()
  await page.getByRole('menuitem', { name: 'Ajustes', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Ajustes' })
  const section = settings.getByRole('region', { name: 'Tu IA' })
  await section.scrollIntoViewIfNeeded()
  await capture(page, test.info().outputPath('settings-your-ai.png'), { fullPage: false })
  await expect(section).toBeVisible()
  await section.getByRole('button', { name: 'Abrir Claude' }).click()
  const dialog = page.getByRole('dialog', { name: /^Claude/ })
  await expect(dialog.getByRole('checkbox', { name: 'Astyr' })).toBeChecked()
  await capture(page, test.info().outputPath('settings-connection.png'), { fullPage: false })
  await dialog.getByRole('checkbox', { name: 'Revelar' }).check()
  await dialog.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(dialog).toBeHidden()
  // Closing the connection leaves Settings open.
  await expect(settings).toBeVisible()
  expect(server.state.connections[0]!.toolsets).toContain('reveal')
  // Escape closes the connection first, then Settings.
  await section.getByRole('button', { name: 'Abrir Claude' }).click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(settings).toBeVisible()

  await section.getByRole('button', { name: 'Abrir Claude' }).click()
  await page
    .getByRole('dialog', { name: /^Claude/ })
    .getByRole('button', { name: 'Desconectar' })
    .click()
  const confirmTitle = page.getByRole('heading', { name: '¿Desconectar Claude?' })
  await expect(confirmTitle).toBeVisible()
  await expect(confirmTitle).toBeFocused()
  await audit(page, '[role="dialog"][aria-modal="true"]:not(.settings-drawer)')
  await page
    .getByRole('dialog', { name: /^Claude/ })
    .getByRole('button', { name: 'Desconectar' })
    .click()
  await expect(page.getByText('Claude desconectada')).toBeVisible()
  await expect(page.getByRole('dialog', { name: /^Claude/ })).toHaveCount(0)
  expect(server.state.grantsRevoked).toHaveLength(1)
  await expect(section.getByText('Ninguna app de IA conectada.')).toBeVisible()
  await expect(section.getByRole('link', { name: 'Conectar tu IA' })).toBeFocused()
})

test('RYT-233 the DM switches the Players’ AI on and cuts one connection off', async ({
  page,
}, info) => {
  await prefer(page, 'es', 'default')
  await identityFixture(page, {})
  const server = aiServer()
  await server.install(page)
  await page.goto(`./campaign/${campaignId}/members?panel=ai`)
  const panel = page.getByRole('region', { name: 'IA externa' })
  const players = panel.getByRole('switch', { name: 'IA de los jugadores' })
  await expect(panel.getByRole('switch', { name: 'IA del DM' })).toBeChecked()
  await expect(players).not.toBeChecked()
  // The switch answers the keyboard: focus it and press Space.
  await players.focus()
  await page.keyboard.press('Space')
  await expect(players).toBeChecked()
  expect(server.state.players).toBe(true)
  await audit(page, '#main-content')
  await capture(page, info.outputPath('dm-ai-panel.png'))

  await panel.getByRole('button', { name: 'Cortar la IA de Koka en esta campaña' }).click()
  await expect(page.getByRole('dialog', { name: '¿Cortar la IA de Koka aquí?' })).toBeVisible()
  await audit(page, '[role="dialog"]')
  await page.getByRole('dialog').getByRole('button', { name: 'Cortar' }).click()
  await expect(panel.getByText('Koka')).toHaveCount(0)
  await expect(panel.getByText('Montu (DM)')).toBeVisible()
})

test('RYT-242 a picture change shows the new picture before the DM approves it', async ({
  page,
}, info) => {
  await prefer(page, 'es', 'default')
  await identityFixture(page, {})
  const server = aiServer({ pending: true, picture: true })
  await server.install(page)
  await page.goto(`./campaign/${campaignId}`)
  const strip = page.getByRole('region', { name: 'Cambios de tu IA' })
  await expect(strip).toContainText('4 cambios de tu IA esperan tu aprobación')
  await strip.getByRole('button', { name: 'Revisar' }).click()
  const drawer = page.getByRole('dialog', { name: 'Cambios de tu IA' })
  const card = drawer
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: 'Imagen de un objeto' }) })
  await expect(card).toContainText('Daga de escarcha')
  await expect(card).toContainText('Sin imagen')
  const picture = card.getByRole('img', { name: 'Imagen nueva: Daga de escarcha' })
  await expect(picture).toBeVisible()
  await expect
    .poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth))
    .toBeGreaterThan(0)
  await audit(page, '[role="dialog"]')
  await card.scrollIntoViewIfNeeded()
  await capture(page, info.outputPath('pending-picture.png'), { fullPage: false })
  await card.getByRole('button', { name: 'Aprobar: Imagen de un objeto' }).click()
  await expect.poll(() => server.state.decided).toEqual(['92000000-0000-4000-8000-000000000004'])
})

test('RYT-242 a picture that fails to load offers to retry and keeps the keyboard in the card', async ({
  page,
}) => {
  await prefer(page, 'es', 'default')
  await identityFixture(page, {})
  const server = aiServer({ pending: true, picture: true, pictureDown: true })
  await server.install(page)
  await page.goto(`./campaign/${campaignId}`)
  await page
    .getByRole('region', { name: 'Cambios de tu IA' })
    .getByRole('button', { name: 'Revisar' })
    .click()
  const card = page
    .getByRole('dialog', { name: 'Cambios de tu IA' })
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: 'Imagen de un objeto' }) })
  const alert = card.getByRole('alert')
  await expect(alert).toContainText('No se pudo cargar la imagen.')
  server.state.pictureDown = false
  await alert.getByRole('button', { name: 'Reintentar' }).press('Enter')
  await expect(card.getByRole('img', { name: 'Imagen nueva: Daga de escarcha' })).toBeVisible()
  await expect(card.getByRole('heading', { name: 'Imagen de un objeto' })).toBeFocused()
})

test('RYT-234 the DM reviews what their AI asked for, with Rytta’s numbers, and approves', async ({
  page,
}, info) => {
  await prefer(page, 'es', 'default')
  await identityFixture(page, {})
  const server = aiServer({ pending: true })
  await server.install(page)
  await page.goto(`./campaign/${campaignId}`)
  const strip = page.getByRole('region', { name: 'Cambios de tu IA' })
  await expect(strip).toContainText('3 cambios de tu IA esperan tu aprobación')
  await audit(page, '#main-content')
  await capture(page, info.outputPath('dm-home-strip.png'))
  // RYT-255: the AI access is one of the campaign settings, in their sheet.
  const settings = page.getByRole('button', { name: 'Ajustes de la campaña' })
  await settings.click()
  await expect(
    page.getByRole('dialog', { name: 'Ajustes de la campaña' }).locator('.dm-row').filter({
      hasText: 'IA externa',
    }),
  ).toContainText('Solo DM')
  await page.keyboard.press('Escape')
  await expect(settings).toBeFocused()
  await strip.getByRole('button', { name: 'Revisar' }).click()
  const drawer = page.getByRole('dialog', { name: 'Cambios de tu IA' })
  await expect(drawer).toBeVisible()
  const gold = drawer
    .getByRole('listitem')
    .filter({ has: page.getByRole('heading', { name: 'Dar oro' }) })
  await expect(gold).toContainText('Arin')
  await expect(gold).toContainText('142,00 → 192,00 po (+50)')
  await expect(gold).toContainText('Según Claude: «Dar 50 po a Arin por la recompensa»')
  // A line whose value does not change is left out.
  await expect(drawer).not.toContainText('PG temporales')
  await audit(page, '[role="dialog"]')
  await capture(page, info.outputPath('pending-drawer.png'))

  await gold.getByRole('button', { name: 'Aprobar: Dar oro' }).click()
  await expect.poll(() => server.state.decided).toEqual(['92000000-0000-4000-8000-000000000001'])
  await drawer.getByRole('button', { name: 'Aprobar los 2' }).click()
  await expect.poll(() => server.state.decided.length).toBe(3)
})

test('RYT-237 the guide gives the address to copy and the steps for each app', async ({
  page,
  context,
}, info) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await prefer(page, 'es', 'default')
  await identityFixture(page, {})
  await page.goto('./connect-ai')
  await expect(page.getByRole('heading', { name: 'Conectar tu IA', level: 1 })).toBeVisible()
  // The fixture build talks to PRE, so the address is the PRE function's.
  await expect(page.locator('code')).toHaveText(
    /\/functions\/v1\/mcp-pre$|^https:\/\/mcp\.rytta\.app$/,
  )
  await page.getByRole('button', { name: 'Copiar' }).click()
  await expect(page.getByRole('button', { name: 'Copiada' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Antes de empezar' })).toBeVisible()
  await expect(page.getByRole('tabpanel')).toContainText('Free (un conector)')
  await expect(
    page.getByRole('tabpanel').getByRole('button', { name: /^Ampliar captura/ }),
  ).toHaveCount(4)
  await page.getByRole('tab', { name: 'ChatGPT' }).click()
  await expect(page.getByRole('tabpanel')).toContainText('Plus, Pro, Business, Enterprise o Edu')
  // Captures of the app open larger in the picture window and give focus back.
  const shot = page.getByRole('button', { name: /^Ampliar captura: Formulario de ChatGPT/ })
  await expect(shot.locator('img')).toHaveJSProperty('complete', true)
  expect(await shot.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(652)
  await audit(page, '#main-content')
  await capture(page, info.outputPath('guide.png'))
  await shot.click()
  const viewer = page.getByRole('dialog', { name: /Formulario de ChatGPT/ })
  await expect(viewer).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(viewer).toBeHidden()
  await expect(shot).toBeFocused()
  await page.getByRole('tab', { name: 'Gemini' }).click()
  await expect(page.getByRole('tabpanel')).toContainText('solo en EE. UU.')
  await capture(page, info.outputPath('guide-gemini.png'))
  await expect(page.getByRole('heading', { name: 'Rytta te pide permiso' })).toBeVisible()

  // "See your connections" opens Settings through its address; a dialog inside closes on its own.
  const server = aiServer()
  await server.install(page)
  await page.getByRole('link', { name: 'Ver tus conexiones' }).click()
  const settings = page.getByRole('dialog', { name: 'Ajustes' })
  await settings.getByRole('button', { name: 'Abrir Claude' }).click()
  const connection = page.getByRole('dialog', { name: /^Claude/ })
  await connection.getByRole('button', { name: 'Guardar cambios' }).click()
  await expect(connection).toBeHidden()
  await expect(settings).toBeVisible()
})

test('RYT-237 super admins see calls per tool and campaign, counts only', async ({
  page,
}, info) => {
  await prefer(page, 'es', 'default')
  await identityFixture(page)
  await adminServer().install(page)
  await aiServer().install(page)
  await page.goto('./admin?tab=ai')
  const usage = page.getByRole('region', { name: 'IA de los miembros' })
  await expect(usage).toContainText('66 llamadas de 2 miembros · 3 conexiones activas')
  await expect(usage.getByText('campaign_overview').first()).toBeVisible()
  await expect(usage).toContainText('Pendientes 3 · Rechazadas 1')
  await usage.getByText('7 días').click()
  await expect(usage.getByRole('radio', { name: '7 días' })).toBeChecked()
  await audit(page, '[aria-labelledby="mcp-usage-title"]')
  await capture(page, info.outputPath('admin-usage.png'))
})

test('RYT-234 a Player sees their AI waiting changes above Party', async ({ page }, info) => {
  await prefer(page, 'es', 'parchment')
  await identityFixture(page, { player: true })
  await aiServer({ pending: true }).install(page)
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(page.getByRole('region', { name: 'Cambios de tu IA' })).toContainText(
    '3 cambios de tu IA esperan tu aprobación',
  )
  await capture(page, info.outputPath('player-strip.png'))
})
