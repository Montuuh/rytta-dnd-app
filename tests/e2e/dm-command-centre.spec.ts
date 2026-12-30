import { test, expect, type Locator, type Page, type Route } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { beaId, campaignId, characterId, identityFixture, peerId } from './fixtures/identity.ts'
import { dmHomeOrder, dmHomeServer } from './fixtures/dm-home.ts'
import { realtimeFixture } from './fixtures/realtime.ts'
import { clippedLabels, expectTouchTargets } from './fixtures/audit.ts'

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
  /** RYT-256: the DM's own words, long. */
  scene?: string
  reward?: string
  note?: string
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
  const openedAt = sessionOpened()
  // Read at every call, so a spec can open the session while the page is open.
  const live = {
    get session() {
      return state.session
        ? {
            id: '7b000000-0000-4000-8000-0000000000aa',
            episode: 4,
            opened_at: openedAt,
            opened_by: null,
            closed_at: null,
            closed_by: null,
            chapter_id: null,
          }
        : null
    },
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
      nextScene: state.thread ? (state.scene ?? 'Bajan a la cripta del faro') : '',
      pendingReward: state.thread ? (state.reward ?? '120 po') : '',
      sharedRecap: '',
      hasSummary: Boolean(state.thread),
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
      notes:
        live.session !== null
          ? [
              {
                id: '7c000000-0000-4000-8000-0000000000a1',
                session_id: live.session!.id,
                kind: 'text',
                body: state.note ?? 'Arin rompe el sello de la cripta',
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
  return { fixture, server, decided, joins, state }
}

/** Every thin line shows its whole text: nothing the DM needs is cut (time, votes). */
async function clippedText(page: Page, selector: string) {
  return page
    .locator(selector)
    .evaluateAll((items) =>
      items.flatMap((item) =>
        [...item.querySelectorAll<HTMLElement>('.rows-name, .rows-note')]
          .filter(
            (el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
          )
          .map((el) => el.textContent),
      ),
    )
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
    // Loading the page never moves focus: the DM has not acted yet.
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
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
    // The life in numbers too, not only the 4 px bar.
    await expect(card.locator('.party-glance-value').first()).toHaveText(/^\d+\/\d+$/)
    // During a fight the party is inside the card; there is no second row.
    await expect(page.getByRole('region', { name: 'El grupo' })).toHaveCount(0)
    expect(await filledControls(page)).toEqual(['Continuar'])
    await axeClean(page)
    await expectTouchTargets(page, 'main a:visible, main button:visible')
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

  test('a fight with a session, another fight and a rest: three quiet lines; joins wait below', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    await world(page, { fight: true, session: true, otherFight: true, rest: true, joins: 2 })
    await page.goto(home)
    const lines = now(page).locator('.dm-now-lines > li')
    await expect(lines).toHaveCount(3)
    await expect(lines.nth(0)).toContainText('Sesión abierta')
    await expect(lines.nth(0)).toContainText('Desde hace 1 h 20')
    await expect(lines.nth(1)).toContainText('1 encuentro más en marcha')
    await expect(lines.nth(1).getByRole('link', { name: 'Abrir el combate' })).toBeVisible()
    await expect(lines.nth(2)).toContainText('Descanso corto')
    // Join requests always wait in Te esperan, each once.
    await expect(waiting(page).getByText('Oriol quiere unirse')).toBeVisible()
    await expect(waiting(page).getByText('Nuria quiere unirse')).toBeVisible()
    await expect(page.getByText('Oriol quiere unirse')).toHaveCount(1)
    await expect(lines.nth(2)).toContainText('Lo pide Bea · 0 de 3 a favor')
    // RYT-272: ruled lines: a hairline parts each from the one before, and none cuts its text.
    const boxes = await lines.evaluateAll((items) =>
      items.map((item) => {
        const { top, bottom } = item.getBoundingClientRect()
        return { top, bottom, rule: getComputedStyle(item).borderTopWidth }
      }),
    )
    for (let at = 1; at < boxes.length; at++) {
      expect(boxes[at]!.top).toBeGreaterThanOrEqual(boxes[at - 1]!.bottom - 0.5)
      expect(boxes[at]!.rule).toBe('1px')
    }
    expect(await clippedText(page, '.dm-now-lines > li')).toEqual([])
    // The banner yields to the row on the landing.
    await expect(page.locator('.rest-banner')).toHaveCount(0)
    expect(await filledControls(page)).toEqual(['Continuar'])
    await axeClean(page)
    await expectTouchTargets(page, 'main a:visible, main button:visible')
  })

  test('a session open: elapsed time, last note, filled Añadir nota, Terminar la partida de hoy to the close', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    await world(page, { session: true, thread: true, joins: 1 })
    await page.goto(home)
    const card = now(page)
    await expect(card).toContainText('Sesión abierta')
    await expect(card).toContainText('1 h 20')
    await expect(card).toContainText('Desde hace 1 h 20')
    await expect(card).toContainText('Arin rompe el sello de la cripta')
    await expect(card).toContainText('Bajan a la cripta del faro')
    await expect(card.getByRole('link', { name: 'Terminar la partida de hoy' })).toHaveAttribute(
      'href',
      /\/session\?close=1$/,
    )
    // On a phone the two actions stack full width: no label breaks inside half a button.
    if (width(page) < 768) {
      const add = await card.getByRole('button', { name: 'Añadir nota' }).boundingBox()
      const close = await card
        .getByRole('link', { name: 'Terminar la partida de hoy' })
        .boundingBox()
      expect(close!.y).toBeGreaterThan(add!.y + add!.height - 1)
      expect(Math.abs(close!.width - add!.width)).toBeLessThanOrEqual(1)
    }
    // A join request has one home: Te esperan, never a line under the card.
    await expect(card.getByText('Oriol quiere unirse')).toHaveCount(0)
    await expect(waiting(page).getByText('Oriol quiere unirse')).toBeVisible()
    expect(await filledControls(page)).toEqual(['Añadir nota'])
    // The Note button would repeat the card's action.
    await expect(page.locator('.live-quill')).toHaveCount(0)
    await card.getByRole('button', { name: 'Añadir nota' }).click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(card.getByRole('button', { name: 'Añadir nota' })).toBeFocused()
    await expect(page.getByRole('region', { name: 'El grupo' })).toBeVisible()
    await axeClean(page)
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
      /\/chronicles$/,
    )
    await expect(page.getByRole('region', { name: 'El grupo' })).toBeVisible()
    expect(await filledControls(page)).toEqual(['Empezar sesión'])
    const recap = await card.getByRole('link', { name: 'Leer el resumen' }).boundingBox()
    expect(recap!.height).toBeGreaterThanOrEqual(44)
    await axeClean(page)
    await card.getByRole('button', { name: 'Empezar sesión' }).click()
    await expect(card).toContainText('Sesión abierta')
    await expect(card).toContainText('Desde hace')
    // The button acted on is gone: the heading takes focus, never the new Añadir nota.
    await expect(page.getByRole('heading', { name: 'Ahora' })).toBeFocused()
    expect(server.calls.filter((call) => call.method === 'open_chronicle_session')).toHaveLength(1)
  })

  test('a first session: a line of fact, and the next preparation step is the card action', async ({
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
    const card = now(page)
    await expect(card).toContainText('Tu primera sesión')
    await expect(card).toContainText('2 personajes · ningún encuentro preparado')
    const prep = page.getByRole('region', { name: 'Prepara tu mesa' })
    await expect(prep).toBeVisible()
    // One filled action on the page, in the strong object: the next step of the list.
    expect(await filledControls(page)).toEqual(['Elige lo que ven tus jugadores'])
    await expect(
      card.getByRole('link', { name: 'Elige lo que ven tus jugadores' }),
    ).toHaveAttribute('href', /members\?panel=modules$/)
    await expect(card.getByRole('button', { name: 'Empezar sesión' })).toBeVisible()
    await axeClean(page)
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
    // The request itself takes focus, not its Aceptar: one more Enter does nothing.
    await expect(list.locator('[data-row^="join:"]')).toBeFocused()
    await page.keyboard.press('Enter')
    await page.clock.runFor(10_000)
    await expect(list.getByRole('button', { name: 'Aceptar' })).toBeVisible()
    await page.clock.runFor(10_000)
    expect(decided).toEqual([])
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
    // The next row takes focus: never the page, never one of its actions.
    await expect(list.locator('[data-row^="rest:"]')).toBeFocused()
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

  test('two columns from 820 with no side list; the next session has no place of its own there', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-mobile', 'tablet and laptop')
    await world(page, { thread: true, joins: 1 })
    await page.goto(home)
    await expect(now(page)).toContainText('La última vez')
    const main = await page.locator('.dm-home-main').boundingBox()
    const side = await page.locator('.dm-home-side').boundingBox()
    expect(side!.x).toBeGreaterThan(main!.x + main!.width - 1)
    // RYT-263: the date is in Ahora, or its thin line under the card.
    await expect(page.locator('.dm-home-main')).toContainText('Próxima sesión: sin fecha')
    await expect(page.locator('.dm-home-side')).not.toContainText('Próxima sesión')
    const sideNav = page.locator('.dm-side-nav')
    const table = page.getByRole('region', { name: 'En la mesa' })
    const settings = page.getByRole('button', { name: 'Ajustes de la campaña' })
    if (width(page) < 1200) {
      await expect(sideNav).toBeHidden()
      await expect(table.getByRole('link', { name: 'Bestiario' })).toBeVisible()
      await expect(settings).toBeVisible()
    } else {
      // The side list is the one home of the panels: not drawn a second time on the page.
      await expect(sideNav).toBeVisible()
      await expect(table.getByRole('link', { name: 'Bestiario' })).toHaveCount(0)
      await expect(table.getByRole('link', { name: 'Almacén de objetos' })).toHaveCount(0)
      await expect(settings).toHaveCount(0)
      await expect(table.getByRole('button', { name: 'Ensayar en solitario' })).toBeVisible()
    }
    // RYT-266: what the DM shows has its key beside the other three, whole.
    const keys = table.locator('.dm-keys > *')
    await expect(keys).toHaveCount(4)
    await expect(keys.last()).toHaveAccessibleName('Mostrar')
    expect(await clippedLabels(table, '.dm-keys > *')).toEqual([])
    // RYT-272: one plate with cuts, quieter than Ahora: no key has a ground of its own.
    const grounds = await keys.evaluateAll((all) =>
      all.map((key) => getComputedStyle(key).backgroundColor),
    )
    expect(new Set(grounds)).toEqual(new Set(['rgba(0, 0, 0, 0)']))
    // The pending count is said once, in Te esperan: no tag on the storeroom row nor the side list.
    await expect(table.locator('.rows-value')).toHaveCount(0)
    await expect(page.locator('.dm-side-nav .dm-nav-count')).toHaveCount(0)
  })

  test('Ajustes de la campaña opens the cover and the seven with their values; Escape gives focus back', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'the side list holds them from 1200 px')
    await world(page)
    await page.goto(home)
    const row = page.getByRole('button', { name: 'Ajustes de la campaña' })
    await expect(row).toHaveAccessibleDescription('Portada, Miembros, Tesorería y 5 más')
    await row.click()
    const sheet = page.getByRole('dialog', { name: 'Ajustes de la campaña' })
    await expect(sheet.getByRole('link')).toHaveCount(7)
    await expect(sheet.getByRole('link', { name: /^Miembros 4 miembros/ })).toBeVisible()
    await expect(sheet.getByRole('link', { name: 'Dados Dados físicos' })).toBeVisible()
    await axeClean(page)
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
    // Each block reads on its own: the order is walked once all of them are there.
    await expect(page.getByRole('button', { name: 'Aceptar', exact: true })).toBeVisible()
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
    expect(at('Empezar sesión')).toBeLessThan(at('Poner la fecha'))
    expect(at('Poner la fecha')).toBeLessThan(at('Aceptar'))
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
    await expect(page.locator('.party-glance-link').first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    // The rest line keeps its votes whole at 150%.
    await expect(now(page).locator('.dm-now-lines')).toContainText('0 de 3 a favor')
    expect(await clippedText(page, '.dm-now-lines > li')).toEqual([])
    // No bar label is cut: it shrinks to its slot.
    const cut = await page
      .locator('.bottom-nav-label')
      .evaluateAll((labels) =>
        labels
          .filter((label) => label.scrollWidth > label.clientWidth + 1)
          .map((l) => l.textContent),
      )
    expect(cut).toEqual([])
    // A condition mark sits beside the portrait, never over it.
    const marks = await page.locator('.party-glance-face').evaluateAll((faces) =>
      faces.flatMap((face) => {
        const marks = face.querySelector('.party-glance-marks')
        if (!marks) return []
        return [marks.getBoundingClientRect().left - face.getBoundingClientRect().right]
      }),
    )
    expect(marks.length).toBeGreaterThan(0)
    for (const gap of marks) expect(gap).toBeGreaterThanOrEqual(-3)
  })
})

