import { test, expect, type Locator, type Page, type TestInfo } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { mkdirSync } from 'node:fs'
import {
  campaignId,
  dmId,
  identityFixture,
  passwordFixture,
  playerId,
} from './fixtures/identity.ts'
import { expectTouchTargets } from './fixtures/audit.ts'
import { realtimeFixture } from './fixtures/realtime.ts'
import { tableJoinServer, type TableJoinOptions } from './fixtures/table-join.ts'

// RYT-245, the Player's side: a table link or a typed code, the confirmation (I3 A), the wait for
// the DM (I6 B) and every outcome. The DM's decisions are made on the shared fixture server.

const tableName = 'La Torre de Ceniza'
const link = './unirse/K7M2QX'
const evidence = 'docs/evidence/ui-review/ryt-245'

async function setup(
  page: Page,
  options: Partial<TableJoinOptions> & { signedIn?: boolean; realtime?: boolean } = {},
) {
  const { signedIn, realtime: live = true, ...table } = options
  const fixture = await identityFixture(page, { player: true, signedIn, campaignName: tableName })
  const realtime = live ? await realtimeFixture(page) : undefined
  const server = tableJoinServer({
    campaignId,
    campaignName: tableName,
    playerId,
    dmId,
    ...table,
  })
  server.install(page, realtime)
  return { fixture, server, realtime }
}

/** Axe (WCAG 2.1 AA), 44px targets inside `scope`, no sideways scroll, and the review capture. */
async function audit(
  page: Page,
  info: TestInfo,
  name: string,
  scope: Locator = page.locator('main'),
  size = info.project.name.replace('identity-', ''),
) {
  await expectTouchTargets(scope, 'a:visible, button:visible, input:visible')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(axe.violations).toEqual([])
  // This spec's own review captures: RYT_245_CAPTURE (RYT_CAPTURE also writes them).
  if (process.env.RYT_CAPTURE || process.env.RYT_245_CAPTURE) {
    mkdirSync(evidence, { recursive: true })
    await page.screenshot({ path: `${evidence}/${name}-${size}.png`, fullPage: true })
  }
}

const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name })

async function signInWithEmail(page: Page) {
  await page.getByRole('button', { name: 'Continuar con email' }).click()
  const sheet = page.getByRole('dialog', { name: 'Entrar con email' })
  await sheet.getByRole('textbox', { name: 'Email' }).fill('player@example.com')
  await sheet.getByRole('textbox', { name: 'Contraseña', exact: true }).fill(passwordFixture)
  await sheet.getByRole('button', { name: 'Entrar', exact: true }).click()
}

const settle = (dialog: Locator) =>
  dialog.evaluate((element) =>
    Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)),
  )

test('RYT-245 a table link signed out: email sign-in, confirm, wait, the DM accepts, inside', async ({
  page,
}, info) => {
  const { server } = await setup(page, { signedIn: false })
  await page.goto(link)
  // The sign-in page keeps the address and says why the visitor is here.
  await expect(page.getByText('Inicia sesión para unirte a la mesa.')).toBeVisible()
  await audit(page, info, 'sign-in', page.locator('.landing-plate'))
  await signInWithEmail(page)

  // I3 A: the table, who invites, who is already in; the address is the same link.
  await expect(heading(page, tableName)).toBeVisible()
  await expect(page).toHaveURL(/\/unirse\/K7M2QX$/)
  await expect(page.getByText('Te invita Enric')).toBeVisible()
  await expect(page.getByText('Enric, Marta e Iván ya están dentro')).toBeVisible()
  await expect(page.getByText('Entras cuando Enric te deje pasar')).toBeVisible()
  const join = page.getByRole('button', { name: 'Unirme a la mesa' })
  // One filled action: "Ahora no" is quiet.
  await expect(page.getByRole('link', { name: 'Ahora no' })).toHaveAttribute(
    'data-variant',
    'subtle',
  )
  await audit(page, info, 'confirm')
  expect(server.calls.filter((call) => call.method === 'preview_campaign_join')).toHaveLength(1)

  // Keyboard: the request goes out with Enter, and the waiting heading takes focus.
  await join.focus()
  await page.keyboard.press('Enter')
  const waiting = heading(page, 'Esperando a que Enric te deje pasar')
  await expect(waiting).toBeFocused()
  await expect(page.getByText(`En cuanto acepte, entras en ${tableName}.`)).toBeVisible()
  await audit(page, info, 'waiting')
  expect(server.calls.filter((call) => call.method === 'request_campaign_join')).toHaveLength(1)

  // The DM accepts: the signal arrives live (the poll is a minute away) and the Player is inside.
  server.accept()
  await expect(page).toHaveURL(new RegExp(`/campaign/${campaignId}`))
  await expect(page.getByText('Esta campaña no está disponible para tu cuenta.')).toHaveCount(0)
  await expect(page.getByText(tableName).first()).toBeVisible()
})

