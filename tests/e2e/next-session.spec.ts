import { readFile } from 'node:fs/promises'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import {
  clippedLabels,
  expectNamesHoldText,
  expectTouchTargets,
  limitMatrix,
} from './fixtures/audit.ts'
import { coverCampaign } from './fixtures/chronicles-cover.ts'
import { campaignId, characterId, dmId, identityFixture, playerId } from './fixtures/identity.ts'
import {
  nextSessionServer,
  type NextSessionDate,
  type NextSessionPerson,
} from './fixtures/next-session.ts'
import { enterPlayerView } from './fixtures/player-view.ts'

// RYT-263 (F2, F3, F4, F5, F10): the Player's card at the top of Grupo. The server's moment is always
// the fixture's, so nothing here depends on the hour it runs at. The server's own rules are verified
// in tests/database/next-session.test.ts.
const party = `./campaign/${campaignId}/party`
const evidence = process.env.RYT_EVIDENCE
const phone = (info: TestInfo) => info.project.name.endsWith('mobile')

const person = (
  at: number,
  name: string,
  class_key: string,
  patch: Partial<NextSessionPerson> = {},
): NextSessionPerson => ({
  user_id: `10000000-0000-4000-8000-0000000001${String(at).padStart(2, '0')}`,
  name: null,
  character: {
    id: `40000000-0000-4000-8000-0000000001${String(at).padStart(2, '0')}`,
    name,
    class_key,
  },
  ...patch,
})
const ilse = (patch: Partial<NextSessionPerson> = {}): NextSessionPerson => ({
  user_id: playerId,
  name: null,
  character: { id: characterId, name: 'Ilse', class_key: 'wizard' },
  ...patch,
})
const table = (me: Partial<NextSessionPerson> = {}) => [
  person(1, 'Bruna', 'cleric', { answer: 'yes' }),
  person(2, 'Sael', 'ranger', { answer: 'no' }),
  ilse(me),
  person(4, 'Tomás', 'fighter'),
]
const thursday: NextSessionDate = { day: '2027-01-07', time: '19:00', place: 'Casa de Olga' }

type Options = {
  me?: Partial<NextSessionPerson>
  people?: NextSessionPerson[]
  date?: NextSessionDate | null
  now?: string
  identity?: Parameters<typeof identityFixture>[1]
  language?: string
  theme?: string
}
async function table263(page: Page, options: Options = {}) {
  await page.addInitScript(
    ({ language, theme }) => {
      localStorage.setItem('rytta-language', language)
      localStorage.setItem('rytta-theme', theme)
    },
    { language: options.language ?? 'es', theme: options.theme ?? 'default' },
  )
  await identityFixture(page, {
    player: true,
    modules: ['party', 'chronicles'],
    campaignName: 'La Puerta de Sal',
    sheet: 'complete',
    ...options.identity,
  })
  await coverCampaign(page, { campaign: 'nine' })
  return nextSessionServer({
    dmIds: [dmId],
    people: options.people ?? table(options.me),
    date: options.date === undefined ? thursday : options.date,
    now: options.now ?? '2026-12-22T09:00:00Z',
  }).install(page)
}
type Server = Awaited<ReturnType<typeof table263>>

const card = (page: Page) => page.locator('section.player-card')
const go = (page: Page) => card(page).getByRole('button', { name: /^(Voy|I’m in)$/ })
const notGo = (page: Page) => card(page).getByRole('button', { name: /^(No voy|I can’t)$/ })
const change = (page: Page) => card(page).getByRole('button', { name: /^(Cambiar tu|Change your)/ })
const note = (page: Page) => card(page).getByRole('textbox', { name: /^(Nota|Note)$/ })
const save = (page: Page) => card(page).getByRole('button', { name: /^(Guardar|Save)$/ })
const toCalendar = (page: Page) =>
  card(page).getByRole('button', { name: /^(Añadir a mi calendario|Add to my calendar)$/ })
const lastTime = (page: Page) => page.locator('.last-time-card')
const own = (page: Page) => page.locator('.party-player')
const top = async (page: Page) => (await own(page).boundingBox())!.y
const answers = (server: Server) => server.sent('answer_next_session').map(({ body }) => body)

/** Coming back to the tab reads again, as the half-minute poll does. */
async function poll(page: Page, server: Server) {
  const before = server.sent('get_next_session').length
  await page.evaluate(() =>
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
  )
  await expect.poll(() => server.sent('get_next_session').length).toBeGreaterThan(before)
}

