import { test, expect, type Page, type Route } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { beaId, campaignId, characterId, identityFixture, peerId } from './fixtures/identity.ts'
import { dmHomeOrder, dmHomeServer } from './fixtures/dm-home.ts'
import { realtimeFixture } from './fixtures/realtime.ts'
import { expectTouchTargets } from './fixtures/audit.ts'

/**
 * RYT-255: the DM command centre. "Ahora" in each of its states, the party, "Te esperan" settled
 * in place with a held commit (nothing is sent for five seconds), slow answers and warm caches
 * recorded frame by frame, the keyboard, axe and the landing's request rate.
 */
const origin = 'https://rytta-test.supabase.co'
const home = `./campaign/${campaignId}`
const evidence = 'docs/evidence/ui-review/ryt-255'
const encounterId = '90000000-0000-4000-8000-000000000001'
const otherEncounterId = '90000000-0000-4000-8000-000000000002'
const joinId = 'a0000000-0000-4000-8000-000000000001'
const sessionOpened = () => new Date(Date.now() - 80 * 60_000).toISOString()

type Json = Record<string, unknown>
const json = (route: Route, data: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

const encounter = (over: Json = {}) => ({
  id: encounterId,
  name: 'Emboscada en el muelle',
  status: 'active',
  round: 3,
  updated_at: new Date().toISOString(),
  started_at: new Date().toISOString(),
  ended_at: null,
  combatants: 4,
  needs_initiative: false,
  ...over,
})

const combatant = (id: string, name: string, over: Json = {}) => ({
  id,
  kind: 'npc',
  side: 'enemy',
  name,
  initiative: 10,
  in_turn_order: true,
  is_active: false,
  is_own: false,
  can_act: true,
  defeated: false,
  ...over,
})

/** The fight: Bea acts, then a hidden lurker (never named, R4), the bandit and Arin. */
const fightState = (active: 'bea' | 'hidden' = 'bea') => ({
  viewer: { role: 'dm' },
  encounter: {
    id: encounterId,
    name: 'Emboscada en el muelle',
    status: 'active',
    round: 3,
    revision: 4,
  },
  combatants: [
    combatant('91000000-0000-4000-8000-000000000001', 'Bea', {
      kind: 'character',
      side: 'party',
      character_id: beaId,
      initiative: 19,
      is_active: active === 'bea',
    }),
    combatant('91000000-0000-4000-8000-000000000002', 'Acechador', {
      hidden: true,
      initiative: 18,
      is_active: active === 'hidden',
    }),
    combatant('91000000-0000-4000-8000-000000000003', 'Bandido real', {
      public_name: 'Bandido 1',
      initiative: 17,
    }),
    combatant('91000000-0000-4000-8000-000000000004', 'Arin', {
      kind: 'character',
      side: 'party',
      character_id: characterId,
      initiative: 15,
    }),
  ],
  effects: [],
  events: [],
})

type World = {
  fight?: boolean
  initiative?: boolean
  otherFight?: boolean
  session?: boolean
  thread?: boolean
  rest?: boolean
  joins?: number
  /** Delay every read the landing makes (ms). */
  slow?: number
}

/** Routes the reads of the landing for one state of the table. Later routes win in Playwright. */
async function world(page: Page, state: World = {}) {
  const fixture = await identityFixture(page, { party: true, sheet: 'complete' })
  const server = dmHomeServer()
  server.install(page)
  const decided: Json[] = []
  const slow = async () => {
    if (state.slow) await later(state.slow)
  }
  const joins = Array.from({ length: state.joins ?? 0 }, (_, at) => ({
    id: `a0000000-0000-4000-8000-00000000000${at + 1}`,
    user_id: `10000000-0000-4000-8000-00000000009${at}`,
    display_name: ['Oriol', 'Nuria', 'Pau'][at] ?? 'Jugador',
    email: `p${at}@example.com`,
    status: 'pending',
    created_at: new Date(Date.now() - (5 - at) * 60_000).toISOString(),
    decided_at: null,
  }))
  const live = {
    session: state.session
      ? {
          id: '7b000000-0000-4000-8000-0000000000aa',
          episode: 4,
          opened_at: sessionOpened(),
          opened_by: null,
          closed_at: null,
          closed_by: null,
          chapter_id: null,
        }
      : null,
  }
  await page.route('**/rest/v1/rpc/list_encounters', async (route) => {
    await slow()
    const list = [
      ...(state.fight
        ? [encounter(state.initiative ? { status: 'initiative', round: 0 } : {})]
        : []),
      ...(state.otherFight ? [encounter({ id: otherEncounterId, name: 'El faro', round: 1 })] : []),
    ]
    return json(route, list)
  })
  await page.route('**/rest/v1/rpc/get_combat_state', async (route) => {
    await slow()
    return json(route, fightState())
  })
  await page.route('**/rest/v1/rpc/get_session_continuity', async (route) => {
    await slow()
    return json(route, {
      lastEncounter: null,
      privateNote: '',
      nextScene: state.thread ? 'Bajan a la cripta del faro' : '',
      pendingReward: state.thread ? '120 po' : '',
      sharedRecap: state.thread ? 'La tormenta los dejó en el muelle.' : '',
      revision: state.thread ? 2 : 0,
    })
  })
  await page.route('**/rest/v1/rpc/get_chronicle_live', async (route) => {
    await slow()
    return json(route, {
      now: new Date().toISOString(),
      dm: true,
      next_episode: live.session ? 5 : 4,
      session: live.session ?? server.session(),
      notes: live.session
        ? [
            {
              id: '7c000000-0000-4000-8000-0000000000a1',
              session_id: live.session.id,
              kind: 'text',
              body: 'Arin rompe el sello de la cripta',
              person_id: null,
              fact_id: null,
              picture: null,
              dm_only: false,
              noted_at: new Date(Date.now() - 5 * 60_000).toISOString(),
              created_by: null,
              created_at: new Date(Date.now() - 5 * 60_000).toISOString(),
            },
          ]
        : [],
    })
  })
  await page.route('**/rest/v1/rpc/list_campaign_join_requests', async (route) => {
    await slow()
    return json(
      route,
      joins.filter((join) => join.status === 'pending'),
    )
  })
  await page.route('**/rest/v1/rpc/decide_campaign_join', async (route) => {
    const body = route.request().postDataJSON() as Json
    decided.push(body)
    const join = joins.find((candidate) => candidate.id === body.join_request_id)
    if (!join || join.status !== 'pending')
      return json(route, { message: 'Request unavailable' }, 400)
    join.status = body.accept ? 'accepted' : 'refused'
    return json(route, {
      status: join.status,
      campaign_id: campaignId,
      user_id: join.user_id,
    })
  })
  if (state.rest) fixture.openRest('short', { user: peerId, character: beaId })
  return { fixture, server, decided, joins }
}

/** The one filled accent control of the page (more than one breaks the rule of the view). */
async function filledControls(page: Page) {
  return page.evaluate(() => {
    const probe = document.createElement('i')
    probe.style.color = 'var(--app-accent)'
    document.body.append(probe)
    const accent = getComputedStyle(probe).color
    probe.remove()
    return [...document.querySelectorAll<HTMLElement>('main a, main button')]
      .filter((el) => el.offsetParent && getComputedStyle(el).backgroundColor === accent)
      .map((el) => el.textContent?.trim())
  })
}

async function axeClean(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const audit = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(
    audit.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
  ).toEqual([])
}

async function shoot(page: Page, name: string, width: number) {
  if (!process.env.RYT_EVIDENCE) return
  await page.waitForTimeout(250)
  await page.screenshot({ path: `${evidence}/${name}-${width}.png`, fullPage: true })
}

const now = (page: Page) => page.getByRole('region', { name: 'Ahora' })
const waiting = (page: Page) => page.getByRole('region', { name: 'Te esperan' })
const width = (page: Page) => page.viewportSize()!.width

test.describe('Ahora', () => {
  test('a fight: name, round, whose turn, the party with the turn marked, one filled Continuar', async ({
    page,
  }) => {
    await world(page, { fight: true })
    await page.goto(home)
    const card = now(page)
    await expect(card).toContainText('En combate')
    await expect(card).toContainText('Ronda 3')
    await expect(card).toContainText('Emboscada en el muelle')
    await expect(card).toContainText('Turno de Bea')
    // R4: the hidden lurker is never named; the bandit goes by its table alias.
    await expect(card).toContainText('luego Bandido 1, Arin')
    await expect(card).not.toContainText('Acechador')
    await expect(card).not.toContainText('Bandido real')
    const continuar = card.getByRole('link', { name: 'Continuar' })
    await expect(continuar).toHaveAttribute('href', new RegExp(`/combat/${encounterId}$`))
    await expect(continuar).toHaveAccessibleDescription('Emboscada en el muelle')
    await expect(card.getByRole('link', { name: /^Bea, le toca/ })).toHaveAttribute(
      'aria-current',
      'true',
    )
    // During a fight the party is inside the card; there is no second row.
    await expect(page.getByRole('region', { name: 'El grupo' })).toHaveCount(0)
    expect(await filledControls(page)).toEqual(['Continuar'])
    await axeClean(page)
    await expectTouchTargets(page, 'main a:visible, main button:visible')
    await shoot(page, 'now-fight', width(page))
  })

  test('a hidden creature acting reads Turno oculto', async ({ page }, info) => {
    test.skip(info.project.name !== 'identity-mobile', 'text only')
    await world(page, { fight: true })
    await page.route('**/rest/v1/rpc/get_combat_state', (route) =>
      json(route, fightState('hidden')),
    )
    await page.goto(home)
    await expect(now(page)).toContainText('Turno oculto')
    await expect(now(page)).not.toContainText('Acechador')
  })

  test('initiative: no round and no turn line, still one Continuar', async ({ page }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    await world(page, { fight: true, initiative: true })
    await page.goto(home)
    await expect(now(page)).toContainText('Iniciativa')
    await expect(now(page)).not.toContainText('Turno de')
    expect(await filledControls(page)).toEqual(['Continuar'])
  })

  test('a fight with a session, another fight, a rest and joins: thin lines, capped', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    await world(page, { fight: true, session: true, otherFight: true, rest: true, joins: 2 })
    await page.goto(home)
    const lines = now(page).locator('.dm-now-lines > li')
    await expect(lines).toHaveCount(4)
    await expect(lines.nth(0)).toContainText('Sesión abierta')
    await expect(lines.nth(1)).toContainText('1 encuentro más en marcha')
    await expect(lines.nth(2)).toContainText('Descanso corto')
    await expect(lines.nth(3)).toContainText('y 2 más')
    // What overflows waits in Te esperan, each once.
    await expect(waiting(page).getByText('Oriol quiere unirse')).toBeVisible()
    await expect(waiting(page).getByText('Nuria quiere unirse')).toBeVisible()
    await expect(page.getByText('Oriol quiere unirse')).toHaveCount(1)
    // The banner yields to the row on the landing.
    await expect(page.locator('.rest-banner')).toHaveCount(0)
    expect(await filledControls(page)).toEqual(['Continuar'])
    await lines.nth(3).getByRole('button', { name: 'y 2 más' }).click()
    await expect(page.getByRole('heading', { name: 'Te esperan' })).toBeFocused()
    await axeClean(page)
    await expectTouchTargets(page, 'main a:visible, main button:visible')
    await shoot(page, 'now-fight-lines', width(page))
  })

  test('a session open: elapsed time, last note, filled Añadir nota, Cerrar sesión to the close', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    await world(page, { session: true, thread: true, joins: 1 })
    await page.goto(home)
    const card = now(page)
    await expect(card).toContainText('Sesión abierta')
    await expect(card).toContainText('1 h 20')
    await expect(card).toContainText('Abierta hace 1 h 20')
    await expect(card).toContainText('Arin rompe el sello de la cripta')
    await expect(card).toContainText('Bajan a la cripta del faro')
    await expect(card.getByRole('link', { name: 'Cerrar sesión' })).toHaveAttribute(
      'href',
      /\/session\?close=1$/,
    )
    // M4: the join is a thin line under the live card, not a row of Te esperan.
    await expect(card.getByText('Oriol quiere unirse')).toBeVisible()
    await expect(waiting(page)).toHaveCount(0)
    expect(await filledControls(page)).toEqual(['Añadir nota'])
    // The floating Note button would repeat the card's action.
    await expect(page.locator('.live-quill')).toHaveCount(0)
    await card.getByRole('button', { name: 'Añadir nota' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(card.getByRole('button', { name: 'Añadir nota' })).toBeFocused()
    await expect(page.getByRole('region', { name: 'El grupo' })).toBeVisible()
    await axeClean(page)
    await shoot(page, 'now-session', width(page))
  })

  test('the last time: next scene, reward, recap, and Empezar sesión flips the card to open', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    const { server } = await world(page, { thread: true })
    await page.goto(home)
    const card = now(page)
    await expect(card).toContainText('La última vez')
    await expect(card).toContainText('Bajan a la cripta del faro')
    await expect(card).toContainText('Recompensa pendiente: 120 po')
    await expect(card.getByRole('link', { name: 'Leer el resumen' })).toHaveAttribute(
      'href',
      /\/session$/,
    )
    await expect(page.getByRole('region', { name: 'El grupo' })).toBeVisible()
    expect(await filledControls(page)).toEqual(['Empezar sesión'])
    await axeClean(page)
    await shoot(page, 'now-thread', width(page))
    await card.getByRole('button', { name: 'Empezar sesión' }).click()
    await expect(card).toContainText('Sesión abierta')
    await expect(card.getByRole('button', { name: 'Añadir nota' })).toBeFocused()
    expect(server.calls.filter((call) => call.method === 'open_chronicle_session')).toHaveLength(1)
  })

  test('a first session: the preparation card holds the filled action, Empezar stays quiet', async ({
    page,
  }) => {
    const { server } = await world(page)
    server.set({
      prep: {
        recorded: false,
        hidden: false,
        players: 0,
        storeroom_live: 0,
        encounters: 0,
        session_started: false,
      },
    })
    await page.goto(home)
    await expect(now(page)).toContainText('Vuestra primera sesión')
    const prep = page.getByRole('region', { name: 'Prepara tu mesa' })
    await expect(prep).toBeVisible()
    const filled = await filledControls(page)
    expect(filled).toHaveLength(1)
    expect(filled[0]).not.toBe('Empezar sesión')
    await axeClean(page)
    await shoot(page, 'now-first', width(page))
  })

  test('a failed encounter read says so with a retry inside Ahora, and nothing is filled', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'identity-mobile', 'phone only')
    await world(page, { thread: true })
    let fail = true
    await page.route('**/rest/v1/rpc/list_encounters', (route) =>
      fail ? json(route, { message: 'unavailable' }, 500) : json(route, []),
    )
    await page.goto(home)
    await expect(now(page).getByRole('button', { name: 'Reintentar' })).toBeVisible({
      timeout: 20_000,
    })
    expect(await filledControls(page)).toEqual([])
    fail = false
    await now(page).getByRole('button', { name: 'Reintentar' }).click()
    await expect(now(page)).toContainText('La última vez')
  })
})