test.describe('slow answers and warm caches', () => {
  /** Per animation frame: the main card's text, the focused element and the party row's top. */
  async function record(page: Page) {
    await page.evaluate(() => {
      const w = window as unknown as {
        frames_: { text: string; focus: string; party: number | null; glances: number }[]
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
          glances: document.querySelectorAll('.party-glance').length,
        })
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
  }
  const frames = (page: Page) =>
    page.evaluate(
      () =>
        (
          window as unknown as {
            frames_: { text: string; focus: string; party: number | null; glances: number }[]
          }
        ).frames_,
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
    await expect(page.getByRole('heading', { name: 'Ahora' })).toBeFocused({
      timeout: 10_000,
    })
    const seen = await frames(page)
    expect(seen.filter((frame) => frame.focus === 'body')).toEqual([])
    // The calm states keep one height: opening the session moves nothing under the thumb.
    const tops = seen.map((frame) => frame.party).filter((top): top is number => top !== null)
    expect(tops.length).toBeGreaterThan(0)
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2)
  })

  test('a session opening while the page is open moves nothing under the thumb', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet; 1280 in its own case')
    const { state } = await world(page, { thread: true, rest: false })
    await page.goto(home)
    await expect(
      page.getByRole('region', { name: 'El grupo' }).locator('.party-glance-link').first(),
    ).toBeVisible()
    // RYT-263: with its thin line; "sin fecha" leaves its room to the card of the open session.
    const before = await now(page).locator('.dm-now-stack').boundingBox()
    const refresh = page.getByRole('button', { name: 'Actualizar', exact: true })
    await refresh.focus()
    await record(page)
    state.session = true
    await page.keyboard.press('Enter')
    await expect(now(page)).toContainText('Arin rompe el sello de la cripta')
    await page.waitForTimeout(300)
    const after = await now(page).locator('.dm-now-stack').boundingBox()
    expect(Math.abs(after!.height - before!.height)).toBeLessThanOrEqual(2)
    const tops = (await frames(page))
      .map((frame) => frame.party)
      .filter((top): top is number => top !== null)
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2)
  })

  test('RYT-256 a long scene, reward and last note take two lines each: the party row stays, the whole text opens', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    const long = (words: string) => `${words} `.repeat(8).trim()
    const scene = long('Bajan a la cripta del faro apagado mientras sube la marea.')
    const note = long('Arin rompe el sello de la cripta y algo respira al otro lado.')
    const { state } = await world(page, {
      thread: true,
      scene,
      note,
      reward: long('120 po y el anillo del farero.'),
    })
    await page.goto(home)
    const card = now(page)
    await expect(
      page.getByRole('region', { name: 'El grupo' }).locator('.party-glance-link').first(),
    ).toBeVisible()
    const refresh = page.getByRole('button', { name: 'Actualizar', exact: true })
    await refresh.focus()
    await record(page)
    state.session = true
    await page.keyboard.press('Enter')
    await expect(card).toContainText('Arin rompe el sello')
    await page.waitForTimeout(300)
    const tops = (await frames(page))
      .map((frame) => frame.party)
      .filter((top): top is number => top !== null)
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(2)
    for (const [name, text] of [
      ['Ver la escena entera', scene],
      ['Ver la nota entera', note],
    ] as const) {
      const toggle = card.getByRole('button', { name })
      const words = card.getByText(text)
      const lines = () =>
        words.evaluate((el) => el.clientHeight / parseFloat(getComputedStyle(el).lineHeight))
      expect(Math.round(await lines())).toBe(2)
      await expectTouchTargets(page, '.dm-now-lines-toggle:visible')
      await toggle.focus()
      await page.keyboard.press('Enter')
      await expect(toggle).toHaveAttribute('aria-expanded', 'true')
      expect(await lines()).toBeGreaterThan(2.5)
      expect(await words.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true)
      await page.keyboard.press('Enter')
      expect(Math.round(await lines())).toBe(2)
    }
    await axeClean(page)
  })

  test('a fight starting while the page is open: the party is in one place in every frame', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
    const { state } = await world(page, { thread: true })
    await page.goto(home)
    await expect(
      page.getByRole('region', { name: 'El grupo' }).locator('.party-glance-link').first(),
    ).toBeVisible()
    const refresh = page.getByRole('button', { name: 'Actualizar', exact: true })
    await refresh.focus()
    await record(page)
    state.fight = true
    await page.keyboard.press('Enter')
    await expect(now(page)).toContainText('Turno de Bea')
    await page.waitForTimeout(300)
    const seen = await frames(page)
    // The standalone row leaves in the frame the card takes the party: never both, never neither.
    expect(seen.filter((frame) => frame.glances !== 1)).toEqual([])
    // The DM's focus stays on Actualizar through the change.
    expect(seen.filter((frame) => frame.focus === 'body')).toEqual([])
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

test.describe('a large party in a fight at 390', () => {
  for (const size of [5, 7, 9])
    test(`${size} characters: nothing leaves the screen, the party scrolls in its row`, async ({
      page,
    }, info) => {
      test.skip(info.project.name !== 'identity-mobile', '390 only')
      await world(page, { fight: true })
      await page.route('**/rest/v1/rpc/get_party_overview', (route) => json(route, partyOf(size)))
      await page.goto(home)
      await expect(page.locator('.party-glance-link')).toHaveCount(size)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      const continuar = await now(page).getByRole('link', { name: 'Continuar' }).boundingBox()
      expect(continuar!.x).toBeGreaterThanOrEqual(0)
      expect(continuar!.x + continuar!.width).toBeLessThanOrEqual(390)
      const round = await now(page).getByText('Ronda 3').boundingBox()
      expect(round!.x + round!.width).toBeLessThanOrEqual(390)
      const row = page.locator('.dm-now-card .party-glance-row')
      expect(await row.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    })
})

test('on the landing an arriving request is one row: no notice, one announcement, one fill', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'identity-mobile', 'phone only')
  const { joins } = await world(page, { thread: true })
  await page.goto(home)
  await expect(now(page)).toContainText('La última vez')
  await page.waitForTimeout(500)
  joins.push({
    id: 'a0000000-0000-4000-8000-000000000009',
    user_id: '10000000-0000-4000-8000-000000000099',
    display_name: 'Marta',
    email: 'marta@example.com',
    status: 'pending',
    created_at: new Date().toISOString(),
    decided_at: null,
  })
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click()
  await expect(waiting(page).getByText('Marta quiere unirse')).toBeVisible()
  await expect(page.getByRole('status').filter({ hasText: 'Marta quiere unirse' })).toHaveCount(1, {
    timeout: 8_000,
  })
  await expect(page.locator('.mantine-Notification-root')).toHaveCount(0)
  expect(await filledControls(page)).toEqual(['Empezar sesión'])
})