test('RYT-245 a sign-up keeps the table link through the confirmation email in another tab', async ({
  page,
  context,
}) => {
  await setup(page, { signedIn: false })
  await page.goto(link)
  await page.getByRole('button', { name: 'Continuar con email' }).click()
  const sheet = page.getByRole('dialog', { name: 'Entrar con email' })
  await sheet.getByRole('textbox', { name: 'Email' }).fill('nueva@example.com')
  await sheet.getByRole('button', { name: 'Crear una' }).click()
  const create = page.getByRole('dialog', { name: 'Crear cuenta' })
  await create.getByRole('textbox', { name: 'Contraseña', exact: true }).fill('una frase larga')
  await create.getByRole('button', { name: 'Crear cuenta', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Revisa tu correo' })).toBeVisible()
  // The table link outlives this tab (24 h in localStorage, shared by every tab).
  expect(
    JSON.parse((await page.evaluate(() => localStorage.getItem('rytta-join-return'))) ?? '{}'),
  ).toMatchObject({ route: '/unirse/K7M2QX' })

  // The confirmation link opens in a new tab on the home address and returns to the table.
  const confirmed = await context.newPage()
  await setup(confirmed, { signedIn: false })
  await confirmed.goto('./?code=fixture-code&auth=confirmed')
  await expect(heading(confirmed, tableName)).toBeVisible()
  await expect(confirmed).toHaveURL(/\/unirse\/K7M2QX$/)
})

test('RYT-245 a code typed in My campaigns: the sheet, paste, Escape, Back and Enter', async ({
  page,
}, info) => {
  await setup(page)
  await page.goto('./')
  const row = page.getByRole('button', { name: 'Unirse con un código' })
  await expect(row).toBeVisible()
  await audit(page, info, 'hub-row', row)
  const sheet = page.getByRole('dialog', { name: 'Unirse con un código' })
  const box = (n: number) => sheet.getByRole('textbox', { name: `Carácter ${n} de 6` })

  // Escape closes the sheet and focus returns to the row.
  await row.click()
  await expect(box(1)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(row).toBeFocused()

  // Back closes the sheet and the page stays.
  await row.click()
  await expect(sheet).toBeVisible()
  await page.goBack()
  await expect(sheet).toBeHidden()
  await expect(heading(page, 'Mis campañas')).toBeVisible()

  // A short code is refused in place; the next empty box takes focus.
  await row.press('Enter')
  await expect(box(1)).toBeFocused()
  await page.keyboard.type('k7m')
  await expect(box(1)).toHaveValue('K')
  await expect(box(4)).toBeFocused()
  await sheet.getByRole('button', { name: 'Unirme', exact: true }).click()
  await expect(sheet.getByRole('alert')).toHaveText('El código tiene seis caracteres.')
  await expect(box(4)).toBeFocused()
  // Look-alikes are not part of the alphabet: an O is not taken.
  await page.keyboard.type('O')
  await expect(box(4)).toHaveValue('')

  // Pasting the code as the DM said it fills every box.
  await box(1).evaluate((input, text) => {
    const data = new DataTransfer()
    data.setData('text/plain', text)
    input.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
    )
  }, 'k7m-2qx')
  await expect(box(6)).toHaveValue('X')
  await expect(box(6)).toBeFocused()
  await settle(sheet)
  await audit(page, info, 'sheet', sheet)
  await page.keyboard.press('Enter')
  await expect(sheet).toBeHidden()
  await expect(page).toHaveURL(/\/unirse\/K7M2QX$/)
  await expect(heading(page, tableName)).toBeVisible()
})

test('RYT-245 the DM refuses: no asking again until the code changes', async ({ page }, info) => {
  // Without realtime the waiting screen polls every 5 s.
  const { server } = await setup(page, { realtime: false })
  await page.goto(link)
  await page.getByRole('button', { name: 'Unirme a la mesa' }).click()
  await expect(heading(page, 'Esperando a que Enric te deje pasar')).toBeVisible()
  server.refuse()
  await expect(heading(page, 'No puedes entrar en esta mesa')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: /Unirme/ })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Ir a Mis campañas' })).toBeVisible()
  await audit(page, info, 'refused')
  // Opening the link again tells the same; nothing new is sent.
  await page.reload()
  await expect(heading(page, 'No puedes entrar en esta mesa')).toBeVisible()
  expect(server.calls.filter((call) => call.method === 'request_campaign_join')).toHaveLength(1)
})

test('RYT-245 a wrong code, a cut link and the attempt limit', async ({ page }, info) => {
  const { server } = await setup(page, { failuresPerHour: 3 })
  await page.goto('./unirse/ABCDEF')
  await expect(heading(page, 'Ese código no lleva a ninguna mesa')).toBeVisible()
  await audit(page, info, 'unknown')
  await page.getByRole('link', { name: 'Escribir otro código' }).click()
  await expect(heading(page, 'Únete a una mesa')).toBeVisible()
  await audit(page, info, 'entry')

  // A cut link is never sent: the boxes keep what is valid and say what is wrong.
  const sent = server.calls.length
  await page.goto('./unirse/K7M')
  await expect(page.getByRole('alert')).toHaveText(
    'Este enlace no trae un código válido. Escríbelo aquí.',
  )
  await expect(page.getByRole('textbox', { name: 'Carácter 3 de 6' })).toHaveValue('M')
  await audit(page, info, 'malformed')
  expect(server.calls).toHaveLength(sent)

  for (const wrong of ['ABCDEG', 'ABCDEH']) {
    await page.goto(`./unirse/${wrong}`)
    await expect(heading(page, 'Ese código no lleva a ninguna mesa')).toBeVisible()
  }
  expect(server.failures()).toBe(3)
  // The limit holds even for the right code.
  await page.goto(link)
  await expect(heading(page, 'Demasiados intentos')).toBeVisible()
  await audit(page, info, 'too-many')
})

test('RYT-245 a full table says so and offers the way back', async ({ page }, info) => {
  await setup(page, { full: true })
  await page.goto(link)
  await expect(heading(page, 'La mesa está completa')).toBeVisible()
  await expect(page.getByText('Cuando el DM haga sitio, abre el enlace otra vez.')).toBeVisible()
  await audit(page, info, 'full')
})

test('RYT-245 cancelling a request, from the waiting screen and from My campaigns', async ({
  page,
}, info) => {
  const { server } = await setup(page)
  await page.goto(link)
  await page.getByRole('button', { name: 'Unirme a la mesa' }).click()
  await page.getByRole('button', { name: 'Cancelar solicitud' }).click()
  await expect(heading(page, 'Mis campañas')).toBeVisible()
  expect(server.requests.map((request) => request.status)).toEqual(['withdrawn'])

  // Asked again, the hub shows the request while it waits.
  await page.goto(link)
  await page.getByRole('button', { name: 'Unirme a la mesa' }).click()
  await expect(heading(page, 'Esperando a que Enric te deje pasar')).toBeVisible()
  await page.goto('./')
  const cancel = page.getByRole('button', { name: `Cancelar solicitud a ${tableName}` })
  // RYT-253: the card names the DM.
  await expect(page.getByText('Esperando a que Enric te deje pasar')).toBeVisible()
  await audit(page, info, 'hub-waiting', page.getByRole('list').filter({ has: cancel }))
  await cancel.click()
  await expect(cancel).toHaveCount(0)
  expect(server.requests.map((request) => request.status)).toEqual(['withdrawn', 'withdrawn'])
})

test('RYT-245 an email invitation joins at once; a member goes straight in', async ({
  page,
}, info) => {
  const { server } = await setup(page, { invited: true })
  await page.goto(link)
  await expect(page.getByText('Ya tenías invitación: entras al momento')).toBeVisible()
  await audit(page, info, 'invited')
  await page.getByRole('button', { name: 'Unirme a la mesa' }).click()
  await expect(page).toHaveURL(new RegExp(`/campaign/${campaignId}`))
  expect(server.joined()).toBe(true)
  // Opening the link again as a member opens the table.
  await page.goto(link)
  await expect(page).toHaveURL(new RegExp(`/campaign/${campaignId}`))
})

test('RYT-245 offline the code is kept and nothing is sent', async ({ page, context }, info) => {
  const { server } = await setup(page)
  await page.goto('./')
  await expect(heading(page, 'Mis campañas')).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Unirse con un código' }).click()
  await expect(page.getByRole('textbox', { name: 'Carácter 1 de 6' })).toBeFocused()
  await page.keyboard.type('K7M2QX')
  await page.keyboard.press('Enter')
  await expect(heading(page, 'Sin conexión')).toBeVisible()
  await expect(page.getByText('El código K7M 2QX queda guardado.', { exact: false })).toBeVisible()
  await audit(page, info, 'offline')
  expect(server.calls).toHaveLength(0)
  await context.setOffline(false)
  await expect(heading(page, tableName)).toBeVisible()
})

test('RYT-245 a request left unanswered lapses and can be asked again', async ({ page }, info) => {
  const { server } = await setup(page)
  await page.goto(link)
  await page.getByRole('button', { name: 'Unirme a la mesa' }).click()
  await expect(heading(page, 'Esperando a que Enric te deje pasar')).toBeVisible()
  server.lapse()
  await expect(heading(page, 'Tu solicitud ha caducado')).toBeVisible()
  await audit(page, info, 'lapsed')
  await page.getByRole('button', { name: 'Pedirlo otra vez' }).click()
  await expect(heading(page, 'Esperando a que Enric te deje pasar')).toBeVisible()
  expect(server.requests.map((request) => request.status)).toEqual(['lapsed', 'pending'])
})

test('RYT-245 English and the light Parchment theme', async ({ page }, info) => {
  await page.addInitScript(() => {
    localStorage.setItem('rytta-language', 'en')
    localStorage.setItem('rytta-theme', 'parchment')
  })
  await setup(page)
  await page.goto('./')
  await page.getByRole('button', { name: 'Join with a code' }).click()
  const sheet = page.getByRole('dialog', { name: 'Join with a code' })
  await expect(sheet.getByRole('textbox', { name: 'Character 1 of 6' })).toBeFocused()
  await page.keyboard.type('K7M2QX')
  await settle(sheet)
  await audit(page, info, 'sheet-en-light', sheet)
  await sheet.getByRole('button', { name: 'Join', exact: true }).click()
  await expect(page.getByText('Enric invites you')).toBeVisible()
  await expect(page.getByText(/^Enric, Marta,? and Iván are already in$/)).toBeVisible()
  await audit(page, info, 'confirm-en-light')
  await page.getByRole('button', { name: 'Join the table' }).click()
  await expect(heading(page, 'Waiting for Enric to let you in')).toBeVisible()
  await audit(page, info, 'waiting-en-light')
})

// RYT-245, the DM's side: "Invitar a la mesa" (I1 A), the requests (I6 B), the table display
// (I2 A) and email invitations (I8 A). Other people ask through the shared fixture server.

const luciaId = '10000000-0000-4000-8000-0000000000a1'
const ivanId = '10000000-0000-4000-8000-0000000000a2'
const martaId = '10000000-0000-4000-8000-0000000000a3'
const membersUrl = `./campaign/${campaignId}/members`
// Forty characters: a name that wraps in the notice at large text.
const longId = '10000000-0000-4000-8000-0000000000a4'
const longName = 'Marta Fernández-Villaverde de las Nieves'

/** `audit`, then this section's own review capture. */
async function dmAudit(
  page: Page,
  info: TestInfo,
  name: string,
  scope: Locator = page.locator('main'),
  size = info.project.name.replace('identity-', ''),
) {
  // A refresh in flight redraws the refresh control: measure the settled page.
  await expect(page.locator('[data-fetching="true"]')).toHaveCount(0)
  await audit(page, info, name, scope, size)
}

async function dmSetup(
  page: Page,
  options: Partial<TableJoinOptions> & { share?: boolean | 'closed' } = {},
) {
  const { share = true, ...table } = options
  // The clipboard and the share sheet are the device's: record what reaches them.
  await page.addInitScript((withShare) => {
    const record = window as Window & { copied?: string[]; shared?: ShareData[] }
    record.copied = []
    record.shared = []
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text: string) => void record.copied!.push(text) },
    })
    Object.defineProperty(navigator, 'share', {
      value: withShare
        ? async (data: ShareData) => {
            record.shared!.push(data)
            if (withShare === 'closed') throw new DOMException('closed', 'AbortError')
          }
        : undefined,
    })
  }, share)
  const fixture = await identityFixture(page, { campaignName: tableName })
  const realtime = await realtimeFixture(page)
  const server = tableJoinServer({
    campaignId,
    campaignName: tableName,
    playerId: luciaId,
    playerName: 'Lucía',
    playerEmail: 'lucia@example.com',
    dmId,
    others: [
      { id: ivanId, name: 'Iván' },
      { id: martaId, name: 'Marta' },
      { id: longId, name: longName, email: 'marta.fv@example.com' },
    ],
    ...table,
  })
  server.install(page, realtime)
  // Whoever the DM lets in is a member at once.
  await page.route('**/rest/v1/rpc/list_campaign_members', (route) =>
    route.fulfill({
      json: [
        { user_id: dmId, role: 'dm', email: 'dm@example.com', display_name: 'Table DM' },
        { user_id: playerId, role: 'player', email: 'player@example.com', display_name: 'Arin' },
        ...server.admitted().map((person) => ({ ...person, role: 'player' })),
      ],
    }),
  )
  return { fixture, server, realtime }
}

