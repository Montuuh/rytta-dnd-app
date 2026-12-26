import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page, type Route, type TestInfo } from '@playwright/test'
import {
  beaId,
  campaignId,
  catoId,
  characterId,
  dmId,
  hiddenPeerId,
  identityFixture,
  peerId,
  playerId,
} from './fixtures/identity.ts'
import { clippedLabels, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { coverCampaign } from './fixtures/chronicles-cover.ts'
import { liveServer } from './fixtures/chronicles-live.ts'
import { dmHomeServer } from './fixtures/dm-home.ts'
import { closeTab } from './fixtures/leaving.ts'
import {
  nextSessionServer,
  type NextSessionDate,
  type NextSessionPerson,
  type NextSessionServer,
} from './fixtures/next-session.ts'
import { enterPlayerView } from './fixtures/player-view.ts'

/**
 * RYT-263 (F1, F2, F6, F7, F9): the DM's side of the next session: the page that sets the date, the
 * date in "Ahora", who is left absent and the last step of the close. The clock is always fixed.
 * The server's rules are verified in tests/database/next-session.test.ts.
 */
const home = `./campaign/${campaignId}`
const datePage = `${home}/next-session`
const evidence = process.env.RYT_EVIDENCE
/** 10:00 in Madrid, 16 days before the game; 17:00 and 23:30 on its day; and an hour past midnight. */
const before = '2026-12-22T09:00:00Z'
const theDay = '2027-01-07T16:00:00Z'
const lateThatNight = '2027-01-07T22:30:00Z'
const pastMidnight = '2027-01-08T00:00:00Z'
const thursday: NextSessionDate = { day: '2027-01-07', place: 'Casa de Olga' }

const person = (
  user_id: string,
  id: string,
  name: string,
  class_key: string,
  answer: NextSessionPerson['answer'] = null,
): NextSessionPerson => ({ user_id, name: null, character: { id, name, class_key }, answer })
const table = (): NextSessionPerson[] => [
  person(peerId, beaId, 'Bruna', 'cleric', 'yes'),
  person(playerId, characterId, 'Sael', 'ranger', 'no'),
  person('10000000-0000-4000-8000-000000000005', catoId, 'Ilse', 'wizard', 'yes'),
  person(hiddenPeerId, '40000000-0000-4000-8000-0000000000d1', 'Tomás', 'fighter'),
]

test.use({ timezoneId: 'Europe/Madrid' })

const json = (route: Route, data: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })

type World = {
  now?: string
  date?: NextSessionDate | null
  people?: NextSessionPerson[]
  language?: 'es' | 'en'
  theme?: 'default' | 'parchment'
}
async function world(page: Page, options: World = {}) {
  const now = options.now ?? before
  await page.clock.install({ time: now })
  await page.addInitScript(
    ([language, theme]) => {
      localStorage.setItem('rytta-language', language!)
      localStorage.setItem('rytta-theme', theme!)
    },
    [options.language ?? 'es', options.theme ?? 'default'],
  )
  await identityFixture(page, { party: true, sheet: 'complete', campaignName: 'La Puerta de Sal' })
  const next = nextSessionServer({
    dmIds: [dmId],
    people: options.people ?? table(),
    date: options.date === undefined ? thursday : options.date,
    now,
  }).install(page)
  // Opening the game starts the date, as the trigger of the database does.
  const centre = dmHomeServer(
    {},
    {
      onOpen: (session) => {
        session.opened_at = now
        if (now >= (options.date?.day ?? thursday.day)) next.start()
      },
    },
  )
  centre.install(page)
  await page.route('**/rpc/list_encounters', (route) => json(route, []))
  await page.route('**/rpc/get_session_continuity', (route) =>
    json(route, {
      lastEncounter: null,
      privateNote: '',
      nextScene: 'Bajan a la cripta del faro',
      pendingReward: '120 po',
      sharedRecap: '',
      hasSummary: true,
      revision: 2,
    }),
  )
  await page.route('**/rpc/get_chronicle_live', (route) =>
    json(route, { now, dm: true, next_episode: 5, session: centre.session(), notes: [] }),
  )
  return { next, centre }
}

const ahora = (page: Page) => page.getByRole('region', { name: 'Ahora' })
const card = (page: Page) => page.locator('.dm-now-card')
const heading = (page: Page) => page.getByRole('heading', { name: 'Ahora' })
const day = (page: Page, name: string) => page.getByRole('gridcell', { name, exact: true })
const month = (page: Page) => page.locator('.month-head h2')
const submit = (page: Page) => page.locator('.date-form-save')
const set = (next: NextSessionServer) => next.sent('set_next_session').map(({ body }) => body)
/** The words of what the keyboard is on. */
const focused = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? '')
const phone = (info: TestInfo) => info.project.name === 'identity-mobile'
const large = (page: Page) => page.addStyleTag({ content: 'html { font-size: 150% !important; }' })

/** The filled actions in sight: one per view. */
const filled = (page: Page) =>
  page.evaluate(() => {
    const probe = document.createElement('i')
    probe.style.color = 'var(--app-accent)'
    document.body.append(probe)
    const accent = getComputedStyle(probe).color
    probe.remove()
    return [...document.querySelectorAll<HTMLElement>('main a, main button')]
      .filter((el) => el.offsetParent && getComputedStyle(el).backgroundColor === accent)
      .map((el) => el.textContent?.trim())
  })