test('a request that was no longer pending leaves, says so, and focus moves on', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
  const { decided } = await world(page, { thread: true, joins: 2 })
  await page.route('**/rest/v1/rpc/decide_campaign_join', (route) => {
    decided.push(route.request().postDataJSON() as Json)
    return json(route, { message: 'Request unavailable' }, 400)
  })
  await page.clock.install()
  await page.goto(home)
  const list = waiting(page)
  await list.getByRole('button', { name: 'Aceptar' }).first().click()
  await page.clock.runFor(5_500)
  await expect.poll(() => decided.length).toBe(1)
  await expect(page.getByRole('status').filter({ hasText: 'Ya estaba resuelto' })).toHaveCount(1)
  await expect(list.getByText('Oriol quiere unirse')).toHaveCount(0)
  await expect(list.locator('[data-row^="join:"]')).toBeFocused()
})

test('when the last waiting row leaves, focus goes to the Ahora heading, never to an action', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
  const { decided } = await world(page, { thread: true, joins: 1 })
  await page.clock.install()
  await page.goto(home)
  await waiting(page).getByRole('button', { name: 'Aceptar' }).click()
  await page.clock.runFor(5_500)
  await expect.poll(() => decided.length).toBe(1)
  await expect(waiting(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Ahora' })).toBeFocused()
  // One more Enter starts nothing.
  await page.keyboard.press('Enter')
  await expect(now(page)).toContainText('La última vez')
})

test('a failed decision retried: when its row leaves, focus goes to a heading', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'identity-mobile', 'phone only')
  const { decided, joins } = await world(page, { thread: true, joins: 1 })
  let fail = true
  await page.route('**/rest/v1/rpc/decide_campaign_join', (route) => {
    decided.push(route.request().postDataJSON() as Json)
    if (fail) return json(route, { message: 'unavailable' }, 500)
    joins[0]!.status = 'accepted'
    return json(route, { status: 'accepted', campaign_id: campaignId, user_id: joins[0]!.user_id })
  })
  await page.clock.install()
  await page.goto(home)
  await waiting(page).getByRole('button', { name: 'Aceptar' }).click()
  await page.clock.runFor(5_500)
  const retry = waiting(page).getByRole('button', { name: 'Reintentar' })
  await expect(retry).toBeVisible()
  fail = false
  await retry.focus()
  await page.keyboard.press('Enter')
  await expect.poll(() => decided.length).toBe(2)
  await expect(page.getByRole('heading', { name: /^(Ahora|Te esperan)$/ })).toBeFocused()
  expect(await page.evaluate(() => document.activeElement?.tagName)).toBe('H2')
})