const inviteDialog = (page: Page) => page.getByRole('dialog', { name: 'Invitar a la mesa' })
const recorded = (page: Page, what: 'copied' | 'shared') =>
  page.evaluate((key) => (window as unknown as Record<string, unknown[]>)[key], what)
/** The page listens to the table's request signals. */
const listening = (realtime: { joins: string[] }) =>
  expect
    .poll(() => realtime.joins.some((topic) => topic.includes(`join:campaign:${campaignId}`)))
    .toBe(true)
/**
 * Opens a DM screen that is listening and has read the requests once. Whoever asks before that
 * first read counts as already waiting, without a notice, and a signal during it is not read again
 * until the next poll.
 */
async function openListening(
  page: Page,
  realtime: { joins: string[] },
  path = `./campaign/${campaignId}/party`,
) {
  const firstRead = page.waitForResponse('**/rpc/list_campaign_join_requests')
  await page.goto(path)
  await (await firstRead).finished()
  await listening(realtime)
}
/** The buttons painted in the accent fill inside `scope`: one per view. */
const filledIn = (scope: Locator) =>
  scope.evaluate((root) => {
    const probe = document.createElement('i')
    probe.style.color = 'var(--app-accent)'
    document.body.append(probe)
    const accent = getComputedStyle(probe).color
    probe.remove()
    return [...root.querySelectorAll<HTMLElement>('a, button')]
      .filter((el) => el.offsetParent && getComputedStyle(el).backgroundColor === accent)
      .map((el) => el.textContent?.trim())
  })
