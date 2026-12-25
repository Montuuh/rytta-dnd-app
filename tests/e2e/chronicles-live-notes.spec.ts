import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { andyId, celiaId, chronicleServer } from './fixtures/chronicles.ts'
import { bookServer } from './fixtures/chronicles-book.ts'
import { liveNoteIds, liveServer } from './fixtures/chronicles-live.ts'
import { combatServer } from './fixtures/combat.ts'

// RYT-218: live notes. A Note button in the campaign screens' headers and in the turn bar (RYT-262)
// while a session is open (and on the play screens before it); the Libro keeps the whole session sheet; notes taken offline wait on the
// device and go once, in order; the session close gains a Chapter step that drafts one chapter;
// the pen holder may ask the Forge for prose, shown unsaved until used.
const phone = (name: string) => name.endsWith('mobile')
const settled = (page: Page) =>
  process.env.RYT_CAPTURE ? page.waitForTimeout(500) : Promise.resolve()

async function audit(page: Page, scope = '#main-content') {
  await page
    .locator('body')
    .evaluate((node) =>
      Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
    )
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(
    page.locator(scope).first(),
    'button:visible:not(.chr-book-mention), a:visible',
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

async function open(page: Page, options: { dm?: boolean; open?: boolean; forge?: boolean } = {}) {
  await page.addInitScript(() => localStorage.setItem('rytta.book.notes', 'off'))
  await identityFixture(
    page,
    options.dm ? { party: true } : { player: true, modules: ['party', 'chronicles'] },
  )
  const chronicles = chronicleServer({ album: true, dm: options.dm })
  await chronicles.install(page)
  const book = bookServer({ dm: options.dm, pictures: () => chronicles.pictures() })
  await book.install(page)
  const live = liveServer({
    dm: options.dm,
    open: options.open ?? true,
    book,
    pictures: () => chronicles.pictures(),
    cast: chronicles,
  })
  await live.install(page)
  if (options.forge)
    await page.route(/\/rest\/v1\/rpc\/ai_my_status$/, (route) =>
      route.fulfill({
        json: { assistants: ['forge'], campaign_spent_usd: 1.2, campaign_cap_usd: 30 },
      }),
    )
  return { chronicles, book, live }
}

const bookUrl = `./campaign/${campaignId}/chronicles/book`
const quill = (page: Page) => page.locator('button.live-quill:visible')

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-218 the Libro opens on today's session with the table's notes (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    await prefer(page, language, theme)
    await open(page, { dm: true })
    await page.goto(bookUrl)

    const slip = page.locator('.live-slip')
    await expect(slip.getByRole('heading', { level: 2 })).toHaveText(
      es ? 'Sesión de hoy' : 'Today’s session',
    )
    await expect(slip).toContainText(es ? 'Episodio 10 · empezó a las' : 'Episode 10 · started at')
    await expect(slip.locator('.live-log > li')).toHaveCount(5)
    await expect(slip.locator('.live-log > li').first()).toContainText('Celia')
    // The DM sees the DM-only note, marked; the milestone names its person.
    await expect(slip.locator('.live-log > li.is-dm')).toContainText(es ? 'solo DM' : 'DM only')
    await expect(slip).toContainText(es ? 'Hito de Andy:' : 'Andy’s milestone:')
    await expect(
      slip.getByRole('link', { name: es ? 'Terminar la partida de hoy' : 'Finish today’s game' }),
    ).toBeVisible()
    // The book's own screen has no Note button: the sheet is right here.
    await expect(quill(page)).toHaveCount(0)
    await audit(page)
    await capture(page, info.outputPath(`live-slip-${language}-${theme}.png`))

    // Typing @ offers the cast; the picked person goes in as a mention.
    const line = slip.getByRole('textbox', { name: es ? 'Nota' : 'Note' })
    await line.fill('@Cel')
    await expect(page.getByRole('option', { name: /Celia/ })).toBeVisible()
    await settled(page)
    await capture(page, info.outputPath(`live-mention-${language}-${theme}.png`), {
      fullPage: false,
    })
  })
}