test.describe('Te esperan', () => {
  test('accept a join, then Deshacer inside five seconds: nothing is sent', async ({ page }) => {
    const { decided } = await world(page, { joins: 1 })
    await page.clock.install()
    await page.goto(home)
    const list = waiting(page)
    await list.getByRole('button', { name: 'Aceptar' }).click()
    await expect(list).toContainText('Oriol ya está en la mesa')
    const undo = list.getByRole('button', { name: 'Deshacer' })
    await expect(undo).toBeFocused()
    await expect(
      page.getByRole('status').filter({ hasText: 'Oriol ya está en la mesa' }),
    ).toHaveCount(1)
    await page.clock.runFor(3_000)
    await undo.click()
    await expect(list.getByRole('button', { name: 'Aceptar' })).toBeFocused()
    await page.clock.runFor(10_000)
    expect(decided).toEqual([])
    await shoot(page, 'waiting-join', width(page))
  })

  test('accept a join and let the window pass: sent once, the row leaves, focus moves on', async ({
    page,
  }) => {
    const { decided } = await world(page, { joins: 1, rest: true })
    await page.clock.install()
    await page.goto(home)
    const list = waiting(page)
    await expect(list.getByText('Descanso corto')).toBeVisible()
    await list.getByRole('button', { name: 'Aceptar' }).click()
    await page.clock.runFor(5_500)
    await expect.poll(() => decided.length).toBe(1)
    expect(decided[0]).toMatchObject({ join_request_id: joinId, accept: true })
    await expect(list.getByText('Oriol')).toHaveCount(0)
    // The next row's first action takes focus, never the page.
    await expect(list.getByRole('button', { name: 'Conceder' })).toBeFocused()
    await page.clock.runFor(10_000)
    expect(decided).toHaveLength(1)
  })

  test('leaving the page inside the window sends what is held', async ({ page }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    const { decided } = await world(page, { joins: 1 })
    await page.goto(home)
    await waiting(page).getByRole('button', { name: 'Rechazar a Oriol' }).click()
    await expect(waiting(page)).toContainText('Has rechazado a Oriol')
    await page
      .getByRole('navigation', { name: 'Navegación principal' })
      .getByRole('link', { name: 'Grupo' })
      .click()
    await expect(page).toHaveURL(/\/party$/)
    await expect.poll(() => decided.length).toBe(1)
    expect(decided[0]).toMatchObject({ join_request_id: joinId, accept: false })
  })

  test('a shop order at the listed price is approved in place; an offered price links', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    const { server } = await world(page)
    const order = server.addOrder(dmHomeOrder())
    server.addOrder(dmHomeOrder({ character_name: 'Bea', offered: true }))
    const responded: Json[] = []
    await page.route('**/rest/v1/rpc/respond_order', (route) => {
      responded.push(route.request().postDataJSON() as Json)
      server.removeOrder(order.id)
      return json(route, { order: null, id: order.id })
    })
    await page.clock.install()
    await page.goto(home)
    const list = waiting(page)
    await expect(list.getByText('Tomás: Poción de curación')).toBeVisible()
    await expect(list).toContainText('La Lonja · 100 po')
    await expect(list.getByRole('link', { name: /Bea ofrece otro precio/ })).toHaveAttribute(
      'href',
      /\/shops$/,
    )
    await axeClean(page)
    await shoot(page, 'waiting-order', width(page))
    await list.getByRole('button', { name: 'Aprobar' }).click()
    await expect(list).toContainText('Pedido aprobado')
    expect(responded).toEqual([])
    await page.clock.runFor(5_500)
    await expect.poll(() => responded.length).toBe(1)
    expect(responded[0]).toMatchObject({ target_order: order.id, decision: 'approve' })
    await expect(list.getByText('Pedido aprobado')).toHaveCount(0)
  })

  test('a rest is granted for the whole group with its votes shown (R3)', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    const { fixture } = await world(page, { rest: true })
    await page.clock.install()
    await page.goto(home)
    const list = waiting(page)
    await expect(list).toContainText('Lo pide')
    await expect(list).toContainText(/\d de \d a favor/)
    await list.getByRole('button', { name: 'Conceder' }).click()
    await expect(list).toContainText('Descanso concedido')
    await page.clock.runFor(5_500)
    await expect
      .poll(() => fixture.calls.filter((call) => call.method === 'resolve_rest_now').length)
      .toBe(1)
  })

  test('Te esperan is not drawn when nothing waits', async ({ page }, info) => {
    test.skip(info.project.name !== 'identity-mobile', 'phone only')
    await world(page, { thread: true })
    await page.goto(home)
    await expect(now(page)).toContainText('La última vez')
    await expect(waiting(page)).toHaveCount(0)
  })
})

