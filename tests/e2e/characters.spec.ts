import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import {
  identityFixture,
  beaId,
  catoId,
  campaignId,
  characterId,
  playerId,
} from './fixtures/identity.ts'
import { expectNamesHoldText, expectTouchTargets, capture, limitMatrix } from './fixtures/audit.ts'
import { combatServer } from './fixtures/combat.ts'
import { shopsFixture } from './fixtures/shops.ts'
import type { Page } from '@playwright/test'
import {
  askPlayerView,
  leavePlayerView,
  playerLine,
  profileMenu,
  settlePlayerView,
  wayBack,
} from './fixtures/player-view.ts'

/** RYT-025 moved secondary character actions into a per-card "More actions" menu. */
async function characterAction(page: Page, name: string, item: string, es = true) {
  await page
    .getByRole('button', { name: es ? `Más acciones para ${name}` : `More actions for ${name}` })
    .click()
  await page.getByRole('menuitem', { name: item, exact: true }).click()
}

/** RYT-262: the DM's counters unfold from the character's line. */
async function unfold(page: Page, name: string) {
  const line = page.getByRole('article', { name, exact: true })
  await line.getByRole('button', { name, exact: true }).click()
  await expect(line.locator('.party-line-panel')).toBeVisible()
  return line
}

for (const language of ['es', 'en'] as const)
  for (const scheme of ['dark', 'light'] as const)
    test(`${language} ${scheme} consolidated character management at 150%`, async ({
      page,
    }, info) => {
      limitMatrix(info, language === 'es' && scheme === 'dark')
      await page.addInitScript(
        ({ language, scheme }) => {
          localStorage.setItem('rytta-language', language)
          localStorage.setItem('rytta-color-scheme', scheme)
        },
        { language, scheme },
      )
      await identityFixture(page)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto(`./campaign/${campaignId}/party`)
      await expect(page.getByRole('heading', { name: 'Arin', exact: true })).toBeVisible()
      await page.addStyleTag({ content: 'html { font-size: 150%; }' })
      const es = language === 'es'
      for (const screen of ['party', 'link', 'assigned', 'unlink', 'members', 'invite']) {
        if (screen === 'link') await unfold(page, 'Arin')
        if (screen === 'link')
          await characterAction(page, 'Arin', es ? 'Vincular jugador' : 'Link Player', es)
        if (screen === 'assigned') {
          await page.getByRole('combobox').selectOption(playerId)
          await page
            .getByRole('dialog')
            .getByRole('button', { name: es ? 'Vincular jugador' : 'Link Player', exact: true })
            .click()
          await expect(
            page.getByText(es ? 'Jugador: Arin' : 'Player: Arin', { exact: true }),
          ).toBeVisible()
        }
        if (screen === 'unlink')
          await characterAction(page, 'Arin', es ? 'Desvincular jugador' : 'Unlink Player', es)
        if (screen === 'members') {
          await page.keyboard.press('Escape')
          await page.goto(`./campaign/${campaignId}/members`)
          await expect(page.getByRole('heading', { level: 1 })).toHaveText(
            es ? 'Centro de mando DM' : 'DM Command Center',
          )
          // The phone's row keeps the address for the member sheet: the row's `···` is what shows.
          await expect(
            page.getByRole('button', {
              name: es ? 'Acciones de Arin' : 'Actions for Arin',
              exact: true,
            }),
          ).toBeVisible()
          await expect(
            page.getByRole('link', { name: es ? 'Ficha de Arin' : 'Sheet of Arin' }),
          ).toBeVisible()
        }
        if (screen === 'invite')
          await page
            .getByRole('button', { name: es ? 'Invitar jugador' : 'Invite player', exact: true })
            .click()
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        )
        expect(
          (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
            .violations,
        ).toEqual([])
        await expectTouchTargets(
          page,
          'main button:visible, [role="dialog"] button:visible, [role="dialog"] select:visible',
        )
        await capture(page, info.outputPath(`${screen}-${language}-${scheme}-150.png`))
      }
    })

test('assignment explains unavailable Players and recovers from failed member reads', async ({
  page,
}, info) => {
  await identityFixture(page, { twoDms: true })
  await page.goto(`./campaign/${campaignId}/party`)
  await characterAction(page, 'Arin', 'Vincular jugador')
  await expect(
    page.getByText('Todavía no hay miembros con rol Jugador.', { exact: false }),
  ).toBeVisible()
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Vincular jugador', exact: true }),
  ).toBeDisabled()
  await capture(page, info.outputPath('no-players.png'))
  await page.keyboard.press('Escape')
  let fail = true
  await page.route('**/rest/v1/rpc/list_campaign_members', async (route) => {
    if (fail)
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Unavailable' }),
      })
    else await route.fallback()
  })
  await page.reload()
  await characterAction(page, 'Arin', 'Vincular jugador')
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('No se pudo cargar')
  await capture(page, info.outputPath('assignment-error.png'))
  fail = false
  await page.getByRole('button', { name: 'Reintentar', exact: true }).click()
  await expect(
    page.getByText('Todavía no hay miembros con rol Jugador.', { exact: false }),
  ).toBeVisible()
  await page.getByRole('dialog').getByRole('link', { name: 'Ir a Miembros e invitaciones' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Centro de mando DM')
})