async function still(page: Page) {
  await page
    .locator('body')
    .evaluate((node) =>
      Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
    )
}
async function audit(page: Page, scope = '.party-lead') {
  await still(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(page.locator(scope), 'button:visible, a:visible, input:visible', {
    height: 44,
    width: 44,
  })
  expect(await clippedLabels(page.locator(scope), 'button:visible')).toEqual([])
  await expectNamesHoldText(page, scope)
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include(scope)
    .analyze()
  expect(axe.violations).toEqual([])
}
async function shot(page: Page, name: string, info: TestInfo, width?: number) {
  if (!evidence) return
  await page.waitForTimeout(500)
  const size = width ?? page.viewportSize()!.width
  await page.screenshot({ path: `${evidence}/s3-${name}-${size}.png`, fullPage: !phone(info) })
}
const large = (page: Page) =>
  page.evaluate(() => void (document.documentElement.style.fontSize = '150%'))

// ---------- The table of states ----------

test('RYT-263 a date with no answer asks, and one touch answers', async ({ page }, info) => {
  const server = await table263(page)
  await page.goto(party)
  await expect(card(page)).toHaveAccessibleName('Próxima sesión')
  await expect(card(page).getByRole('img', { name: 'jueves 7 de enero' })).toBeVisible()
  await expect(card(page).getByText('19:00')).toBeVisible()
  await expect(card(page).getByText('Casa de Olga')).toBeVisible()
  await expect(card(page).getByText('Faltan 16 días')).toBeVisible()
  await expect(card(page).getByRole('listitem')).toHaveCount(4)
  await expect(card(page).getByText('Tú: sin contestar')).toBeAttached()
  await expect(card(page).getByText('Sael: no viene')).toBeAttached()
  // One filled action on the page, and it is this one.
  await expect(
    page.locator('#main-content .mantine-Button-root[data-variant="filled"]'),
  ).toHaveText(['Voy'])
  await expect(toCalendar(page)).toHaveCount(0)
  // "La última vez" hangs from the same frame.
  const [frame, foot] = [
    (await page.locator('.party-lead').boundingBox())!,
    (await lastTime(page).boundingBox())!,
  ]
  expect(Math.abs(frame.y + frame.height - (foot.y + foot.height))).toBeLessThanOrEqual(1.5)
  await audit(page)
  await shot(page, 'ask', info)

  server.delay('answer_next_session', 1500)
  await go(page).click()
  // Folded before the server answers, with the keyboard on what took the button's place.
  await expect(change(page)).toBeFocused({ timeout: 1000 })
  expect(answers(server)).toHaveLength(0)
  await expect(go(page)).toHaveCount(0)
  await expect(card(page).getByRole('status')).toHaveText('Vas')
  await expect(card(page).getByText('Tú: vas')).toBeAttached()
  await expect.poll(() => answers(server).length).toBe(1)
  // Nothing waits any more: the character's own action is the filled one again.
  await expect(
    page.locator('#main-content .mantine-Button-root[data-variant="filled"]'),
  ).toHaveCount(1)
  expect(answers(server)[0]).toMatchObject({ going: true, answer_note: '', seen_day: 1 })
  await expect(change(page)).toBeFocused()
  await audit(page)
  await shot(page, 'going', info)
})

test('RYT-263 not going has a note to offer and nothing for the calendar', async ({
  page,
}, info) => {
  const server = await table263(page)
  await page.goto(party)
  await notGo(page).click()
  await expect(card(page).locator('.player-card-mine')).toContainText('No vas')
  await expect(card(page).getByRole('button', { name: 'Añadir una nota' })).toBeVisible()
  await expect(toCalendar(page)).toHaveCount(0)
  await expect.poll(() => answers(server).length).toBe(1)
  expect(answers(server)[0]).toMatchObject({ going: false })
  await shot(page, 'not-going', info)
})

test('RYT-263 a note is added, changed, and Escape folds without saving', async ({
  page,
}, info) => {
  const server = await table263(page, { me: { answer: 'yes' } })
  await page.goto(party)
  await card(page).getByRole('button', { name: 'Añadir una nota' }).click()
  await expect(note(page)).toBeFocused()
  await expect(go(page)).toHaveAttribute('aria-pressed', 'true')
  await expect(notGo(page)).toHaveAttribute('aria-pressed', 'false')
  await expect(note(page)).toHaveAttribute('maxlength', '80')
  await audit(page)
  await shot(page, 'edit', info)
  await note(page).fill('Me lo pienso')
  await page.keyboard.press('Escape')
  await expect(change(page)).toBeFocused()
  expect(answers(server)).toHaveLength(0)

  await change(page).click()
  await expect(go(page)).toBeFocused()
  await expect(note(page)).toHaveValue('')
  // Nothing changed: saving only folds.
  await save(page).click()
  await expect(change(page)).toBeFocused()
  expect(answers(server)).toHaveLength(0)

  await change(page).click()
  await note(page).fill('  Llego a las 20:00 ')
  await page.keyboard.press('Enter')
  await expect(change(page)).toBeFocused()
  await expect(card(page).locator('.player-card-mine')).toContainText('«Llego a las 20:00»')
  await expect(card(page).getByRole('button', { name: 'Añadir una nota' })).toHaveCount(0)
  await expect(toCalendar(page)).toBeVisible()
  await expect.poll(() => answers(server).length).toBe(1)
  expect(answers(server)[0]).toMatchObject({ going: true, answer_note: 'Llego a las 20:00' })
  await shot(page, 'note', info)

  // The other answer: one touch, and the note that spoke of the first goes.
  await change(page).click()
  await notGo(page).click()
  await expect(card(page).locator('.player-card-mine')).toHaveText(/^No vas/)
  await expect.poll(() => answers(server).length).toBe(2)
  expect(answers(server)[1]).toMatchObject({ going: false, answer_note: '' })
})

test('RYT-263 a moved date shows both days and asks again', async ({ page }, info) => {
  await table263(page, {
    people: [person(1, 'Bruna', 'cleric'), person(2, 'Sael', 'ranger'), ilse()],
    date: { ...thursday, day: '2027-01-09', moved_from: '2027-01-07' },
  })
  await page.goto(party)
  await expect(card(page)).toHaveAccessibleName('Cambia de día')
  await expect(
    card(page).getByRole('img', { name: 'Antes jueves 7 de enero, ahora sábado 9 de enero' }),
  ).toBeVisible()
  await audit(page)
  await shot(page, 'moved', info)
  await go(page).click()
  await expect(card(page)).toHaveAccessibleName('Próxima sesión')
})

test('RYT-263 on the day it says so, and once started the answer is only read', async ({
  page,
}, info) => {
  const server = await table263(page, { me: { answer: 'yes' }, now: '2027-01-07T10:00:00Z' })
  await page.goto(party)
  await expect(card(page)).toHaveAccessibleName('Hoy a las')
  await expect(change(page)).toBeVisible()
  await expect(card(page).getByText(/Falta/)).toHaveCount(0)
  await audit(page)
  await shot(page, 'today', info)

  await change(page).click()
  await note(page).fill('Llego tarde')
  server.start()
  await poll(page, server)
  await expect(note(page)).toHaveCount(0)
  await expect(card(page).getByRole('alert')).toHaveText('La partida ya ha empezado.')
  await expect(card(page)).toBeFocused()
  await expect(card(page).locator('.player-card-mine')).toHaveText('Vas')
  await expect(card(page).getByRole('button')).toHaveCount(0)
  await page.reload()
  await expect(card(page).locator('.player-card-mine')).toHaveText('Vas')
  await expect(card(page).getByRole('alert')).toHaveCount(0)
  await audit(page)
  await shot(page, 'started', info)
  // It runs past midnight: still the last word on who came, without "today".
  server.setNow('2027-01-07T23:30:00Z')
  await poll(page, server)
  await expect(card(page)).toHaveAccessibleName('Próxima sesión')
  await expect(card(page).getByRole('button')).toHaveCount(0)
})

test('RYT-263 without a date, and once it is over, Grupo is as it was', async ({ page }, info) => {
  const server = await table263(page, { date: null })
  await page.goto(party)
  await expect(own(page)).toBeVisible()
  await expect(lastTime(page)).toBeVisible()
  await expect(card(page)).toHaveCount(0)
  expect(await page.locator('.party-lead').evaluate((n) => getComputedStyle(n).display)).toBe(
    'contents',
  )
  expect(await lastTime(page).evaluate((n) => getComputedStyle(n).borderTopLeftRadius)).toBe('9px')
  const before = await top(page)
  await shot(page, 'no-date', info)

  // It appears, and goes with the keyboard on it.
  server.put(thursday)
  await poll(page, server)
  await go(page).focus()
  server.put(null)
  await poll(page, server)
  await expect(card(page)).toHaveCount(0)
  await expect(page.locator('#main-content')).toBeFocused()
  expect(await top(page)).toBe(before)
  expect(
    await page.evaluate((id) => localStorage.getItem(`rytta.next-session.${id}`), campaignId),
  ).toBeNull()
})

test('RYT-263 its room is kept while the answer is on its way, and nothing moves', async ({
  page,
}, info) => {
  const server = await table263(page)
  await page.goto(party)
  await expect(go(page)).toBeVisible()
  await expect(lastTime(page)).toBeVisible()
  await still(page)
  const before = await top(page)
  // Two measures and nothing of the date.
  const kept = () =>
    page.evaluate((id) => localStorage.getItem(`rytta.next-session.${id}`), campaignId)
  await expect.poll(kept).toMatch(/^\{"height":[\d.]+,"width":[\d.]+\}$/)

  server.delay('get_next_session', 1500)
  await page.reload()
  await expect(own(page)).toBeVisible()
  await expect(lastTime(page)).toBeVisible()
  await expect(card(page)).toHaveCount(0)
  expect(await top(page)).toBeCloseTo(before, 0)
  await shot(page, 'room', info)
  await page.evaluate(() => {
    const seen = window as unknown as { tops: number[] }
    seen.tops = []
    const look = () => {
      const node = document.querySelector('.party-player')
      if (node) seen.tops.push(node.getBoundingClientRect().top + scrollY)
      requestAnimationFrame(look)
    }
    look()
  })
  await expect(go(page)).toBeVisible()
  await expect.poll(() => top(page)).toBeCloseTo(before, 0)
  const tops = await page.evaluate(() => (window as unknown as { tops: number[] }).tops)
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1)

  // At another text size the card had another height: no room is kept.
  await page.addInitScript(() =>
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '150%'
    }),
  )
  await page.reload()
  await expect(own(page)).toBeVisible()
  await expect(page.locator('.party-lead')).not.toHaveAttribute('data-date', 'room')
})

