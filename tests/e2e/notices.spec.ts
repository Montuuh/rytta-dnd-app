import { expect, test, type Page, type TestInfo } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { clippedLabels, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { combatServer } from './fixtures/combat.ts'
import { campaignId, characterId, dmId, identityFixture, playerId } from './fixtures/identity.ts'
import { nextSessionServer } from './fixtures/next-session.ts'
import {
  installNotices,
  mutedUntil,
  noticesServer,
  phoneState,
  type NoticesOptions,
  type NoticesServer,
} from './fixtures/notices.ts'
import { enterPlayerView, profileMenu } from './fixtures/player-view.ts'

// RYT-264 (A3, A4, A6): where a notice is offered, the iPhone's steps and the switches of Ajustes.
// The phone is a stand-in (fixtures/notices.ts); what the server allows is verified in
// tests/database/notices.test.ts, and the subscription in src/features/push.
const evidence = process.env.RYT_EVIDENCE
const now = '2026-12-22T09:00:00Z'
type Kind = 'turn' | 'gift' | 'show' | 'next' | 'join'
type Place = 'fight' | 'card'
type Options = NoticesOptions & {
  /** This device already has these switches on. */
  has?: Kind[]
  muted?: boolean
  language?: 'es' | 'en'
  theme?: string
  dm?: boolean
  twoDms?: boolean
  going?: 'yes' | 'no' | null
  setAt?: string
}

const deviceId = '90000000-0000-4000-8000-000000000999'
async function phone(page: Page, options: Options = {}) {
  const server = noticesServer(options.has ? { permission: 'granted', ...options } : options)
  await page.clock.setFixedTime(new Date(now))
  await page.addInitScript(
    ({ language, theme }) => {
      localStorage.setItem('rytta-language', language)
      localStorage.setItem('rytta-theme', theme)
    },
    { language: options.language ?? 'es', theme: options.theme ?? 'default' },
  )
  if (options.has) {
    const on = (kind: Kind) => options.has!.includes(kind)
    const switches = {
      turn: on('turn'),
      gift: on('gift'),
      show: on('show'),
      next: on('next'),
      join: on('join'),
    }
    const user = options.dm ? dmId : playerId
    const endpoint = 'https://fcm.googleapis.com/fcm/send/seeded'
    server.devices.push({
      id: deviceId,
      user,
      endpoint,
      switches,
      muted_until: options.muted ? mutedUntil : null,
    })
    await page.addInitScript(
      ({ key, mark, endpoint }) => {
        if (sessionStorage.getItem('test.seeded')) return
        sessionStorage.setItem('test.seeded', '1')
        localStorage.setItem(key, mark)
        localStorage.setItem('test.push.endpoint', endpoint)
      },
      {
        key: `rytta.push:${user}`,
        mark: JSON.stringify({ id: deviceId, switches }),
        endpoint,
      },
    )
  }
  await identityFixture(page, {
    player: !options.dm,
    linkedPlayer: options.dm,
    party: true,
    sheet: 'complete',
    modules: ['party', 'combat'],
    campaignName: 'La Puerta de Sal',
  })
  await installNotices(page, server)
  return server
}

/** Arin waits for the turn: Bea acts, or somebody nobody sees. */
async function fight(page: Page, options: Options & { hiddenTurn?: boolean } = {}) {
  const notices = await phone(page, options)
  const combat = combatServer()
  combat.seedActive()
  await combat.install(page)
  pass(combat)
  await page.goto(`./campaign/${campaignId}/combat`)
  if (!options.dm) await expect(page.locator('.combat-table-countdown')).toBeVisible()
  return { notices, combat }
}
type Combat = ReturnType<typeof combatServer>
function pass(combat: Combat) {
  const encounter = combat.encounters[0]!
  combat.act('advance_turn', {
    target_encounter: encounter.id,
    direction: 1,
    expected_active: encounter.active,
  })
}
/** The page reads the fight again, as it does on coming back to it. */
const reread = (page: Page) =>
  page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
    window.dispatchEvent(new Event('focus'))
  })