test.describe('the landing as a whole', () => {
  test('the bar reads Inicio first, then Grupo, Combate, Mesa', async ({ page }, info) => {
    test.skip(info.project.name !== 'identity-mobile', 'the phone bar')
    await world(page)
    await page.goto(home)
    const bar = page.locator('.bottom-nav')
    await expect(bar.getByRole('link', { name: 'Inicio' })).toBeVisible()
    const names = await bar
      .getByRole('link')
      .evaluateAll((links) =>
        links.map((link) => link.getAttribute('aria-label') ?? link.textContent?.trim()),
      )
    expect(names[0]).toBe('Inicio')
    expect(names.slice(1, 2)).toEqual(['Grupo'])
    await expect(bar.getByRole('link', { name: 'Inicio' })).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Centro de mando DM')
  })

  test('two columns from 820 with no side list; the slot for the next session is kept', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-mobile', 'tablet and laptop')
    await world(page, { thread: true, joins: 1 })
    await page.goto(home)
    await expect(now(page)).toContainText('La última vez')
    const main = await page.locator('.dm-home-main').boundingBox()
    const side = await page.locator('.dm-home-side').boundingBox()
    expect(side!.x).toBeGreaterThan(main!.x + main!.width - 1)
    await expect(page.locator('[data-slot="next-session"]')).toHaveCount(1)
    const sideNav = page.locator('.dm-side-nav')
    if (width(page) < 1200) await expect(sideNav).toBeHidden()
    else await expect(sideNav).toBeVisible()
  })

  test('Ajustes de la campaña opens the seven with their values; Escape gives focus back', async ({
    page,
  }) => {
    await world(page)
    await page.goto(home)
    const row = page.getByRole('button', { name: 'Ajustes de la campaña' })
    await expect(row).toHaveAccessibleDescription('Miembros, Tesorería, Módulos activos y 4 más')
    await row.click()
    const sheet = page.getByRole('dialog', { name: 'Ajustes de la campaña' })
    await expect(sheet.getByRole('link')).toHaveCount(7)
    await expect(sheet.getByRole('link', { name: /^Miembros 4 miembros/ })).toBeVisible()
    await expect(sheet.getByRole('link', { name: 'Dados Dados físicos' })).toBeVisible()
    await axeClean(page)
    await shoot(page, 'settings-sheet', width(page))
    await page.keyboard.press('Escape')
    await expect(sheet).toHaveCount(0)
    await expect(row).toBeFocused()
    await row.click()
    await sheet.getByRole('link', { name: /^Tesorería/ }).click()
    await expect(page).toHaveURL(/panel=treasury$/)
  })

  test('a campaign from before gets the preparation card from what it has; Ocultar lasts', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    const { server } = await world(page, { thread: true })
    server.set({
      prep: {
        recorded: false,
        hidden: false,
        players: 3,
        storeroom_live: 0,
        encounters: 2,
        session_started: true,
      },
    })
    await page.route('**/rest/v1/rpc/update_campaign_start', (route) => {
      server.set({ prep: { ...server.state().prep, hidden: true } })
      return json(route, null)
    })
    await page.goto(home)
    const prep = page.getByRole('region', { name: 'Prepara tu mesa' })
    // Modules (Party only, no preset) and the storeroom are left; the rest is done.
    await expect(prep).toContainText('3 de 5')
    await prep.getByRole('button', { name: 'Ocultar' }).click()
    await expect(prep).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'En la mesa' })).toBeFocused()
    await page.reload()
    await expect(now(page)).toContainText('La última vez')
    await expect(page.getByRole('region', { name: 'Prepara tu mesa' })).toHaveCount(0)
  })

  test('keyboard: the reading order is the visual order, the shortcuts are reached', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    await world(page, { thread: true, joins: 1 })
    await page.goto(home)
    await expect(now(page)).toContainText('La última vez')
    await page.locator('#main-content').focus()
    const order: string[] = []
    for (let step = 0; step < 40; step++) {
      await page.keyboard.press('Tab')
      const label = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null
        if (!el || !el.closest('.dm-home')) return null
        return (el.getAttribute('aria-label') ?? el.textContent ?? '').trim()
      })
      if (label) order.push(label)
    }
    const at = (text: string) => order.findIndex((label) => label.includes(text))
    expect(at('Empezar sesión')).toBeGreaterThanOrEqual(0)
    expect(at('Empezar sesión')).toBeLessThan(at('Aceptar'))
    expect(at('Aceptar')).toBeLessThan(at('Abrir la mesa'))
    expect(at('Abrir la mesa')).toBeLessThan(at('Ajustes de la campaña'))
  })

  test('150% text: names ellipsize, the shortcuts stack, nothing scrolls sideways', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'identity-mobile', 'phone only')
    await world(page, { fight: true, rest: true })
    await page.addInitScript(() => localStorage.setItem('rytta-text-size', 'large'))
    await page.goto(home)
    await page.addStyleTag({ content: 'html { font-size: 150% !important; }' })
    await expect(now(page)).toContainText('Emboscada en el muelle')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await shoot(page, 'text-150', width(page))
  })
})