test('the muted meta text reads at 4.5:1 or more on Parchment and Hearth', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'identity-mobile', 'measured once')
  for (const theme of ['parchment', 'default']) {
    await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
    await world(page, { rest: true })
    await page.goto(home)
    const meta = waiting(page).locator('.dm-wait .rows-note').first()
    await expect(meta).toContainText('Lo pide')
    const ratio = await meta.evaluate((el) => {
      const rgb = (value: string) =>
        value
          .match(/[\d.]+/g)!
          .slice(0, 4)
          .map(Number)
      const lum = ([r, g, b]: number[]) => {
        const c = [r!, g!, b!].map((v) => {
          const s = v / 255
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
      }
      let node: Element | null = el
      let ground = [255, 255, 255]
      while (node) {
        const bg = rgb(getComputedStyle(node).backgroundColor)
        if (bg.length < 4 || bg[3]! > 0.9) {
          ground = bg
          break
        }
        node = node.parentElement
      }
      const a = lum(rgb(getComputedStyle(el).color))
      const b = lum(ground)
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    })
    console.log(`META CONTRAST ${theme}`, ratio.toFixed(2))
    expect(ratio).toBeGreaterThanOrEqual(4.5)
  }
})

/** Party members with long names; the row scrolls sideways, names ellipsize. */
const longNames = [
  'Bruna Hierrofundido',
  'Sael de los Juncos Altos',
  'Ilse Vandermeer',
  'Tomás el Viejo Guardián',
  'Oriol Castellmar',
  'Nuria Sombraluna',
  'Pau de la Torre Negra',
  'Mireia Alcarràs',
  'Gael Pedraforca',
]
const partyOf = (size: number) =>
  longNames.slice(0, size).map((name, at) => ({
    id: `4a000000-0000-4000-8000-00000000000${at + 1}`,
    name,
    is_own: false,
    is_assigned: true,
    shares_live: true,
    sheet_status: 'complete',
    class_key: 'fighter',
    class_label: 'Guerrero',
    level: 3,
    current_hp: [18, 9, 14, 31, 4, 22, 0, 12, 7][at],
    max_hp: [24, 27, 14, 31, 20, 22, 18, 12, 21][at],
    temp_hp: 0,
    armor_class: 15,
    exhaustion: 0,
    conditions: at === 1 ? ['poisoned'] : at === 4 ? ['prone', 'frightened', 'restrained'] : [],
    concentration: at === 2 ? 'Bendición' : null,
    below_party_level: false,
  }))

test.describe('evidence in both schemes', () => {
  const states: [string, World, (page: Page) => Promise<void>][] = [
    [
      'fight',
      { fight: true, session: true, rest: true, joins: 1 },
      async (page) => {
        await expect(now(page)).toContainText('Turno de Bea')
      },
    ],
    [
      'session',
      { session: true, thread: true, rest: true, joins: 1 },
      async (page) => {
        await expect(now(page)).toContainText('Sesión abierta')
      },
    ],
    [
      'thread',
      { thread: true, joins: 1 },
      async (page) => {
        await expect(now(page)).toContainText('La última vez')
      },
    ],
    [
      'first',
      {},
      async (page) => {
        await expect(now(page)).toContainText('Tu primera sesión')
      },
    ],
  ]
  for (const theme of ['default', 'parchment'] as const) {
    for (const [name, state, ready] of states)
      test(`capture ${name} (${theme})`, async ({ page }) => {
        test.skip(!process.env.RYT_EVIDENCE, 'evidence only')
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
        const { server } = await world(page, state)
        if (name === 'first')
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
        else {
          server.addOrder(dmHomeOrder())
          server.set({ proposals_pending: 3, unlinked_players: name === 'thread' ? 1 : 0 })
        }
        await page.goto(home)
        await ready(page)
        await expect(page.locator('.party-glance-link').first()).toBeVisible()
        await shoot(page, `${name}-${theme}`, width(page))
      })

    test(`capture settings sheet (${theme})`, async ({ page }, info) => {
      test.skip(!process.env.RYT_EVIDENCE, 'evidence only')
      test.skip(info.project.name === 'identity-desktop', 'no sheet from 1200 px')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
      await world(page, { thread: true })
      await page.goto(home)
      await page.getByRole('button', { name: 'Ajustes de la campaña' }).click()
      await expect(page.getByRole('dialog', { name: 'Ajustes de la campaña' })).toBeVisible()
      await shoot(page, `settings-sheet-${theme}`, width(page))
    })

    test(`capture seven long names (${theme})`, async ({ page }, info) => {
      test.skip(!process.env.RYT_EVIDENCE, 'evidence only')
      test.skip(info.project.name !== 'identity-mobile', '390 only')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
      await world(page, { thread: true })
      await page.route('**/rest/v1/rpc/get_party_overview', (route) => json(route, partyOf(7)))
      await page.goto(home)
      await expect(page.locator('.party-glance-link')).toHaveCount(7)
      await shoot(page, `party-seven-${theme}`, width(page))
    })

    test(`capture 150% text (${theme})`, async ({ page }, info) => {
      test.skip(!process.env.RYT_EVIDENCE, 'evidence only')
      test.skip(info.project.name !== 'identity-mobile', '390 only')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
      await world(page, { fight: true, rest: true, joins: 1 })
      await page.goto(home)
      await page.addStyleTag({ content: 'html { font-size: 150% !important; }' })
      await expect(page.locator('.party-glance-link').first()).toBeVisible()
      await shoot(page, `text-150-${theme}`, width(page))
    })
  }
})