test('RYT-263 a date that cannot be read says so only where there was one', async ({
  page,
}, info) => {
  const server = await table263(page)
  server.fail('get_next_session', 'Server unavailable', 99)
  await page.goto(party)
  await expect(own(page)).toBeVisible()
  await expect.poll(() => server.sent('get_next_session').length).toBeGreaterThan(1)
  await expect(page.getByText('No se pudo leer la próxima sesión.')).toHaveCount(0)

  server.recover('get_next_session')
  await page.reload()
  await expect(go(page)).toBeVisible()
  await expect
    .poll(() => page.evaluate((id) => localStorage.getItem(`rytta.next-session.${id}`), campaignId))
    .not.toBeNull()
  server.fail('get_next_session', 'Server unavailable', 99)
  await page.reload()
  const alert = page.locator('.party-lead').getByRole('alert')
  await expect(alert).toHaveText('No se pudo leer la próxima sesión.')
  await audit(page)
  await shot(page, 'error', info)
  server.recover('get_next_session')
  await page.locator('.party-lead').getByRole('button', { name: 'Reintentar' }).click()
  await expect(go(page)).toBeVisible()
  await expect(card(page)).toBeFocused()
})

// ---------- Refusals and other people's changes ----------

test('RYT-263 a failed answer comes back, and the same touch repeats the request', async ({
  page,
}, info) => {
  const server = await table263(page)
  // Done, and only the answer was lost.
  server.fail('answer_next_session', 'Server unavailable', 1, true)
  server.delay('get_next_session', 0)
  await page.goto(party)
  server.answer(playerId, null)
  await notGo(page).click()
  await expect(card(page).getByRole('alert')).toHaveText(
    'No se ha guardado tu respuesta. Inténtalo de nuevo.',
  )
  await expect.poll(() => answers(server).length).toBe(1)

  server.answer(playerId, null)
  await page.reload()
  server.fail('answer_next_session', 'Server unavailable', 1)
  await go(page).click()
  await expect(card(page).getByRole('alert')).toBeVisible()
  await expect(go(page)).toBeFocused()
  await expect(card(page).getByRole('status')).toHaveText('')
  await audit(page)
  await shot(page, 'failed', info)
  await page.keyboard.press('Enter')
  await expect(change(page)).toBeFocused()
  await expect(card(page).getByRole('alert')).toHaveCount(0)
  await expect.poll(() => answers(server).length).toBe(3)
  expect(answers(server)[2]!.request_id).not.toBe(answers(server)[0]!.request_id)
})