test('RYT-218 a Player writes from the Note button: no DM-only note reaches them', async ({
  page,
}) => {
  const { live } = await open(page)
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(quill(page)).toBeVisible()
  await audit(page, 'body')
  const sheet = page.getByRole('dialog', { name: 'Nota · episodio 10' })
  // Escape gives focus back to the Note button.
  await quill(page).click()
  await expect(sheet).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(quill(page)).toBeFocused()
  await quill(page).click()
  await expect(sheet).toBeVisible()
  // DM only is the DM's switch.
  await expect(sheet.getByRole('switch', { name: /Solo DM/ })).toHaveCount(0)
  const line = sheet.getByRole('textbox', { name: 'Nota' })
  await line.fill('@Cel')
  await expect(page.getByRole('option', { name: /Celia/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(line).toHaveValue('@Celia ')
  await line.pressSequentially('nos guiña un ojo')
  await settled(page)
  await capture(page, test.info().outputPath('live-sheet-player.png'), { fullPage: false })
  await sheet.getByRole('button', { name: 'Anotar' }).click()
  await expect(sheet).toBeHidden()
  await expect(quill(page)).toBeFocused()
  await expect
    .poll(() => live.calls.filter((c) => c.method === 'add_chronicle_live_note').length)
    .toBe(1)
  const sent = live.calls.find((c) => c.method === 'add_chronicle_live_note')!.body
  expect((sent.payload as { body: string }).body).toBe(`@{${celiaId}} nos guiña un ojo`)

  await page.goto(bookUrl)
  const slip = page.locator('.live-slip')
  await expect(slip.locator('.live-log > li')).toHaveCount(5)
  await expect(slip.locator('.live-log > li.is-dm')).toHaveCount(0)
  await expect(slip).not.toContainText('mintió sobre el barco')
  await expect(slip).toContainText('nos guiña un ojo')
  // Players close nothing.
  await expect(slip.getByRole('link', { name: 'Terminar la partida de hoy' })).toHaveCount(0)
})

test('RYT-218 a refused note is dealt with from the Note sheet', async ({ page }, info) => {
  await open(page)
  await page.goto(`./campaign/${campaignId}/party`)
  // The session closed on another device before this note arrived.
  await page.route(/\/rest\/v1\/rpc\/add_chronicle_live_note$/, (route) =>
    route.fulfill({ status: 400, json: { message: 'Session closed' } }),
  )
  await quill(page).click()
  const sheet = page.getByRole('dialog', { name: 'Nota · episodio 10' })
  await sheet.getByRole('textbox', { name: 'Nota' }).fill('Llega tarde')
  await sheet.getByRole('button', { name: 'Anotar' }).click()
  await expect(sheet).toBeHidden()
  await expect(quill(page)).toHaveAccessibleName('Nota, 1 sin enviar')
  await expect(quill(page).locator('.live-count')).toHaveText('1')

  await quill(page).click()
  const row = sheet.locator('.live-log > li.is-failed')
  await expect(row).toContainText('Llega tarde')
  await expect(row).toContainText('Sin enviar: la partida ya había terminado')
  // Another try would meet the same refusal: only Descartar.
  await expect(row.getByRole('button', { name: 'Reintentar' })).toHaveCount(0)
  await audit(page, '[role="dialog"]')
  await settled(page)
  await capture(page, info.outputPath('live-sheet-failed.png'), { fullPage: false })
  await row.getByRole('button', { name: 'Descartar' }).click()
  await expect(row).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(quill(page)).toBeFocused()
  await expect(quill(page)).toHaveAccessibleName('Nota')
  await expect(quill(page).locator('.live-count')).toHaveCount(0)
})

test('RYT-218 notes taken offline wait on the device and arrive once, in order', async ({
  page,
  context,
}, info) => {
  const { live } = await open(page, { open: false })
  await page.goto(`./campaign/${campaignId}/session`)
  // The play screens offer the button before the session's first note.
  await expect(quill(page)).toBeVisible()
  await context.setOffline(true)
  for (const text of ['Primera nota', 'Segunda nota']) {
    await quill(page).click()
    const sheet = page.getByRole('dialog', { name: 'Primera nota del episodio 10' })
    await sheet.getByRole('textbox', { name: 'Nota' }).fill(text)
    await sheet.getByRole('button', { name: 'Anotar' }).click()
    await expect(sheet).toBeHidden()
  }
  await expect(quill(page)).toHaveAccessibleName('Nota, 2 por enviar')
  await expect(quill(page).locator('.live-count')).toHaveText('2')
  // The sheet lists what waits on this device.
  await quill(page).click()
  const waiting = page.getByRole('dialog').locator('.live-log > li.is-waiting')
  await expect(waiting).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(quill(page)).toBeFocused()
  await settled(page)
  await capture(page, info.outputPath('live-offline.png'), { fullPage: false })
  expect(live.calls.filter((c) => c.method === 'add_chronicle_live_note')).toHaveLength(0)

  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect
    .poll(() => live.calls.filter((c) => c.method === 'add_chronicle_live_note').length)
    .toBe(2)
  const sent = live.calls
    .filter((c) => c.method === 'add_chronicle_live_note')
    .map((c) => (c.body.payload as { body: string }).body)
  expect(sent).toEqual(['Primera nota', 'Segunda nota'])
  await expect(quill(page)).toHaveAccessibleName('Nota')
  // Another reconnect sends nothing again.
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await page.waitForTimeout(300)
  expect(live.calls.filter((c) => c.method === 'add_chronicle_live_note')).toHaveLength(2)
  expect(live.notes().map((n) => n.body)).toEqual(['Primera nota', 'Segunda nota'])
})

test('RYT-218 a milestone joins the life line at once, with Undo', async ({ page }) => {
  const { live } = await open(page, { dm: true })
  await page.goto(bookUrl)
  const slip = page.locator('.live-slip')
  // A finger touches the track, which lies over the control itself.
  await slip.locator('.live-switch', { hasText: 'Hito' }).locator('.mantine-Switch-track').click()
  await expect(slip.getByRole('switch', { name: 'Hito' })).toBeChecked()
  const line = slip.getByRole('textbox', { name: 'Nota' })
  await line.fill('@And')
  await page.getByRole('option', { name: /Andy/ }).click()
  await line.pressSequentially('encuentra el sello rojo')
  await slip.getByRole('button', { name: 'Anotar' }).click()
  await expect
    .poll(() => live.calls.filter((c) => c.method === 'add_chronicle_live_note').length)
    .toBe(1)
  const payload = live.calls.find((c) => c.method === 'add_chronicle_live_note')!.body
    .payload as Record<string, unknown>
  expect(payload).toMatchObject({
    kind: 'milestone',
    person_id: andyId,
    body: 'encuentra el sello rojo',
  })
  const notice = page.getByText('Hito añadido a la línea de vida de Andy.')
  await expect(notice).toBeVisible()
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect
    .poll(() => live.calls.filter((c) => c.method === 'delete_chronicle_live_note').length)
    .toBe(1)
  await expect(slip.locator('.live-log > li')).toHaveCount(5)
})

test('RYT-218 the session close drafts one chapter from the chosen notes', async ({
  page,
}, info) => {
  const { live, book } = await open(page, { dm: true })
  await page.route('**/rpc/list_encounters', (r) => r.fulfill({ json: [] }))
  await page.route('**/rpc/save_session_continuity', (r) => r.fulfill({ json: { revision: 1 } }))
  await page.goto(`./campaign/${campaignId}/session?close=1`)
  await expect(page.getByText('Paso 1 de 4 · Opcional')).toBeVisible()
  await page.getByRole('button', { name: 'Omitir' }).click()
  await page.getByRole('button', { name: 'Omitir' }).click()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('heading', { name: 'Episodio 10' })).toBeFocused()
  await expect(page.getByRole('textbox', { name: 'Episodio' })).toHaveValue('10')
  await page.getByRole('textbox', { name: 'Título' }).fill('La isla de los faros')
  // RYT-258 (T7): the box starts with the shared notes; the DM's own one is not among them.
  const box = page.getByRole('textbox', { name: 'Resumen para la mesa' })
  await expect(box).toHaveValue(/nos esperaba en el muelle[^]*El barco del contrabandista/)
  await expect(box).not.toHaveValue(/mintió/)
  await box.fill('Llegamos a la isla con niebla.')
  await expect(page.getByText('pasa como nota del DM')).toBeVisible()
  await page.getByRole('checkbox', { name: /barco del contrabandista/ }).uncheck()
  await expect(page.getByText('Sin capítulo, las notas siguen abiertas')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Terminar sin capítulo' })).toBeVisible()
  // Closing is a focused task: the Note button steps aside.
  await expect(quill(page)).toHaveCount(0)
  await audit(page)
  await capture(page, info.outputPath('live-close-chapter.png'))
  await page.getByRole('button', { name: 'Guardar y terminar' }).click()
  await expect(page.getByText('Partida terminada')).toBeVisible()
  const close = live.calls.filter((c) => c.method === 'close_chronicle_session')
  expect(close).toHaveLength(1)
  expect(close[0]!.body.payload).toMatchObject({
    episode: 10,
    title: 'La isla de los faros',
    skip: [liveNoteIds.ship],
    summary: 'Llegamos a la isla con niebla.',
    summary_revision: null,
  })
  expect(book.chapters().filter((c) => c.title === 'La isla de los faros')).toHaveLength(1)

  await page.getByRole('link', { name: 'Ver el episodio 10' }).click()
  const article = page.locator('article.chr-book-page')
  await expect(article.getByRole('heading', { level: 2 })).toHaveText('La isla de los faros')
  await expect(article).toContainText('nos esperaba en el muelle')
  await expect(article).not.toContainText('barco del contrabandista')
  // The milestone block finds the fact its note wrote.
  await expect(article).toContainText('Jura vengar a Elenor')
  // The notes stay with the chapter, folded and read only.
  const sources = article.locator('details.live-sources')
  await sources.locator('summary').click()
  await expect(sources.locator('.live-log > li')).toHaveCount(4)
  await expect(sources.getByRole('button', { name: /^Borrar la nota/ })).toHaveCount(0)
  await capture(page, info.outputPath('live-draft.png'))
})

test('RYT-218 the pen holder asks for prose and nothing is saved until it is used', async ({
  page,
}, info) => {
  test.setTimeout(60_000)
  const { book } = await open(page, { forge: true })
  const drafted = '75000000-0000-4000-8000-0000000000a1'
  book.addChapter(drafted, {
    episode: 10,
    title: 'La isla de los faros',
    body: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          attrs: { id: 'n1aaaaaa' },
          content: [
            { type: 'mention', attrs: { id: celiaId } },
            { type: 'text', text: ' nos esperaba en el muelle.' },
          ],
        },
        {
          type: 'paragraph',
          attrs: { id: 'n2aaaaaa' },
          content: [{ type: 'text', text: 'Niebla.' }],
        },
      ],
    },
  })
  const requests: Record<string, unknown>[] = []
  await page.route(/\/functions\/v1\/ai(-pre)?$/, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 })
    requests.push(route.request().postDataJSON() as Record<string, unknown>)
    const result = {
      parts: [
        {
          kind: 'paragraph',
          block: 0,
          text: `La niebla cubría la isla cuando @{${celiaId}} salió a recibirnos al muelle.`,
        },
      ],
    }
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: `event: done\ndata: ${JSON.stringify({ result, costUsd: 0.03 })}\n\n`,
    })
  })
  await page.goto(`${bookUrl}?c=${drafted}`)
  const article = page.locator('article.chr-book-page')
  await article.getByRole('button', { name: 'Pasar a prosa' }).click()
  await page.getByRole('button', { name: 'Pedir propuesta' }).click()
  const proposal = page.getByRole('region', { name: 'Propuesta de la IA' })
  await expect(proposal).toContainText('La niebla cubría la isla')
  await expect(proposal).toContainText('sin guardar')
  expect(requests[0]!.input).toMatchObject({ purpose: 'chapter-prose', chapterId: drafted })
  // The page's own text is covered, not replaced.
  const saved = () =>
    book.calls.filter(
      (c) =>
        c.method === 'save_chronicle_chapter' &&
        JSON.stringify(c.body.payload).includes('La niebla cubría'),
    ).length
  expect(saved()).toBe(0)
  await audit(page)
  await capture(page, info.outputPath('live-prose.png'), { fullPage: !phone(info.project.name) })
  await proposal.getByRole('button', { name: 'Usar esta versión' }).click()
  await expect.poll(saved).toBe(1)
  await expect(page.getByText('La propuesta queda guardada como versión nueva.')).toBeVisible()
  await expect(proposal).toBeHidden()
})