async function audit(page: Page, scope = '#main-content') {
  await page
    .locator('body')
    .evaluate((node) =>
      Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
    )
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(page.locator(scope), 'button:visible, a:visible, .date-form input')
  expect(await clippedLabels(page.locator(scope), 'button:visible')).toEqual([])
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include(scope)
    .analyze()
  expect(
    axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`),
  ).toEqual([])
}
async function shot(page: Page, name: string, options: { whole?: boolean; foot?: boolean } = {}) {
  if (!evidence) return
  if (options.foot) await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await page.waitForTimeout(400)
  await page.screenshot({
    path: `${evidence}/s4-${name}-${page.viewportSize()!.width}.png`,
    fullPage: options.whole,
  })
}

// ---------- "Ahora" ----------

test('RYT-263 a date ahead leads Ahora: who comes, what is pending and one filled Preparar', async ({
  page,
}) => {
  await world(page)
  await page.goto(home)
  const now = ahora(page)
  await expect(card(page)).toHaveAttribute('data-state', 'date')
  await expect(now.getByRole('img', { name: 'jueves 7 de enero' })).toBeVisible()
  await expect(now.getByRole('heading', { name: 'Próxima sesión' })).toBeVisible()
  for (const words of ['19:00', 'Casa de Olga', 'Faltan 16 días', 'Pendiente de la última vez'])
    await expect(now).toContainText(words)
  for (const said of ['Bruna: viene', 'Sael: no viene', 'Ilse: viene', 'Tomás: sin contestar'])
    await expect(now.getByText(said, { exact: true })).toHaveCount(1)
  await expect(now).toContainText('Bajan a la cripta del faro')
  // F8 B: nothing counts who is missing.
  await expect(now).not.toContainText('de 4')
  await expect(now.getByRole('link', { name: 'Leer el resumen' })).toHaveCount(0)
  expect(await filled(page)).toEqual(['Preparar'])
  await expect(now.getByRole('link', { name: 'Preparar' })).toHaveAttribute('href', /\/combat$/)
  await expect(now.getByRole('button', { name: 'Empezar sesión' })).toBeVisible()
  await expect(page.locator('.dm-now-lines')).toHaveCount(0)
  await audit(page)
  await shot(page, 'ahora-antes', { whole: true })
  await now.getByRole('link', { name: 'Cambiar la fecha' }).click()
  await expect(page).toHaveURL(/\/next-session$/)
  await expect(page).toHaveTitle(/^Próxima sesión/)
})

test('RYT-263 on the day Empezar is filled, opens the game and offers to leave absent who said no', async ({
  page,
}) => {
  const { next } = await world(page, { now: theDay })
  const absent: unknown[] = []
  await page.route('**/rpc/set_character_absent', (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>
    absent.push(body.make_absent)
    next.setAbsent(String(body.target_character), Boolean(body.make_absent))
    return json(route, null)
  })
  await page.goto(home)
  const now = ahora(page)
  await expect(now.getByRole('heading', { name: 'Hoy a las' })).toBeVisible()
  await expect(now).not.toContainText('Faltan')
  expect(await filled(page)).toEqual(['Empezar'])
  await expect(now.getByRole('link', { name: /^Pendiente de la última vez/ })).toHaveAttribute(
    'href',
    /\/session$/,
  )
  await audit(page)
  await shot(page, 'ahora-hoy')

  await now.getByRole('button', { name: 'Empezar', exact: true }).focus()
  await page.keyboard.press('Enter')
  await expect(card(page)).toHaveAttribute('data-state', 'session')
  await expect(heading(page)).toBeFocused()
  const line = now.locator('.next-away > li')
  await expect(line).toHaveCount(1)
  await expect(line).toContainText('Sael no viene hoy')
  expect(await filled(page)).toEqual(['Añadir nota'])
  await audit(page)
  await shot(page, 'ausente-ofrece')

  const leave = line.getByRole('button', { name: 'Dejar ausente: Sael' })
  await leave.focus()
  await page.keyboard.press('Enter')
  const undo = line.getByRole('button', { name: 'Deshacer: Sael' })
  await expect(undo).toBeFocused()
  await expect(line.getByRole('status')).toHaveText('Sael, ausente')
  await shot(page, 'ausente-hecho')
  // Also later, after coming back to the page.
  await page.reload()
  await undo.focus()
  await page.keyboard.press('Enter')
  await expect(leave).toBeFocused()
  await expect(line.getByRole('status')).toHaveText('Sael vuelve a la mesa.')
  expect(absent).toEqual([true, false])
})

test('RYT-263 an absence is undone at once, while the rest of the campaign is still being read', async ({
  page,
}, info) => {
  test.skip(!phone(info), 'nothing of the layout is in it')
  const { next, centre } = await world(page, { now: theDay })
  centre.openSession(theDay)
  const absent: unknown[] = []
  let slow = false
  await page.route('**/rpc/get_party_overview', async (route) => {
    if (slow) await new Promise((resolve) => setTimeout(resolve, 6000))
    return route.fallback()
  })
  await page.route('**/rpc/set_character_absent', (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>
    absent.push(body.make_absent)
    next.setAbsent(String(body.target_character), Boolean(body.make_absent))
    slow = true
    return json(route, null)
  })
  await page.goto(home)
  const line = ahora(page).locator('.next-away > li')
  await line.getByRole('button', { name: 'Dejar ausente: Sael' }).click()
  await line.getByRole('button', { name: 'Deshacer: Sael' }).click()
  await expect.poll(() => absent, { timeout: 3000 }).toEqual([true, false])
})

test('RYT-263 an absence refused in a trade, or without signal, says why and keeps the keyboard', async ({
  page,
}, info) => {
  test.skip(!phone(info), 'the words are the same')
  const { centre } = await world(page, { now: theDay })
  centre.openSession(theDay)
  let refusal = 'Trade busy'
  await page.route('**/rpc/set_character_absent', (route) => json(route, { message: refusal }, 400))
  await page.goto(home)
  const line = ahora(page).locator('.next-away > li')
  const leave = line.getByRole('button', { name: /^Dejar ausente/ })
  await leave.click()
  await expect(line.getByRole('alert')).toHaveText(
    'Sael está en un intercambio abierto. Márcalo ausente cuando termine.',
  )
  await expect(leave).toBeFocused()
  await audit(page)
  await shot(page, 'ausente-negado')
  refusal = 'Character in combat'
  await leave.click()
  await expect(line.getByRole('alert')).toContainText('en un encuentro activo')
  await page.context().setOffline(true)
  await leave.click()
  await expect(line.getByRole('alert')).toHaveText('Sin conexión: no se ha guardado.')
  await expect(line).toContainText('Sael no viene hoy')
  await expect(leave).toBeFocused()
})

test('RYT-263 an open game on another day offers nothing; past midnight it is not "today"', async ({
  page,
}, info) => {
  test.skip(!phone(info), 'the words are the same')
  const { centre } = await world(page)
  centre.openSession(before)
  await page.goto(home)
  await expect(card(page)).toHaveAttribute('data-state', 'session')
  await expect(page.locator('.next-away')).toHaveCount(0)

  const later = await page.context().newPage()
  await world(later, { now: pastMidnight, date: { ...thursday, started: true } })
  await later.goto(home)
  await expect(card(later)).toHaveAttribute('data-state', 'date')
  await expect(ahora(later).getByRole('heading', { name: 'Próxima sesión' })).toBeVisible()
  await expect(ahora(later)).not.toContainText('Hoy a las')
})

test('RYT-263 without a date a thin line sets it; a failed read is said there and holds nothing', async ({
  page,
}) => {
  const { next } = await world(page, { date: null })
  await page.goto(home)
  const line = page.locator('.dm-now-lines > li')
  await expect(line).toContainText('Próxima sesión: sin fecha')
  await expect(card(page)).toHaveAttribute('data-state', 'thread')
  expect(await filled(page)).toEqual(['Empezar sesión'])
  await expect(line.getByRole('link', { name: 'Poner la fecha' })).toHaveAttribute(
    'href',
    /\/next-session$/,
  )
  await audit(page)
  await shot(page, 'ahora-sin-fecha')

  next.fail('get_next_session', 'Server unavailable', 99)
  await page.reload()
  await expect(line).toContainText('No se pudo leer la próxima sesión.')
  await expect(ahora(page).getByRole('button', { name: 'Empezar sesión' })).toBeVisible()
  await audit(page)
  await shot(page, 'ahora-error')
  const retry = line.getByRole('button', { name: 'Reintentar' })
  await retry.focus()
  const states = await page.evaluateHandle(() => {
    const seen = new Set<string>()
    const look = () => {
      seen.add(document.querySelector<HTMLElement>('.dm-now-card')?.dataset.state ?? 'none')
      requestAnimationFrame(look)
    }
    look()
    return seen
  })
  next.recover('get_next_session')
  next.put(thursday)
  next.delay('get_next_session', 600)
  await page.keyboard.press('Enter')
  await expect(card(page)).toHaveAttribute('data-state', 'date')
  // Asking again never takes the card away meanwhile.
  expect(await states.evaluate((seen) => [...seen])).toEqual(['thread', 'date'])
  await expect(heading(page)).toBeFocused()
})

test('RYT-263 while the date is read Ahora is one skeleton, and the card comes whole', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
  const { next } = await world(page)
  next.delay('get_next_session', 1_200)
  type Seen = { state: string; party: number | null; height: number }
  await page.addInitScript(() => {
    const seen: Seen[] = []
    ;(window as unknown as { seen: Seen[] }).seen = seen
    const look = () => {
      const now = document.querySelector<HTMLElement>('.dm-now-card')
      const party = document.querySelector('.party-glance-row')
      if (now)
        seen.push({
          state: now.dataset.state ?? '',
          party: party ? party.getBoundingClientRect().top + scrollY : null,
          height: now.offsetHeight,
        })
      requestAnimationFrame(look)
    }
    look()
  })
  await page.goto(home)
  await expect(card(page)).toHaveAttribute('data-state', 'date')
  await expect(page.locator('.party-glance-link').first()).toBeVisible()
  await page.waitForTimeout(500)
  const seen = await page.evaluate(() => (window as unknown as { seen: Seen[] }).seen)
  const order = seen.map(({ state }) => state).filter((state, at, all) => state !== all[at - 1])
  expect(order).toEqual(['loading', 'date'])
  for (const values of [
    seen.flatMap(({ party }) => (party === null ? [] : [party])),
    seen.filter(({ state }) => state === 'date').map(({ height }) => height),
  ])
    expect(Math.max(...values) - Math.min(...values)).toBeLessThanOrEqual(2)
})

// ---------- The page ----------

test('RYT-263 setting the date: no day is chosen for the DM, and the landing says it', async ({
  page,
}, info) => {
  const { next } = await world(page, {
    date: { day: '2026-12-17', time: '19:30', place: 'Casa de Olga' },
  })
  await page.goto(home)
  await page.getByRole('link', { name: 'Poner la fecha' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Próxima sesión' })).toBeVisible()
  // The hour and the place of the last one.
  await expect(page.getByLabel('Hora')).toHaveValue('19:30')
  await expect(page.getByLabel('Lugar')).toHaveValue('Casa de Olga')
  await expect(page.locator('[aria-selected="true"]')).toHaveCount(0)
  await submit(page).click({ force: true })
  await expect(page.getByRole('alert')).toHaveText('Elige un día.')
  expect(await focused(page)).toBe('martes 22 de diciembre de 2026')
  expect(set(next)).toEqual([])
  await page.getByRole('button', { name: 'Mes siguiente' }).click()
  await expect(month(page)).toHaveText('enero de 2027')
  await day(page, 'jueves 7 de enero de 2027').click()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(day(page, 'jueves 7 de enero de 2027')).toHaveAttribute('aria-selected', 'true')
  expect(await filled(page)).toEqual(['Poner la fecha'])
  await audit(page)
  await shot(page, 'fecha-nueva')
  if (info.project.name === 'identity-desktop') {
    await page.setViewportSize({ width: 1280, height: 900 })
    await audit(page)
    // Two columns: the month, and beside it what is written about the day.
    const [left, right] = [
      (await page.locator('.month').boundingBox())!,
      (await page.locator('.date-form-fields').boundingBox())!,
    ]
    expect(right.x).toBeGreaterThan(left.x + left.width)
    await shot(page, 'fecha-nueva')
  }
  await page.getByRole('button', { name: 'Añadir una nota' }).click()
  await expect(page.getByLabel('Nota')).toBeFocused()
  await page.getByLabel('Nota').fill('Traed dados')
  await submit(page).click()
  await expect(card(page)).toHaveAttribute('data-state', 'date')
  await expect(heading(page)).toBeFocused()
  await expect(
    page.getByRole('status').filter({ hasText: 'Próxima sesión: jueves 7 de enero, 19:30' }),
  ).toHaveCount(1)
  await expect(ahora(page)).toContainText('Traed dados')
  expect(set(next)).toEqual([
    expect.objectContaining({
      session_day: '2027-01-07',
      session_time: '19:30',
      session_zone: 'Europe/Madrid',
      session_place: 'Casa de Olga',
      session_note: 'Traed dados',
      seen_session: null,
      seen_revision: null,
    }),
  ])
})

test('RYT-263 the same day keeps the answers and says nothing; another day says first that they go', async ({
  page,
}) => {
  const { next } = await world(page)
  await page.goto(datePage)
  await expect(month(page)).toHaveText('enero de 2027')
  await expect(submit(page)).toHaveText('Guardar')
  await expect(submit(page)).toHaveAttribute('aria-disabled', 'true')
  await submit(page).click({ force: true })
  expect(set(next)).toEqual([])
  await page.getByLabel('Hora').fill('20:30')
  await page.getByLabel('Lugar').fill('En la biblioteca')
  await expect(submit(page)).not.toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByText('Se borran las respuestas')).toHaveCount(0)
  await submit(page).click()
  await expect(ahora(page)).toContainText('20:30')
  await expect(ahora(page).getByText('Bruna: viene', { exact: true })).toHaveCount(1)

  await ahora(page).getByRole('link', { name: 'Cambiar la fecha' }).click()
  await day(page, 'sábado 9 de enero de 2027').click()
  await expect(submit(page)).toHaveText('Cambiar al sábado 9')
  const warning = page.getByRole('status').filter({
    hasText: 'Se borran las respuestas y todos contestan otra vez.',
  })
  await expect(warning).toBeVisible()
  await audit(page)
  await shot(page, 'fecha-mover')
  // Back on its own day there is nothing to say nor to save.
  await day(page, 'jueves 7 de enero de 2027').click()
  await expect(warning).toHaveCount(0)
  await expect(submit(page)).toHaveAttribute('aria-disabled', 'true')
  await day(page, 'sábado 9 de enero de 2027').click()
  await submit(page).click()
  await expect(ahora(page).getByRole('img', { name: 'sábado 9 de enero' })).toBeVisible()
  await expect(ahora(page).getByText('Bruna: sin contestar', { exact: true })).toHaveCount(1)
})

test('RYT-263 with nobody’s answer to lose, moving the day says nothing', async ({
  page,
}, info) => {
  test.skip(!phone(info), 'the words are the same')
  await world(page, { people: table().map((one) => ({ ...one, answer: null })) })
  await page.goto(datePage)
  await day(page, 'sábado 9 de enero de 2027').click()
  await expect(submit(page)).toHaveText('Cambiar al sábado 9')
  await expect(page.getByText('Se borran las respuestas')).toHaveCount(0)
})

test('RYT-263 removing the date asks once and leads back to a table without one', async ({
  page,
}) => {
  const { next } = await world(page)
  await page.goto(datePage)
  const remove = page.locator('.date-form').getByRole('button', { name: 'Quitar la fecha' })
  await remove.click()
  const ask = page.getByRole('dialog', { name: 'Quitar la fecha' })
  await expect(ask).toContainText('Se borran también las respuestas')
  await expect(ask.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await audit(page, '[role="dialog"]')
  await shot(page, 'fecha-quitar')
  await page.keyboard.press('Escape')
  await expect(ask).toHaveCount(0)
  await expect(remove).toBeFocused()
  expect(next.sent('remove_next_session')).toHaveLength(0)
  await remove.click()
  next.fail('remove_next_session')
  await ask.getByRole('button', { name: 'Quitar la fecha' }).click()
  await expect(ask.getByRole('alert')).toHaveText('No se ha guardado. Inténtalo de nuevo.')
  await ask.getByRole('button', { name: 'Quitar la fecha' }).click()
  await expect(page.locator('.dm-now-lines > li')).toContainText('Próxima sesión: sin fecha')
  await expect(heading(page)).toBeFocused()
  const ids = next.sent('remove_next_session').map(({ body }) => body.request_id)
  expect(ids).toHaveLength(2)
  expect(ids[1]).toBe(ids[0])
})

test('RYT-263 two DMs: what was typed stays, the new date is one press away, nothing is overwritten', async ({
  page,
}) => {
  const { next } = await world(page)
  await page.goto(datePage)
  await day(page, 'sábado 9 de enero de 2027').click()
  await page.getByLabel('Lugar').fill('En la biblioteca')
  next.move('2027-01-12')
  await submit(page).click()
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Otro DM ha cambiado la fecha.')
  await expect(page.getByLabel('Lugar')).toHaveValue('En la biblioteca')
  await expect(day(page, 'sábado 9 de enero de 2027')).toHaveAttribute('aria-selected', 'true')
  await audit(page)
  await shot(page, 'fecha-otro-dm')
  await alert.getByRole('button', { name: 'Ver la fecha nueva' }).click()
  await expect(day(page, 'martes 12 de enero de 2027')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('Lugar')).toHaveValue('Casa de Olga')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect(alert).toHaveCount(0)
  await expect(submit(page)).toHaveAttribute('aria-disabled', 'true')
})

test('RYT-263 a form nobody has touched follows the other DM by itself', async ({ page }, info) => {
  test.skip(!phone(info), 'the same everywhere')
  const { next } = await world(page)
  await page.goto(datePage)
  await expect(day(page, 'jueves 7 de enero de 2027')).toHaveAttribute('aria-selected', 'true')
  next.move('2027-01-12')
  await page.clock.runFor(31_000)
  await expect(day(page, 'martes 12 de enero de 2027')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('RYT-263 offline and failed saves keep the form, and a retry repeats the same request', async ({
  page,
}, info) => {
  test.skip(!phone(info), 'the same everywhere')
  const { next } = await world(page)
  await page.goto(datePage)
  await page.getByLabel('Hora').fill('20:00')
  await page.context().setOffline(true)
  await submit(page).focus()
  await page.keyboard.press('Enter')
  const trouble = page.locator('.date-form').getByRole('alert')
  await expect(trouble).toHaveText('Sin conexión: no se ha guardado.')
  await expect(submit(page)).toBeFocused()
  await page.context().setOffline(false)
  // Done by the server, and its answer lost on the way.
  next.fail('set_next_session', 'Server unavailable', 1, true)
  await submit(page).click()
  await expect(trouble).toHaveText('No se ha guardado. Inténtalo de nuevo.')
  await expect(page.getByLabel('Hora')).toHaveValue('20:00')
  await submit(page).click()
  await expect(ahora(page)).toContainText('20:00')
  const ids = set(next).map((body) => body.request_id)
  expect(ids).toHaveLength(2)
  expect(ids[1]).toBe(ids[0])
})

test('RYT-263 the month by keyboard: one stop, every key, past days and the turn of the year', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
  await world(page, { date: null })
  await page.goto(datePage)
  await expect(page.getByRole('grid', { name: 'diciembre de 2026' })).toBeVisible()
  await expect(page.locator('.month-day[tabindex="0"]')).toHaveCount(1)
  await expect(page.getByRole('columnheader').first()).toHaveAccessibleName('lunes')
  await page.getByRole('button', { name: 'Mes siguiente' }).focus()
  await page.keyboard.press('Tab')
  const go = async (key: string, to: string) => {
    await page.keyboard.press(key)
    await expect.poll(() => focused(page), key).toBe(to)
  }
  const today = 'martes 22 de diciembre de 2026'
  expect(await focused(page)).toBe(today)
  // Nothing before today can be reached.
  for (const key of ['ArrowLeft', 'ArrowUp', 'Home', 'PageUp']) await go(key, today)
  await go('ArrowRight', 'miércoles 23 de diciembre de 2026')
  await go('End', 'domingo 27 de diciembre de 2026')
  await go('ArrowDown', 'domingo 3 de enero de 2027')
  await expect(month(page)).toHaveText('enero de 2027')
  await go('Home', 'lunes 28 de diciembre de 2026')
  await go('End', 'domingo 3 de enero de 2027')
  await go('ArrowDown', 'domingo 10 de enero de 2027')
  await go('PageUp', today)
  await go('ArrowDown', 'martes 29 de diciembre de 2026')
  await go('ArrowRight', 'miércoles 30 de diciembre de 2026')
  await go('ArrowRight', 'jueves 31 de diciembre de 2026')
  await go('ArrowRight', 'viernes 1 de enero de 2027')
  await go('ArrowLeft', 'jueves 31 de diciembre de 2026')
  await go('PageDown', 'domingo 31 de enero de 2027')
  // A shorter month takes its last day.
  await go('PageDown', 'domingo 28 de febrero de 2027')
  await page.keyboard.press('Enter')
  await expect(day(page, 'domingo 28 de febrero de 2027')).toHaveAttribute('aria-selected', 'true')
  await go('ArrowLeft', 'sábado 27 de febrero de 2027')
  await page.keyboard.press('Space')
  await expect(day(page, 'sábado 27 de febrero de 2027')).toHaveAttribute('aria-selected', 'true')
  // One Tab leaves the month.
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Hora')).toBeFocused()

  // A year ahead is the end of it, and the arrow stays under the keyboard.
  const forward = page.getByRole('button', { name: 'Mes siguiente' })
  await forward.focus()
  for (let turn = 0; turn < 12; turn += 1) await page.keyboard.press('Enter')
  await expect(month(page)).toHaveText('diciembre de 2027')
  await expect(forward).toHaveAttribute('aria-disabled', 'true')
  await expect(forward).toBeFocused()
  await expect(day(page, 'jueves 23 de diciembre de 2027')).toHaveAttribute('aria-disabled', 'true')
})

test('RYT-263 at 360 past days are read but not picked, and every day is a 44 px target', async ({
  page,
}, info) => {
  test.skip(!phone(info), 'the narrow one')
  await page.setViewportSize({ width: 360, height: 780 })
  await world(page, { date: null })
  await page.goto(datePage)
  const past = day(page, 'lunes 21 de diciembre de 2026')
  await expect(past).toHaveAttribute('aria-disabled', 'true')
  await past.click({ force: true })
  await expect(page.locator('[aria-selected="true"]')).toHaveCount(0)
  await expectTouchTargets(page, '.month-day', { height: 44, width: 44 })
  await audit(page)
  await shot(page, 'fecha-sin-elegir')
})

test('RYT-263 leaving with something written asks first; the hour never stays empty', async ({
  page,
}, info) => {
  test.skip(!phone(info), 'the same everywhere')
  const { next } = await world(page)
  await page.goto(datePage)
  await page.getByLabel('Hora').fill('')
  await page.getByLabel('Lugar').focus()
  await expect(page.getByLabel('Hora')).toHaveValue('19:00')
  await page.getByLabel('Lugar').fill('En la biblioteca')
  const back = page.getByRole('link', { name: 'Centro de mando' })
  await back.click()
  const ask = page.getByRole('dialog', { name: '¿Descartar lo escrito?' })
  await ask.getByRole('button', { name: 'Seguir escribiendo' }).click()
  await expect(ask).toHaveCount(0)
  await expect(page.getByLabel('Lugar')).toHaveValue('En la biblioteca')
  await back.click()
  await ask.getByRole('button', { name: 'Descartar', exact: true }).click()
  await expect(card(page)).toBeVisible()
  expect(set(next)).toEqual([])
})

test('RYT-263 a date kept in another zone says whose hour it is', async ({ page }, info) => {
  test.skip(!phone(info), 'the words are the same')
  await world(page, { date: { ...thursday, time_zone: 'America/Mexico_City' } })
  await page.goto(datePage)
  await expect(page.getByLabel('Hora')).toHaveAccessibleDescription('Es la hora de Mexico City')
  await page.goto(home)
  await expect(ahora(page)).toContainText('En tu hora: viernes 8, 02:00')
})

test('RYT-263 the DM’s Player view has no page of the date: it leads to Grupo', async ({
  page,
}, info) => {
  test.skip(!phone(info), 'the same everywhere')
  await world(page)
  await page.goto(datePage)
  await expect(submit(page)).toBeVisible()
  await enterPlayerView(page)
  await expect(page).toHaveURL(/\/party$/)
})

test('RYT-263 a Player at the address of the page is led to Grupo', async ({ page }, info) => {
  test.skip(!phone(info), 'the same everywhere')
  await identityFixture(page, { player: true })
  nextSessionServer({ dmIds: [dmId], people: table(), date: thursday, now: before }).install(page)
  await page.goto(datePage)
  await expect(page).toHaveURL(/\/party$/)
  await expect(page.locator('.date-form')).toHaveCount(0)
})

test('RYT-263 a page that cannot read the date says it and tries again', async ({ page }, info) => {
  test.skip(!phone(info), 'the same everywhere')
  const { next } = await world(page)
  next.fail('get_next_session', 'Server unavailable', 99)
  await page.goto(datePage)
  const retry = page.locator('.date-page').getByRole('button', { name: 'Reintentar' })
  await expect(retry).toBeVisible()
  await audit(page)
  next.recover('get_next_session')
  await retry.click()
  await expect(submit(page)).toBeVisible()
})

// ---------- The close ----------

/** The DM at the close of tonight's game. */
async function closing(page: Page, options: World = {}) {
  const { next } = await world(page, {
    now: lateThatNight,
    date: { ...thursday, started: true },
    ...options,
  })
  const server = await coverCampaign(page, { campaign: 'nine', dm: true })
  const live = liveServer({ dm: true, open: true, book: server.book })
  await live.install(page)
  await page.route('**/rpc/close_chronicle_session', (route) => {
    next.end()
    return route.fallback()
  })
  await page.route('**/rpc/save_session_continuity', (route) => json(route, { revision: 3 }))
  return { next, live }
}
const closePage = `${home}/session?close=1`
const block = (page: Page) => page.getByRole('region', { name: 'Próxima sesión' })
const lastStep = async (page: Page) => {
  for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('textbox', { name: 'Resumen para la mesa' })).toBeVisible()
  await expect(block(page).getByRole('button').first()).toBeVisible()
}
const finish = (page: Page) => page.getByRole('button', { name: 'Guardar y terminar' })
const journal = (page: Page) => page.getByRole('heading', { name: 'Diario de sesión' })
const week = (page: Page) => block(page).getByRole('button', { name: 'Poner el jueves 14' })
const closes = ({ live }: Awaited<ReturnType<typeof closing>>) =>
  live.calls.filter(({ method }) => method === 'close_chronicle_session')

test('RYT-263 the close offers a week later, and untouched it sends nothing', async ({ page }) => {
  const { next } = await closing(page)
  await page.goto(closePage)
  await lastStep(page)
  await expect(block(page)).toContainText('Sin fecha')
  await expect(block(page).getByRole('button')).toHaveText(['Poner el jueves 14', 'Otro día'])
  expect(await filled(page)).toEqual(['Guardar y terminar'])
  await audit(page)
  await shot(page, 'cierre-sin-fecha', { foot: true })
  await finish(page).click()
  await expect(journal(page)).toBeFocused()
  await expect(page.getByText('Partida terminada')).toBeVisible()
  await page.waitForTimeout(300)
  expect(set(next)).toEqual([])
})

test('RYT-263 the date is in sight before finishing, and pressing it goes to it', async ({
  page,
}) => {
  await closing(page)
  await page.goto(closePage)
  await lastStep(page)
  const line = page.locator('.close-next-line')
  await expect(line).toHaveText('Próxima sesión: sin fecha')
  await expect(line).toBeInViewport({ ratio: 1 })
  await expect(finish(page)).toBeInViewport({ ratio: 1 })
  await line.click()
  await expect(week(page)).toBeInViewport({ ratio: 1 })
  await expect(week(page)).toBeFocused()
  // Nothing of the block is under the fixed row.
  const [button, foot] = await Promise.all([
    week(page).boundingBox(),
    page.locator('.session-foot').boundingBox(),
  ])
  expect(button!.y + button!.height).toBeLessThanOrEqual(foot!.y)
  await week(page).click()
  await expect(line).toHaveText('Próxima sesión: jueves 14 de enero, 19:00')
  await expect(line).toBeInViewport({ ratio: 1 })
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '150%'
    window.scrollTo(0, 0)
  })
  await expect(line).toBeInViewport({ ratio: 1 })
  await audit(page)
  await shot(page, 'cierre-linea-150', { foot: true })
})

for (const [width, text] of [
  [360, 100],
  [360, 150],
  [390, 150],
] as const)
  test(`RYT-263 the row that finishes never hides what is written (${width}, ${text}%)`, async ({
    page,
  }, info) => {
    test.skip(!phone(info), 'phones')
    const { next } = await closing(page)
    await page.setViewportSize({ width, height: 740 })
    await page.goto(closePage)
    await lastStep(page)
    await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text)
    // The longest a date gets, chosen for the next one.
    await block(page).getByRole('button', { name: 'Otro día' }).click()
    const form = page.getByRole('dialog', { name: 'Próxima sesión' })
    for (let i = 0; i < 8; i += 1) await form.getByRole('button', { name: 'Mes siguiente' }).click()
    await form.getByRole('gridcell', { name: 'miércoles 22 de septiembre de 2027' }).click()
    await form.getByRole('button', { name: 'Poner la fecha' }).click()
    await expect(form).toHaveCount(0)
    const text_ = page.getByRole('textbox', { name: 'Resumen para la mesa' })
    const foot = page.locator('.session-foot')
    /** How much of the last line written is under the row. */
    const hidden = async () => {
      await text_.focus()
      await page.keyboard.press('ControlOrMeta+End')
      await page.keyboard.type('Otra línea del resumen\n')
      await page.keyboard.type('y la última')
      await page.waitForTimeout(150)
      return text_.evaluate((area) => {
        const style = getComputedStyle(area)
        const bottom =
          area.getBoundingClientRect().bottom -
          parseFloat(style.paddingBottom) -
          Math.max(0, area.scrollHeight - area.clientHeight - area.scrollTop)
        const top = document.querySelector('.session-foot')!.getBoundingClientRect().top
        return Math.max(0, Math.round(bottom - top))
      })
    }
    expect(await hidden()).toBe(0)
    next.fail('finish_game')
    const without = page.getByRole('button', { name: 'Terminar sin capítulo' })
    await without.click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.getByRole('dialog').getByRole('button').last().click()
    await expect(foot.getByRole('alert')).toBeVisible()
    await expect(foot.getByRole('alert')).toBeInViewport({ ratio: 1 })
    expect(await hidden()).toBe(0)
  })

test('RYT-263 the page stays where the DM scrolled it when the row grows', async ({
  page,
  context,
}, info) => {
  test.skip(!phone(info), 'phones')
  await closing(page)
  await page.goto(closePage)
  await lastStep(page)
  await week(page).click()
  await expect(block(page).getByRole('button', { name: 'Cambiar' })).toBeFocused()
  await page.evaluate(() => window.scrollTo(0, 0))
  await page.waitForTimeout(200)
  const said = page.locator('.session-foot').getByRole('status')
  for (const offline of [true, false]) {
    await context.setOffline(offline)
    await expect(said).toHaveCount(offline ? 1 : 0)
    await page.waitForTimeout(300)
    expect(await page.evaluate(() => window.scrollY)).toBe(0)
  }
})

test('RYT-263 finishing without a chapter ends the game too, and says when it could not', async ({
  page,
}) => {
  const server = await closing(page)
  const { next } = server
  next.fail('finish_game')
  await page.goto(closePage)
  await lastStep(page)
  const without = page.getByRole('button', { name: 'Terminar sin capítulo' })
  await without.click()
  await expect(page.getByRole('alert')).toHaveText(
    'No se ha podido terminar la partida. Inténtalo de nuevo.',
  )
  await expect(page.getByRole('alert')).toBeInViewport({ ratio: 1 })
  // The row grew with the reason, and the button that was pressed is still over it.
  await expect(async () => {
    const [button, foot] = await Promise.all([
      without.boundingBox(),
      page.locator('.session-foot').boundingBox(),
    ])
    expect(button!.y + button!.height).toBeLessThanOrEqual(foot!.y)
  }).toPass()
  await audit(page)
  await shot(page, 'cierre-sin-terminar', { foot: true })
  await without.click()
  await expect(journal(page)).toBeFocused()
  await expect(page.getByText('Partida terminada')).toBeVisible()
  expect(next.sent('finish_game')).toHaveLength(2)
  expect(closes(server)).toHaveLength(0)
  expect(next.people.some(({ character }) => character?.absent)).toBe(false)
})

test('RYT-263 the date chosen in the close goes last and once, after the game is closed', async ({
  page,
}) => {
  const server = await closing(page)
  const { next } = server
  const order: string[] = []
  page.on('request', (request) => {
    const method = request.url().split('/rpc/')[1] ?? ''
    if (/^(save_session|close_chronicle|set_next)/.test(method)) order.push(method)
  })
  await page.goto(closePage)
  await lastStep(page)
  await week(page).focus()
  await page.keyboard.press('Enter')
  await expect(block(page).getByRole('img', { name: 'jueves 14 de enero' })).toBeVisible()
  await expect(block(page).getByRole('button', { name: 'Cambiar' })).toBeFocused()
  await expect(block(page).getByRole('status')).toHaveText(
    'Próxima sesión: jueves 14 de enero, 19:00',
  )
  await audit(page)
  await shot(page, 'cierre-con-fecha', { foot: true })
  await block(page).getByRole('button', { name: 'Dejar sin fecha' }).click()
  await expect(block(page)).toContainText('Sin fecha')
  await expect(week(page)).toBeFocused()

  await block(page).getByRole('button', { name: 'Otro día' }).click()
  const form = page.getByRole('dialog', { name: 'Próxima sesión' })
  await expect(form.getByLabel('Lugar')).toHaveValue('Casa de Olga')
  const saturday = form.getByRole('gridcell', { name: 'sábado 16 de enero de 2027' })
  await saturday.click()
  await audit(page, '[role="dialog"]')
  await shot(page, 'cierre-otro-dia')
  // Closed without choosing, the form keeps what was written and nothing is chosen.
  await page.keyboard.press('Escape')
  await expect(form).toHaveCount(0)
  await expect(block(page)).toContainText('Sin fecha')
  await block(page).getByRole('button', { name: 'Otro día' }).click()
  await expect(saturday).toHaveAttribute('aria-selected', 'true')
  await form.getByRole('button', { name: 'Poner la fecha' }).click()
  await expect(form).toHaveCount(0)
  await expect(block(page).getByRole('button', { name: 'Cambiar' })).toBeFocused()
  expect(set(next)).toEqual([])
  await finish(page).click()
  await expect(journal(page)).toBeFocused()
  await expect(page.getByText('Próxima sesión: sábado 16 de enero, 19:00')).toBeVisible()
  await shot(page, 'cierre-hecho')
  expect(order).toEqual(['save_session_continuity', 'close_chronicle_session', 'set_next_session'])
  expect(closes(server)).toHaveLength(1)
  // Closing the session ends the game by itself.
  expect(next.sent('finish_game')).toHaveLength(0)
  expect(set(next)).toEqual([expect.objectContaining({ session_day: '2027-01-16' })])
})

test('RYT-263 a date that fails after the close undoes nothing, and its retry is the same request', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
  const server = await closing(page)
  const { next } = server
  next.fail('set_next_session', 'Server unavailable', 1, true)
  await page.goto(closePage)
  await lastStep(page)
  await week(page).click()
  await finish(page).click()
  await expect(page.getByText('Partida terminada')).toBeVisible()
  const alert = page.locator('#main-content').getByRole('alert')
  await expect(alert).toContainText('La partida está terminada, pero la fecha no se ha guardado.')
  await expect(alert.getByRole('link', { name: 'Poner la fecha' })).toBeVisible()
  await audit(page)
  await shot(page, 'cierre-fallo')
  await alert.getByRole('button', { name: 'Reintentar' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Próxima sesión: jueves 14 de enero, 19:00')).toBeVisible()
  await expect(alert).toHaveCount(0)
  await expect(journal(page)).toBeFocused()
  const ids = set(next).map((body) => body.request_id)
  expect(ids).toHaveLength(2)
  expect(ids[1]).toBe(ids[0])
  expect(closes(server)).toHaveLength(1)
})

test('RYT-263 a failure is said wherever the DM has gone meanwhile', async ({ page }, info) => {
  test.skip(!phone(info), 'the same everywhere')
  const { next } = await closing(page)
  next.fail('set_next_session')
  next.delay('set_next_session', 1_500)
  await page.goto(closePage)
  await lastStep(page)
  await week(page).click()
  await finish(page).click()
  await expect(journal(page)).toBeFocused()
  await page.locator('.bottom-nav').getByRole('link', { name: 'Inicio' }).click()
  await expect(heading(page)).toBeVisible()
  await expect(
    page.getByText('La partida está terminada, pero la fecha no se ha guardado.'),
  ).toBeVisible()
})

test('RYT-263 a closed tab gives the chosen date back, and nothing was sent', async ({
  page,
  context,
}, info) => {
  test.skip(!phone(info), 'the same everywhere')
  const { next } = await closing(page)
  await page.goto(closePage)
  await lastStep(page)
  await week(page).click()
  await expect(block(page).getByRole('img', { name: 'jueves 14 de enero' })).toBeVisible()
  expect(await closeTab(page)).toBe(false)
  const again = await context.newPage()
  const second = await closing(again)
  await again.goto(closePage)
  await expect(block(again).getByRole('img', { name: 'jueves 14 de enero' })).toBeVisible()
  expect(set(next)).toEqual([])
  expect(set(second.next)).toEqual([])
  // Discarded with the rest, it is gone.
  await again.getByRole('button', { name: 'Descartarlo' }).click()
  await lastStep(again)
  await expect(block(again)).toContainText('Sin fecha')
})

test('RYT-263 a date already ahead is shown, and moving it says that the answers go', async ({
  page,
}, info) => {
  test.skip(info.project.name === 'identity-desktop', 'phone and tablet')
  const { next } = await closing(page, { now: before, date: thursday })
  await page.goto(closePage)
  await lastStep(page)
  await expect(block(page).getByRole('img', { name: 'jueves 7 de enero' })).toBeVisible()
  await expect(block(page).getByRole('button')).toHaveText(['Cambiar'])
  await block(page).getByRole('button', { name: 'Cambiar' }).click()
  const form = page.getByRole('dialog', { name: 'Próxima sesión' })
  await form.getByRole('gridcell', { name: 'sábado 9 de enero de 2027' }).click()
  await expect(form.getByRole('status')).toHaveText(/^Se borran las respuestas/)
  await form.getByRole('button', { name: 'Cambiar al sábado 9' }).click()
  await expect(block(page)).toContainText('Se borran las respuestas y todos contestan otra vez.')
  await shot(page, 'cierre-mover', { foot: true })
  await block(page).getByRole('button', { name: 'Deshacer' }).click()
  await expect(block(page).getByRole('img', { name: 'jueves 7 de enero' })).toBeVisible()
  await expect(block(page)).not.toContainText('Se borran')
  await expect(block(page).getByRole('button', { name: 'Cambiar' })).toBeFocused()
  expect(set(next)).toEqual([])
})

test('RYT-263 another DM set a date meanwhile: it is not overwritten, and the journal leads to it', async ({
  page,
}, info) => {
  test.skip(!phone(info), 'the same everywhere')
  const { next } = await closing(page)
  await page.goto(closePage)
  await lastStep(page)
  await week(page).click()
  await expect(block(page).getByRole('button', { name: 'Cambiar' })).toBeFocused()
  // The night ends with the close, and the other DM is faster by a moment.
  await page.route('**/rpc/set_next_session', (route) => {
    next.put({ day: '2027-01-15' })
    return route.fallback()
  })
  await finish(page).click()
  const alert = page.locator('#main-content').getByRole('alert')
  await expect(alert).toContainText('la fecha no se ha guardado. Otro DM ha cambiado la fecha.')
  await expect(alert.getByRole('button')).toHaveCount(0)
  await alert.getByRole('link', { name: 'Ver la fecha nueva' }).click()
  await expect(day(page, 'viernes 15 de enero de 2027')).toHaveAttribute('aria-selected', 'true')
  expect(set(next)).toHaveLength(1)
})

test('RYT-263 another DM’s date is also said in the step, before anything is sent', async ({
  page,
}, info) => {
  test.skip(!phone(info), 'the same everywhere')
  const { next } = await closing(page)
  await page.goto(closePage)
  await lastStep(page)
  await week(page).click()
  next.put({ day: '2027-01-15' })
  await page.clock.runFor(31_000)
  const alert = block(page).getByRole('alert')
  await expect(alert).toContainText('Otro DM ha cambiado la fecha.')
  await audit(page)
  await alert.getByRole('button', { name: 'Ver la fecha nueva' }).click()
  await expect(block(page).getByRole('img', { name: 'viernes 15 de enero' })).toBeVisible()
  await expect(block(page).getByRole('button', { name: 'Cambiar' })).toBeFocused()
  expect(set(next)).toEqual([])
})

test('RYT-263 a date that cannot be read never holds the close', async ({ page }, info) => {
  test.skip(!phone(info), 'the same everywhere')
  const { next } = await closing(page)
  next.fail('get_next_session', 'Server unavailable', 99)
  await page.goto(closePage)
  await lastStep(page)
  await expect(block(page)).toContainText('No se pudo leer la próxima sesión.')
  await audit(page)
  await finish(page).click()
  await expect(page.getByText('Partida terminada')).toBeVisible()
})

// ---------- Languages, themes and large text ----------

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const)
  test(`RYT-263 the DM’s screens, also at 150% text (${language}, ${theme})`, async ({
    page,
  }, info) => {
    test.setTimeout(90_000)
    limitMatrix(info, language === 'es' && theme === 'default')
    await world(page, { language, theme, now: theDay })
    const name = (what: string) => `${what}-${language}-${theme}`
    await page.goto(home)
    await expect(card(page)).toHaveAttribute('data-state', 'date')
    await audit(page)
    await shot(page, name('hoy'))
    await large(page)
    await audit(page)
    await shot(page, name('hoy-150'), { whole: true })
    await page.goto(datePage)
    await page.locator('.month-day:not([aria-disabled], [aria-selected="true"])').nth(3).click()
    await expect(page.locator('.date-form-erases')).toBeVisible()
    await audit(page)
    await shot(page, name('mover'))
    await large(page)
    await audit(page)
    await shot(page, name('mover-150'), { whole: true })
  })

test('RYT-263 the close and who is absent at 150% text', async ({ page }, info) => {
  test.skip(!phone(info), 'where it is tightest')
  const { centre } = await world(page, { now: theDay })
  centre.openSession(theDay)
  await page.goto(home)
  await expect(ahora(page).locator('.next-away > li')).toHaveCount(1)
  await large(page)
  await audit(page)
  await shot(page, 'ausente-150')

  const close = await page.context().newPage()
  await closing(close)
  await close.goto(closePage)
  await lastStep(close)
  await large(close)
  await audit(close)
  await week(close).click()
  await expect(block(close).getByRole('button', { name: 'Cambiar' })).toBeFocused()
  await audit(close)
  await shot(close, 'cierre-150', { foot: true })
})
