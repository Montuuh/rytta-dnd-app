import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture, slowRpcs } from './fixtures/identity.ts'
import { clippedLabels, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { vera } from './fixtures/chronicles-book.ts'
import { coverCampaign, coverChapterId } from './fixtures/chronicles-cover.ts'
import { liveNoteIds, liveServer } from './fixtures/chronicles-live.ts'
import {
  closeTab,
  go as goTo,
  keptNotice,
  question,
  refuseStorage,
  waysOut,
} from './fixtures/leaving.ts'

// RYT-258 (H5, H9): closing the session tells its episode, once and in one place, and the whole
// table reads it as "La última vez" in Grupo and on the cover. The server's rules are verified in
// tests/database/chronicles-cover.test.ts.
const home = `./campaign/${campaignId}`
const close = `${home}/session?close=1`
const story = 'El agua subió negra hasta la lonja. La contuvimos lo justo para salir por el tejado.'
const evidence = process.env.RYT_EVIDENCE
const phone = (name: string) => name.endsWith('mobile')
const width = (info: { project: { name: string } }) =>
  phone(info.project.name) ? '390-mobile' : '820'

type Options = Parameters<typeof coverCampaign>[1] & {
  modules?: string[]
  /** An open session, its notes and how many closes the page never hears. */
  live?: boolean
  lostCloses?: number
  recap?: { text: string; newer?: boolean }
}

/** The DM at the close, with the journal's server and the campaign's chronicle. */
async function dmPage(page: Page, options: Options = {}) {
  await identityFixture(page, {
    party: true,
    modules: options.modules ?? ['party', 'chronicles'],
  })
  const server = await coverCampaign(page, {
    campaign: { summaries: 2 },
    ...options,
    dm: true,
  })
  const live = liveServer({
    dm: true,
    open: options.live,
    book: server.book,
    lostCloses: options.lostCloses,
    pictures: () => server.chronicle.pictures(),
  })
  await live.install(page)
  const journal = {
    saved: [] as Record<string, unknown>[],
    recap: options.recap?.text ?? '',
    fail: false,
  }
  const installJournal = async (target: Page) => {
    await target.route('**/rpc/list_encounters', (r) => r.fulfill({ json: [] }))
    await target.route('**/rpc/get_session_continuity', (r) => {
      const last = journal.saved.at(-1)
      return r.fulfill({
        json: {
          lastEncounter: null,
          privateNote: last?.private_note ?? 'El cuervo es un espía',
          nextScene: last?.next_scene ?? 'La cripta',
          pendingReward: last?.pending_reward ?? 'Veinte monedas',
          sharedRecap: journal.recap,
          hasSummary: server.book.chapters().some((c) => c.summary !== '') || journal.recap !== '',
          revision: 1 + journal.saved.length,
        },
      })
    })
    await target.route('**/rpc/save_session_continuity', (r) => {
      const body = r.request().postDataJSON() as Record<string, unknown>
      if (journal.fail) return r.fulfill({ status: 500, json: { message: 'Unavailable' } })
      journal.saved.push(body)
      if (typeof body.shared_recap === 'string') journal.recap = body.shared_recap
      return r.fulfill({ json: { revision: 1 + journal.saved.length } })
    })
  }
  await installJournal(page)
  return { ...server, live, journal, installJournal }
}
type Server = Awaited<ReturnType<typeof dmPage>>

const step = async (page: Page) => {
  for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: 'Siguiente' }).click()
}
const box = (page: Page) => page.getByRole('textbox', { name: 'Resumen para la mesa' })
const title = (page: Page) => page.getByRole('textbox', { name: 'Título' })
const save = (page: Page) =>
  page.getByRole('button', { name: /^(Guardar y cerrar|Guardando…|Reintentar guardado)$/ })
const clash = (page: Page) =>
  page.getByRole('region', { name: /mientras escribías|no se ha guardado/ })
const journalHeading = (page: Page) => page.getByRole('heading', { name: 'Diario de sesión' })
const closes = (server: Server) =>
  server.live.calls.filter((c) => c.method === 'close_chronicle_session')
const writes = (server: Server) =>
  server.book.calls.filter((c) => c.method === 'write_chronicle_summary')
const told = (server: Server, episode: number) =>
  server.book.chapters().filter((c) => c.episode === episode)