test('RYT-262 Nota ends the title’s row and holds at 360 px and 150% text', async ({
  page,
}, info) => {
  // Up to eighteen pages, one after another.
  test.setTimeout(90_000)
  await open(page, { dm: true })
  for (const [size, text] of [
    [info.project.use.viewport!.width, '100%'],
    [360, '100%'],
    [360, '150%'],
  ] as const) {
    if (!phone(info.project.name) && size === 360) continue
    await page.setViewportSize({ width: size, height: 844 })
    for (const path of ['session', 'party', 'quests', 'chronicles/cast', 'glossary', 'combat']) {
      await page.goto(`./campaign/${campaignId}/${path}`)
      await page.evaluate((value) => (document.documentElement.style.fontSize = value), text)
      const note = quill(page)
      await expect(note).toHaveCount(1)
      const button = (await note.boundingBox())!
      const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!
      expect(button.height).toBeGreaterThanOrEqual(44)
      expect(button.x + button.width).toBeLessThanOrEqual(size)
      // One row at the usual size; large text may send it under a title whose word needs the width.
      if (text === '100%') {
        expect(button.y).toBeLessThan(title.y + title.height)
        expect(button.x).toBeGreaterThanOrEqual(title.x + 40)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      // It belongs to the page: it leaves with the header instead of floating over the content.
      expect(await note.evaluate((node) => getComputedStyle(node).position)).not.toBe('fixed')
    }
  }
  // On phones a DM panel's page heading is only read aloud: Nota is in the panel's bar, once.
  await page.goto(`./campaign/${campaignId}/members?panel=modules`)
  await expect(page.getByRole('heading', { level: 1 })).toBeAttached()
  await expect(quill(page)).toHaveCount(1)
  await expect(
    page.locator(phone(info.project.name) ? '.dm-phone-bar' : '.page-head').locator('.live-quill'),
  ).toBeVisible()
})

test('RYT-262 the pages with a heading of their own carry Nota too, on phones as well', async ({
  page,
}) => {
  const { book } = await open(page, { dm: true })
  const told = '75000000-0000-4000-8000-0000000000b1'
  book.addChapter(told, { episode: 3, title: 'El faro' })
  for (const [path, name] of [
    [`chronicles/episode/${told}`, 'El faro'],
    ['glossary/rule.long-rest', /Descanso largo/],
  ] as const) {
    await page.goto(`./campaign/${campaignId}/${path}`)
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible()
    await expect(quill(page)).toHaveCount(1)
    await expectTouchTargets(page.locator('#main-content'), 'button.live-quill:visible')
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  }
  await quill(page).click()
  await expect(page.getByRole('dialog', { name: 'Nota · episodio 10' })).toBeVisible()
})

test('RYT-262 in a fight Nota sits by the turn, and the sheet returns there when the fight ends', async ({
  page,
}, info) => {
  await open(page, { dm: true })
  const fight = combatServer()
  await fight.install(page)
  fight.seedActive()
  await page.goto(`./campaign/${campaignId}/combat/${fight.encounters[0]!.id}?view=console`)
  const bar = page.getByRole('region', { name: 'Controles de turno' })
  const note = bar.getByRole('button', { name: 'Nota' })
  await expect(note).toBeVisible()
  await expect(quill(page)).toHaveCount(1)
  // The turn's button may show one word; its name is whole.
  const next = bar.getByRole('button', { name: 'Siguiente turno' })
  await expect(next).toHaveText(
    phone(info.project.name) ? /^Siguiente turnoSiguiente$/ : /^Siguiente turno/,
  )
  await expect(next.locator('.combat-turn-next-short')).toBeVisible({
    visible: phone(info.project.name),
  })
  const [a, b] = [(await note.boundingBox())!, (await next.boundingBox())!]
  expect(a.x + a.width).toBeLessThanOrEqual(b.x)
  expect(Math.abs(a.y + a.height / 2 - (b.y + b.height / 2))).toBeLessThanOrEqual(4)
  await expectTouchTargets(bar, 'button:visible')

  await note.focus()
  await page.keyboard.press('Enter')
  const sheet = page.getByRole('dialog', { name: 'Nota · episodio 10' })
  await expect(sheet).toBeVisible()
  // Ended from another device while the DM writes: the turn bar is gone when the sheet closes.
  fight.encounters[0]!.status = 'ended'
  await expect(bar).toHaveCount(0, { timeout: 15_000 })
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await expect(quill(page)).toBeFocused()
})