/** Safari leaves a pressed button without the keyboard: what takes it is the card around. */
const presses = { 'with the button focused': true, 'with the card focused, as in Safari': false }
for (const [how, focuses] of Object.entries(presses))
  test(`RYT-263 a failure that comes at once gives the keyboard to what was pressed (${how})`, async ({
    page,
  }) => {
    await table263(page)
    await page.goto(party)
    await expect(go(page)).toBeVisible()
    await page.evaluate(() => {
      // Refused when the answer is drawn and no frame has passed: what gives the keyboard back after the
      // answer and after the failure look at the page one right behind the other.
      const ask = window.fetch
      const frame = window.requestAnimationFrame
      const held: FrameRequestCallback[] = []
      let refused = false
      window.fetch = async (input, init) => {
        if (!/answer_next_session/.test(input instanceof Request ? input.url : String(input)))
          return ask(input, init)
        while (!document.querySelector('[data-spot="change"]'))
          await new Promise((later) => setTimeout(later, 0))
        refused = true
        return Response.json({ message: 'Server unavailable' }, { status: 500 })
      }
      window.requestAnimationFrame = (draw) => {
        if (refused) {
          window.requestAnimationFrame = frame
          queueMicrotask(() => held.forEach((each) => each(performance.now())))
        }
        return held.push(draw)
      }
    })
    if (focuses) await go(page).click()
    else {
      await card(page).focus()
      await go(page).evaluate((button: HTMLElement) => button.click())
    }
    await expect(card(page).getByRole('alert')).toBeVisible()
    await expect(go(page)).toBeFocused()
  })