test('RYT-044 a linked Player can receive a second character, which waits in reserve', async ({
  page,
}, info) => {
  await identityFixture(page)
  await page.goto(`./campaign/${campaignId}/party`)
  await characterAction(page, 'Arin', 'Vincular jugador')
  await page.getByRole('combobox').selectOption(playerId)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Vincular jugador', exact: true })
    .click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Nuevo personaje', exact: true }).click()
  await page.getByLabel('Nombre del personaje').fill('Second hero')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Crear personaje', exact: true })
    .click()
  await characterAction(page, 'Second hero', 'Vincular jugador')
  // Below the limit of four the linked Player is still offered.
  await page.getByRole('combobox').selectOption(playerId)
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Vincular jugador', exact: true })
    .click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // Arin stays active; the new character leaves Party for the reserve.
  await expect(page.getByRole('heading', { name: 'Second hero', exact: true })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Arin', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Personajes de los jugadores, 1 en reserva' }).click()
  const arin = page.getByRole('region', { name: 'Arin' })
  await expect(arin.getByRole('group', { name: 'Arin' })).toContainText('Activo')
  await expect(arin.getByRole('group', { name: 'Second hero' })).toContainText('En reserva')
  await capture(page, info.outputPath('dm-roster.png'))
})

test('DM creates before assignment, edits whole homebrew units and recovers from a stale editor', async ({
  page,
}) => {
  const f = await identityFixture(page)
  await page.goto(`./campaign/${campaignId}/party`)
  const create = page.getByRole('button', { name: 'Nuevo personaje', exact: true })
  await create.click()
  await expect(page.getByLabel('Nombre del personaje')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(create).toBeFocused()
  await create.click()
  await page.getByLabel('Nombre del personaje').fill('New hero')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Crear personaje', exact: true })
    .click()
  const card = await unfold(page, 'New hero')
  await expect(card.getByText('Sin jugador')).toBeVisible()
  await expect(card.getByRole('button', { name: 'Invitar jugador' })).toHaveCount(0)
  const arin = await unfold(page, 'Arin')
  const gold = arin.getByRole('button', { name: /Editar oro de Arin/ })
  await gold.click()
  await page.getByRole('textbox', { name: 'Oro', exact: true }).fill('26')
  await page.getByRole('button', { name: 'Guardar oro' }).click()
  await expect(gold).toHaveText('26')
  await characterAction(page, 'Arin', 'Editar recursos')
  await page.getByRole('textbox', { name: 'Oro', exact: true }).fill('98')
  await page.getByRole('button', { name: 'Aumentar Oro', exact: true }).click()
  await page.getByRole('textbox', { name: 'Cansancio', exact: true }).fill('12')
  await page.getByRole('button', { name: 'Guardar recursos' }).click()
  await expect(gold).toHaveText('99')
  await characterAction(page, 'Arin', 'Editar recursos')
  f.staleResources()
  await page.getByRole('textbox', { name: 'Oro', exact: true }).fill('100')
  await page.getByRole('button', { name: 'Guardar recursos' }).click()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Otro DM')
  await expect(page.getByRole('button', { name: 'Guardar recursos' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click()
  await expect(gold).toHaveText('70')
})

test('Profile menu: Enter opens it, Escape closes it and focus returns to the trigger', async ({
  page,
}) => {
  await identityFixture(page, { player: true })
  await page.goto(`./campaign/${campaignId}/party`)
  const trigger = page.getByRole('button', { name: /Sesión de player@example.com/ })
  // Let the page settle first: the header re-renders while data loads and would blur the trigger.
  await expect(page.getByText('Tu personaje', { exact: true })).toBeVisible()
  await trigger.focus()
  await expect(trigger).toBeFocused()
  // Record that the menu did open, so a menu that never opened cannot pass for one that closed.
  await page.evaluate(() => {
    const seen = window as unknown as { menuSeen?: boolean }
    seen.menuSeen = false
    new MutationObserver(() => {
      if (document.querySelector('[role="menu"]')) seen.menuSeen = true
    }).observe(document.body, { childList: true, subtree: true })
  })
  await trigger.press('Enter')
  // No wait for the dropdown: Escape in the frame the menu opens must still close it.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('menu')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { menuSeen?: boolean }).menuSeen)).toBe(
    true,
  )
  await expect(trigger).toBeFocused()
})

test('Player sees own resources read-only; account menu returns home without leaving membership', async ({
  page,
}) => {
  const f = await identityFixture(page, { player: true })
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(page.getByText('Tu personaje', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /Más acciones para/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Crear personaje' })).toHaveCount(0)
  // RYT-097: Players create from My characters; Party has no New character card or launcher.
  await expect(page.getByRole('button', { name: 'Nuevo personaje' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Proponer un trueque' })).toHaveCount(0)
  // A blank sheet offers its one way forward instead of View sheet.
  // RYT-097: the plate uses the roster's wording for an unfinished sheet.
  await expect(page.getByText('Ficha sin terminar', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Terminar ficha' })).toBeVisible()
  const ledger = page.getByRole('article', { name: 'Arin', exact: true }).locator('.party-ledger')
  await expect(ledger).toContainText('Oro25')
  await expect(ledger.getByRole('button')).toHaveCount(0)
  const menu = page.getByRole('button', { name: /Sesión de player@example.com/ })
  await menu.click()
  // Wait for the dropdown before Escape; pressing it mid-transition left the menu open in CI.
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await menu.press('Enter')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /Sesión de player@example.com/ }).click()
  await page.getByRole('menuitem', { name: 'Mis campañas', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Mis campañas', exact: true })).toBeVisible()
  expect(f.calls.filter((c) => c.method === 'change_campaign_member')).toHaveLength(0)
  await page.getByRole('button', { name: /Sesión de player@example.com/ }).click()
  await page.getByRole('menuitem', { name: 'Cerrar sesión', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Continuar con Google' })).toBeVisible()
})

for (const language of ['es', 'en'] as const)
  for (const scheme of ['dark', 'light'] as const)
    test(`${language} ${scheme} party, editor and account menu at 150% text`, async ({
      page,
    }, info) => {
      limitMatrix(info, language === 'es' && scheme === 'dark')
      await page.addInitScript(
        ({ language, scheme }) => {
          localStorage.setItem('rytta-language', language)
          localStorage.setItem('rytta-color-scheme', scheme)
        },
        { language, scheme },
      )
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await identityFixture(page)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto(`./campaign/${campaignId}/party`)
      await expect(page.getByRole('heading', { name: 'Arin', exact: true })).toBeVisible()
      await capture(page, info.outputPath(`party-${language}-${scheme}-100.png`))
      await page.addStyleTag({ content: 'html { font-size: 150%; }' })
      for (const screen of ['party', 'editor', 'menu', 'settings', 'account']) {
        if (screen === 'editor')
          await characterAction(
            page,
            'Arin',
            language === 'es' ? 'Editar recursos' : 'Edit resources',
            language === 'es',
          )
        if (screen === 'menu') {
          await page.keyboard.press('Escape')
          await page
            .getByRole('button', {
              name: language === 'es' ? /Sesión de dm@example.com/ : /Signed in as dm@example.com/,
            })
            .click()
        }
        if (screen === 'settings')
          await page
            .getByRole('menuitem', {
              name: language === 'es' ? 'Ajustes' : 'Settings',
              exact: true,
            })
            .click()
        if (screen === 'account') {
          await page.keyboard.press('Escape')
          await page
            .getByRole('button', {
              name: language === 'es' ? /Sesión de dm@example.com/ : /Signed in as dm@example.com/,
            })
            .click()
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
          true,
        )
        expect(
          (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
            .violations,
        ).toEqual([])
        await capture(page, info.outputPath(`${screen}-${language}-${scheme}-150.png`))
      }
      expect(errors).toEqual([])
    })

test('maximum valid resources remain readable within cards at 150% text', async ({
  page,
}, info) => {
  const fixture = await identityFixture(page)
  fixture.maxResources()
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(page.getByRole('heading', { name: 'Arin', exact: true })).toBeVisible()
  const arin = await unfold(page, 'Arin')
  const gold = (9_999_999_999.99).toLocaleString('es', { minimumFractionDigits: 2 })
  // At normal text a tablet also has the value in the line itself.
  if (page.viewportSize()!.width >= 768)
    await expect(arin.locator('.party-line-values')).toContainText(gold)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await capture(page, info.outputPath('max-resources-100.png'))
  await page.addStyleTag({ content: 'html { font-size: 150%; }' })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    await page
      .locator('.party-counter')
      .evaluateAll((cells) => cells.every((el) => el.scrollWidth <= el.clientWidth)),
  ).toBe(true)
  await expect(arin.getByRole('button', { name: /Editar oro de Arin/ })).toHaveText(gold)
  await capture(page, info.outputPath('max-resources-150.png'))
})

test('Party owns character assignment and Player preview hides DM actions', async ({
  page,
}, info) => {
  const f = await identityFixture(page)
  await page.goto(`./campaign/${campaignId}/members`)
  await expect(
    page.getByRole('button', { name: /Vincular|Desvincular|Crear personaje/ }),
  ).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Personajes sin jugador' })).toHaveCount(0)
  await expect(page.getByText('Oro', { exact: true })).toHaveCount(0)
  expect(f.calls.filter((c) => c.method === 'characters')).toHaveLength(0)
  await page
    .getByRole('navigation', { name: 'Navegación principal' })
    .getByRole('link', { name: 'Grupo', exact: true })
    .click()
  await expect(page.getByRole('heading', { name: 'Arin', exact: true })).toBeVisible()
  const card = await unfold(page, 'Arin')
  // Keyboard: open the card menu, pick the action, Escape returns focus to the menu trigger.
  const more = card.getByRole('button', { name: 'Más acciones para Arin', exact: true })
  await more.focus()
  await more.press('Enter')
  await page.getByRole('menuitem', { name: 'Vincular jugador', exact: true }).press('Enter')
  await expect(page.getByLabel('Jugador', { exact: true })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
  await characterAction(page, 'Arin', 'Vincular jugador')
  const linkDialog = page.getByRole('dialog', { name: 'Vincular jugador' })
  await linkDialog.getByLabel('Jugador', { exact: true }).selectOption(playerId)
  await linkDialog.getByRole('button', { name: 'Vincular jugador', exact: true }).click()
  await expect(card.getByText('Jugador: Arin', { exact: true })).toBeVisible()
  await expect(more).toBeFocused()
  await characterAction(page, 'Arin', 'Desvincular jugador')
  await page.getByRole('dialog').getByRole('button', { name: 'Confirmar', exact: true }).click()
  await expect(card.getByText('Sin jugador', { exact: true })).toBeVisible()
  await expect(more).toBeFocused()
  await expect(page.getByRole('button', { name: 'Nuevo personaje', exact: true })).toBeVisible()
  await expect(page.getByText('CAMPAÑA ACTUAL')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Volver a mi cuenta', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Invitar jugador', exact: true })).toHaveCount(0)
  // A single Player enters the preview directly; the line under the header says so.
  await askPlayerView(page)
  await expect(page.getByRole('status').filter({ hasText: 'Ves lo que ve Arin' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Nuevo personaje', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /Más acciones para/ })).toHaveCount(0)
  await expect(page.getByText('Este jugador todavía no tiene personaje.')).toBeVisible()
  await capture(page, info.outputPath('player-preview.png'))
  expect(f.calls.filter((c) => c.method === 'change_campaign_member')).toHaveLength(0)
  await leavePlayerView(page)
  await expect(page.getByRole('button', { name: 'Más acciones para Arin' })).toBeVisible()
})

test('long account email stays within the viewport and supports keyboard dismissal', async ({
  page,
}) => {
  await identityFixture(page)
  const email = 'alexander.adventurer.with.a.long.address@example.com'
  await page.addInitScript((email) => {
    const key = 'sb-rytta-test-auth-token'
    const value = JSON.parse(localStorage.getItem(key)!)
    value.user.email = email
    localStorage.setItem(key, JSON.stringify(value))
  }, email)
  await page.goto('./')
  await page.addStyleTag({ content: 'html { font-size: 150%; }' })
  const account = page.getByRole('button', { name: new RegExp(`Sesión de ${email}`) })
  await account.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Mis campañas', exact: true })).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const bounds = await page.getByRole('menu').boundingBox()
  expect(bounds!.width).toBeLessThanOrEqual((await page.viewportSize())!.width)
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await page.keyboard.press('Escape')
  await expect(account).toBeFocused()
})

test('localhost sends all REST reads and RPC writes to the PRE schema', async ({ page }) => {
  const profiles: { method: string; schema: string | undefined }[] = []
  page.on('request', (request) => {
    if (request.url().includes('/rest/v1/'))
      profiles.push({
        method: request.method(),
        schema:
          request.headers()[request.method() === 'GET' ? 'accept-profile' : 'content-profile'],
      })
  })
  await identityFixture(page)
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(page.getByRole('heading', { name: 'Arin', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Nuevo personaje', exact: true }).click()
  await page.getByLabel('Nombre del personaje').fill('PRE only')
  await page
    .getByRole('dialog')
    .getByRole('button', { name: 'Crear personaje', exact: true })
    .click()
  await expect(page.getByRole('heading', { name: 'PRE only', exact: true })).toBeVisible()
  expect(profiles.some((p) => p.method === 'GET')).toBe(true)
  expect(profiles.some((p) => p.method === 'POST')).toBe(true)
  expect(profiles.every((p) => p.schema === 'pre')).toBe(true)
})

test('RYT-025 navigation and exhaustion track adapt to phones and laptops', async ({
  page,
}, info) => {
  await identityFixture(page)
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(page.getByRole('heading', { name: 'Arin', exact: true })).toBeVisible()
  const phone = (page.viewportSize()?.width ?? 1024) < 768
  const nav = page.getByRole('navigation', { name: 'Navegación principal' })
  await expect(nav).toHaveCount(1)
  if (phone) {
    await expect(page.locator('.bottom-nav')).toBeVisible()
    await expect(page.locator('.nav-tabs-row')).toBeHidden()
    const box = await page.locator('.bottom-nav').boundingBox()
    expect(box!.y + box!.height).toBeCloseTo(page.viewportSize()!.height, 0)
  } else {
    await expect(page.locator('.bottom-nav')).toBeHidden()
    // A single row of reachable modules; planned modules are not navigation items.
    const row = await page.locator('.nav-tabs').boundingBox()
    expect(row!.height).toBeLessThan(80)
  }
  await expect(nav.getByText('Atlas', { exact: false })).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Grupo', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  )
  const arin = await unfold(page, 'Arin')
  await arin
    .getByRole('button', { name: '2 · Subir cansancio a nivel 2 · Arin', exact: true })
    .click()
  await expect(arin.locator('.exhaustion-pip[data-filled]')).toHaveCount(2)
  // RYT-097: the current top pip says that pressing it steps down one level.
  const top = arin.locator('.exhaustion-pip').nth(1)
  await expect(top).toHaveText('2')
  await expect(top).toHaveAccessibleName('2 · Bajar cansancio a nivel 1 · Arin')
  await expect(top).toHaveAttribute('title', 'Bajar cansancio a nivel 1')
  await expect(arin.locator('.exhaustion-pip').nth(2)).toHaveAccessibleName(
    '3 · Subir cansancio a nivel 3 · Arin',
  )
  await top.click()
  await expect(arin.locator('.exhaustion-pip[data-filled]')).toHaveCount(1)
  await capture(page, info.outputPath('ryt-025-party.png'))
})

test('RYT-025 keyboard focus stays on steppers, preview switch and More drawer choices', async ({
  page,
}) => {
  await identityFixture(page)
  await page.goto(`./campaign/${campaignId}/party`)
  const arin = await unfold(page, 'Arin')
  const gold = arin.getByRole('button', { name: /Editar oro de Arin/ })
  await gold.focus()
  await page.keyboard.press('Enter')
  await page.getByRole('textbox', { name: 'Oro', exact: true }).fill('2600')
  await page.keyboard.press('Enter')
  await expect(gold).toContainText('2600')
  await expect(gold).toBeFocused()
  await page.keyboard.press('Enter')
  await page.getByRole('textbox', { name: 'Oro', exact: true }).fill('27')
  await page.keyboard.press('Escape')
  await expect(gold).toContainText('2600')
  await expect(gold).toBeFocused()
  // The pip's name follows the level it would set next, so hold it by position.
  const pip = arin.locator('.exhaustion-pip').first()
  await expect(pip).toHaveAccessibleName('1 · Subir cansancio a nivel 1 · Arin')
  await pip.focus()
  await page.keyboard.press('Space')
  await expect(arin.locator('.exhaustion-pip[data-filled]')).toHaveCount(1)
  await expect(pip).toBeFocused()
  await expect(pip).toHaveAccessibleName('1 · Bajar cansancio a nivel 0 · Arin')

  // Entering gives focus to the way back; leaving returns it to the profile button.
  await profileMenu(page).focus()
  await page.keyboard.press('Enter')
  await page.getByRole('menuitem', { name: 'Ver como jugador' }).focus()
  await page.keyboard.press('Enter')
  await settlePlayerView(page)
  await expect(wayBack(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(playerLine(page)).toHaveCount(0)
  await expect(profileMenu(page)).toBeFocused()

  // RYT-035: planned modules cannot be enabled, so they never reach Player navigation.
  await page.goto(`./campaign/${campaignId}/members?panel=modules`)
  await expect(page.getByRole('region', { name: 'Módulos activos', exact: true })).toBeVisible()
  // RYT-007: combat is implemented, so the DM can enable it like shops.
  // RYT-006: quests shipped too.
  for (const module of ['Tiendas', 'Combate', 'Misiones'])
    await expect(
      page.getByRole('switch', { name: `${module}: visible para jugadores` }),
    ).toBeEnabled()
  // RYT-112: modules that have not shipped are not listed at all, so they cannot be switched on.
  for (const module of ['Atlas', 'Bastión'])
    await expect(
      page.getByRole('switch', { name: `${module}: visible para jugadores` }),
    ).toHaveCount(0)
})

test('RYT-035 a planned module enabled by an old campaign row is not a destination', async ({
  page,
}) => {
  await identityFixture(page, { player: true, modules: ['party', 'quests', 'atlas', 'combat'] })
  await page.goto(`./campaign/${campaignId}/party`)
  const nav = page.getByRole('navigation', { name: /principal|Main/i }).first()
  await expect(nav.getByRole('link', { name: 'Grupo' })).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'Atlas' })).toHaveCount(0)
  // RYT-006: quests shipped, so an enabled quests module is a destination.
  await expect(nav.getByRole('link', { name: 'Misiones' })).toHaveCount(1)
  // RYT-007: an enabled, implemented module is a destination.
  await expect(nav.getByRole('link', { name: 'Combate' })).toHaveCount(1)
})

/** RYT-031: evidence screenshots (390px phone, 820px tablet) only when RYT_EVIDENCE is set. */
async function evidence(page: Page, project: string, name: string, fullPage = true) {
  const size =
    project === 'identity-mobile' ? 'mobile' : project === 'identity-tablet' ? 'tablet' : null
  if (size && process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `docs/evidence/RYT-031/${name}-${size}.png`, fullPage })
}
async function axeAndTargets(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await expectTouchTargets(page, 'main button:visible, [role="dialog"] button:visible')
}

test('RYT-135 a teammate concentration is shown in the party plates only where conditions are', async ({
  page,
}) => {
  const f = await identityFixture(page, { player: true, party: true, sheet: 'complete' })
  f.vitalsOf(characterId)!.concentration = 'Orientación'
  f.vitalsOf(beaId)!.concentration = 'Bendición de la hoguera'
  f.vitalsOf(catoId)!.concentration = 'Sanar'
  const overview = page.waitForResponse('**/rest/v1/rpc/get_party_overview')
  await page.goto(`./campaign/${campaignId}/party`)
  const party = page.getByRole('region', { name: 'Compañeros', exact: true })
  const bea = party.getByRole('article', { name: 'Bea' })
  await expect(bea.getByText('Concentración: Bendición de la hoguera')).toBeVisible()
  const own = page.getByRole('article', { name: 'Arin', exact: true })
  await expect(own.getByText('Concentración: Orientación')).toBeVisible()
  // The teammate the DM does not share shows nothing, and the name never reaches the page.
  const cato = party.getByRole('article', { name: 'Cato' })
  await expect(cato).toContainText('Estado no compartido')
  await expect(cato.getByText('Concentración')).toHaveCount(0)
  const rows = (await (await overview).json()) as { name: string; concentration: string | null }[]
  expect(rows.find((row) => row.name === 'Cato')!.concentration).toBeNull()
  expect(await page.content()).not.toContain('Sanar')
  await axeAndTargets(page)
})

test('RYT-031/097 Player sees teammates; live state only for those the DM shares', async ({
  page,
}, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const f = await identityFixture(page, { player: true, party: true, sheet: 'complete' })
  const overview = page.waitForResponse('**/rest/v1/rpc/get_party_overview')
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(page.getByRole('heading', { name: 'Arin', exact: true })).toBeVisible()
  // The own plate leads with HP, AC, exhaustion and the purse.
  const own = page.getByRole('article', { name: 'Arin', exact: true })
  await expect(
    own.getByRole('img', { name: '30 de 38 puntos de golpe, +5 temporales' }),
  ).toBeVisible()
  await expect(own.getByRole('img', { name: 'Clase de armadura 14' })).toBeVisible()
  await expect(own.getByRole('img', { name: 'Cansancio: nivel 0 de 6' })).toBeVisible()
  await expect(own.locator('.party-ledger')).toContainText('Agua3')
  const party = page.getByRole('region', { name: 'Compañeros', exact: true })
  await expect(party).toBeVisible()
  const bea = party.getByRole('article', { name: 'Bea' })
  await expect(bea).toBeVisible()
  await expect(bea.getByText('/24', { exact: true })).toBeVisible()
  await expect(
    bea.getByRole('img', { name: '9 de 24 puntos de golpe, +3 temporales' }),
  ).toBeVisible()
  await expect(bea.getByRole('img', { name: 'Clase de armadura 16' })).toBeVisible()
  await expect(bea.getByRole('img', { name: 'Cansancio: nivel 2 de 6' })).toBeVisible()
  await expect(bea.getByRole('list', { name: 'Estados de Bea' })).toContainText('Envenenado')
  await expect(bea.locator('.party-mate-band')).toBeVisible()
  // RYT-097: an unshared teammate shows who they are and no live state; none reaches the page.
  const cato = party.getByRole('article', { name: 'Cato' })
  await expect(cato).toContainText('Bardo de nivel 5')
  await expect(cato).toContainText('Estado no compartido')
  await expect(cato.getByRole('img')).toHaveCount(0)
  await expect(cato.getByRole('list')).toHaveCount(0)
  await expect(cato.locator('.party-mate-band')).toHaveCount(0)
  const row = ((await (await overview).json()) as { name: string }[]).find(
    (member) => member.name === 'Cato',
  )
  expect(row).toMatchObject({
    shares_live: false,
    current_hp: null,
    max_hp: null,
    temp_hp: null,
    armor_class: null,
    exhaustion: null,
    conditions: null,
  })
  // The own plate keeps resources; teammates never show gold, water or rations.
  await expect(party.getByText('777')).toHaveCount(0)
  await expect(party.getByText('555')).toHaveCount(0)
  expect(f.calls.some((c) => c.method === 'get_party_overview')).toBe(true)
  await axeAndTargets(page)
  await evidence(page, info.project.name, 'party-player')
  // Polls while visible: the overview is requested again after ~10s.
  const before = f.calls.filter((c) => c.method === 'get_party_overview').length
  await expect
    .poll(() => f.calls.filter((c) => c.method === 'get_party_overview').length, {
      timeout: 15_000,
    })
    .toBeGreaterThan(before)
  expect(errors).toEqual([])
})

test('RYT-031 DM toggles live sharing per character with a labelled 44px control', async ({
  page,
}, info) => {
  const f = await identityFixture(page, { party: true, sheet: 'complete' })
  await page.goto(`./campaign/${campaignId}/party`)
  await unfold(page, 'Cato')
  await unfold(page, 'Bea')
  // RYT-035: a labelled switch ("En vivo") instead of an icon-only toggle.
  const cato = page.getByRole('switch', { name: 'En vivo · Cato', exact: true })
  await expect(cato).not.toBeChecked()
  const bea = page.getByRole('switch', { name: 'En vivo · Bea', exact: true })
  await expect(bea).toBeChecked()
  await bea.focus()
  await page.keyboard.press('Space')
  await expect(bea).not.toBeChecked()
  await expect(bea).toBeFocused()
  // The switch reflects the pending value at once; the RPC is recorded when the request lands.
  await expect
    .poll(() => f.calls.filter((c) => c.method === 'set_character_live_sharing').at(-1)?.body)
    .toEqual({ target_campaign: campaignId, target_character: expect.any(String), enabled: false })
  await cato.click({ force: true })
  await expect(cato).toBeChecked()
  const box = await page
    .getByRole('article', { name: 'Cato', exact: true })
    .locator('.live-share-toggle')
    .boundingBox()
  expect(box!.height).toBeGreaterThanOrEqual(44)
  await axeAndTargets(page)
  await evidence(page, info.project.name, 'party-dm')
})

test('RYT-031 DM opens the per-character history from the sheet; Players do not get it', async ({
  page,
}, info) => {
  await identityFixture(page, { party: true, sheet: 'complete' })
  await page.goto(`./campaign/${campaignId}/party`)
  await unfold(page, 'Arin')
  // Navigating before the toggle's request answers would drop it, and its history entry with it.
  const shared = page.waitForResponse((response) =>
    response.url().includes('/rpc/set_character_live_sharing'),
  )
  await page.getByRole('switch', { name: 'En vivo · Arin', exact: true }).click({ force: true })
  await shared
  await page.goto(`./campaign/${campaignId}/party/${characterId}`)
  // RYT-070 moved the per-character history into the sheet's History block.
  const open = page.getByRole('button', { name: /^Historial/ })
  await open.click()
  const drawer = page.getByRole('dialog', { name: 'Historial' })
  await expect(drawer).toBeVisible()
  await expect(drawer.getByText('Oro: 15 → 25', { exact: true })).toBeVisible()
  await expect(drawer.getByText('Visible al grupo: no', { exact: true })).toBeVisible()
  await expect(drawer.getByText('Bea', { exact: true })).toHaveCount(0)
  await axeAndTargets(page)
  await evidence(page, info.project.name, 'sheet-history', false)
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await expect(open).toBeFocused()
})

test('RYT-070 the assigned Player also reads the history of their sheet', async ({ page }) => {
  await identityFixture(page, { player: true, party: true, sheet: 'complete' })
  await page.goto(`./campaign/${campaignId}/party/${characterId}`)
  await expect(page.getByRole('heading', { name: 'Arin', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: /^Historial/ }).click()
  await expect(page.getByRole('dialog', { name: 'Historial' })).toContainText('Solo lectura')
})

test('RYT-097 the DM creates from the head and changes counters on the line', async ({
  page,
}, info) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const f = await identityFixture(page, { party: true, sheet: 'complete' })
  await page.goto(`./campaign/${campaignId}/party`)
  const create = page.getByRole('button', { name: 'Nuevo personaje', exact: true })
  await expect(create).toHaveText('Personaje')
  await expect(page.locator('.party-new-card')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Proponer un trueque' })).toHaveCount(0)
  await create.click()
  await expect(page.getByLabel('Nombre del personaje')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(create).toBeFocused()
  // RYT-262: the closed line says the exhaustion there is, and nothing where there is none.
  const tired = page.locator('.party-line-mark[data-kind="exhaustion"]')
  await expect(tired).toHaveText(['Cansancio 2'])
  const bea = await unfold(page, 'Bea')
  await expect(bea.getByText('Jugador: Bea P.', { exact: true })).toBeVisible()
  await expect(
    bea.getByRole('img', { name: '9 de 24 puntos de golpe, +3 temporales' }),
  ).toBeVisible()
  await expect(bea.getByRole('img', { name: 'Clase de armadura 16' })).toBeVisible()
  // Water, rations and exhaustion change on the line through the resource RPC.
  await bea.getByRole('button', { name: 'Aumentar Raciones de agua · Bea', exact: true }).click()
  await expect(bea.locator('.party-counter[data-kind="water_units"]')).toContainText('10')
  await bea.getByRole('button', { name: 'Reducir Raciones de comida · Bea', exact: true }).click()
  await expect(bea.locator('.party-counter[data-kind="rations"]')).toContainText('7')
  await bea
    .getByRole('button', { name: '3 · Subir cansancio a nivel 3 · Bea', exact: true })
    .click()
  await expect(bea.locator('.exhaustion-pip[data-filled]')).toHaveCount(3)
  await expect(tired).toHaveText(['Cansancio 3'])
  await expect
    .poll(() => f.calls.filter((c) => c.method === 'set_character_resources').length)
    .toBe(3)
  await axeAndTargets(page)
  await capture(page, info.outputPath('ryt-097-dm.png'))
  await bea.getByRole('link', { name: 'Abrir la ficha de Bea', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Bea', level: 1 })).toBeVisible()
  expect(errors).toEqual([])
})

/** Five characters of the DM: Arin and Maren are unfinished sheets, Bea has five conditions and
 * Cato shares nothing. */
async function fiveCharacters(page: Page) {
  const f = await identityFixture(page, { party: true, free: ['Oriol', 'Maren'] })
  f.vitalsOf(beaId)!.conditions = ['poisoned', 'prone', 'restrained', 'stunned', 'blinded']
  f.vitalsOf(catoId)!.concentration = 'Sanar'
  f.vitalsOf(catoId)!.conditions = ['charmed']
  return f
}

test('RYT-262 the DM reads five characters on one phone screen, shared or not', async ({
  page,
}) => {
  await fiveCharacters(page)
  await page.goto(`./campaign/${campaignId}/party`)
  const line = (name: string) => page.getByRole('article', { name, exact: true })
  await expect(line('Bea').getByRole('list', { name: 'Estados de Bea' })).toBeVisible()
  await expect(line('Bea')).toContainText('+2')
  await expect(
    line('Bea').getByRole('img', { name: '9 de 24 puntos de golpe, +3 temporales' }),
  ).toBeVisible()
  // Cato shares nothing with the party; the DM still reads it.
  await expect(line('Cato')).toContainText('Concentración: Sanar')
  await expect(line('Cato').getByRole('list')).toContainText('Hechizado')
  // A draft says so in place of the life, and finishing it needs no unfolding.
  await expect(line('Maren')).toContainText('Ficha sin terminar')
  await expect(line('Maren').getByRole('button', { name: 'Terminar ficha' })).toBeVisible()
  await expect(page.locator('.party-line-panel:visible')).toHaveCount(0)
  const wide = page.viewportSize()!.width >= 768
  await expect(line('Bea').locator('.party-line-values')).toBeVisible({ visible: wide })
  const bar = page.locator('.bottom-nav')
  const end = (await bar.isVisible()) ? (await bar.boundingBox())!.y : page.viewportSize()!.height
  const last = (await page.locator('.party-line').last().boundingBox())!
  expect(await page.evaluate(() => scrollY)).toBe(0)
  expect(last.y + last.height).toBeLessThanOrEqual(end)
  await axeAndTargets(page)
})

test('RYT-262 several lines stay open while the party polls, by touch and by keyboard', async ({
  page,
}) => {
  const f = await fiveCharacters(page)
  await page.goto(`./campaign/${campaignId}/party`)
  const toggle = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(toggle('Arin')).toHaveAttribute('aria-expanded', 'false')
  // The whole line is the press area, not only the name.
  const cato = page.getByRole('article', { name: 'Cato', exact: true })
  await cato.getByRole('img', { name: /Clase de armadura/ }).click({ force: true })
  await expect(toggle('Cato')).toHaveAttribute('aria-expanded', 'true')
  await toggle('Bea').focus()
  await page.keyboard.press('Enter')
  await expect(toggle('Bea')).toHaveAttribute('aria-expanded', 'true')
  await expect(toggle('Bea')).toBeFocused()
  // An open line names every condition.
  await expect(
    page.getByRole('list', { name: 'Estados de Bea' }).getByRole('listitem'),
  ).toHaveCount(5)
  const polls = () => f.calls.filter((call) => call.method === 'get_party_overview').length
  const before = polls()
  await expect.poll(polls, { timeout: 15_000 }).toBeGreaterThan(before)
  await expect(page.locator('.party-line-panel:visible')).toHaveCount(2)
  // The page can be longer than the screen now, and the last line opens into sight.
  await toggle('Maren').click()
  const panel = page
    .getByRole('article', { name: 'Maren', exact: true })
    .locator('.party-line-panel')
  const bar = page.locator('.bottom-nav')
  await expect
    .poll(async () => {
      const box = (await panel.boundingBox())!
      const end = (await bar.isVisible())
        ? (await bar.boundingBox())!.y
        : page.viewportSize()!.height
      return box.height > 100 && box.y + box.height <= end + 1
    })
    .toBe(true)
  await axeAndTargets(page)
  // Closed, nothing of what was unfolded takes the focus: the name, the line's menu, the next name.
  await toggle('Bea').press('Space')
  await expect(toggle('Bea')).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Más acciones para Bea' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(toggle('Cato')).toBeFocused()
  await expect(page.getByRole('switch', { name: 'En vivo · Cato' })).toBeVisible()
})

for (const theme of ['parchment', 'wizard', 'sorcerer'] as const)
  test(`RYT-262 axe is clean on the DM's lines in ${theme} at 150% text`, async ({
    page,
  }, info) => {
    limitMatrix(info, theme === 'parchment')
    await page.addInitScript((id) => localStorage.setItem('rytta-theme', id), theme)
    await fiveCharacters(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`./campaign/${campaignId}/party`)
    await unfold(page, 'Bea')
    await axeAndTargets(page)
    await page.addStyleTag({ content: 'html { font-size: 150%; }' })
    await axeAndTargets(page)
  })

test('RYT-262 an open line opens the portrait viewer; a closed one is a single press area', async ({
  page,
}) => {
  await identityFixture(page, { party: true, sheet: 'complete' })
  await page.route('**/rest/v1/rpc/list_character_portraits', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([{ character_id: beaId, portrait_path: `${campaignId}/${beaId}.png` }]),
    }),
  )
  await page.goto(`./campaign/${campaignId}/party`)
  const bea = page.getByRole('article', { name: 'Bea', exact: true })
  const portrait = bea.getByRole('button', { name: 'Ver el retrato de Bea', exact: true })
  await expect(bea.locator('.portrait-plate-open')).toBeVisible()
  await expect(bea.locator('.party-line-face')).toHaveAttribute('inert')
  await bea.locator('.portrait-plate-open').click({ force: true })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(bea.getByRole('button', { name: 'Bea', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  )
  await expect(bea.locator('.party-line-face')).not.toHaveAttribute('inert')
  await portrait.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(portrait).toBeFocused()
})

test('RYT-262 a change that fails after its line is closed still says so', async ({ page }) => {
  await identityFixture(page, { party: true, sheet: 'complete' })
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  for (const method of ['set_character_live_sharing', 'set_character_resources'])
    await page.route(`**/rest/v1/rpc/${method}`, async (route) => {
      await held
      await route.fulfill({ status: 500, json: { message: 'boom' } })
    })
  await page.goto(`./campaign/${campaignId}/party`)
  const bea = await unfold(page, 'Bea')
  await bea.getByRole('button', { name: 'Aumentar Raciones de agua · Bea', exact: true }).click()
  await bea.getByRole('switch', { name: 'En vivo · Bea' }).press('Space')
  await bea.getByRole('button', { name: 'Bea', exact: true }).click()
  await expect(bea.locator('.party-line-panel')).toBeHidden()
  release()
  await expect(page.getByRole('alert')).toHaveCount(2)
  await expect(
    page.getByRole('alert').filter({ hasText: 'No se pudo cambiar la visibilidad' }),
  ).toBeVisible()
})

test('RYT-097 a teammate portrait opens the viewer and Escape returns to it', async ({ page }) => {
  await identityFixture(page, { player: true, party: true, sheet: 'complete' })
  await page.route('**/rest/v1/rpc/list_character_portraits', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([
        { character_id: beaId, portrait_path: `${campaignId}/${beaId}.png` },
        { character_id: characterId, portrait_path: `${campaignId}/${characterId}.png` },
      ]),
    }),
  )
  await page.goto(`./campaign/${campaignId}/party`)
  const bea = page.getByRole('article', { name: 'Bea' })
  const portrait = bea.getByRole('button', { name: 'Ver el retrato de Bea', exact: true })
  await portrait.click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(portrait).toBeFocused()
  // The own plate's portrait opens the same viewer; keyboard order is portrait, then actions.
  const own = page.getByRole('article', { name: 'Arin', exact: true })
  const mine = own.getByRole('button', { name: 'Ver el retrato de Arin', exact: true })
  await mine.focus()
  await page.keyboard.press('Tab')
  await expect(own.getByRole('link', { name: 'Ver ficha' })).toBeFocused()
  await mine.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(mine).toBeFocused()
})

for (const theme of ['default', 'parchment', 'wizard'] as const)
  for (const percent of [100, 150])
    test(`RYT-135 axe is clean on the party plates with a concentration in ${theme} at ${percent}% text`, async ({
      page,
    }, info) => {
      limitMatrix(info, theme === 'default' && percent === 100)
      await page.addInitScript((id) => localStorage.setItem('rytta-theme', id), theme)
      const f = await identityFixture(page, { player: true, party: true, sheet: 'complete' })
      f.vitalsOf(characterId)!.concentration = 'Orientación'
      f.vitalsOf(beaId)!.concentration = 'Bendición de la hoguera con un nombre muy largo'
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto(`./campaign/${campaignId}/party`)
      await page.addStyleTag({ content: `html { font-size: ${percent}%; }` })
      await expect(page.getByText('Concentración: Orientación')).toBeVisible()
      await axeAndTargets(page)
      if (process.env.RYT_EVIDENCE && theme === 'default')
        await page.screenshot({
          path: `docs/evidence/ui-review/ryt-135/party-concentration-${percent}-${info.project.name === 'identity-mobile' ? '390' : '820'}.png`,
        })
    })

// RYT-260 (A-1, WCAG 2.5.3): what a control shows is in its name, on the main screens of each role.
const modules = ['party', 'combat', 'inventory', 'shops', 'quests', 'chronicles']
for (const [role, screens] of [
  ['player', ['', '/party', `/party/${characterId}`, '/inventory', '/shops', '/combat']],
  [
    'dm',
    [
      '/members',
      ...['bestiary', 'items', 'members', 'dice', 'modules', 'audit'].map(
        (panel) => `/members?panel=${panel}`,
      ),
      `/party/${characterId}`,
      '/party',
      '/shops',
      '/inventory',
    ],
  ],
] as const)
  test(`RYT-260 the controls of the main screens are named with the words they show (${role})`, async ({
    page,
  }) => {
    test.setTimeout(120_000)
    const fixture = await identityFixture(page, {
      player: role === 'player',
      party: true,
      sheet: 'complete',
      inventory: true,
      modules,
    })
    await shopsFixture(page, fixture)
    await combatServer().install(page)
    for (const screen of screens)
      await test.step(screen || 'home', async () => {
        await page.goto(`./campaign/${campaignId}${screen}`)
        await expect(
          page.locator('#main-content').getByRole('heading').filter({ visible: true }).first(),
        ).toBeVisible()
        await page.waitForLoadState('networkidle')
        // RYT-262: an open line of the DM's party has more controls than a closed one.
        if (role === 'dm' && screen === '/party') await unfold(page, 'Bea')
        await expectNamesHoldText(page, '#main-content')
      })
  })