test.describe('RYT-260 the shell around every screen', () => {
  const phoneAndTablet = 'identity-desktop'

  test('A-3 one banner while a drawer or a dialog is open', async ({ page }, info) => {
    test.skip(info.project.name === phoneAndTablet, 'phone and tablet')
    await world(page, { session: true, thread: true })
    const banner = page.getByRole('banner')
    const overlay = page.getByRole('dialog').first()
    const open: [string, string, (page: Page) => Promise<void>][] = [
      [
        'Settings',
        home,
        async (page) => {
          await page.getByRole('button', { name: /^Perfil/ }).click()
          await page.getByRole('menuitem', { name: 'Ajustes' }).click()
        },
      ],
      ['the note', home, (page) => now(page).getByRole('button', { name: 'Añadir nota' }).click()],
      [
        'the rehearsal',
        home,
        (page) => page.getByRole('button', { name: 'Ensayar en solitario' }).click(),
      ],
      ['Give gold', `${home}/party?do=give`, async () => {}],
      ['the gold journal', `${home}/party?do=journal`, async () => {}],
      ['the reward', `${home}/party?do=reward`, async () => {}],
      ['the search', home, (page) => page.getByRole('button', { name: /^Buscar/ }).click()],
    ]
    for (const [name, path, act] of open) {
      await page.goto(path)
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
      await act(page)
      await expect(overlay, name).toBeVisible()
      // By the element too: the page behind a dialog is hidden from the accessibility tree.
      expect(
        await page.evaluate(
          () =>
            [...document.querySelectorAll('header')].filter(
              (el) => !el.closest('main, article, aside, nav, section:not([role])'),
            ).length,
        ),
        name,
      ).toBe(1)
      expect(await banner.count(), name).toBeLessThanOrEqual(1)
    }
  })

  test('a press that closes a menu still reaches the navigation and the small controls of a row', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-mobile', 'the side navigation, from 820px')
    await world(page)
    await page.goto(`${home}/members`)
    const menu = page.getByRole('menu')
    await page.getByRole('button', { name: /^Perfil/ }).click()
    await expect(menu).toBeVisible()
    await page
      .locator('.dm-side-nav')
      .getByRole('link', { name: /^Almacén/ })
      .click()
    await expect(page).toHaveURL(/panel=items/)
    await expect(menu).toHaveCount(0)

    // And a small control of a row.
    await page.goto(`${home}/members?panel=members`)
    await page.getByRole('button', { name: /^Perfil/ }).click()
    await expect(menu).toBeVisible()
    const actions = page.getByRole('button', { name: /^Acciones de / }).last()
    const at = (await actions.boundingBox())!
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(menu).toHaveCount(0)
  })

  for (const theme of ['default', 'parchment'])
    test(`RYT-249 switches and fields stand out (${theme})`, async ({ page }, info) => {
      test.skip(info.project.name === phoneAndTablet, 'phone and tablet')
      test.slow()
      await page.addInitScript((theme) => localStorage.setItem('rytta-theme', theme), theme)
      await world(page)
      const measure = () =>
        page.evaluate(() => {
          const canvas = document.createElement('canvas').getContext('2d', {
            willReadFrequently: true,
          })!
          const paint = (...colors: string[]) => {
            canvas.clearRect(0, 0, 1, 1)
            for (const color of colors) {
              canvas.fillStyle = color
              canvas.fillRect(0, 0, 1, 1)
            }
            const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map((value) => {
              const c = value / 255
              return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
            })
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
          }
          const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
          const ground = (el: Element | null): string[] =>
            el ? [...ground(el.parentElement), getComputedStyle(el).backgroundColor] : []
          const shown = (el: HTMLElement) => el.checkVisibility() && el.offsetWidth > 0
          return {
            fields: [...document.querySelectorAll<HTMLElement>('.mantine-Input-input')]
              .filter((el) => shown(el) && !el.closest('[data-variant="unstyled"]'))
              .filter((el) => !el.matches(':disabled'))
              .map((el) => ({
                what: el.getAttribute('aria-label') ?? el.id,
                ratio: ratio(
                  paint(...ground(el.parentElement), getComputedStyle(el).borderBottomColor),
                  paint(...ground(el.parentElement)),
                ),
              })),
            switches: [...document.querySelectorAll<HTMLInputElement>('.mantine-Switch-input')]
              .filter((el) => shown(el.nextElementSibling as HTMLElement) && !el.disabled)
              .map((el) => {
                const track = el.nextElementSibling!
                const thumb = track.querySelector('.mantine-Switch-thumb')!
                // What stands in the room the thumb leaves: a bar (on) or a ring (off).
                const mark = getComputedStyle(track, '::before')
                return {
                  what: `${el.getAttribute('aria-label') ?? el.id} ${el.checked}`,
                  ratio: ratio(paint(...ground(thumb)), paint(...ground(track))),
                  told:
                    parseFloat(mark.borderLeftWidth) > 0 &&
                    parseFloat(mark.borderTopWidth) > 0 !== el.checked,
                }
              }),
          }
        })
      const seen = { fields: 0, switches: 0 }
      for (const path of [
        '',
        '/members?panel=modules',
        '/members?panel=items',
        '/members?panel=bestiary',
        '/combat',
        '/session?close=1',
        '/glossary',
        '/party',
      ]) {
        await page.goto(`${home}${path}`)
        await expect(page.locator('main h1')).toBeAttached({ timeout: 20_000 })
        await page.waitForTimeout(800)
        const { fields, switches } = await measure()
        if (process.env.RYT_MEASURE) console.log(theme, path, JSON.stringify({ fields, switches }))
        expect(
          fields.filter((field) => field.ratio < 3),
          path,
        ).toEqual([])
        // RYT-270: the switch is quieter, and says its state by a shape too, never by its colour alone.
        expect(
          switches.filter((control) => control.ratio < 3 || !control.told),
          path,
        ).toEqual([])
        seen.fields += fields.length
        seen.switches += switches.length
      }
      expect(seen.fields).toBeGreaterThan(3)
      expect(seen.switches).toBeGreaterThan(7)
    })

  for (const size of ['100%', '150%'])
    test(`RYT-259 the text of a link button stands in the middle of its height (${size})`, async ({
      page,
    }, info) => {
      test.skip(info.project.name === phoneAndTablet, 'phone and tablet')
      await world(page, { fight: true, thread: true })
      let links = 0
      for (const path of ['./', home, `${home}/party`, `${home}/combat`, `${home}/session`]) {
        await page.goto(path)
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
        await page.addStyleTag({ content: `html { font-size: ${size} }` })
        await page.waitForTimeout(400)
        const measured = await page
          .locator('a.mantine-Button-root:visible')
          .evaluateAll((buttons) =>
            buttons.map((button) => {
              const middle = (el: Element) => {
                const box = el.getBoundingClientRect()
                return box.top + box.height / 2
              }
              return {
                text: button.textContent,
                off: Math.abs(
                  middle(button) - middle(button.querySelector('.mantine-Button-label')!),
                ),
              }
            }),
          )
        expect(
          measured.filter((button) => button.off > 0.5),
          path,
        ).toEqual([])
        links += measured.length
      }
      expect(links).toBeGreaterThan(3)
    })

  test('Ajustes never leaves the focus under its title, at 100% and 150%', async ({
    page,
  }, info) => {
    test.skip(info.project.name === phoneAndTablet, 'phone and tablet')
    await world(page)
    await page.goto(home)
    await page.getByRole('button', { name: /^Perfil/ }).click()
    await page.getByRole('menuitem', { name: 'Ajustes' }).click()
    const settings = page.getByRole('dialog', { name: 'Ajustes' })
    await expect(settings).toBeVisible()
    for (const size of ['100%', '150%']) {
      await page.evaluate((to) => (document.documentElement.style.fontSize = to), size)
      for (const key of ['Tab', 'Shift+Tab']) {
        for (let step = 0; step < 30; step++) {
          await page.keyboard.press(key)
          const covered = await page.evaluate(() => {
            const active = document.activeElement as HTMLElement
            const head = document.querySelector('.settings-drawer .mantine-Drawer-header')!
            if (head.contains(active)) return null
            // A radio is drawn as its card.
            const box = (active.closest('label') ?? active).getBoundingClientRect()
            const under = head.getBoundingClientRect().bottom - box.top
            return under > 1 ? `${active.textContent || active.id}: ${Math.round(under)}px` : null
          })
          expect(covered, `${key} ${step} at ${size}`).toBeNull()
        }
      }
    }
  })
})