test('RYT-263 the answer given on another device is not kept by a repeat of a lost one', async ({
  page,
}) => {
  const server = await table263(page)
  await page.goto(party)
  // Saved, and only the reply was lost; then the same Player says no on another device.
  server.fail('answer_next_session', 'Server unavailable', 1, true)
  await go(page).click()
  await expect(card(page).getByRole('alert')).toBeVisible()
  server.answer(playerId, 'no')
  await poll(page, server)
  await expect(card(page).getByText('Tú: no vas')).toBeAttached()
  await change(page).click()
  await go(page).click()
  await expect(card(page).getByText('Tú: vas')).toBeAttached()
  await expect.poll(() => answers(server).length).toBe(2)
  expect(answers(server)[1]!.request_id).not.toBe(answers(server)[0]!.request_id)
})

for (const large of [false, true])
  test(`RYT-263 a second tap on "Cambiar" answers nothing (${large ? '150%' : '100%'} text)`, async ({
    page,
  }, info) => {
    for (const me of [
      { answer: 'yes' as const, note: 'Llevo dados y llego tarde porque salgo a las ocho' },
      { answer: 'yes' as const },
      { answer: 'no' as const },
    ]) {
      const server = await table263(page, { me })
      await page.goto(party)
      if (large) await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
      for (const pause of [60, 300, 900]) {
        await change(page).scrollIntoViewIfNeeded()
        const box = (await change(page).boundingBox())!
        const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
        await page.mouse.click(x, y)
        await page.waitForTimeout(pause)
        await page.mouse.click(x, y)
        await page.waitForTimeout(150)
        expect(answers(server)).toHaveLength(0)
        // Two quick taps leave it open; a later one closes it. A tablet has the calendar at its side
        // and the line grows without it: there the second tap falls on nothing.
        if (phone(info))
          await expect(change(page)).toHaveAttribute('aria-expanded', String(pause < 500))
        if ((await change(page).getAttribute('aria-expanded')) === 'true')
          await page.keyboard.press('Escape')
        await expect(change(page)).toHaveAttribute('aria-expanded', 'false')
      }
    }
  })

test('RYT-263 the DM moves the date while the Player reads: nothing takes the keyboard', async ({
  page,
}) => {
  const server = await table263(page)
  await page.goto(party)
  await notGo(page).click()
  await expect(change(page)).toBeFocused()
  await expect.poll(() => answers(server).length).toBe(1)
  // Somewhere else on the page, with nothing focused.
  await page.evaluate(() => (document.activeElement as HTMLElement).blur())
  await page.locator('main h1').click()
  server.move('2027-01-09')
  await poll(page, server)
  await expect(go(page)).toBeVisible()
  await expect(go(page)).not.toBeFocused()
  await page.keyboard.press('Space')
  await page.waitForTimeout(300)
  expect(answers(server)).toHaveLength(1)
})

test('RYT-263 the DM moves the date with the keyboard on the card: the card keeps it, not "Voy"', async ({
  page,
}) => {
  const server = await table263(page)
  await page.goto(party)
  await notGo(page).click()
  await expect(change(page)).toBeFocused()
  await expect.poll(() => answers(server).length).toBe(1)
  server.move('2027-01-09')
  await poll(page, server)
  await expect(go(page)).toBeVisible()
  await expect(card(page)).toBeFocused()
  await page.keyboard.press('Space')
  await page.waitForTimeout(300)
  expect(answers(server)).toHaveLength(1)
})

test('RYT-263 a note that fails to save is still written, and too many changes say so', async ({
  page,
}) => {
  const server = await table263(page, { me: { answer: 'yes' } })
  await page.goto(party)
  server.fail('answer_next_session', 'Too many requests')
  await card(page).getByRole('button', { name: 'Añadir una nota' }).click()
  await note(page).fill('Llevo dados')
  await save(page).click()
  await expect(card(page).getByRole('alert')).toHaveText(/^Has cambiado muchas veces seguidas/)
  await expect(note(page)).toHaveValue('Llevo dados')
  await expect(save(page)).toBeFocused()
  await save(page).click()
  await expect(card(page).locator('.player-card-mine')).toContainText('«Llevo dados»')
})