test.describe('slow answers and warm caches', () => {
  /** Per animation frame: the main card's text, the focused element and the party row's top. */
  async function record(page: Page) {
    await page.evaluate(() => {
      const w = window as unknown as {
        frames_: { text: string; focus: string; party: number | null }[]
      }
      w.frames_ = []
      const tick = () => {
        const card = document.querySelector('.dm-now-card')
        const party = document.querySelector('.party-glance-row')
        const active = document.activeElement
        w.frames_.push({
          text: card?.textContent ?? '',
          focus: active === document.body ? 'body' : (active?.tagName ?? 'none'),
          party: party ? party.getBoundingClientRect().top + window.scrollY : null,
        })
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
  }
  const frames = (page: Page) =>
    page.evaluate(
      () =>
        (window as unknown as { frames_: { text: string; focus: string; party: number | null }[] })
          .frames_,
    )

  test('every read 1.5 s late: a skeleton holds Ahora, the party row never jumps', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    const { server } = await world(page, { thread: true, slow: 1_500 })
    server.delay('get_dm_home', 1_500)
    await page.route('**/rest/v1/rpc/get_party_overview', async (route) => {
      await later(1_500)
      return route.fallback()
    })
    await page.goto(home)
    await expect(page.locator('.dm-now-card[data-state="loading"]')).toBeVisible()
    await record(page)
    await expect(now(page)).toContainText('La última vez', { timeout: 15_000 })
    await expect(page.locator('.party-glance-link').first()).toBeVisible({ timeout: 15_000 })
    await page.waitForTimeout(2_500)
    const seen = await frames(page)
    const tops = seen.map((frame) => frame.party).filter((top): top is number => top !== null)
    expect(tops.length).toBeGreaterThan(0)
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2)
    // Once the card has its state it never goes back to the skeleton.
    const first = seen.findIndex((frame) => frame.text.includes('La última vez'))
    expect(seen.slice(first).every((frame) => frame.text.includes('La última vez'))).toBe(true)
  })

  test('Empezar sesión on a slow answer: focus is never dropped on the page', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    const { server } = await world(page, { thread: true })
    server.delay('open_chronicle_session', 1_500)
    await page.goto(home)
    const start = now(page).getByRole('button', { name: 'Empezar sesión' })
    await start.focus()
    await record(page)
    await page.keyboard.press('Enter')
    await expect(now(page).getByRole('button', { name: 'Añadir nota' })).toBeFocused({
      timeout: 10_000,
    })
    const seen = await frames(page)
    expect(seen.filter((frame) => frame.focus === 'body')).toEqual([])
    const tops = seen.map((frame) => frame.party).filter((top): top is number => top !== null)
    expect(tops.length).toBeGreaterThan(0)
  })

  test('back from the encounter, Ahora is drawn from the warm cache without a skeleton', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    await world(page, { fight: true })
    await page.goto(home)
    await expect(now(page)).toContainText('Turno de Bea')
    await now(page).getByRole('link', { name: 'Continuar' }).click()
    await expect(page).toHaveURL(new RegExp(`/combat/${encounterId}$`))
    await expect(page.locator('main')).toContainText('Emboscada en el muelle')
    await record(page)
    await page.goBack()
    await expect(now(page)).toContainText('Turno de Bea')
    await page.waitForTimeout(500)
    const seen = await frames(page)
    expect(
      seen
        .filter((frame) => frame.text !== '')
        .every((frame) => frame.text.includes('Turno de Bea')),
    ).toBe(true)
  })
})