const fits = (page: Page) =>
  page.evaluate(
    () =>
      document.documentElement.scrollHeight <= window.innerHeight &&
      document.documentElement.scrollWidth <= window.innerWidth,
  )

test('RYT-245 DM: the invitation opens from Invitar jugador and from ?do=invite; share, copy, Escape and Back', async ({
  page,
}, info) => {
  await dmSetup(page)
  await page.goto(membersUrl)
  const invite = page.getByRole('button', { name: 'Invitar jugador', exact: true })
  await invite.click()
  const dialog = inviteDialog(page)
  await expect(dialog.getByText('K7M 2QX', { exact: true })).toBeVisible()
  // The QR is named by what it does; the link itself is shared, copied or shown on the table.
  await expect(
    dialog.getByRole('img', { name: `Código QR para unirse a ${tableName}`, exact: true }),
  ).toBeVisible()
  // One filled action; the rows and the expiry are quiet.
  expect(await filledIn(dialog)).toEqual(['Compartir enlace'])
  await expect(dialog.getByText(/^Caduca el \d+ de \w+$/)).toBeVisible()
  await settle(dialog)
  await dmAudit(page, info, 'dm-invite', dialog)

  // Keyboard: Tab reaches "Compartir enlace" and Enter opens the device's share sheet.
  const share = dialog.getByRole('button', { name: 'Compartir enlace' })
  for (
    let step = 0;
    step < 6 && !(await share.evaluate((el) => el === document.activeElement));
    step++
  )
    await page.keyboard.press('Tab')
  await expect(share).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('status').filter({ hasText: 'Enlace compartido' })).toBeVisible()
  expect(await recorded(page, 'shared')).toEqual([
    { title: `Únete a ${tableName} en Rytta`, url: expect.stringMatching(/\/unirse\/K7M2QX$/) },
  ])
  await dialog.getByRole('button', { name: 'Copiar código' }).click()
  await expect(dialog.getByRole('status').filter({ hasText: 'Código copiado' })).toBeVisible()
  expect(await recorded(page, 'copied')).toEqual(['K7M2QX'])

  // Escape, and the close button, give focus back to the button that opened it.
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  await expect(invite).toBeFocused()
  await invite.click()
  await dialog.getByRole('button', { name: 'Cerrar', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(invite).toBeFocused()
  // Back closes it and the page stays.
  await invite.click()
  await expect(dialog).toBeVisible()
  await page.goBack()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(/\/members$/)

  // `?do=invite` opens it once and leaves the address clean.
  await page.goto(`${membersUrl}?do=invite`)
  await expect(inviteDialog(page)).toBeVisible()
  await expect(page).toHaveURL(/\/members$/)
})

test('RYT-245 DM: renewing asks once, says the old code stops working and shows the new one', async ({
  page,
}, info) => {
  // No share sheet on this device: "Compartir enlace" copies the link.
  const { server } = await dmSetup(page, { share: false })
  await page.goto(`${membersUrl}?do=invite`)
  const dialog = inviteDialog(page)
  await dialog.getByRole('button', { name: 'Renovar', exact: true }).click()
  const ask = dialog.getByRole('group', {
    name: 'El código K7M 2QX dejará de valer. Quien ya espera sigue en la lista.',
  })
  await expect(ask.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await settle(dialog)
  await dmAudit(page, info, 'dm-renew-ask', dialog)
  await ask.getByRole('button', { name: 'Cancelar' }).click()
  await expect(dialog.getByRole('button', { name: 'Renovar', exact: true })).toBeFocused()

  await dialog.getByRole('button', { name: 'Renovar', exact: true }).click()
  await dialog.getByRole('button', { name: 'Renovar código' }).click()
  await expect(dialog.getByRole('status')).toContainText('Código nuevo:')
  const fresh = `${server.code().slice(0, 3)} ${server.code().slice(3)}`
  expect(server.code()).not.toBe('K7M2QX')
  await expect(dialog.getByText(fresh, { exact: true })).toBeFocused()
  await expect(
    dialog
      .getByRole('status')
      .filter({ hasText: `Código nuevo: ${fresh}. El anterior ya no vale.` }),
  ).toBeVisible()
  expect(server.calls.filter((call) => call.method === 'renew_campaign_join_code')).toHaveLength(1)
  await dmAudit(page, info, 'dm-renewed', dialog)

  await dialog.getByRole('button', { name: 'Compartir enlace' }).click()
  await expect(dialog.getByRole('status').filter({ hasText: 'Enlace copiado' })).toBeVisible()
  expect(await recorded(page, 'copied')).toEqual([
    expect.stringMatching(new RegExp(`/unirse/${server.code()}$`)),
  ])
})

test('RYT-245 DM: loading fails, offline and forbidden never show a code', async ({
  page,
  context,
}, info) => {
  await dmSetup(page)
  let answer: 'fail' | 'forbidden' = 'fail'
  await page.route('**/rest/v1/rpc/ensure_campaign_join_code', (route) =>
    route.fulfill(
      answer === 'fail'
        ? { status: 500, json: { message: 'boom' } }
        : { status: 403, json: { code: '42501', message: 'Forbidden' } },
    ),
  )
  await page.goto(`${membersUrl}?do=invite`)
  const dialog = inviteDialog(page)
  await expect(dialog.getByRole('alert')).toContainText('No se pudo cargar el código.')
  await expect(dialog.getByRole('button', { name: 'Reintentar' })).toBeVisible()
  await expect(dialog.getByRole('img', { name: /^Código QR/ })).toHaveCount(0)
  await settle(dialog)
  await dmAudit(page, info, 'dm-invite-error', dialog)

  answer = 'forbidden'
  await dialog.getByRole('button', { name: 'Reintentar' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Solo el DM de la mesa puede invitar.')
  await expect(dialog.getByText('K7M 2QX')).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: 'Invitar por correo' })).toHaveCount(0)
  await dmAudit(page, info, 'dm-invite-forbidden', dialog)

  await page.keyboard.press('Escape')
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Invitar jugador', exact: true }).click()
  await expect(inviteDialog(page).getByRole('alert')).toContainText(
    'Sin conexión. El código aparece cuando vuelva la red.',
  )
  await settle(inviteDialog(page))
  await dmAudit(page, info, 'dm-invite-offline', inviteDialog(page))
  await context.setOffline(false)
})

test('RYT-245 DM: a request arrives live wherever the DM is, stays on the home and is a card in Members', async ({
  page,
}, info) => {
  const { server, realtime } = await dmSetup(page)
  // On any campaign screen but the landing: a notice with both answers, under the header.
  await openListening(page, realtime)
  server.ask(luciaId)
  const notice = page
    .locator('.mantine-Notification-root')
    .filter({ hasText: 'Lucía quiere unirse' })
  await expect(notice).toBeVisible()
  await expect(notice).toHaveAttribute('role', 'status')
  const header = await page.locator('.app-header').boundingBox()
  await expect
    .poll(async () => (await notice.boundingBox())!.y)
    .toBeGreaterThanOrEqual(header!.y + header!.height)
  // Both answers on one row.
  const answers = await notice
    .getByRole('button', { name: /a Lucía$/ })
    .evaluateAll((buttons) =>
      buttons.map((button) => Math.round(button.getBoundingClientRect().top)),
    )
  expect(new Set(answers).size).toBe(1)
  await dmAudit(page, info, 'dm-request-notice')
  // The answer keeps focus on the notice, on its outcome; closing it returns focus where the DM was.
  const membersRow = page.locator('main a:visible, main button:visible').first()
  await membersRow.focus()
  await notice.getByRole('button', { name: 'Aceptar a Lucía' }).click()
  const outcome = page.locator('.join-toast-outcome', { hasText: 'Lucía ya está en la mesa.' })
  await expect(outcome).toBeVisible()
  await expect(outcome).toBeFocused()
  expect(server.admitted().map((person) => person.display_name)).toEqual(['Lucía'])
  await page
    .locator('.mantine-Notification-root')
    .filter({ has: outcome })
    .getByRole('button', { name: 'Cerrar' })
    .click()
  await expect(outcome).toHaveCount(0)
  await expect(membersRow).toBeFocused()
  // This ticket's notices have their own container: the app's notifications keep their places.
  expect(
    await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('.mantine-Notifications-root')]
        .filter((root) => !root.classList.contains('join-notices'))
        .map((root) => [root.dataset.position, getComputedStyle(root).top])
        .filter(([position]) => position?.startsWith('top')),
    ),
  ).toEqual([
    ['top-center', '16px'],
    ['top-left', '16px'],
    ['top-right', '16px'],
  ])

  // RYT-255: on the landing "Te esperan" is the one place: a row answered in place, no notice.
  await openListening(page, realtime, `./campaign/${campaignId}`)
  server.ask(ivanId)
  const row = page
    .getByRole('region', { name: 'Te esperan' })
    .getByRole('listitem')
    .filter({ hasText: 'Iván quiere unirse' })
  await expect(row.getByRole('button', { name: 'Aceptar' })).toBeVisible()
  await expect(row.getByRole('button', { name: 'Rechazar a Iván' })).toBeVisible()
  await expect(page.locator('.mantine-Notification-root')).toHaveCount(0)

  // In Members the request is a card above the list; it survives a reload.
  await openListening(page, realtime, membersUrl)
  await expect(page.locator('.member-row', { hasText: 'Lucía' })).toBeVisible()
  server.ask(ivanId)
  const cards = page.getByRole('region', { name: 'Quieren unirse' })
  await expect(cards.getByText('Iván quiere unirse')).toBeVisible()
  await page.reload()
  await expect(cards.getByRole('list').getByRole('listitem')).toHaveCount(1)
  // Only when they asked: every request comes with the table code.
  await expect(cards.getByText(/^(ahora mismo|hace \d+ \w+\.?)$/)).toBeVisible()
  // Aceptar is the card's filled action; "Invitar jugador" steps back.
  expect(await filledIn(page.locator('main'))).toEqual(['Aceptar'])
  await dmAudit(page, info, 'dm-request-card')
  // Keyboard: Enter on Aceptar; the outcome is said and Iván is in the list at once.
  await cards.getByRole('button', { name: 'Aceptar a Iván' }).focus()
  await page.keyboard.press('Enter')
  await expect(
    page.getByRole('status').filter({ hasText: 'Iván ya está en la mesa.' }),
  ).toBeAttached()
  await expect(cards).toHaveCount(0)
  await expect(page.locator('.member-row', { hasText: 'Iván' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Invitar jugador', exact: true })).toBeFocused()
})

test('RYT-245 DM: refusing, and a full table keeps the request', async ({ page }, info) => {
  const { server, realtime } = await dmSetup(page, { seats: 1 })
  await openListening(page, realtime, membersUrl)
  server.ask(luciaId)
  server.ask(ivanId)
  const cards = page.getByRole('region', { name: 'Quieren unirse' })
  await expect(cards.getByRole('listitem')).toHaveCount(2)
  // Two cards, one filled action: the first card's Aceptar.
  expect(await filledIn(page.locator('main'))).toEqual(['Aceptar'])
  await cards.getByRole('button', { name: 'Aceptar a Lucía' }).click()
  await expect(cards.getByRole('listitem')).toHaveCount(1)
  // No seat left: the request stays and the card says why.
  await cards.getByRole('button', { name: 'Aceptar a Iván' }).click()
  await expect(
    cards.getByText(/^La mesa está completa\. .*Iván; la solicitud sigue aquí\.$/),
  ).toBeVisible()
  await expect(cards.getByRole('listitem')).toHaveCount(1)
  // As on the table display: Aceptar waits, with the reason as its description.
  const waiting = cards.getByRole('button', { name: 'Aceptar a Iván' })
  await expect(waiting).toBeDisabled()
  await expect(waiting).toHaveAccessibleDescription(/^La mesa está completa\./)
  expect(await filledIn(page.locator('main'))).toEqual([])
  await dmAudit(page, info, 'dm-request-full')
  await cards.getByRole('button', { name: 'Rechazar a Iván' }).click()
  await expect(page.getByRole('status').filter({ hasText: 'Has rechazado a Iván.' })).toBeAttached()
  await expect(cards).toHaveCount(0)
  expect(server.requests.map((request) => request.status)).toEqual(['accepted', 'refused'])
})

test('RYT-245 DM: several emails at once, checked in the app, with a result per address', async ({
  page,
}, info) => {
  await dmSetup(page)
  const refusals: Record<string, string> = {
    'miembro@example.com': 'Already a member',
    'lleno@example.com': 'Member limit',
    'muchas@example.com': 'Too many invitations',
    'rechazo@example.com': 'Invitation declined',
  }
  await page.route('**/rest/v1/rpc/invite_campaign_member', (route) => {
    const email = String(route.request().postDataJSON().invite_email)
    const message = refusals[email]
    return message
      ? route.fulfill({ status: 400, json: { code: 'P0001', message } })
      : route.fallback()
  })
  await page.goto(`${membersUrl}?do=invite`)
  await inviteDialog(page).getByRole('button', { name: 'Invitar por correo' }).click()
  const dialog = page.getByRole('dialog', { name: 'Invitar por correo' })
  const field = dialog.getByRole('textbox', { name: 'Correos' })
  const send = dialog.getByRole('button', { name: 'Invitar', exact: true })
  await expect(field).toBeFocused()

  // The app's own messages, never the browser's bubble.
  await send.click()
  await expect(dialog.getByRole('alert')).toHaveText('Escribe al menos un correo.')
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await expect(field).toHaveAccessibleDescription(/^Escribe al menos un correo\./)
  await expect(field).not.toHaveAttribute('data-error')
  await expect(field).toBeFocused()
  // Only the malformed address is marked, not the whole field.
  await field.fill('ana@example.com, mal-correo')
  await send.click()
  await expect(dialog.getByRole('alert')).toHaveText('Revisa este correo: mal-correo')
  await expect(dialog.getByRole('alert').locator('mark')).toHaveText(['mal-correo'])
  await expect(field).not.toHaveAttribute('data-error')
  await settle(dialog)
  await dmAudit(page, info, 'dm-email-error', dialog)
  await field.fill(Array.from({ length: 11 }, (_, n) => `p${n}@example.com`).join('\n'))
  await send.click()
  await expect(dialog.getByRole('alert')).toHaveText('Como mucho 10 a la vez. Has escrito 11.')

  await field.fill(
    'Ana@example.com miembro@example.com,lleno@example.com;\nrechazo@example.com muchas@example.com',
  )
  await send.click()
  const results = dialog.getByRole('region', { name: 'Resultado por correo' })
  await expect(results.getByRole('listitem')).toHaveText([
    /ana@example\.com\s*Invitado/,
    /miembro@example\.com\s*Ya es miembro/,
    /lleno@example\.com\s*La mesa está completa/,
    /rechazo@example\.com\s*Rechazó hace poco/,
    /muchas@example\.com\s*Muchas invitaciones seguidas: espera un rato/,
  ])
  await expect(results.getByRole('heading', { name: 'Resultado por correo' })).toBeFocused()
  // The text to send names the DM (F-011) and carries the table link and the invited address.
  await expect(dialog.getByRole('textbox')).toHaveValue(
    /^Soy Table_Hero, tu DM\. Te he invitado a La Torre de Ceniza en Rytta\. Abre http.*\/unirse\/K7M2QX y entra con ana@example\.com\.$/,
  )
  // F-010: the device's share sheet leads where it exists; copying steps back.
  expect(await filledIn(dialog)).toEqual(['Compartir'])
  await dmAudit(page, info, 'dm-email-results', dialog)
  await dialog.getByRole('button', { name: 'Copiar instrucciones' }).click()
  expect(await recorded(page, 'copied')).toEqual([expect.stringContaining('/unirse/K7M2QX')])
  await dialog.getByRole('button', { name: 'Compartir', exact: true }).click()
  await expect(
    dialog.getByRole('status').filter({ hasText: 'Instrucciones compartidas' }),
  ).toBeVisible()
  expect(await recorded(page, 'shared')).toEqual([
    {
      title: `Únete a ${tableName} en Rytta`,
      text: await dialog.getByRole('textbox').inputValue(),
    },
  ])

  // "Invitar a más" keeps what did not go out; Back to the invitation returns to the first view.
  await dialog.getByRole('button', { name: 'Invitar a más' }).click()
  await expect(field).toHaveValue('')
  await dialog.getByRole('button', { name: 'Volver a la invitación' }).click()
  await expect(inviteDialog(page).getByRole('button', { name: 'Invitar por correo' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByText('ana@example.com', { exact: true })).toBeVisible()
})

for (const share of [false, 'closed'] as const)
  test(`RYT-260 the instructions of a DM without a username (${share ? 'share sheet closed' : 'no share sheet'})`, async ({
    page,
  }) => {
    await dmSetup(page, { share })
    await page.route('**/rest/v1/rpc/get_my_username', (route) => route.fulfill({ json: null }))
    await page.goto(`${membersUrl}?do=invite`)
    await inviteDialog(page).getByRole('button', { name: 'Invitar por correo' }).click()
    const dialog = page.getByRole('dialog', { name: 'Invitar por correo' })
    await dialog.getByRole('textbox', { name: 'Correos' }).fill('ana@example.com')
    await dialog.getByRole('button', { name: 'Invitar', exact: true }).click()
    // No username, no name: never the email or the sign-in name.
    await expect(dialog.getByRole('textbox')).toHaveValue(/^Te he invitado a La Torre de Ceniza/)
    const shareButton = dialog.getByRole('button', { name: 'Compartir', exact: true })
    if (!share) {
      await expect(shareButton).toHaveCount(0)
      expect(await filledIn(dialog)).toEqual(['Copiar instrucciones'])
      return
    }
    // The four ways on share both edges, however they wrap.
    const edges = await dialog.locator('.invite-screen-actions').evaluate((row) => {
      const outer = row.getBoundingClientRect()
      const boxes = [...row.children].map((el) => el.getBoundingClientRect())
      return boxes.map(({ top, left, right }) => {
        const line = boxes.filter((box) => Math.abs(box.top - top) < 2)
        return (
          Math.abs(Math.min(...line.map((box) => box.left)) - outer.left) < 1 &&
          Math.abs(Math.max(...line.map((box) => box.right)) - outer.right) < 1 &&
          right > left
        )
      })
    })
    expect(edges).toEqual([true, true, true, true])
    // Closing the share sheet says nothing and copies nothing.
    await shareButton.click()
    expect(await recorded(page, 'shared')).toHaveLength(1)
    await expect(dialog.getByText(/^Instrucciones (copiadas|compartidas)$/)).toHaveCount(0)
    expect(await recorded(page, 'copied')).toEqual([])
  })

test('RYT-245 DM: the table display: who wants to enter, accept one, accept all, a full table, Escape', async ({
  page,
}, info) => {
  test.skip(info.project.name.endsWith('mobile'), 'A tablet or TV screen: 820 and 1280')
  const { server, realtime } = await dmSetup(page, { seats: 2 })
  await page.goto(`${membersUrl}?do=invite`)
  await inviteDialog(page).getByRole('link', { name: 'Mostrar en la pantalla de la mesa' }).click()
  await expect(page).toHaveURL(new RegExp(`/campaign/${campaignId}/invite-table$`))
  const title = heading(page, `Únete a ${tableName}`)
  await expect(title).toBeFocused()
  const main = page.getByRole('main')
  await expect(main.getByText('K7M 2QX', { exact: true })).toBeVisible()
  await expect(main.getByText(/\/unirse$/)).toBeVisible()
  await expect(
    main.getByRole('img', { name: `Código QR para unirse a ${tableName}`, exact: true }),
  ).toBeVisible()
  // Read from a metre away: a large QR and a code in huge type.
  const qr = await main.getByRole('img').boundingBox()
  expect(qr!.width).toBeGreaterThanOrEqual(460)
  const codeSize = await main
    .getByText('K7M 2QX', { exact: true })
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
  expect(codeSize).toBeGreaterThanOrEqual(96)
  await expect(main.getByText('Todavía no ha entrado nadie.')).toBeVisible()
  expect(await fits(page)).toBe(true)
  await dmAudit(page, info, 'table-display-empty', main)

  await listening(realtime)
  server.ask(luciaId)
  const asking = page.getByRole('region', { name: 'Quieren entrar' })
  const here = page.getByRole('region', { name: 'Ya están aquí' })
  await expect(asking.getByRole('listitem')).toHaveText([/Lucía/])
  // One person asking: their Aceptar is the filled action.
  expect(await filledIn(main)).toEqual(['Aceptar'])
  server.ask(ivanId)
  server.ask(martaId)
  await expect(asking.getByRole('listitem')).toHaveCount(3)
  await expect(asking.getByRole('button', { name: 'Aceptar a todos' })).toBeVisible()
  expect(await filledIn(main)).toEqual(['Aceptar a todos'])
  // Three people waiting still fit a portrait tablet without scrolling, "Aceptar a todos" in view.
  expect(await fits(page)).toBe(true)
  const unclipped = await asking
    .getByRole('button', { name: 'Aceptar a todos' })
    .evaluate((button) => {
      const box = button.getBoundingClientRect()
      const column = button.closest('.invite-table-lists')!.getBoundingClientRect()
      return box.bottom <= column.bottom && box.bottom <= window.innerHeight
    })
  expect(unclipped).toBe(true)
  await dmAudit(page, info, 'table-display-asking', main)

  await asking.getByRole('button', { name: 'Aceptar a Lucía' }).click()
  await expect(here.getByRole('listitem')).toHaveText([/Lucía/])
  // Two seats: Lucía took one, Iván the other, Marta waits on a full table.
  await asking.getByRole('button', { name: 'Aceptar a todos' }).click()
  await expect(asking.getByText('La mesa está completa: 1 sigue esperando.')).toBeVisible()
  await expect(here.getByRole('listitem')).toHaveText([/Lucía/, /Iván/])
  await expect(asking.getByRole('listitem')).toHaveText([/Marta/])
  // No filled action while the table is full: Marta's Aceptar is off and says why.
  const marta = asking.getByRole('button', { name: 'Aceptar a Marta' })
  await expect(marta).toBeDisabled()
  await expect(marta).toHaveAccessibleDescription('La mesa está completa: 1 sigue esperando.')
  expect(await filledIn(main)).toEqual([])
  expect(server.calls.filter((call) => call.method === 'decide_all_campaign_joins')).toHaveLength(1)
  expect(await fits(page)).toBe(true)
  await dmAudit(page, info, 'table-display-full', main)

  await page.setViewportSize({ width: 1280, height: 800 })
  expect(await fits(page)).toBe(true)
  const wide = await main.getByRole('img').boundingBox()
  expect(wide!.width).toBeGreaterThanOrEqual(460)
  await dmAudit(page, info, 'table-display-full', main, '1280')

  await page.keyboard.press('Escape')
  await expect(page).toHaveURL(/\/members$/)
})

test('RYT-245 hub: the code row under the header, Invitaciones, and Rechazar on one line', async ({
  page,
}, info) => {
  await identityFixture(page, { player: true })
  await page.goto('./')
  const row = page.getByRole('button', { name: 'Unirse con un código' })
  const invitations = page.getByRole('region', { name: 'Invitaciones', exact: true })
  await expect(invitations).toBeVisible()
  // The row sits right under the header, above the invitations and every campaign.
  const rowBox = await row.boundingBox()
  expect(rowBox!.y).toBeLessThan((await invitations.boundingBox())!.y)
  // The invitation card's buttons keep their words whole: one line each.
  const refuse = invitations.getByRole('button', { name: 'Rechazar invitación a The Amber Road' })
  const lines = await refuse.locator('.mantine-Button-label').evaluate((label) => {
    const range = document.createRange()
    range.selectNodeContents(label)
    return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size
  })
  expect(lines).toBe(1)
  await dmAudit(page, info, 'hub')
})

test('RYT-245 DM: 150% text at 390, English and the light Parchment theme', async ({
  page,
}, info) => {
  const tablet = !info.project.name.endsWith('mobile')
  await page.addInitScript((english) => {
    if (english) localStorage.setItem('rytta-language', 'en')
    localStorage.setItem('rytta-theme', 'parchment')
  }, tablet)
  const { server, realtime } = await dmSetup(page)
  const large = async () => {
    if (!tablet) await page.addStyleTag({ content: 'html { font-size: 150% }' })
  }
  const suffix = tablet ? 'en-light' : '150-light'
  // The notice on a campaign screen (the landing answers requests in its own list).
  await openListening(page, realtime)
  await large()
  server.ask(luciaId)
  const notice = page
    .locator('.mantine-Notification-root')
    .filter({ hasText: tablet ? 'Lucía wants to join' : 'Lucía quiere unirse' })
  await expect(notice).toBeVisible()
  await expect(
    notice.getByRole('button', { name: tablet ? 'Accept Lucía' : 'Aceptar a Lucía' }),
  ).toBeVisible()
  await dmAudit(page, info, `dm-request-notice-${suffix}`)
  // The card in Members and the invitation.
  await page.goto(membersUrl)
  await large()
  const region = page.getByRole('region', { name: tablet ? 'Asking to join' : 'Quieren unirse' })
  await expect(region).toBeVisible()
  await dmAudit(page, info, `dm-request-card-${suffix}`)
  await page
    .getByRole('button', { name: tablet ? 'Invite player' : 'Invitar jugador', exact: true })
    .click()
  const dialog = page.getByRole('dialog', {
    name: tablet ? 'Invite to the table' : 'Invitar a la mesa',
  })
  await expect(dialog.getByText('K7M 2QX', { exact: true })).toBeVisible()
  await settle(dialog)
  await dmAudit(page, info, `dm-invite-${suffix}`, dialog)
  await dialog
    .getByRole('button', { name: tablet ? 'Invite by email' : 'Invitar por correo' })
    .click()
  const email = page.getByRole('dialog', {
    name: tablet ? 'Invite by email' : 'Invitar por correo',
  })
  await expect(email.getByRole('textbox')).toBeFocused()
  await settle(email)
  await dmAudit(page, info, `dm-email-${suffix}`)
  // The hub, with its invitation card.
  await page.goto('./')
  await large()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await dmAudit(page, info, `hub-${suffix}`)
  if (tablet) {
    await page.goto(`./campaign/${campaignId}/invite-table`)
    await expect(heading(page, `Join ${tableName}`)).toBeVisible()
    await expect(page.getByRole('region', { name: 'Want to join' })).toBeVisible()
    expect(await fits(page)).toBe(true)
    await dmAudit(page, info, 'table-display-en-light', page.getByRole('main'))
    await page.setViewportSize({ width: 1280, height: 800 })
    expect(await fits(page)).toBe(true)
    await dmAudit(page, info, 'table-display-en-light', page.getByRole('main'), '1280')
  }
})

test('RYT-245 DM: at 150% text a long name wraps in the notice and nothing is cut', async ({
  page,
}, info) => {
  const { server, realtime } = await dmSetup(page)
  // Any campaign screen but the landing, which answers requests in its own list (RYT-255).
  await openListening(page, realtime)
  await page.addStyleTag({ content: 'html { font-size: 150% }' })
  server.ask(longId)
  const notice = page
    .locator('.mantine-Notification-root')
    .filter({ hasText: `${longName} quiere unirse` })
  await expect(notice).toBeVisible()
  await settle(notice)
  // The notice grows with its words: the whole title and both answers are inside it.
  const inside = await notice.evaluate((root) => {
    const box = root.getBoundingClientRect()
    return [...root.querySelectorAll('.mantine-Notification-title, button')].every((part) => {
      const rect = part.getBoundingClientRect()
      return rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1
    })
  })
  expect(inside).toBe(true)
  expect(await notice.evaluate((root) => root.scrollHeight <= root.clientHeight + 1)).toBe(true)
  await dmAudit(page, info, 'dm-request-notice-long-150')
})

for (const where of ['sheet', 'page'] as const)
  test(`RYT-245 the code boxes at 150% text never run under Unirme (${where})`, async ({
    page,
  }, info) => {
    await setup(page)
    await page.goto(where === 'sheet' ? './' : './unirse')
    await page.addStyleTag({ content: 'html { font-size: 150% }' })
    if (where === 'sheet') await page.getByRole('button', { name: 'Unirse con un código' }).click()
    const scope =
      where === 'sheet'
        ? page.getByRole('dialog', { name: 'Unirse con un código' })
        : page.locator('main')
    const boxes = scope.getByRole('group', { name: 'Escribe el código que te ha dado el DM.' })
    await expect(boxes.getByRole('textbox')).toHaveCount(6)
    await expect(boxes.getByRole('textbox', { name: 'Carácter 1 de 6' })).toBeVisible()
    const button = scope.getByRole('button', { name: 'Unirme', exact: true })
    if (where === 'sheet') await settle(scope)
    // RYT-253: a finger's width each, also at 390.
    await expectTouchTargets(boxes, 'input', { height: 44, width: 44 })
    const gap = await boxes.evaluate(
      (group, submit) => {
        const inputs = [...group.querySelectorAll('input')].map((input) =>
          input.getBoundingClientRect(),
        )
        const bottom = Math.max(...inputs.map((rect) => rect.bottom))
        return submit!.getBoundingClientRect().top - bottom
      },
      await button.elementHandle(),
    )
    expect(gap).toBeGreaterThanOrEqual(8)
    // Nothing reaches past the right edge.
    expect(
      await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('body *')]
          .filter((el) => el.getBoundingClientRect().right > innerWidth + 1)
          .map((el) => `${el.tagName}.${el.className}`.slice(0, 80)),
      ),
    ).toEqual([])
    await dmAudit(page, info, `code-150-${where}`, scope)
  })