test('RYT-263 without a connection the press says it was not saved', async ({
  page,
  context,
}, info) => {
  const server = await table263(page)
  await page.goto(party)
  await expect(go(page)).toBeVisible()
  await context.setOffline(true)
  await go(page).click()
  await expect(card(page).getByRole('alert')).toHaveText('Sin conexión: no se ha guardado.')
  await expect(go(page)).toBeFocused()
  expect(answers(server)).toHaveLength(0)
  await shot(page, 'offline', info)
  await context.setOffline(false)
  await go(page).click()
  await expect(change(page)).toBeFocused()
  await expect.poll(() => answers(server).length).toBe(1)
})

test('RYT-263 an answer to a day that moved is refused, and the new one asks', async ({
  page,
}, info) => {
  const server = await table263(page)
  await page.goto(party)
  await expect(go(page)).toBeVisible()
  server.move('2027-01-09')
  await go(page).click()
  await expect(card(page).getByRole('alert')).toHaveText(
    'El DM ha cambiado el día. Contesta otra vez.',
  )
  await expect(card(page)).toHaveAccessibleName('Cambia de día')
  await expect(go(page)).toBeFocused()
  await shot(page, 'refused-moved', info)
  await page.keyboard.press('Enter')
  await expect(change(page)).toBeFocused()
  await expect.poll(() => answers(server).length).toBe(2)
  expect(answers(server)[1]).toMatchObject({ seen_day: 2 })
})

test('RYT-263 an answer after the start is refused and only read', async ({ page }) => {
  const server = await table263(page, { me: { answer: 'yes' }, now: '2027-01-07T17:59:00Z' })
  await page.goto(party)
  await change(page).click()
  server.start()
  await notGo(page).click()
  await expect(card(page).getByRole('alert')).toHaveText('La partida ya ha empezado.')
  await expect(card(page).locator('.player-card-mine')).toHaveText('Vas')
  await expect(card(page)).toBeFocused()
})

test('RYT-263 a read never closes what is being written, unless the day changed', async ({
  page,
}) => {
  const server = await table263(page, { me: { answer: 'yes', note: 'Llevo dados' } })
  await page.goto(party)
  await change(page).click()
  await note(page).fill('Llevo dados y pan')
  server.answer('10000000-0000-4000-8000-000000000104', 'yes')
  server.edit({ place: 'La lonja' })
  await poll(page, server)
  await expect(card(page).getByText('La lonja')).toBeVisible()
  await expect(card(page).getByText('Tomás: viene')).toBeAttached()
  await expect(note(page)).toHaveValue('Llevo dados y pan')
  await expect(note(page)).toBeFocused()

  server.move('2027-01-09')
  await poll(page, server)
  await expect(note(page)).toHaveCount(0)
  await expect(card(page).getByRole('alert')).toHaveText(
    'El DM ha cambiado el día. Contesta otra vez.',
  )
  // The card, not "Voy": whoever was writing presses the space bar next.
  await expect(card(page)).toBeFocused()
})

// ---------- Who looks ----------

test('RYT-263 without a character, the first one is the page’s action', async ({ page }, info) => {
  await table263(page, {
    people: [
      person(1, 'Bruna', 'cleric', { answer: 'yes' }),
      ilse({ character: null, name: 'ilse_m' }),
    ],
    identity: { noCharacters: true },
  })
  await page.goto(party)
  await expect(go(page)).toHaveAttribute('data-variant', 'default')
  expect(
    await page.locator('#main-content .mantine-Button-root[data-variant="filled"]').count(),
  ).toBeLessThanOrEqual(1)
  await shot(page, 'no-character', info)
  await go(page).click()
  await expect(change(page)).toBeFocused()
})

test('RYT-263 the Player view reads the card and touches nothing', async ({ page }, info) => {
  await table263(page, {
    me: { answer: 'yes' },
    identity: { player: false, linkedPlayer: true },
  })
  await page.goto(party)
  // The DM's own Grupo keeps "La última vez" alone.
  await expect(lastTime(page)).toBeVisible()
  await expect(card(page)).toHaveCount(0)
  await enterPlayerView(page)
  await page.locator('nav').getByRole('link', { name: 'Grupo' }).first().click()
  await expect(card(page).locator('.player-card-mine')).toHaveText('Vas')
  await expect(card(page).getByText('Tú: vas')).toBeAttached()
  await expect(card(page).getByRole('button')).toHaveCount(0)
  await expect(card(page).locator('.player-card-slot')).toHaveCount(0)
  expect(
    await page.evaluate((id) => localStorage.getItem(`rytta.next-session.${id}`), campaignId),
  ).toBeNull()
  await shot(page, 'player-view', info)
})