async function card(page: Page, options: Options = {}) {
  const notices = await phone(page, options)
  await nextSessionServer({
    dmIds: [dmId],
    people: [
      {
        user_id: playerId,
        name: null,
        character: { id: characterId, name: 'Arin', class_key: 'bard' },
        answer: options.going === undefined ? 'yes' : options.going,
      },
    ],
    date: { day: '2027-01-07', time: '19:00', place: 'Casa de Olga' },
    now: options.setAt ?? now,
  }).install(page)
  await page.goto(`./campaign/${campaignId}/party`)
  if (!options.dm) await expect(page.locator('section.player-card')).toBeVisible()
  return { notices }
}
const open = (place: Place, page: Page, options: Options = {}) =>
  place === 'fight' ? fight(page, options) : card(page, options)

const kindOf = { fight: 'turn', card: 'next' } as const
const offers = {
  fight: /^(Avisarme cuando me toque|Notify me when it’s my turn)$/,
  card: /^(Recordármelo|Remind me)$/,
}
const said = {
  fight: 'Te avisaremos cuando te toque',
  card: 'Te lo recordaremos la víspera a las 18:00',
}
const line = (page: Page) => page.locator('.notice-line')
const offer = (page: Page, place: Place) =>
  line(page).getByRole('button', { name: offers[place], exact: true })
const change = (page: Page) => page.getByRole('button', { name: 'Ajustes de los avisos' })
const retry = (page: Page) => page.getByRole('button', { name: 'Reintentar' })
const drawer = (page: Page) => page.getByRole('dialog', { name: /^(Ajustes|Settings)$/ })
const section = (page: Page) =>
  drawer(page).getByRole('region', { name: /^(Avisos en este|Notices on this)/ })
const toggle = (page: Page, name: string | RegExp) =>
  section(page).getByRole('switch', { name, exact: true })
const steps = (page: Page) =>
  page.getByRole('dialog', { name: /^(Pon Rytta en tu pantalla|Add Rytta to your Home)/ })

async function settings(page: Page) {
  await profileMenu(page).click()
  await page.getByRole('menuitem', { name: /^(Ajustes|Settings)$/ }).click()
  await expect(drawer(page)).toBeVisible()
}
/** The answer of the server has come, so nothing drawn means nothing offered. */
async function answered(page: Page, server: NoticesServer) {
  await expect.poll(() => server.of('get_push_config').length).toBeGreaterThan(0)
  await page.waitForLoadState('networkidle')
}