test.describe('RYT-262 the cover of the campaign', () => {
  const names = {
    city: 'Ciudad',
    coast: 'Costa',
    desert: 'Desierto',
    forest: 'Bosque',
    frost: 'Hielo',
    mountains: 'Montañas',
    swamp: 'Pantano',
    underdark: 'Subsuelo',
  } as const
  type Name = keyof typeof names
  type Fixture = Awaited<ReturnType<typeof identityFixture>>
  const asked = (fixture: Fixture) =>
    fixture.calls
      .filter((call) => call.method === 'set_campaign_cover')
      .map((call) => call.body.new_cover)
  const requestIds = (fixture: Fixture) =>
    fixture.calls
      .filter((call) => call.method === 'set_campaign_cover')
      .map((call) => call.body.request_id)
  const paintingIn = async (scope: Locator) =>
    ((await scope.locator('.campaign-cover-art').getAttribute('src')) ?? '').match(
      /covers\/(\w+)\.webp/,
    )![1] as Name
  const settingsButton = (page: Page) => page.getByRole('button', { name: 'Ajustes de la campaña' })
  const settings = (page: Page) => page.getByRole('dialog', { name: 'Ajustes de la campaña' })
  const sheet = (page: Page) => page.getByRole('dialog', { name: 'Portada', exact: true })
  const covers = (page: Page) => sheet(page).getByRole('radiogroup', { name: 'Portada' })
  const cover = (page: Page, name: Name) =>
    covers(page).getByRole('radio', { name: names[name], exact: true })
  const notice = (page: Page) => page.locator('.mantine-Notification-root')
  /** The row of the settings sheet, or the entry of the side list from 1200 px. */
  const entry = (page: Page) =>
    width(page) < 1200
      ? settings(page).getByRole('button', { name: /^Portada/ })
      : page.locator('.dm-side-nav').getByRole('button', { name: /^Portada/ })
  async function openCovers(page: Page) {
    if (width(page) < 1200) await settingsButton(page).click()
    await entry(page).click()
    await expect(covers(page).getByRole('radio')).toHaveCount(8)
  }
  /** A cover other than the one drawn now. */
  const otherThan = (now: Name): Name => (now === 'frost' ? 'coast' : 'frost')

  test('the DM changes it with one touch, undoes it to what there was, and My campaigns follows', async ({
    page,
  }) => {
    const { fixture } = await world(page)
    await page.goto('./')
    // Nobody chose a cover yet: the settings show the painting My campaigns draws for it.
    const card = page.locator('.hub-cover').first()
    const before = await paintingIn(card)
    await page.goto(home)
    if (width(page) < 1200) await settingsButton(page).click()
    await expect(entry(page)).toHaveAccessibleName(`Portada ${names[before]}`)
    expect(await paintingIn(entry(page))).toBe(before)
    if (width(page) < 1200)
      // First of the settings, above Miembros.
      await expect(settings(page).locator('.dm-settings-rows > li').first()).toContainText(
        'Portada',
      )
    else
      await expect(
        page.getByRole('list', { name: 'Ajustes' }).getByRole('listitem').first(),
      ).toContainText('Portada')
    if (width(page) >= 1200) {
      // The painting stands at the end of its line, as tall a row as the others.
      const [own, next] = await Promise.all(
        [
          entry(page),
          page.locator('.dm-side-nav').getByRole('link', { name: 'Módulos activos' }),
        ].map((row) => row.boundingBox()),
      )
      expect(own!.height).toBe(next!.height)
    }
    await entry(page).click()
    await expect(cover(page, before)).toBeChecked()
    await expect(cover(page, before)).toBeFocused()

    const chosen = otherThan(before)
    await cover(page, chosen).click()
    await expect(cover(page, chosen)).toBeChecked()
    await expect(sheet(page).getByRole('status')).toHaveText(`Portada: ${names[chosen]}`)
    expect(asked(fixture)).toEqual([chosen])
    await axeClean(page)
    await expectTouchTargets(sheet(page), 'button:visible')
    // The one that is on is not asked for again.
    await cover(page, chosen).click()
    expect(asked(fixture)).toEqual([chosen])

    await sheet(page).getByRole('button', { name: 'Deshacer' }).click()
    await expect(sheet(page).getByRole('status')).toHaveText(`Portada: ${names[before]}`)
    await expect(cover(page, before)).toBeChecked()
    await expect(cover(page, before)).toBeFocused()
    await expect(sheet(page).getByRole('button', { name: 'Deshacer' })).toHaveCount(0)
    // Undo gives back exactly what was stored: nothing, so the painting is derived again.
    expect(asked(fixture)).toEqual([chosen, null])

    await cover(page, chosen).click()
    await expect(sheet(page).getByRole('status')).toHaveText(`Portada: ${names[chosen]}`)
    await page.goto('./')
    await expect.poll(() => paintingIn(card)).toBe(chosen)
  })

  test('Back closes one sheet at a time; outside, a notice keeps Deshacer', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'identity-desktop', 'one sheet from 1200 px')
    const { fixture } = await world(page)
    await page.goto(home)
    await openCovers(page)
    const before = await paintingIn(covers(page).locator('[aria-checked="true"]'))
    await cover(page, otherThan(before)).click()
    await expect(sheet(page).getByRole('button', { name: 'Deshacer' })).toBeVisible()

    await page.goBack()
    await expect(sheet(page)).toHaveCount(0)
    await expect(settings(page)).toBeVisible()
    await expect(entry(page)).toBeFocused()
    expect(await paintingIn(entry(page))).toBe(otherThan(before))
    await expect(notice(page)).toHaveCount(0)
    // Opened again, the change can still be undone from the sheet.
    await entry(page).click()
    await expect(sheet(page).getByRole('button', { name: 'Deshacer' })).toBeVisible()
    await sheet(page).getByRole('button', { name: 'Volver' }).click()
    await expect(entry(page)).toBeFocused()

    await page.goBack()
    await expect(settings(page)).toHaveCount(0)
    await expect(settingsButton(page)).toBeFocused()
    await expect(page).toHaveURL(new RegExp(`${campaignId}$`))
    await expect(notice(page)).toContainText(`Portada: ${names[otherThan(before)]}`)
    await expectTouchTargets(notice(page), 'button:visible')
    await notice(page).getByRole('button', { name: 'Deshacer' }).click()
    await expect(notice(page)).toContainText(`Portada: ${names[before]}`)
    await expect(notice(page).getByRole('button', { name: 'Deshacer' })).toHaveCount(0)
    await expect(settingsButton(page)).toBeFocused()
    expect(asked(fixture)).toEqual([otherThan(before), null])
  })

  test('Deshacer from another page leaves alone the cover another DM chose since', async ({
    page,
  }) => {
    const { fixture } = await world(page)
    await page.goto(home)
    await openCovers(page)
    const before = await paintingIn(covers(page).locator('[aria-checked="true"]'))
    await cover(page, otherThan(before)).click()
    await expect(sheet(page).getByRole('button', { name: 'Deshacer' })).toBeVisible()
    await sheet(page).getByRole('button', { name: 'Cerrar' }).click()
    await expect(notice(page)).toContainText(`Portada: ${names[otherThan(before)]}`)
    await page.locator('nav a:visible').filter({ hasText: 'Grupo' }).first().click()
    await expect(page).toHaveURL(/\/party$/)
    const stored = () =>
      fixture.campaignRows().find((row) => row.id === campaignId) as { cover?: string | null }
    stored().cover = 'swamp'
    // Arriving at a page gives focus to its content, a moment after the address changes.
    const undo = notice(page).getByRole('button', { name: 'Deshacer' })
    await expect(page.locator('#main-content')).toBeFocused()
    await undo.focus()
    await expect(undo).toBeFocused()
    await page.keyboard.press('Enter')
    // What opened the sheet is on the other page: the keyboard stays on this one.
    await expect(page.locator('#main-content')).toBeFocused()
    // Read once more, and nothing written: theirs is the one that stays, and the notice says so.
    await expect(notice(page)).toContainText('La portada ya había cambiado a Pantano.')
    await expect(notice(page).getByRole('button', { name: 'Deshacer' })).toHaveCount(0)
    expect(stored().cover).toBe('swamp')
    expect(asked(fixture)).toEqual([otherThan(before)])
  })

  test('Deshacer in the sheet says which cover stays when another DM chose one since', async ({
    page,
  }) => {
    const { fixture } = await world(page)
    await page.goto(home)
    await openCovers(page)
    const before = await paintingIn(covers(page).locator('[aria-checked="true"]'))
    await cover(page, otherThan(before)).click()
    const undo = sheet(page).getByRole('button', { name: 'Deshacer' })
    await expect(undo).toBeVisible()
    // Ready to press before the other DM's change: a reading that arrives with it takes the button away.
    await undo.focus()
    const stored = fixture.campaignRows().find((row) => row.id === campaignId) as {
      cover?: string | null
    }
    stored.cover = 'swamp'
    await page.keyboard.press('Enter')
    await expect(sheet(page).getByRole('status')).toHaveText(
      'La portada ya había cambiado a Pantano.',
    )
    await expect(undo).toHaveCount(0)
    await expect(cover(page, 'swamp')).toBeChecked()
    await expect(cover(page, 'swamp')).toBeFocused()
    expect(asked(fixture)).toEqual([otherThan(before)])
  })

  test('the cross closes everything, and the focus is on what opened it', async ({ page }) => {
    await world(page)
    await page.goto(home)
    await openCovers(page)
    await expect(sheet(page).getByRole('button', { name: 'Volver' })).toHaveCount(
      width(page) < 1200 ? 1 : 0,
    )
    await sheet(page).getByRole('button', { name: 'Cerrar' }).click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(width(page) < 1200 ? settingsButton(page) : entry(page)).toBeFocused()
    await expect(notice(page)).toHaveCount(0)
    // Nothing of the two sheets is left in the history: Back leaves the page.
    await page.waitForTimeout(700)
    expect(
      await page.evaluate(
        () => (history.state as { ryttaOverlays?: string[] } | null)?.ryttaOverlays ?? [],
      ),
    ).toEqual([])
  })

  test('keyboard: the arrows only move, Enter chooses, Escape closes one at a time', async ({
    page,
  }) => {
    const { fixture } = await world(page)
    await page.goto(home)
    const wide = width(page) >= 1200
    if (!wide) {
      await settingsButton(page).focus()
      await page.keyboard.press('Enter')
      await expect(settings(page)).toBeVisible()
    }
    await entry(page).focus()
    await page.keyboard.press('Enter')
    await expect(covers(page).getByRole('radio', { checked: true })).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowDown')
    const reached = await paintingIn(page.locator(':focus'))
    await expect(cover(page, reached)).not.toBeChecked()
    expect(asked(fixture)).toEqual([])
    await page.keyboard.press('Enter')
    await expect(cover(page, reached)).toBeChecked()
    await expect(sheet(page).getByRole('button', { name: 'Deshacer' })).toBeVisible()
    expect(asked(fixture)).toEqual([reached])
    await page.keyboard.press('Tab')
    await expect(sheet(page).getByRole('button', { name: 'Deshacer' })).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(sheet(page)).toHaveCount(0)
    await expect(entry(page)).toBeFocused()
    if (!wide) {
      await expect(settings(page)).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(settings(page)).toHaveCount(0)
      await expect(settingsButton(page)).toBeFocused()
    }
    await expect(notice(page).getByRole('button', { name: 'Deshacer' })).toBeVisible()
  })

  test('without connection nothing changes and Reintentar saves it', async ({ page, context }) => {
    const { fixture } = await world(page)
    await page.goto(home)
    await openCovers(page)
    const before = await paintingIn(covers(page).locator('[aria-checked="true"]'))
    const chosen = otherThan(before)
    await context.setOffline(true)
    await cover(page, chosen).click()
    await expect(sheet(page).getByRole('alert')).toHaveText(
      'Sin conexión. Reintenta cuando vuelva.',
    )
    await expect(cover(page, before)).toBeChecked()
    expect(asked(fixture)).toEqual([])
    await context.setOffline(false)
    await sheet(page).getByRole('button', { name: 'Reintentar' }).click()
    await expect(cover(page, chosen)).toBeChecked()
    await expect(sheet(page).getByRole('status')).toHaveText(`Portada: ${names[chosen]}`)
    expect(asked(fixture)).toEqual([chosen])
  })

  test('an answer that got lost is asked again with the same request; a refusal has no retry', async ({
    page,
  }) => {
    const { fixture } = await world(page)
    await page.goto(home)
    await openCovers(page)
    const before = await paintingIn(covers(page).locator('[aria-checked="true"]'))
    const chosen = otherThan(before)
    fixture.failNextCover('Unavailable', true)
    await cover(page, chosen).click()
    await expect(sheet(page).getByRole('alert')).toHaveText('No se pudo cambiar la portada.')
    await axeClean(page)
    await sheet(page).getByRole('button', { name: 'Reintentar' }).click()
    await expect(sheet(page).getByRole('status')).toHaveText(`Portada: ${names[chosen]}`)
    const [first, second] = requestIds(fixture)
    expect(second).toBe(first)
    // The replayed answer still knows what there was before.
    await sheet(page).getByRole('button', { name: 'Deshacer' }).click()
    await expect(cover(page, before)).toBeChecked()
    // Checked at once, saved after: the refusal below is for the next change, not for this one.
    await expect(sheet(page).getByRole('status')).toHaveText(`Portada: ${names[before]}`)

    fixture.failNextCover('Forbidden')
    await cover(page, chosen).click()
    await expect(sheet(page).getByRole('alert')).toHaveText(
      'Solo un DM de la campaña puede cambiar la portada.',
    )
    await expect(cover(page, before)).toBeChecked()
    await expect(sheet(page).getByRole('button', { name: 'Reintentar' })).toHaveCount(0)
  })

  test('a list read from before the change never brings the old cover back; the last touch wins', async ({
    page,
  }) => {
    await page.clock.install()
    const { fixture } = await world(page)
    await page.goto(home)
    await openCovers(page)
    const before = await paintingIn(covers(page).locator('[aria-checked="true"]'))
    const chosen = otherThan(before)
    // The poll left before the change and answers after it, with the cover of then.
    const stale = structuredClone(fixture.campaignRows())
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    let late = 0
    await page.route('**/rest/v1/rpc/list_my_campaigns_with_modules', async (route) => {
      if (late++ > 0) return route.fallback()
      await held
      return json(route, stale).catch(() => undefined)
    })
    await page.clock.fastForward(61_000)
    await expect.poll(() => late).toBe(1)
    await page.route('**/rest/v1/rpc/set_campaign_cover', async (route) => {
      await later(300)
      return route.fallback()
    })
    // Every painting the entry draws from now on, by its changes: the frames of a fixed clock may be
    // further apart than the two touches.
    await entry(page).evaluate((node) => {
      const seen: string[] = []
      ;(window as unknown as { seen: string[] }).seen = seen
      const read = () => {
        const src = node.querySelector('.campaign-cover-art')?.getAttribute('src') ?? ''
        if (seen.at(-1) !== src) seen.push(src)
      }
      read()
      const drawn = { subtree: true, childList: true, attributes: true }
      new MutationObserver(read).observe(node, drawn)
    })
    await cover(page, 'swamp').click()
    await cover(page, chosen).click()
    await expect(sheet(page).getByRole('status')).toHaveText(`Portada: ${names[chosen]}`)
    release()
    await page.waitForTimeout(600)
    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen)
    expect(seen.map((src) => src.match(/covers\/(\w+)/)![1])).toEqual([before, 'swamp', chosen])
    expect(asked(fixture)).toEqual(['swamp', chosen])
    await expect(cover(page, chosen)).toBeChecked()
  })

  test('150% text: the names are whole, nothing scrolls sideways and the line stays in sight', async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'identity-mobile', 'phone only')
    await world(page)
    await page.goto(home)
    await page.addStyleTag({ content: 'html { font-size: 150% !important; }' })
    await openCovers(page)
    await cover(page, 'underdark').click()
    await expect(sheet(page).getByRole('button', { name: 'Deshacer' })).toBeInViewport({ ratio: 1 })
    expect(
      await sheet(page).evaluate(
        (node) =>
          [node, ...node.querySelectorAll<HTMLElement>('.cover-card-name, .cover-line')].filter(
            (el) => el.scrollWidth > el.clientWidth + 1,
          ).length,
      ),
    ).toBe(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    if (process.env.RYT_EVIDENCE)
      await page.screenshot({ path: 'docs/evidence/ui-review/ryt-262/cover-large-text-390.png' })
  })

  test('a Player has no such setting', async ({ page }) => {
    await identityFixture(page, { player: true })
    await page.goto(home)
    await expect(page).toHaveURL(/\/party$/)
    await expect(page.getByRole('button', { name: /^Portada/ })).toHaveCount(0)
  })

  for (const theme of ['default', 'parchment'])
    test(`capture the cover (${theme})`, async ({ page }) => {
      test.skip(!process.env.RYT_EVIDENCE, 'evidence only')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
      await world(page, { thread: true })
      const shot = (name: string) =>
        page.screenshot({
          path: `docs/evidence/ui-review/ryt-262/cover-${name}-${theme}-${width(page)}.png`,
        })
      await page.goto(home)
      await expect(now(page)).toContainText('La última vez')
      if (width(page) < 1200) {
        await settingsButton(page).click()
        await expect(entry(page).locator('[data-ready]')).toBeVisible()
        await shot('settings')
      } else await shot('side-list')
      await entry(page).click()
      await expect(covers(page).locator('[data-ready]')).toHaveCount(8)
      await shot('sheet')
      await cover(page, 'frost').click()
      await expect(sheet(page).getByRole('button', { name: 'Deshacer' })).toBeVisible()
      await shot('changed')
      await sheet(page).getByRole('button', { name: 'Cerrar' }).click()
      await expect(notice(page)).toBeVisible()
      await shot('notice')
    })
})