test('request rate of the idle landing', async ({ page }, info) => {
  test.skip(info.project.name !== 'identity-mobile', 'counted once')
  test.setTimeout(180_000)
  const realtime = await realtimeFixture(page)
  await identityFixture(page, { linkedPlayer: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.install()
  const raw: Record<string, number> = {}
  page.on('request', (request) => {
    if (!request.url().startsWith(origin)) return
    const rest = new URL(request.url()).pathname.replace('/rest/v1/', '')
    raw[rest] = (raw[rest] ?? 0) + 1
  })
  await page.goto(home)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Centro de mando DM')
  await expect.poll(() => realtime.joins.length).toBeGreaterThan(0)
  for (let i = 0; i < 4; i++) {
    await page.clock.runFor(1_000)
    await page.waitForTimeout(100)
  }
  const before = { ...raw }
  for (let spent = 0; spent < 180_000; spent += 5_000) {
    await page.clock.runFor(5_000)
    await page.waitForTimeout(20)
  }
  const diff: Record<string, number> = {}
  for (const key of Object.keys(raw)) {
    const n = (raw[key] ?? 0) - (before[key] ?? 0)
    if (n) diff[key] = n
  }
  const total = Object.values(diff).reduce((a, b) => a + b, 0)
  await info.attach('landing-requests', {
    body: JSON.stringify({ perMinute: total / 3, diff }, null, 2),
    contentType: 'application/json',
  })
  console.log('LANDING REQUESTS', JSON.stringify({ perMinute: total / 3, diff }))
  // Recorded before RYT-255: 26.3 a minute on this fixture with realtime up.
  expect(total / 3).toBeLessThan(26.3)
})

test.describe('evidence in both schemes', () => {
  for (const theme of ['default', 'parchment'] as const)
    test(`captures (${theme})`, async ({ page }) => {
      test.skip(!process.env.RYT_EVIDENCE, 'evidence only')
      await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
      const { server } = await world(page, { fight: true, session: true, rest: true, joins: 1 })
      server.addOrder(dmHomeOrder())
      server.set({ proposals_pending: 3 })
      await page.goto(home)
      await expect(now(page)).toContainText('Turno de Bea')
      await expect(waiting(page)).toContainText('Tomás')
      await shoot(page, `landing-fight-${theme}`, width(page))
      await page.unrouteAll({ behavior: 'ignoreErrors' })
    })
  for (const theme of ['default', 'parchment'] as const)
    test(`captures calm (${theme})`, async ({ page }) => {
      test.skip(!process.env.RYT_EVIDENCE, 'evidence only')
      await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
      const { server } = await world(page, { thread: true, joins: 1 })
      server.addOrder(dmHomeOrder())
      server.set({ proposals_pending: 3, unlinked_players: 1 })
      await page.goto(home)
      await expect(now(page)).toContainText('La última vez')
      await expect(page.locator('.party-glance-link').first()).toBeVisible()
      await shoot(page, `landing-calm-${theme}`, width(page))
    })
})