async function still(page: Page) {
  await page.locator('body').evaluate((node) =>
    Promise.all(
      node
        .getAnimations({ subtree: true })
        .filter((one) => one.effect?.getComputedTiming().iterations !== Infinity)
        .map((one) => one.finished.catch(() => null)),
    ),
  )
}
async function audit(page: Page, scope: string, frame = scope) {
  await still(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const within = await page
    .locator(frame)
    .first()
    .evaluate((node) => node.scrollWidth <= node.clientWidth + 1)
  expect(within, 'nothing reaches past its frame').toBe(true)
  await expectTouchTargets(page.locator(scope), 'button:visible, .notice-row:visible', {
    height: 44,
    width: 44,
  })
  expect(await clippedLabels(page.locator(scope), 'button:visible')).toEqual([])
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include(scope)
    .analyze()
  expect(axe.violations).toEqual([])
}
async function shot(page: Page, name: string, target?: string) {
  if (!evidence) return
  await still(page)
  await page.evaluate(() => document.fonts.ready)
  if (target) await page.locator(target).first().scrollIntoViewIfNeeded()
  await page.screenshot({ path: `${evidence}/b4-${name}-${page.viewportSize()!.width}.png` })
}
const large = (page: Page) =>
  page.evaluate(() => void (document.documentElement.style.fontSize = '150%'))

// ---------- The table of states: in the fight and on the card ----------

for (const place of ['fight', 'card'] as const) {
  const kind = kindOf[place]

  test(`RYT-264 ${place}: closed, nothing is drawn or asked of the phone`, async ({ page }) => {
    const { notices } = await open(place, page, { open: false })
    await answered(page, notices)
    await expect(line(page)).toHaveCount(0)
    await expect(page.locator('.player-card-slot:visible')).toHaveCount(0)
  })

  test(`RYT-264 ${place}: the line asks, and says so once it is on`, async ({ page }) => {
    const { notices } = await open(place, page)
    await expect(offer(page, place)).toBeVisible()
    expect((await phoneState(page)).asked).toBe(0)
    await audit(page, '.notice-line')
    await shot(page, `${place}-ask`, '.notice-line')

    const release = notices.hold('register_push_device')
    await offer(page, place).focus()
    await page.keyboard.press('Enter')
    await expect(offer(page, place)).toHaveAttribute('aria-disabled', 'true')
    await expect(offer(page, place)).toBeFocused()
    expect((await phoneState(page)).asked).toBe(1)
    await audit(page, '.notice-line')
    await shot(page, `${place}-working`, '.notice-line')
    // Pressed again while it waits: nothing more is asked.
    await page.keyboard.press('Enter')
    release()

    await expect(line(page).getByRole('status')).toHaveText(said[place])
    await expect(change(page)).toBeFocused()
    expect((await phoneState(page)).asked).toBe(1)
    // What they asked for, and with the first one what the DM shows (RYT-266, P4 A).
    expect(notices.devices.map(({ switches }) => switches)).toEqual([
      { turn: false, gift: false, show: true, next: false, join: false, [kind]: true },
    ])
    await audit(page, '.notice-line')
    await shot(page, `${place}-on`, '.notice-line')

    // It opens Ajustes at that switch, and gives the keyboard back.
    await page.keyboard.press('Enter')
    const own = toggle(page, place === 'fight' ? 'Cuando me toca' : 'La próxima sesión')
    await expect(own).toBeFocused()
    await expect(own).toBeChecked()
    await expect(section(page).getByRole('heading')).toBeInViewport()
    await shot(page, `${place}-change`)
    await page.keyboard.press('Escape')
    await expect(drawer(page)).toHaveCount(0)
    await expect(change(page)).toBeFocused()

    // Another visit has nothing to say.
    await page.reload()
    await answered(page, notices)
    await expect(
      page.locator(place === 'fight' ? '.combat-table-countdown' : 'section.player-card'),
    ).toBeVisible()
    await expect(line(page)).toHaveCount(0)
  })

  test(`RYT-264 ${place}: refused says so once, with the way to allow it`, async ({ page }) => {
    const { notices } = await open(place, page, { answer: 'denied' })
    await offer(page, place).focus()
    await page.keyboard.press('Enter')
    await expect(line(page).getByRole('status')).toHaveText('Avisos bloqueados')
    const how = line(page).getByRole('button', { name: 'Cómo permitirlos' })
    await expect(how).toBeFocused()
    await audit(page, '.notice-line')
    await shot(page, `${place}-refused`, '.notice-line')
    await page.keyboard.press('Enter')
    await expect(section(page)).toContainText('permítelos en los ajustes del sitio')
    await expect(section(page).getByRole('switch')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(how).toBeFocused()

    await page.reload()
    await expect(
      page.locator(place === 'fight' ? '.combat-table-countdown' : 'section.player-card'),
    ).toBeVisible()
    await page.waitForLoadState('networkidle')
    await expect(line(page)).toHaveCount(0)
    expect(notices.devices).toEqual([])
  })

  test(`RYT-264 ${place}: a question left unanswered and a failure can be tried again`, async ({
    page,
  }) => {
    const { notices } = await open(place, page, { answer: 'default' })
    await offer(page, place).click()
    await expect(line(page).getByRole('alert')).toHaveText(/^No has contestado a la pregunta del/)
    await expect(retry(page)).toBeFocused()
    await audit(page, '.notice-line')
    await shot(page, `${place}-unanswered`, '.notice-line')

    await page.evaluate(() => localStorage.setItem('test.push.permission', 'granted'))
    notices.fail('register_push_device')
    await page.keyboard.press('Enter')
    await expect(line(page).getByRole('alert')).toHaveText('No se han podido activar los avisos.')
    await expect(retry(page)).toBeFocused()
    // Never a subscription the server does not know.
    expect((await phoneState(page)).subscribed).toBe(false)
    await shot(page, `${place}-error`, '.notice-line')

    notices.mend()
    await page.keyboard.press('Enter')
    await expect(change(page)).toBeFocused()
    await expect(line(page).getByRole('alert')).toHaveCount(0)
  })

  test(`RYT-264 ${place}: off, on, without signal and without the means`, async ({
    page,
    context,
  }) => {
    // Another kind is on here: this one is still offered, and the phone is not asked again.
    const { notices } = await open(place, page, { has: ['gift'] })
    await expect(offer(page, place)).toBeVisible()
    await shot(page, `${place}-off`, '.notice-line')
    await offer(page, place).focus()
    await context.setOffline(true)
    await expect(line(page)).toHaveCount(0)
    // The keyboard is not dropped with the line.
    await expect(page.locator('#main-content')).toBeFocused()
    await shot(page, `${place}-offline`)
    await context.setOffline(false)
    await offer(page, place).click()
    await expect(change(page)).toBeVisible()
    // Not a first one: they have seen the switches and left that one off.
    expect(notices.devices[0]!.switches).toMatchObject({ gift: true, show: false, [kind]: true })
  })

  test(`RYT-264 ${place}: nothing for whoever has it on or cannot have it`, async ({ browser }) => {
    test.setTimeout(90_000)
    for (const [name, options] of [
      ['has it', { has: [kind] }],
      ['refused before', { permission: 'denied' }],
      ['no Web Push', { supported: false }],
      ['old iPhone', { apple: 'old' }],
    ] as [string, Options][]) {
      const page = await browser.newPage({ ...test.info().project.use })
      await open(place, page, options)
      await page.waitForLoadState('networkidle')
      await expect(line(page), name).toHaveCount(0)
      await page.close()
    }
  })

  test(`RYT-264 ${place}: on an iPhone the line opens the three steps`, async ({ page }) => {
    await open(place, page, { apple: 'browser' })
    await offer(page, place).focus()
    await page.keyboard.press('Enter')
    await expect(steps(page)).toBeVisible()
    await expect(steps(page).getByRole('listitem')).toHaveCount(3)
    await expect(steps(page).getByRole('listitem').last()).toContainText(
      place === 'fight'
        ? 'Y vuelve a tocar «Avisarme cuando me toque».'
        : 'Y vuelve a tocar «Recordármelo».',
    )
    await expect(steps(page)).toContainText('tendrás que entrar otra vez con tu cuenta')
    await audit(page, '[role="dialog"]', '.install-guide')
    await shot(page, `${place}-steps`)
    await page.keyboard.press('Escape')
    await expect(steps(page)).toHaveCount(0)
    await expect(offer(page, place)).toBeFocused()
    // The phone's Back closes it too.
    await offer(page, place).click()
    await expect(steps(page)).toBeVisible()
    await page.goBack()
    await expect(steps(page)).toHaveCount(0)
    await expect(line(page)).toBeVisible()
  })
}

// ---------- Where it stands ----------

test('RYT-264 the line comes under everything else of the turn, and moves nothing above it', async ({
  page,
}) => {
  const notices = await phone(page)
  const combat = combatServer()
  combat.seedActive()
  pass(combat)
  await combat.install(page)
  const release = notices.hold('get_push_config')
  await page.goto(`./campaign/${campaignId}/combat`)
  const above = ['.combat-table-actor', '.combat-table-countdown', '.combat-own-strip']
  const places = async () => {
    await expect(page.locator('.combat-own-strip')).toBeVisible()
    await still(page)
    return Promise.all(above.map((one) => page.locator(one).first().boundingBox()))
  }
  const before = await places()
  await expect(line(page)).toHaveCount(0)
  release()
  await expect(line(page)).toBeVisible()
  expect(await places()).toEqual(before)
  // The last strip of the panel, edge to edge.
  const [panel, ledge] = [
    (await page.locator('.combat-table-now').boundingBox())!,
    (await line(page).boundingBox())!,
  ]
  // Inside the panel's own edge, whatever its width.
  const edge = await page
    .locator('.combat-table-now')
    .evaluate((el) => parseFloat(getComputedStyle(el).borderLeftWidth))
  expect(Math.abs(panel.x + edge - ledge.x)).toBeLessThanOrEqual(1)
  expect(Math.abs(panel.width - edge * 2 - ledge.width)).toBeLessThanOrEqual(1)
  expect(Math.abs(panel.y + panel.height - edge - (ledge.y + ledge.height))).toBeLessThanOrEqual(1)
  // Never a filled button.
  expect(await line(page).locator('.mantine-Button-root, [data-variant="filled"]').count()).toBe(0)
})

test('RYT-264 it waits with the Player: not on the own turn, and through a hidden one', async ({
  page,
}) => {
  const { combat } = await fight(page)
  await offer(page, 'fight').click()
  await expect(change(page)).toBeFocused()
  // Somebody nobody sees acts: another panel, the same line, and the keyboard still on it.
  const goblin = combat.encounters[0]!.combatants.find((one) => one.name.startsWith('Goblin'))!
  goblin.hidden = true
  combat.encounters[0]!.active = goblin.id
  combat.encounters[0]!.revision += 1
  await reread(page)
  await expect(page.locator('.is-hidden-turn')).toBeVisible()
  await expect(line(page).getByRole('status')).toHaveText(said.fight)
  await expect(change(page)).toBeFocused()
  await audit(page, '.combat-table-now')
  await shot(page, 'fight-hidden-turn', '.notice-line')
  // The own turn has one thing to do, and the keyboard does not land on it by itself.
  combat.encounters[0]!.active = combat.encounters[0]!.combatants.find(
    (one) => one.character_id === characterId,
  )!.id
  combat.encounters[0]!.revision += 1
  await reread(page)
  await expect(page.locator('#combat-end-turn')).toBeVisible()
  await expect(line(page)).toHaveCount(0)
  await expect(page.locator('#main-content')).toBeFocused()
  await shot(page, 'fight-own-turn')
})

test('RYT-264 a DM, and the DM as a Player, are offered nothing in a fight', async ({ page }) => {
  const { notices } = await fight(page, { dm: true })
  await page.waitForLoadState('networkidle')
  await expect(line(page)).toHaveCount(0)
  await enterPlayerView(page)
  await page.waitForLoadState('networkidle')
  await expect(line(page)).toHaveCount(0)
  expect(notices.of('get_push_config')).toEqual([])
})

test('RYT-264 the card never promises a reminder that will not come', async ({ browser }) => {
  test.setTimeout(90_000)
  for (const [name, options, drawn] of [
    ['going', { going: 'yes' }, true],
    ['no answer yet', { going: null }, true],
    ['not going', { going: 'no' }, false],
    ['set too late', { setAt: '2027-01-06T12:30:00Z' }, false],
  ] as [string, Options, boolean][]) {
    const page = await browser.newPage({ ...test.info().project.use })
    const { notices } = await card(page, options)
    if (drawn) await expect(offer(page, 'card'), name).toBeVisible()
    else {
      await page.waitForLoadState('networkidle')
      await expect(line(page), name).toHaveCount(0)
      expect(notices.of('get_push_config'), name).toEqual([])
    }
    if (options.going === null) {
      await shot(page, 'card-unanswered-date', '.notice-line')
      // The eve is told to who goes: until they say so, it depends on it.
      await offer(page, 'card').click()
      await expect(line(page).getByRole('status')).toHaveText(
        'Si vas, te lo recordaremos la víspera a las 18:00',
      )
      // One filled action, and it is still the answer.
      await expect(
        page.locator('#main-content .mantine-Button-root[data-variant="filled"]'),
      ).toHaveText(['Voy'])
    }
    await page.close()
  }
})

// ---------- Ajustes ----------

test('RYT-264 Ajustes: closed there is no section', async ({ page }) => {
  const { notices } = await card(page, { open: false })
  await settings(page)
  await answered(page, notices)
  await expect(drawer(page).getByRole('heading', { name: 'Tema' })).toBeAttached()
  await expect(section(page)).toHaveCount(0)
})

test('RYT-264 Ajustes: a switch per kind, the whole row, and the last one takes it all away', async ({
  page,
}) => {
  const { notices } = await card(page)
  await settings(page)
  await expect(section(page).getByRole('switch')).toHaveCount(4)
  await expect(section(page).locator('.notice-row')).toHaveText([
    'Cuando me toca',
    'Cuando me dan algo',
    'Cuando me enseñan algo',
    'La próxima sesión',
  ])
  await expect(toggle(page, 'Alguien pide entrar')).toHaveCount(0)
  await expect(section(page).getByRole('button')).toHaveCount(0)
  await section(page).scrollIntoViewIfNeeded()
  await audit(page, '.settings-drawer .notice-settings')
  await shot(page, 'settings-ask', '.notice-settings')

  // The corners of the row belong to it.
  const row = page.locator('.notice-row').first()
  await row.click({ position: { x: 3, y: 3 } })
  await expect(toggle(page, 'Cuando me toca')).toBeChecked()
  const box = (await row.boundingBox())!
  await expect(toggle(page, 'Cuando me toca')).not.toHaveAttribute('aria-disabled')
  await row.click({ position: { x: box.width - 3, y: box.height - 3 } })
  await expect(toggle(page, 'Cuando me toca')).not.toBeChecked()
  await expect.poll(() => notices.devices.length).toBe(0)
  await expect.poll(async () => (await phoneState(page)).subscribed).toBe(false)

  // By keyboard, held by the server on the way: the switch waits as it was asked to be.
  await expect(toggle(page, 'Cuando me dan algo')).not.toHaveAttribute('aria-disabled')
  const release = notices.hold('register_push_device')
  await toggle(page, 'Cuando me dan algo').focus()
  await page.keyboard.press('Space')
  await expect(toggle(page, 'Cuando me dan algo')).toBeChecked()
  await expect(toggle(page, 'Cuando me dan algo')).toHaveAttribute('aria-disabled', 'true')
  await shot(page, 'settings-working', '.notice-settings')
  release()
  await expect(section(page).getByRole('button', { name: /^Silenciar hasta mañana/ })).toBeVisible()
  await expect(toggle(page, 'Cuando me dan algo')).toBeFocused()
  // Turned on here, it is the only one: whoever chooses in Ajustes gets what they chose.
  expect(notices.devices[0]!.switches).toEqual({
    turn: false,
    gift: true,
    show: false,
    next: false,
    join: false,
  })
})

test('RYT-266 Ajustes: what is shown comes on with the first notice, once', async ({ page }) => {
  const { notices } = await card(page)
  await offer(page, 'card').click()
  await change(page).click()
  const shown = toggle(page, 'Cuando me enseñan algo')
  await expect(shown).toBeChecked()
  await audit(page, '.settings-drawer .notice-settings')
  await shot(page, 'settings-first', '.notice-mute')
  await shown.focus()
  await page.keyboard.press('Space')
  await expect(shown).not.toBeChecked()
  await expect.poll(() => notices.devices[0]!.switches.show).toBe(false)

  // Every notice off, and later the line again: it stays as they left it.
  await toggle(page, 'La próxima sesión').focus()
  await page.keyboard.press('Space')
  await expect.poll(() => notices.devices.length).toBe(0)
  await page.keyboard.press('Escape')
  await page.reload()
  await offer(page, 'card').click()
  await expect(change(page)).toBeVisible()
  expect(notices.devices[0]!.switches).toMatchObject({ next: true, show: false })
})

test('RYT-264 Ajustes: silence until tomorrow, and back', async ({ page }) => {
  const { notices } = await card(page, { has: ['turn', 'gift', 'next'] })
  await settings(page)
  const mute = section(page).getByRole('button')
  await expect(mute).toHaveText('Silenciar hasta mañanaVuelven a las 9:00')
  await audit(page, '.settings-drawer .notice-settings')
  await shot(page, 'settings-on', '.notice-mute')
  await mute.focus()
  await page.keyboard.press('Enter')
  await expect(mute).toHaveText('Silenciados hasta las 9:00Volver a recibirlos')
  await expect(mute).toBeFocused()
  expect(notices.devices[0]!.muted_until).toBe(mutedUntil)
  await audit(page, '.settings-drawer .notice-settings')
  await shot(page, 'settings-muted', '.notice-mute')
  await page.keyboard.press('Enter')
  await expect(mute).toHaveText('Silenciar hasta mañanaVuelven a las 9:00')
  expect(notices.devices[0]!.muted_until).toBeNull()

  notices.fail('mute_push_device')
  await page.keyboard.press('Enter')
  await expect(section(page).getByRole('alert')).toHaveText('No se ha guardado el cambio.')
  await expect(section(page).getByRole('button', { name: 'Reintentar' })).toBeVisible()
})

test('RYT-264 Ajustes: who directs a campaign hears who asks to join', async ({ page }) => {
  const { notices } = await card(page, { dm: true, has: ['turn', 'gift', 'next', 'join'] })
  await settings(page)
  await expect(section(page).getByRole('switch')).toHaveCount(5)
  const join = toggle(page, 'Alguien pide entrar')
  await expect(join).toBeChecked()
  await expect(join).toHaveAccessibleDescription('Solo donde diriges')
  await audit(page, '.settings-drawer .notice-settings')
  await shot(page, 'settings-dm', '.notice-mute')
  await join.focus()
  await page.keyboard.press('Space')
  await expect(join).not.toBeChecked()
  await expect.poll(() => notices.devices[0]!.switches.join).toBe(false)
})

test('RYT-264 Ajustes: a change that fails stays as it was, says why and can be tried again', async ({
  page,
}) => {
  const { notices } = await card(page, { has: ['turn'] })
  await settings(page)
  notices.fail('set_push_device')
  await toggle(page, 'La próxima sesión').focus()
  await page.keyboard.press('Space')
  await expect(section(page).getByRole('alert')).toHaveText('No se ha guardado el cambio.')
  await expect(toggle(page, 'La próxima sesión')).not.toBeChecked()
  await audit(page, '.settings-drawer .notice-settings')
  await shot(page, 'settings-error', '.notice-failure')
  notices.mend()
  await section(page).getByRole('button', { name: 'Reintentar' }).focus()
  await page.keyboard.press('Enter')
  await expect(toggle(page, 'La próxima sesión')).toBeChecked()
  // The button went with the failure: the keyboard is on its switch.
  await expect(toggle(page, 'La próxima sesión')).toBeFocused()
})

test('RYT-264 Ajustes: what to do when the phone refused', async ({ page }) => {
  await card(page, { answer: 'denied' })
  await settings(page)
  await toggle(page, 'Cuando me toca').focus()
  await page.keyboard.press('Space')
  await expect(section(page)).toContainText(
    'Para recibirlos, permítelos en los ajustes del sitio, en tu navegador.',
  )
  await expect(section(page).getByRole('switch')).toHaveCount(0)
  // The switches went: the keyboard is on what took their place, inside the drawer.
  await expect(page.locator('.notice-settings')).toBeFocused()
  await audit(page, '.settings-drawer .notice-settings')
  await shot(page, 'settings-refused', '.notice-settings')
})

test('RYT-264 Ajustes: without signal the switches stay as they were, out of use', async ({
  page,
  context,
}) => {
  const { notices } = await card(page, { has: ['turn'] })
  await settings(page)
  await expect(toggle(page, 'Cuando me toca')).toBeChecked()
  await context.setOffline(true)
  await expect(section(page).getByRole('status').filter({ hasText: /./ })).toHaveText(
    'Sin conexión. Podrás cambiarlos cuando vuelva.',
  )
  await expect(toggle(page, 'Cuando me toca')).toBeChecked()
  await toggle(page, 'Cuando me toca').focus()
  await page.keyboard.press('Space')
  await expect(toggle(page, 'Cuando me toca')).toBeChecked()
  expect(notices.of('set_push_device')).toEqual([])
  await audit(page, '.settings-drawer .notice-settings')
  await shot(page, 'settings-offline', '.notice-settings')
})

for (const [name, options, text] of [
  ['unsupported', { supported: false }, 'Este navegador no puede recibir avisos.'],
  ['old', { apple: 'old' }, 'Actualiza tu iPhone o iPad para recibir avisos.'],
  [
    'refused-apple',
    { apple: 'installed', permission: 'denied' },
    'actívalos en Ajustes › Notificaciones › Rytta.',
  ],
] as [string, Options, string][])
  test(`RYT-264 Ajustes: ${name} is one line and no switch`, async ({ page }) => {
    await card(page, options)
    await settings(page)
    await expect(section(page)).toContainText(text)
    await expect(section(page).getByRole('switch')).toHaveCount(0)
    await audit(page, '.settings-drawer .notice-settings')
    await shot(page, `settings-${name}`, '.notice-settings')
  })

test('RYT-264 Ajustes: on an iPhone a switch opens the steps, over the drawer', async ({
  page,
}) => {
  await card(page, { apple: 'browser' })
  await settings(page)
  await toggle(page, 'Cuando me dan algo').focus()
  await page.keyboard.press('Space')
  await expect(steps(page)).toBeVisible()
  await expect(steps(page)).toContainText('Y enciende el aviso en Ajustes.')
  await shot(page, 'settings-steps')
  // Escape closes the steps and leaves Ajustes where it was.
  await page.keyboard.press('Escape')
  await expect(steps(page)).toHaveCount(0)
  await expect(drawer(page)).toBeVisible()
  await expect(toggle(page, 'Cuando me dan algo')).toBeFocused()
  await expect(toggle(page, 'Cuando me dan algo')).not.toBeChecked()
  await page.keyboard.press('Escape')
  await expect(drawer(page)).toHaveCount(0)
})

// ---------- Sizes, themes, languages and large text ----------

const sizes = (info: TestInfo) =>
  info.project.name.endsWith('mobile') ? [320, 360, 390] : [820, 1280]
for (const language of ['es', 'en'] as const)
  for (const theme of ['default', 'parchment'])
    for (const text of [100, 150])
      test(`RYT-264 every piece fits: ${language}, ${theme}, ${text}%`, async ({ page }, info) => {
        limitMatrix(info, language === 'es')
        test.setTimeout(150_000)
        const label = `${language}-${theme === 'default' ? 'dark' : 'light'}-${text}`
        const look = { language, theme }
        const height = page.viewportSize()!.height
        for (const width of sizes(info)) {
          await page.setViewportSize({ width, height })
          const fresh = await page.context().newPage()
          await fresh.setViewportSize({ width, height })
          await fight(fresh, { ...look, apple: 'browser' })
          if (text === 150) await large(fresh)
          await expect(offer(fresh, 'fight')).toBeVisible()
          await audit(fresh, '.combat-table-now')
          await shot(fresh, `size-fight-${label}`, '.notice-line')
          await offer(fresh, 'fight').click()
          await expect(steps(fresh)).toBeVisible()
          await audit(fresh, '[role="dialog"]', '.install-guide')
          await shot(fresh, `size-steps-${label}`)
          await fresh.close()

          const second = await page.context().newPage()
          await second.setViewportSize({ width, height })
          await card(second, { ...look, has: ['turn', 'gift'] })
          if (text === 150) await large(second)
          await expect(offer(second, 'card')).toBeVisible()
          await audit(second, '.party-lead')
          await shot(second, `size-card-${label}`, '.notice-line')
          await offer(second, 'card').click()
          await expect(line(second).getByRole('status')).not.toBeEmpty()
          await audit(second, '.party-lead')
          await shot(second, `size-card-on-${label}`, '.notice-line')
          await settings(second)
          await expect(section(second).getByRole('switch')).toHaveCount(4)
          await audit(second, '.settings-drawer .notice-settings')
          await shot(second, `size-settings-${label}`, '.notice-mute')
          await second.close()
        }
      })