test('RYT-272 every panel says its name alike: its silhouette and the face of the titles', async ({
  page,
}, info) => {
  await identityFixture(page, { party: true, modules: ['party', 'inventory'] })
  await page.goto(home)
  const phone = info.project.name.endsWith('mobile')
  const looks = new Set<string>()
  for (const panel of [
    'bestiary',
    'items',
    'members',
    'treasury',
    'modules',
    'dice',
    'content',
    'ai',
    'audit',
  ]) {
    await page.goto(`${home}/members?panel=${panel}`)
    const title = page.locator('.dm-panel-title')
    await expect(title.getByRole('heading', { level: 2 }), panel).toBeAttached()
    const shown = phone ? page.locator('.dm-switcher') : title
    await expect(shown.locator('svg').first(), panel).toBeVisible()
    looks.add(
      await shown.locator(phone ? '.dm-switcher-name' : 'h2').evaluate((node) => {
        const { fontFamily, fontSize, fontWeight, color } = getComputedStyle(node)
        return [fontFamily, fontSize, fontWeight, color].join(' | ')
      }),
    )
  }
  expect([...looks]).toHaveLength(1)
  expect([...looks][0]).toContain('Literata')
})

test('RYT-272 the journal’s key says which was the last fight', async ({ page }) => {
  await world(page)
  await page.route('**/rest/v1/rpc/get_session_continuity', (route) =>
    json(route, {
      lastEncounter: { id: encounterId, name: 'Emboscada en el muelle' },
      privateNote: '',
      nextScene: '',
      pendingReward: '',
      sharedRecap: '',
      hasSummary: false,
      revision: 0,
    }),
  )
  await page.goto(home)
  const journal = page.getByRole('link', { name: /^Diario de sesión/ })
  await expect(journal.getByText('Última: Emboscada en el muelle')).toBeVisible()
})