test.describe('another time zone', () => {
  test.use({ timezoneId: 'Asia/Tokyo' })
  test('RYT-263 the hour is the table’s, with one’s own beside it', async ({ page }, info) => {
    await table263(page)
    await page.goto(party)
    await expect(card(page).getByText('19:00')).toBeVisible()
    await expect(card(page).getByText('En tu hora: viernes 8, 03:00')).toBeVisible()
    await shot(page, 'other-zone', info)
  })
})

test('RYT-263 twelve people, long names and long notes fit', async ({ page }, info) => {
  const long = 'Maximiliana de los Acantilados Rotos'
  const people = Array.from({ length: 11 }, (_, at) =>
    person(at + 10, at % 3 ? `Bruna ${at}` : `${long} ${at}`, 'cleric', {
      answer: (['yes', 'no', null] as const)[at % 3],
      note:
        at % 4
          ? ''
          : 'Llego a las 20:00 porque salgo tarde del trabajo y luego tengo que aparcar lejos',
    }),
  )
  await table263(page, {
    people: [...people, ilse({ answer: 'yes', note: 'W'.repeat(80) })],
    date: {
      ...thursday,
      place: 'Calle de la Marea Baja 14, tercero izquierda, el timbre que no tiene nombre',
      note: 'Traed dados y algo de cenar.\nSe aparca mejor detrás del mercado.',
    },
  })
  await page.goto(party)
  await expect(card(page).getByRole('list').first().getByRole('listitem')).toHaveCount(12)
  await audit(page)
  await shot(page, 'twelve', info)
  await large(page)
  await audit(page)
  await shot(page, 'twelve-large', info)
})

// ---------- The calendar ----------

test('RYT-263 the session goes to a calendar: the file read back, and Google’s address', async ({
  page,
}, info) => {
  await table263(page, { me: { answer: 'yes' } })
  await page.goto(party)
  await toCalendar(page).click()
  const sheet = page.getByRole('dialog', { name: 'Añadir a mi calendario' })
  await expect(sheet).toContainText('La Puerta de Sal')
  await expect(sheet).toContainText('19:00, Casa de Olga')
  await audit(page, '[role="dialog"]')
  await shot(page, 'calendar', info)

  const [file] = await Promise.all([
    page.waitForEvent('download'),
    sheet.getByRole('button', { name: /^El calendario de este/ }).click(),
  ])
  expect(file.suggestedFilename()).toBe('rytta-2027-01-07.ics')
  const text = await readFile(await file.path(), 'utf8')
  expect(text).toMatch(/^BEGIN:VCALENDAR\r\n/)
  expect(text).toContain('\r\nDTSTART:20270107T180000Z\r\nDTEND:20270107T220000Z\r\n')
  expect(text).toContain('\r\nSUMMARY:La Puerta de Sal\r\nLOCATION:Casa de Olga\r\n')
  expect(text).not.toMatch(/Bruna|Sael|ATTENDEE/)

  const google = sheet.getByRole('link', { name: /^Google Calendar/ })
  await expect(google).toHaveAttribute('target', '_blank')
  await expect(google).toHaveAttribute('rel', 'noopener noreferrer')
  const url = new URL((await google.getAttribute('href'))!)
  expect(url.origin + url.pathname).toBe('https://calendar.google.com/calendar/render')
  expect(Object.fromEntries(url.searchParams)).toEqual({
    action: 'TEMPLATE',
    text: 'La Puerta de Sal',
    dates: '20270107T180000Z/20270107T220000Z',
    ctz: 'Europe/Madrid',
    location: 'Casa de Olga',
  })
  await page.keyboard.press('Escape')
  await expect(sheet).toHaveCount(0)
  await expect(toCalendar(page)).toBeFocused()
})