async function audit(page: Page, scope = '#main-content') {
  await page
    .locator('body')
    .evaluate((node) =>
      Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
    )
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(page.locator(scope), 'button:visible, a:visible, textarea:visible')
  expect(await clippedLabels(page.locator(scope), 'button:visible')).toEqual([])
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include(scope)
    .analyze()
  expect(axe.violations).toEqual([])
}
async function shot(page: Page, name: string, info: { project: { name: string } }) {
  if (!evidence) return
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${evidence}/${name}-${width(info)}.png`, fullPage: true })
}
/** Counts the frames in which the keyboard was on nothing, until the page is left. */
async function watchFocus(page: Page) {
  await page.evaluate(() => {
    const seen = window as unknown as { lostFocus: number }
    seen.lostFocus = 0
    const look = () => {
      if (!document.activeElement || document.activeElement === document.body) seen.lostFocus += 1
      requestAnimationFrame(look)
    }
    look()
  })
  return () => page.evaluate(() => (window as unknown as { lostFocus: number }).lostFocus)
}
/** From inside the app, so its caches stay warm. */
const go = (page: Page, path: string) =>
  page.evaluate((to) => {
    history.pushState({}, '', to)
    dispatchEvent(new PopStateEvent('popstate'))
  }, `/rytta-dnd-app/campaign/${campaignId}${path}`)

test('RYT-258 without a live session the close tells the episode, and Grupo and the cover show it', async ({
  page,
}, info) => {
  const server = await dmPage(page)
  await page.goto(`${home}/party`)
  const card = page.locator('.last-time-card')
  await expect(card).toHaveAccessibleName(
    /^La última vez, episodio 2: El relojero sordo\. El relojero del valle/,
  )
  await go(page, '/session?close=1')
  await expect(page.getByText('Paso 1 de 4 · Opcional')).toBeVisible()
  await step(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Episodio 3' })).toBeFocused()
  await expect(page.getByText('Paso 4 de 4 · Opcional')).toBeVisible()
  await expect(page.getByText('Al guardar, lo lee toda la mesa')).toBeVisible()
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await title(page).fill('La marea negra')
  await box(page).fill(story)
  await audit(page)
  await shot(page, 'close-plain', info)
  await save(page).click()
  await expect(journalHeading(page)).toBeFocused()
  await expect(page.getByText('Sesión cerrada')).toBeVisible()
  expect(server.journal.saved).toHaveLength(1)
  expect(server.journal.saved[0]!.shared_recap).toBeNull()
  expect(writes(server)).toHaveLength(1)
  expect(writes(server)[0]!.body.payload).toMatchObject({
    episode: 3,
    title: 'La marea negra',
    summary: story,
  })
  expect(writes(server)[0]!.body.payload).not.toHaveProperty('share')
  await shot(page, 'close-done', info)

  await go(page, '/party')
  await expect(card).toHaveAccessibleName(`La última vez, episodio 3: La marea negra. ${story}`)
  await card.click()
  await expect(page).toHaveURL(/\/chronicles$/)
  await expect(page.getByText(story).first()).toBeVisible()
  // The one before is still whole.
  expect(told(server, 2)[0]!.summary).toContain('El relojero del valle')
})

test('RYT-258 with a live session the box starts with the shared notes, which become the chapter', async ({
  page,
}, info) => {
  const server = await dmPage(page, { campaign: 'nine', live: true })
  await page.goto(close)
  await step(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Episodio 10' })).toBeFocused()
  // Notes naming people this chronicle does not know, and the DM's own, stay out of the box (T7).
  await expect(box(page)).toHaveValue(
    'La torre desde el muelle\nEl barco del contrabandista ya no está en el puerto.',
  )
  await expect(page.getByText('pasa como nota del DM')).toBeVisible()
  await audit(page)
  await shot(page, 'close-notes', info)
  // On a phone too, what ends the close is in sight without scrolling, over the bottom bar.
  await page.evaluate(() => window.scrollTo(0, 0))
  await expect(save(page)).toBeInViewport({ ratio: 1 })
  const foot = (await save(page).boundingBox())!
  const nav = await page.locator('.bottom-nav').boundingBox()
  if (nav) expect(foot.y + foot.height).toBeLessThanOrEqual(nav.y)
  await title(page).fill('La marea negra')
  await save(page).click()
  await expect(journalHeading(page)).toBeFocused()
  expect(closes(server)).toHaveLength(1)
  expect(closes(server)[0]!.body.payload).toMatchObject({
    episode: 10,
    title: 'La marea negra',
    summary: 'La torre desde el muelle\nEl barco del contrabandista ya no está en el puerto.',
    summary_revision: null,
  })
  expect(writes(server)).toHaveLength(0)
  expect(told(server, 10)).toHaveLength(1)
  expect(told(server, 10)[0]!.body.content.length).toBeGreaterThan(0)
  await page.getByRole('link', { name: 'Ver el episodio 10' }).click()
  await expect(page.getByRole('heading', { name: 'La marea negra' }).first()).toBeVisible()
})

test('RYT-258 a second close in a row leaves the first summary as it was', async ({ page }) => {
  const server = await dmPage(page, { live: true })
  await page.goto(close)
  await step(page)
  await page.getByRole('textbox', { name: 'Episodio' }).fill('3')
  await box(page).fill(story)
  await save(page).click()
  await expect(journalHeading(page)).toBeFocused()

  // Another session, closed on the same episode: it gets a chapter of its own.
  await page.locator('button.live-quill').click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('textbox', { name: 'Nota' }).fill('Volvimos a por Orsa.')
  await sheet.getByRole('button', { name: 'Anotar' }).click()
  await expect(sheet).toBeHidden()
  await page.getByRole('button', { name: 'Cerrar sesión de juego', exact: true }).click()
  await step(page)
  await expect(page.getByRole('heading', { level: 1, name: 'Episodio 4' })).toBeFocused()
  await page.getByRole('textbox', { name: 'Episodio' }).fill('3')
  await expect(box(page)).toHaveValue('Volvimos a por Orsa.')
  await save(page).click()
  await expect(journalHeading(page)).toBeFocused()
  expect(closes(server)).toHaveLength(2)
  expect(told(server, 3).map((c) => c.summary)).toEqual([story, 'Volvimos a por Orsa.'])
})

test('RYT-258 a Player told it first: the box opens with their text and says whose it is', async ({
  page,
}, info) => {
  const server = await dmPage(page, { live: true })
  const id = coverChapterId(3)
  server.book.saveAs(vera, id, { episode: 3, title: 'La marea', summary: 'Contado por Dani.' })
  await page.goto(close)
  await step(page)
  await page.getByRole('textbox', { name: 'Episodio' }).fill('3')
  await expect(box(page)).toHaveValue('Contado por Dani.')
  await expect(title(page)).toHaveValue('La marea')
  await expect(page.getByText('Lo cuenta Dani')).toBeVisible()
  await shot(page, 'close-told', info)

  // She corrects it while the DM is still writing over it: both show, and the DM chooses.
  await box(page).fill(story)
  server.book.saveAs(vera, id, { summary: 'Corregido por Dani.' })
  await save(page).click()
  const both = clash(page)
  await expect(both.getByRole('heading', { level: 2 })).toBeFocused()
  await expect(both).toHaveAccessibleName('Dani lo cambió mientras escribías')
  await expect(both.getByRole('article', { name: 'Su texto' })).toContainText('Corregido por Dani.')
  await expect(both.getByRole('article', { name: 'El tuyo' })).toContainText(story)
  expect(closes(server)).toHaveLength(0)
  await audit(page)
  await shot(page, 'close-clash', info)
  // Back to the box, and to both again: nothing typed is lost on the way.
  await page.getByRole('button', { name: 'Atrás' }).click()
  await expect(box(page)).toBeFocused()
  await expect(box(page)).toHaveValue(story)
  await save(page).click()
  await expect(both).toContainText('Con cualquiera de los dos se cierra la sesión.')
  await both.getByRole('button', { name: 'Quedarme con el suyo' }).click()
  const ask = page.getByRole('dialog', { name: '¿Descartar lo escrito?' })
  await expect(ask).toContainText('Se queda su texto y el tuyo se borra.')
  expect(closes(server)).toHaveLength(0)
  await ask.getByRole('button', { name: 'Descartar' }).click()
  await expect(journalHeading(page)).toBeFocused()
  // The night's notes filled her chapter, and her words are as she left them.
  expect(told(server, 3)).toHaveLength(1)
  expect(told(server, 3)[0]).toMatchObject({ title: 'La marea', summary: 'Corregido por Dani.' })
  expect(told(server, 3)[0]!.body.content.length).toBeGreaterThan(0)
  // The journal was saved once, however many times the episode was tried.
  expect(server.journal.saved).toHaveLength(1)
})

test('RYT-258 someone is writing it now: nothing is taken from them unseen', async ({
  page,
}, info) => {
  const server = await dmPage(page, { live: true })
  const id = coverChapterId(3)
  const now = new Date().toISOString()
  server.book.saveAs(vera, id, {
    episode: 3,
    title: 'La marea',
    summary: 'Contado por Dani.',
    writer: vera,
    writer_since: now,
    writer_seen_at: now,
  })
  await page.goto(close)
  await step(page)
  await page.getByRole('textbox', { name: 'Episodio' }).fill('3')
  await expect(box(page)).toHaveValue('Contado por Dani.')
  await box(page).fill(story)
  await save(page).click()
  const both = clash(page)
  await expect(both).toHaveAccessibleName('Tu texto no se ha guardado')
  await expect(both.getByText('Dani está escribiendo').last()).toBeVisible()
  await audit(page)
  await shot(page, 'close-held', info)
  await both.getByRole('button', { name: 'Sustituir por el mío' }).click()
  await expect(journalHeading(page)).toBeFocused()
  // One chapter, not two for the same episode.
  expect(told(server, 3)).toHaveLength(1)
  expect(told(server, 3)[0]).toMatchObject({ title: 'La marea', summary: story })
})

test('RYT-258 a lost answer: the same text closes once, a changed one is never said to be saved', async ({
  page,
}) => {
  const server = await dmPage(page, { live: true, lostCloses: 1 })
  await page.goto(close)
  await step(page)
  await box(page).fill(story)
  await save(page).click()
  await expect(page.getByRole('alert')).toContainText(
    'El diario está guardado, pero el episodio no',
  )
  await expect(save(page)).toBeFocused()
  await expect(box(page)).toHaveValue(story)
  await expect(page.getByRole('button', { name: 'Atrás' })).toHaveCount(0)
  await box(page).fill(`${story} Y volvimos.`)
  await save(page).click()
  // The session had closed with the first text: the second waits in the editor, over it.
  await expect(page).toHaveURL(/\/episode\/[^/]+\/write$/)
  await expect(page.getByRole('textbox', { name: 'Resumen' })).toHaveValue(`${story} Y volvimos.`)
  await expect(page.getByText(/Ha vuelto tu texto sin guardar/)).toBeVisible()
  expect(told(server, 3).map((c) => c.summary)).toEqual([story])
  await page.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(page.locator('#cov-episode-title')).toBeFocused()
  expect(told(server, 3).map((c) => c.summary)).toEqual([`${story} Y volvimos.`])
  expect(server.journal.saved).toHaveLength(1)
})

test('RYT-258 a retry with the same text ends as if the answer had come', async ({ page }) => {
  const server = await dmPage(page, { live: true, lostCloses: 1 })
  await page.goto(close)
  await step(page)
  await box(page).fill(story)
  await save(page).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await save(page).click()
  await expect(journalHeading(page)).toBeFocused()
  expect(told(server, 3)).toHaveLength(1)
})

test('RYT-258 with Crónicas off Players read that summary and only that', async ({
  page,
  browser,
}, info) => {
  const server = await dmPage(page, { modules: ['party'], outside: true })
  await page.goto(close)
  await step(page)
  const share = page.getByRole('checkbox', { name: 'Los jugadores lo leen como «La última vez»' })
  await expect(share).toBeChecked()
  await expect(page.getByText('Al guardar, lo lee toda la mesa')).toHaveCount(0)
  await title(page).fill('La marea negra')
  await box(page).fill(story)
  await audit(page)
  await shot(page, 'close-share', info)
  await save(page).click()
  await expect(journalHeading(page)).toBeFocused()
  expect(writes(server)[0]!.body.payload).toMatchObject({ share: true })

  const other = await browser.newContext({
    baseURL: info.project.use.baseURL,
    viewport: info.project.use.viewport,
  })
  try {
    const player = await other.newPage()
    await identityFixture(player, { player: true, modules: ['party'] })
    await server.install(player)
    await player.goto(`${home}/party`)
    await expect(player.locator('.last-time-card')).toBeVisible()
    await expect(player.locator('.party-player')).toBeVisible()
    await shot(player, 'party-off', info)
    await player.getByRole('link', { name: 'La última vez, episodio 3: La marea negra' }).click()
    await expect(player).toHaveURL(/\/session$/)
    await expect(player.getByText(story)).toBeVisible()
    await expect(player.getByRole('heading', { name: 'La marea negra' })).toBeVisible()
    for (const secret of ['El cuervo es un espía', 'La cripta', 'Veinte monedas', 'El relojero'])
      await expect(player.getByText(secret)).toHaveCount(0)
    await audit(player)
    await shot(player, 'party-session', info)
  } finally {
    await other.close()
  }

  // Unticked, the text is the DM's alone.
  await page.getByRole('button', { name: 'Cerrar sesión de juego', exact: true }).click()
  await step(page)
  await expect(share).toBeChecked()
  await share.uncheck()
  await save(page).click()
  await expect(journalHeading(page)).toBeFocused()
  expect(writes(server).at(-1)!.body.payload).toMatchObject({ share: false, summary: story })
})

test('RYT-258 the journal’s old recap stays whole, and only the DM takes it back', async ({
  page,
}, info) => {
  const text = 'Os quedasteis en la lonja. '.repeat(75).trim().slice(0, 2000)
  const server = await dmPage(page, { campaign: 'new', recap: { text } })
  await page.goto(`${home}/party`)
  await expect(page.getByRole('link', { name: 'La última vez' })).toBeVisible()
  await go(page, '/session')
  await expect(page.getByText(text, { exact: true })).toBeVisible()
  await shot(page, 'close-old-recap', info)
  // A close that tells nothing leaves it alone.
  await page.getByRole('button', { name: 'Cerrar sesión de juego', exact: true }).click()
  await step(page)
  await save(page).click()
  await expect(journalHeading(page)).toBeFocused()
  await expect(page.getByText(text, { exact: true })).toBeVisible()
  expect(server.journal.saved[0]!.shared_recap).toBeNull()
  expect(writes(server)).toHaveLength(0)

  await page.getByRole('button', { name: 'Quitar' }).click()
  const ask = page.getByRole('dialog', { name: '¿Quitar este resumen?' })
  await expect(ask.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await ask.getByRole('button', { name: 'Quitar' }).click()
  await expect(page.getByText(text, { exact: true })).toHaveCount(0)
  expect(server.journal.saved.at(-1)).toMatchObject({
    shared_recap: '',
    private_note: 'El cuervo es un espía',
    next_scene: 'La cripta',
    pending_reward: 'Veinte monedas',
  })
})

test('RYT-258 slow answers: the keyboard is never on nothing and the close goes once', async ({
  page,
}) => {
  const server = await dmPage(page, { live: true })
  await page.goto(close)
  await expect(page.getByRole('heading', { name: 'Revisar combate' })).toBeFocused()
  await slowRpcs(page, 1500)
  const lost = await watchFocus(page)
  for (let i = 0; i < 3; i += 1) {
    await page.getByRole('button', { name: 'Siguiente' }).focus()
    await page.keyboard.press('Enter')
  }
  await expect(page.getByRole('heading', { level: 1, name: 'Episodio 3' })).toBeFocused()
  await box(page).focus()
  await page.keyboard.press('End')
  await page.keyboard.type(' Fin.')
  await save(page).focus()
  await page.keyboard.press('Enter')
  await expect(save(page)).toHaveAttribute('aria-busy', 'true')
  await page.keyboard.press('Enter')
  await expect(save(page)).toBeFocused()
  await expect(journalHeading(page)).toBeFocused({ timeout: 20_000 })
  expect(await lost()).toBe(0)
  expect(closes(server)).toHaveLength(1)
  expect(server.journal.saved).toHaveLength(1)
})

test('RYT-258 without a connection the close waits and says the text is not saved', async ({
  page,
  context,
}, info) => {
  const server = await dmPage(page)
  await page.goto(close)
  await step(page)
  await box(page).fill(story)
  await context.setOffline(true)
  const line = page.getByText('Sin conexión. Lo escrito se queda en este dispositivo.')
  await expect(line).toBeVisible()
  await expect(save(page)).toHaveAttribute('aria-disabled', 'true')
  await shot(page, 'close-offline', info)
  await context.setOffline(false)
  await expect(line).toBeHidden()
  expect(server.journal.saved).toHaveLength(0)
  await save(page).click()
  await expect(journalHeading(page)).toBeFocused()
  expect(told(server, 3)[0]!.summary).toBe(story)
})

test('RYT-258 the notes may stay open: the journal closes without the episode', async ({
  page,
}) => {
  const server = await dmPage(page, { live: true })
  await page.goto(close)
  await step(page)
  await page.getByRole('button', { name: 'Terminar sin capítulo' }).click()
  await expect(journalHeading(page)).toBeFocused()
  await expect(page.getByText('Sesión cerrada')).toBeVisible()
  expect(server.journal.saved).toHaveLength(1)
  expect(closes(server)).toHaveLength(0)
  expect(server.live.notes().some((note) => note.id === liveNoteIds.ship)).toBe(true)
})

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-258 the card at the top of Grupo and the close, also at 150% text (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    await page.addInitScript(
      ({ language, theme }) => {
        localStorage.setItem('rytta-language', language)
        localStorage.setItem('rytta-theme', theme)
      },
      { language, theme },
    )
    const es = language === 'es'
    await identityFixture(page, { player: true, modules: ['party', 'chronicles'] })
    await coverCampaign(page, { campaign: 'nine' })
    await page.goto(`${home}/party`)
    const card = page.locator('.last-time-card')
    await expect(card).toHaveAccessibleName(
      es ? /^La última vez, episodio 9: / : /^Last time, episode 9: /,
    )
    // One line, above the characters, and the old button is gone.
    const box = (await card.boundingBox())!
    const own = (await page.locator('.party-player').boundingBox())!
    expect(box.y + box.height).toBeLessThan(own.y)
    expect(box.height).toBeLessThanOrEqual(66)
    const lines = () =>
      card.locator('.last-time-words .user-copy').evaluate((node) => {
        const style = getComputedStyle(node)
        return Math.round(node.getBoundingClientRect().height / parseFloat(style.lineHeight))
      })
    expect(await lines()).toBe(1)
    await expect(
      page.getByText(es ? 'Resumen para los jugadores' : 'Recap for the players'),
    ).toHaveCount(0)
    await audit(page, '.last-time')
    await shot(page, `party-card-${language}-${theme}`, info)
    await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
    if (phone(info.project.name)) expect(await lines()).toBe(2)
    await audit(page, '.last-time')
    await shot(page, `party-large-${language}-${theme}`, info)
  })
}

test('RYT-258 at 150% text the last step keeps its words and its actions', async ({
  page,
}, info) => {
  await dmPage(page, { campaign: 'nine', live: true })
  await page.goto(close)
  await step(page)
  await expect(box(page)).toBeVisible()
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  // A note's time never runs into its words.
  const overlaps = await page.locator('.live-pick').evaluateAll(
    (rows) =>
      rows.filter((row) => {
        const time = document.createRange()
        time.selectNodeContents(row.querySelector('time')!)
        const words = row.querySelector('.live-pick-text')!.getBoundingClientRect()
        return time.getBoundingClientRect().right > words.left
      }).length,
  )
  expect(overlaps).toBe(0)
  await audit(page)
  await shot(page, 'close-large', info)
})

test('RYT-258 the card keeps its room where it was seen, and nothing is drawn without a summary', async ({
  page,
}, info) => {
  await identityFixture(page, { player: true, modules: ['party', 'chronicles'] })
  const server = await coverCampaign(page, { campaign: 'nine' })
  await page.goto(`${home}/party`)
  const own = page.locator('.party-player')
  const card = page.locator('.last-time-card')
  await expect(card).toBeVisible()
  const before = (await own.boundingBox())!
  await slowRpcs(page, 1500, ['get_last_summary'])
  await page.reload()
  await expect(own).toBeVisible()
  await expect(card).toHaveCount(0)
  expect((await own.boundingBox())!.y).toBe(before.y)
  await shot(page, 'party-waiting', info)
  await expect(card).toBeVisible()
  expect((await own.boundingBox())!.y).toBe(before.y)

  // Nothing told any more: no card, and no empty band where it was.
  const head = page.locator('.page-head').first()
  const gap = async () => {
    const [top, below] = [(await head.boundingBox())!, (await own.boundingBox())!]
    return below.y - (top.y + top.height)
  }
  for (const chapter of [...server.book.chapters()])
    server.book.saveAs(vera, chapter.id, { summary: '' })
  await page.reload()
  await expect(own).toBeVisible()
  await expect.poll(gap).toBeLessThan(40)
  await expect(card).toHaveCount(0)
  await shot(page, 'party-nothing', info)
})

test('RYT-258 a first visit with nothing told, or an answer that fails, leaves no empty band', async ({
  page,
}) => {
  await identityFixture(page, { player: true, modules: ['party', 'chronicles'] })
  await coverCampaign(page, { campaign: 'nine' })
  await page.route('**/rpc/get_last_summary', (r) => r.fulfill({ status: 500, json: {} }))
  await page.addInitScript(
    (id) => localStorage.setItem(`rytta.last-time.${id}`, 'card'),
    campaignId,
  )
  await page.goto(`${home}/party`)
  const own = page.locator('.party-player')
  await expect(own).toBeVisible()
  const gap = async () => {
    const top = (await page.locator('.page-head').first().boundingBox())!
    return (await own.boundingBox())!.y - (top.y + top.height)
  }
  await expect.poll(gap).toBeLessThan(40)
  await page.unroute('**/rpc/get_last_summary')
  await page.route('**/rpc/get_last_summary', (r) => r.fulfill({ json: null }))
  await page.addInitScript((id) => localStorage.removeItem(`rytta.last-time.${id}`), campaignId)
  await page.reload()
  await expect(own).toBeVisible()
  expect(await gap()).toBeLessThan(40)
})

test('RYT-258 a closed tab gives the whole close back: the journal, the step and the summary', async ({
  page,
  context,
}, info) => {
  const server = await dmPage(page)
  await page.goto(close)
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await page.getByLabel('Cabo suelto privado').fill('El faro miente')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await title(page).fill('La marea negra')
  await box(page).fill(story)
  await page.close()

  const back = await context.newPage()
  await identityFixture(back, { party: true, modules: ['party', 'chronicles'] })
  await server.install(back)
  await server.live.install(back)
  await server.installJournal(back)
  await back.goto(close)
  await expect(back.getByText(/Ha vuelto tu texto sin guardar/)).toBeVisible()
  await expect(back.getByRole('heading', { level: 1, name: 'Episodio 3' })).toBeFocused()
  await expect(box(back)).toHaveValue(story)
  await expect(title(back)).toHaveValue('La marea negra')
  await audit(back)
  await shot(back, 'close-back', info)
  await back.getByRole('button', { name: 'Atrás' }).click()
  await expect(back.getByLabel('Cabo suelto privado')).toHaveValue('El faro miente')
  await back.getByRole('button', { name: 'Siguiente' }).click()
  await save(back).click()
  await expect(journalHeading(back)).toBeFocused()
  expect(server.journal.saved[0]!.private_note).toBe('El faro miente')
  expect(told(server, 3)[0]!.summary).toBe(story)
  // Saved, nothing waits here any more: the next close starts clean.
  await go(back, '/session?close=1')
  await expect(back.getByRole('heading', { name: 'Revisar combate' })).toBeFocused()
  await expect(back.getByText(/Ha vuelto tu texto sin guardar/)).toHaveCount(0)
})

test('RYT-258 the journal’s steps come back too, and discarding starts over', async ({ page }) => {
  await dmPage(page)
  await page.goto(close)
  // Nothing written: Atrás just goes.
  await page.getByRole('button', { name: 'Atrás' }).click()
  await expect(journalHeading(page)).toBeFocused()
  await expect(keptNotice(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Cerrar sesión de juego', exact: true }).click()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await page.getByLabel('Próxima escena').fill('El molino')
  await go(page, '/party')
  await expect(keptNotice(page)).toHaveCount(1)
  await go(page, '/session?close=1')
  const scene = page.getByLabel('Próxima escena')
  await expect(scene).toHaveValue('El molino')
  await scene.fill('El molino viejo')
  await page.getByRole('button', { name: 'Descartarlo' }).click()
  await expect(question(page)).toContainText('vuelven a como estaban guardados')
  await page.keyboard.press('Escape')
  await expect(scene).toHaveValue('El molino viejo')
  await page.getByRole('button', { name: 'Descartarlo' }).click()
  await question(page).getByRole('button', { name: 'Descartar' }).click()
  await expect(page.getByRole('heading', { name: 'Revisar combate' })).toBeFocused()
  await step(page)
  await page.getByRole('button', { name: 'Atrás' }).click()
  await expect(scene).toHaveValue('La cripta')
})

test('RYT-258 closing without the episode asks once something was typed, and only then', async ({
  page,
}, info) => {
  const server = await dmPage(page, { live: true })
  await page.goto(close)
  await step(page)
  const draft = await box(page).inputValue()
  await box(page).fill(story)
  const skip = page.getByRole('button', { name: 'Terminar sin capítulo' })
  await skip.click()
  const ask = page.getByRole('dialog', { name: '¿Descartar lo escrito?' })
  await expect(ask).toContainText('Las notas de la sesión siguen abiertas.')
  await shot(page, 'close-skip', info)
  await page.keyboard.press('Escape')
  await expect(skip).toBeFocused()
  await expect(box(page)).toHaveValue(story)
  expect(server.journal.saved).toHaveLength(0)
  // Back to what the box brought: there is nothing of the DM's to lose.
  await box(page).fill(draft)
  await box(page).fill(story)
  await skip.click()
  await ask.getByRole('button', { name: 'Descartar' }).click()
  await expect(journalHeading(page)).toBeFocused()
  expect(closes(server)).toHaveLength(0)
  expect(
    await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('close'))),
  ).toEqual([])
})

test('RYT-258 over the limit the reason stays beside the button', async ({ page }, info) => {
  await dmPage(page)
  await page.goto(close)
  await step(page)
  await box(page).fill('a'.repeat(612))
  const why = page.locator('.session-foot .is-over')
  await expect(why).toHaveText('Sobran 12 letras')
  await expect(why).toBeInViewport()
  await expect(save(page)).toHaveAttribute('aria-disabled', 'true')
  await expect(page.locator('.sum-count-side [role=status]')).toHaveText('Sobran 12 letras')
  await audit(page)
  await shot(page, 'close-over', info)
})

test('RYT-258 in Parchment: the last step, both texts and the question', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('rytta-theme', 'parchment'))
  const server = await dmPage(page, { live: true })
  const id = coverChapterId(3)
  server.book.saveAs(vera, id, { episode: 3, title: 'La marea', summary: 'Contado por Dani.' })
  await page.goto(close)
  await step(page)
  await expect(box(page)).toBeVisible()
  await audit(page)
  await shot(page, 'close-notes-parchment', info)
  await page.getByRole('textbox', { name: 'Episodio' }).fill('3')
  await expect(box(page)).toHaveValue('Contado por Dani.')
  await box(page).fill(story)
  server.book.saveAs(vera, id, { summary: 'Corregido por Dani.' })
  await save(page).click()
  await expect(clash(page).getByRole('heading', { level: 2 })).toBeFocused()
  await audit(page)
  await shot(page, 'close-clash-parchment', info)
  await clash(page).getByRole('button', { name: 'Quedarme con el suyo' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await shot(page, 'close-question-parchment', info)
})

for (const way of waysOut)
  for (const kept of [true, false])
    test(`RYT-258 leaving the close by ${way.name}: ${kept ? 'kept here, it goes and says so once' : 'not kept, it asks first'}`, async ({
      page,
    }, info) => {
      test.skip(
        phone(info.project.name) && !(way.phone || way.name === 'the Player view'),
        'not on a phone',
      )
      if (!kept) await refuseStorage(page)
      await dmPage(page, { campaign: 'nine' })
      await page.goto(`./campaign/${campaignId}/party`)
      await expect(page.locator('.party-dm-grid')).toBeVisible()
      await goTo(page, '/session?close=1')
      await expect(page.getByRole('heading', { name: 'Revisar combate' })).toBeFocused()
      await step(page)
      await box(page).fill(story)
      const warning = page.getByText('Este navegador no guarda copia: no cierres la página.')
      await expect(warning).toHaveCount(kept ? 0 : 1)
      if (!kept) {
        await way.leave(page)
        await expect(question(page)).toContainText('si sales, se pierde.')
        await page.keyboard.press('Escape')
        await expect(question(page)).toBeHidden()
        await expect(box(page)).toHaveValue(story)
        // Held again after a no, as many times as it takes.
        await way.leave(page)
        await question(page).getByRole('button', { name: 'Descartar' }).click()
      } else await way.leave(page)
      await way.left(page)
      await expect(question(page)).toHaveCount(0)
      await expect(keptNotice(page)).toHaveCount(kept ? 1 : 0)
      if (way.name === 'the Player view') return
      await goTo(page, '/session?close=1')
      if (kept) await expect(box(page)).toHaveValue(story)
      else await expect(page.getByRole('heading', { name: 'Revisar combate' })).toBeVisible()
    })

for (const kept of [true, false])
  test(`RYT-258 closing the tab on the close ${kept ? 'just closes it' : 'asks, and signing out too'}`, async ({
    page,
  }) => {
    if (!kept) await refuseStorage(page)
    await dmPage(page)
    await page.goto(close)
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await page.getByRole('button', { name: 'Siguiente' }).click()
    await page.getByLabel('Cabo suelto privado').click()
    await page.keyboard.type(' y el faro miente')
    expect(await closeTab(page)).toBe(!kept)
    if (kept) return
    await expect(page.getByLabel('Cabo suelto privado')).toHaveValue(/el faro miente/)
    await expect(
      page.getByText('Este navegador no guarda copia: no cierres la página.'),
    ).toBeVisible()
    await page.getByRole('button', { name: /^Perfil/ }).click()
    await page.getByRole('menuitem', { name: 'Cerrar sesión', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Hay cosas sin enviar' })).toBeVisible()
  })

test('RYT-258 not kept and saved, the close ends as always', async ({ page }) => {
  await refuseStorage(page)
  const server = await dmPage(page, { live: true })
  await page.goto(close)
  await step(page)
  await box(page).fill(story)
  const lost = await watchFocus(page)
  await save(page).click()
  await expect(journalHeading(page)).toBeFocused()
  expect(await lost()).toBe(0)
  await expect(question(page)).toHaveCount(0)
  await expect(page.getByText('Sesión cerrada')).toBeVisible()
  expect(closes(server)).toHaveLength(1)
})

test('RYT-258 the browser’s Back from the close gives the keyboard to the journal, frame by frame', async ({
  page,
}) => {
  await dmPage(page)
  await page.goto(`${home}/session`)
  await page.getByRole('button', { name: 'Cerrar sesión de juego', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Revisar combate' })).toBeFocused()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  const lost = await watchFocus(page)
  await page.evaluate(() => history.back())
  await expect(journalHeading(page)).toBeFocused()
  await page.waitForTimeout(400)
  await expect(journalHeading(page)).toBeFocused()
  expect(await lost()).toBe(0)
})

test('RYT-258 with Crónicas off, the Player view reads what a Player reads and no more', async ({
  page,
}, info) => {
  const server = await dmPage(page, { modules: ['party'] })
  await page.goto(`${home}/party`)
  const card = page.locator('.last-time-card')
  await expect(card).toHaveAccessibleName(/episodio 2/)
  const look = async () => {
    await page.getByRole('switch', { name: 'Vista jugador', exact: true }).click()
    const banner = page.getByText(/^Viendo como jugador/)
    const picker = page.getByRole('dialog', { name: 'Ver como jugador' })
    await expect(banner.or(picker)).toBeVisible()
    if (await picker.isVisible())
      await picker.getByRole('button', { name: 'Arin', exact: true }).click()
    await expect(banner).toBeVisible()
  }
  await look()
  // Nothing was shared: no card, and the page says there is nothing to read.
  await expect(page.getByRole('heading', { level: 1, name: 'Grupo' })).toBeVisible()
  await expect(card).toHaveCount(0)
  await go(page, '/session')
  await expect(page.getByText('Todavía no se ha compartido un resumen.')).toBeVisible()
  await expect(page.getByText('El relojero')).toHaveCount(0)
  await shot(page, 'party-preview-private', info)

  // The first one is shared, the second is not: the first, whole.
  server.book.saveAs(vera, coverChapterId(1), { shared_at: new Date().toISOString() })
  await page.getByRole('button', { name: 'Volver a vista DM' }).click()
  await go(page, '/party')
  await page.reload()
  await look()
  await expect(card).toHaveAccessibleName(/episodio 1: La posada sin puerta/)
  await card.click()
  await expect(page).toHaveURL(/\/session$/)
  await expect(page.getByRole('heading', { name: 'La posada sin puerta' })).toBeVisible()
  await expect(page.getByText('El relojero')).toHaveCount(0)
  await shot(page, 'party-preview-shared', info)
})

test('RYT-258 with Crónicas off and nothing shared, the Player view reads the journal’s old recap', async ({
  page,
}) => {
  await dmPage(page, { modules: ['party'], recap: { text: 'Os quedasteis en la lonja.' } })
  await page.goto(`${home}/party`)
  await page.getByRole('switch', { name: 'Vista jugador', exact: true }).click()
  const banner = page.getByText(/^Viendo como jugador/)
  const picker = page.getByRole('dialog', { name: 'Ver como jugador' })
  await expect(banner.or(picker)).toBeVisible()
  if (await picker.isVisible())
    await picker.getByRole('button', { name: 'Arin', exact: true }).click()
  await expect(page.locator('.last-time-card')).toHaveAccessibleName(
    'La última vez. Os quedasteis en la lonja.',
  )
})