test('RYT-263 installed on an iPhone the file is shared; closing that sheet is no failure', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const seen = window as unknown as { shared: string[]; refuse: string }
    seen.shared = []
    seen.refuse = 'AbortError'
    Object.defineProperty(navigator, 'standalone', { value: true })
    Object.defineProperty(navigator, 'canShare', {
      value: ({ files }: ShareData) => files?.length === 1,
    })
    Object.defineProperty(navigator, 'share', {
      value: ({ files }: ShareData) => {
        // Only while the touch that asked for it still counts.
        seen.shared.push(
          `${files![0]!.name} ${files![0]!.type} ${navigator.userActivation.isActive}`,
        )
        return Promise.reject(new DOMException('', seen.refuse))
      },
    })
  })
  await table263(page, { me: { answer: 'yes' } })
  await page.goto(party)
  let downloads = 0
  page.on('download', () => (downloads += 1))
  await toCalendar(page).click()
  const device = page.getByRole('button', { name: /^El calendario de este/ })
  await device.click()
  const shared = () => page.evaluate(() => (window as unknown as { shared: string[] }).shared)
  await expect.poll(shared).toEqual(['rytta-2027-01-07.ics text/calendar true'])
  await expect(page.getByRole('dialog').getByRole('alert')).toHaveCount(0)
  expect(downloads).toBe(0)
  // The system cannot share it: the link is the way that is left.
  await page.evaluate(() => {
    ;(window as unknown as { refuse: string }).refuse = 'NotAllowedError'
  })
  const [file] = await Promise.all([page.waitForEvent('download'), device.click()])
  expect(file.suggestedFilename()).toBe('rytta-2027-01-07.ics')
})

test('RYT-263 the date moves with the calendar open: the sheet goes and the new day asks', async ({
  page,
}) => {
  const server = await table263(page, { me: { answer: 'yes' } })
  await page.goto(party)
  await toCalendar(page).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  server.move('2027-01-09')
  await poll(page, server)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(go(page)).toBeFocused()
})

// ---------- The place of the notice ----------

test('RYT-263 the place of the notice takes no room until something is drawn in it', async ({
  page,
}, info) => {
  await table263(page, { me: { answer: 'yes' } })
  await page.goto(party)
  await expect(change(page)).toBeVisible()
  await still(page)
  const slot = card(page).locator('.player-card-slot')
  expect(await card(page).evaluate((n) => n.lastElementChild!.className)).toBe('player-card-slot')
  const height = async () => (await card(page).boundingBox())!.height
  const before = await height()
  // The card as it would be without the place at all.
  await slot.evaluate((n) => n.setAttribute('hidden', ''))
  expect(await height()).toBe(before)
  await slot.evaluate((n) => n.removeAttribute('hidden'))
  // What a provider will draw: one 44px line.
  await slot.evaluate((n) => {
    const line = document.createElement('button')
    line.textContent = 'Recordármelo'
    line.style.cssText =
      'display:flex;align-items:center;width:100%;min-height:44px;border:0;padding:0;background:none;color:inherit;font:inherit;font-weight:700'
    n.append(line)
  })
  expect(await height()).toBeCloseTo(before + 45, 0)
  await audit(page)
  await shot(page, 'slot', info)
})

// ---------- Keyboard, languages, themes, sizes ----------

test('RYT-263 the whole answer with the keyboard alone', async ({ page }) => {
  const server = await table263(page)
  await page.goto(party)
  await go(page).focus()
  await page.keyboard.press('Tab')
  await expect(notGo(page)).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Space')
  await expect(change(page)).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(card(page).getByRole('button', { name: 'Añadir una nota' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(note(page)).toBeFocused()
  await page.keyboard.type('Llevo dados')
  await page.keyboard.press('Tab')
  await expect(save(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(change(page)).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(toCalendar(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(toCalendar(page)).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(lastTime(page)).toBeFocused()
  await expect.poll(() => answers(server).length).toBe(2)
})

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-263 the card in every size, also at 150% text (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const name = (what: string) => `${what}-${language}-${theme === 'default' ? 'dark' : 'light'}`
    const server = await table263(page, { language, theme })
    for (const width of phone(info) ? [360, 390] : [820, 1280]) {
      await page.setViewportSize({ width, height: phone(info) ? 844 : 1000 })
      server.answer(playerId, null)
      await page.goto(party)
      await expect(go(page)).toBeVisible()
      await audit(page)
      await shot(page, name('size-ask'), info)
      await large(page)
      await audit(page)
      await shot(page, name('size-ask-large'), info)
      await go(page).click()
      await expect(toCalendar(page)).toBeVisible()
      await audit(page)
      await shot(page, name('size-going-large'), info)
      await card(page)
        .getByRole('button', { name: /^(Añadir una nota|Add a note)$/ })
        .click()
      await audit(page)
      await shot(page, name('size-edit-large'), info)
      await page.keyboard.press('Escape')
      await toCalendar(page).click()
      await expect(page.getByRole('dialog')).toBeVisible()
      await audit(page, '[role="dialog"]')
      await shot(page, name('size-calendar-large'), info)
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      server.move('2027-01-09')
      await poll(page, server)
      await expect(card(page)).toHaveAccessibleName(language === 'es' ? 'Cambia de día' : 'New day')
      await audit(page)
      await shot(page, name('size-moved-large'), info)
      server.put(thursday)
    }
  })
}
