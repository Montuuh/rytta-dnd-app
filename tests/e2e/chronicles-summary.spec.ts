import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture, playerId, slowRpcs } from './fixtures/identity.ts'
import { clippedLabels, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { vera } from './fixtures/chronicles-book.ts'
import { coverCampaign, coverChapterId } from './fixtures/chronicles-cover.ts'
import { realtimeFixture } from './fixtures/realtime.ts'
import {
  closeTab,
  go as goTo,
  keptNotice,
  question,
  refuseStorage,
  waysOut,
} from './fixtures/leaving.ts'
import { playerChoice } from './fixtures/player-view.ts'

// RYT-258 (H5 to H7): writing an episode's summary in one box, on a phone first. What is written
// survives a closed tab and a lost connection, and two people never write over each other unseen.
const chronicles = `./campaign/${campaignId}/chronicles`
const writeNew = (episode: number) => `${chronicles}/episode/new/write?e=${episode}`
const writeTold = (episode: number) => `${chronicles}/episode/${coverChapterId(episode)}/write`
const story = 'El agua subió negra hasta la lonja. La contuvimos lo justo para salir por el tejado.'
const phone = (name: string) => name.endsWith('mobile')

type Options = Parameters<typeof coverCampaign>[1] & { modules?: string[] }
async function member(page: Page, { dm, modules }: Options = {}) {
  await identityFixture(
    page,
    dm
      ? { party: true, modules: modules ?? ['party', 'chronicles'] }
      : { player: true, modules: modules ?? ['party', 'chronicles'] },
  )
}
async function open(page: Page, options: Options = {}) {
  await member(page, options)
  return coverCampaign(page, { campaign: { summaries: 2 }, ...options })
}
/** Another tab of the same browser: the same person and the same server. */
async function another(
  context: BrowserContext,
  server: Awaited<ReturnType<typeof open>>,
  options: Options = {},
) {
  const page = await context.newPage()
  await member(page, options)
  await server.install(page)
  return page
}
const writes = (server: Awaited<ReturnType<typeof open>>) =>
  server.book.calls.filter((call) => call.method === 'write_chronicle_summary')
const payload = (server: Awaited<ReturnType<typeof open>>, at = -1) =>
  writes(server).at(at)!.body.payload as Record<string, unknown>

const box = (page: Page) => page.getByRole('textbox', { name: /^(Resumen|Summary)$/ })
const title = (page: Page) => page.getByRole('textbox', { name: /^(Título|Title)$/ })
const save = (page: Page) =>
  page.getByRole('button', { name: /^(Guardar|Save|Guardando…|Saving…)$/ })
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })
const clash = (page: Page) =>
  page.getByRole('region', { name: /mientras escribías|no se ha guardado/ })

async function audit(page: Page, scope = '.sum-editor') {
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
async function shot(page: Page, name: string, width: string) {
  if (!process.env.RYT_EVIDENCE) return
  await page.waitForTimeout(400)
  await page.screenshot({
    path: `docs/evidence/ui-review/ryt-258/editor-${name}-${width}.png`,
    fullPage: !phone(width),
  })
}
const width = (info: { project: { name: string } }) =>
  phone(info.project.name) ? '390-mobile' : '820'

/** Says when the keyboard was on nothing at any frame, until the page is left. */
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

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-258 the summary is one box with its prompts, also at 150% text (${language}, ${theme})`, async ({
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
    await open(page)
    await page.goto(writeNew(3))
    await expect(heading(page, es ? 'Episodio 3' : 'Episode 3')).toBeVisible()
    await expect(title(page)).toBeFocused()
    // On a phone it is the whole screen; from a tablet up it is a part of the page.
    await expect(page.locator('.app-header')).toBeVisible({ visible: !phone(info.project.name) })
    await expect(page.getByRole('checkbox')).toHaveCount(0)
    await audit(page)
    await shot(page, `empty-${language}-${theme}`, width(info))

    await title(page).fill('La marea negra')
    await box(page).fill(story)
    await page.getByRole('button', { name: es ? 'A quién conocisteis' : 'Who you met' }).click()
    await page.keyboard.type('Orsa, la farera.')
    await audit(page)
    await shot(page, `written-${language}-${theme}`, width(info))

    await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
    await box(page).fill('a'.repeat(612))
    await expect(
      page.getByRole('button', { name: es ? 'Escribirlo como capítulo' : 'Write it as a chapter' }),
    ).toBeVisible()
    // The title may take a second line, never half a word.
    const words = await page.locator('.sum-bar h1').evaluate((node) => {
      const word = document.createRange()
      word.setStart(node.firstChild!, 0)
      word.setEnd(node.firstChild!, node.textContent!.indexOf(' '))
      return word.getClientRects().length
    })
    expect(words).toBe(1)
    await audit(page)
    await shot(page, `large-${language}-${theme}`, width(info))
  })
}

test('RYT-258 a Player tells the episode and the cover and the Libro show it without a reload', async ({
  page,
}, info) => {
  const server = await open(page)
  await page.goto(chronicles)
  await expect(page.getByRole('heading', { name: 'La última vez' })).toBeVisible()
  await page.evaluate(() => ((window as unknown as { same: boolean }).same = true))
  // From inside the app, as the cover's own links do.
  await page.evaluate((path) => {
    history.pushState({}, '', path)
    dispatchEvent(new PopStateEvent('popstate'))
  }, `/rytta-dnd-app/campaign/${campaignId}/chronicles/episode/new/write?e=3`)
  await expect(title(page)).toBeFocused()

  await title(page).fill('La marea negra')
  await page.keyboard.press('Enter')
  await expect(box(page)).toBeFocused()
  await box(page).fill(story)
  // A touched prompt adds its line with the caret after it, and leaves; the other says nothing.
  const met = page.getByRole('button', { name: 'A quién conocisteis' })
  await met.click()
  await expect(box(page)).toBeFocused()
  await expect(met).toHaveCount(0)
  await page.keyboard.type('Orsa, la farera.')
  const written = `${story}\nConocimos a: Orsa, la farera.`
  await expect(box(page)).toHaveValue(written)
  await expect(page.getByText(`${written.length} de 600`)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Qué queda pendiente' })).toBeVisible()

  const lost = await watchFocus(page)
  await save(page).click()
  await expect(heading(page, 'La marea negra')).toBeFocused()
  expect(await lost()).toBe(0)
  await shot(page, 'saved', width(info))
  expect(writes(server)).toHaveLength(1)
  expect(payload(server)).toMatchObject({ episode: 3, title: 'La marea negra', summary: written })
  expect(payload(server)).not.toHaveProperty('share')
  await expect(page.getByText('Orsa, la farera.')).toBeVisible()

  await page.getByRole('link', { name: 'Portada' }).first().click()
  await expect(page.getByText(story).first()).toBeVisible()
  await page.evaluate((path) => {
    history.pushState({}, '', path)
    dispatchEvent(new PopStateEvent('popstate'))
  }, `/rytta-dnd-app/campaign/${campaignId}/chronicles/book`)
  await expect(page.getByRole('heading', { name: 'La marea negra' })).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { same?: boolean }).same)).toBe(true)
  // Nothing written waits on this device any more.
  expect(
    await page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('summary'))),
  ).toEqual([])
})

test('RYT-258 the limit counts what is too much and never cuts it; the Libro takes it whole', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const server = await open(page)
  await page.goto(writeNew(3))
  await box(page).fill('a'.repeat(549))
  await expect(page.getByText('549 de 600')).toBeVisible()
  const spoken = page.locator('.sum-count-side [role=status]')
  await expect(spoken).toBeEmpty()
  await box(page).press('End')
  await page.keyboard.type('b')
  await expect(spoken).toHaveText('Quedan 50 letras')
  const long = `${'a'.repeat(600)} fin de todo.`
  await box(page).fill(long)
  await expect(page.locator('.sum-count')).toHaveText('613 de 600')
  // Why Guardar is off stays in sight beside it, and is said aloud once.
  const why = page.locator('.sum-line')
  await expect(why).toHaveText('Sobran 13 letras')
  await expect(why).toBeInViewport()
  await expect(spoken).toHaveText('Sobran 13 letras')
  await box(page).press('End')
  await page.keyboard.type('!!')
  await expect(why).toHaveText('Sobran 15 letras')
  await expect(spoken).toHaveText('Sobran 13 letras')
  await box(page).fill(long)
  await expect(save(page)).toHaveAttribute('aria-disabled', 'true')
  await save(page).press('Enter')
  expect(writes(server)).toHaveLength(0)
  await expect(box(page)).toHaveValue(long)
  await page.getByRole('button', { name: 'Escribirlo como capítulo' }).click()
  await expect(page).toHaveURL(/chronicles\/book/)
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(long)
})

test('RYT-258 the picture comes from the album and goes with the summary', async ({ page }) => {
  const server = await open(page, { campaign: 'nine' })
  // Episode 4 has no picture.
  await page.goto(writeTold(4))
  const add = page.getByRole('button', { name: 'Añadir imagen' })
  expect(server.chronicle.calls.some((c) => c.method === 'get_chronicle_album')).toBe(false)
  await add.click()
  const picker = page.getByRole('dialog', { name: 'Añadir imagen' })
  await picker.locator('.chr-pick').first().click()
  await picker.getByRole('button', { name: /^(Usar|Usarla|Usar imagen|Poner)/ }).click()
  await expect(picker).toBeHidden()
  await expect(page.getByRole('button', { name: 'Cambiar imagen' })).toBeFocused()
  await expect(page.locator('.sum-thumb')).toBeVisible()
  await save(page).click()
  await expect(heading(page, 'La feria de los nombres')).toBeFocused()
  expect(payload(server).cover_id).toEqual(expect.any(String))

  await page.goto(writeTold(4))
  await page.getByRole('button', { name: 'Quitar la imagen' }).click()
  await expect(add).toBeFocused()
  await save(page).click()
  await expect(heading(page, 'La feria de los nombres')).toBeFocused()
  expect(payload(server).cover_id).toBeNull()
})

test('RYT-258 a new picture uploads from the box', async ({ page }) => {
  const server = await open(page)
  await page.goto(writeNew(3))
  await box(page).fill(story)
  await page.getByRole('button', { name: 'Añadir imagen' }).click()
  const picker = page.getByRole('dialog')
  await picker.locator('input[type=file]').setInputFiles({
    name: 'tide.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8UaHBgA0wYRUdtBIAHicBeAYWg8oAAAAASUVORK5CYII=',
      'base64',
    ),
  })
  await expect(page.locator('.sum-thumb')).toBeVisible()
  await expect(picker).toBeHidden()
  await save(page).click()
  await expect(page.locator('#cov-episode-title')).toBeFocused()
  expect(payload(server).cover_id).toBe(server.chronicle.pictures().at(-1)!.id)
})

test('RYT-258 without a connection writing goes on and saving waits for the writer', async ({
  page,
  context,
}, info) => {
  const server = await open(page)
  await page.goto(writeNew(3))
  await expect(title(page)).toBeFocused()
  await context.setOffline(true)
  const line = page.getByText('Sin conexión. Lo escrito se queda en este dispositivo.')
  await expect(line).toBeVisible()
  await box(page).fill(story)
  await expect(save(page)).toHaveAttribute('aria-disabled', 'true')
  await save(page).press('Enter')
  await audit(page)
  await shot(page, 'offline', width(info))
  await context.setOffline(false)
  await expect(line).toBeHidden()
  await page.waitForTimeout(300)
  expect(writes(server)).toHaveLength(0)
  await save(page).click()
  await expect(page.locator('#cov-episode-title')).toBeFocused()
  expect(payload(server).summary).toBe(story)
})

test('RYT-258 a lost answer keeps the text, and saving again does not write it twice', async ({
  page,
}) => {
  const server = await open(page)
  let drop = true
  await page.route('**/rpc/write_chronicle_summary', async (route) => {
    if (!drop) return route.fallback()
    drop = false
    // The server saves, and the phone never hears it.
    server.book.saveAs(
      { id: playerId, name: 'pina' },
      route.request().postDataJSON().target_chapter,
      {
        episode: 3,
        title: '',
        summary: story,
      },
    )
    await route.abort()
  })
  await page.goto(writeNew(3))
  await box(page).fill(story)
  await save(page).click()
  await expect(page.getByText('No se pudo guardar. Inténtalo de nuevo.')).toBeVisible()
  await expect(save(page)).toBeFocused()
  await box(page).fill(`${story} Y volvimos.`)
  await save(page).click()
  await expect(page.locator('#cov-episode-title')).toBeFocused()
  expect(server.book.chapters().filter((c) => c.episode === 3)).toHaveLength(1)
  expect(server.book.chapters().find((c) => c.episode === 3)!.summary).toBe(`${story} Y volvimos.`)
})

test('RYT-258 a closed tab gives the text back; Cancelar asks only when text would go', async ({
  page,
  context,
}, info) => {
  const server = await open(page)
  await page.goto(writeNew(3))
  await title(page).fill('La marea negra')
  await box(page).fill(story)
  await page.close()

  const back = await another(context, server)
  await back.goto(writeNew(3))
  await expect(box(back)).toHaveValue(story)
  await expect(title(back)).toHaveValue('La marea negra')
  await expect(back.getByText(/Ha vuelto tu texto sin guardar/)).toBeVisible()
  await audit(back)
  await shot(back, 'back', width(info))

  await back.getByRole('button', { name: 'Cancelar' }).click()
  const ask = back.getByRole('dialog', { name: '¿Descartar lo escrito?' })
  await expect(ask.getByRole('button', { name: 'Seguir escribiendo' })).toBeFocused()
  await shot(back, 'discard', width(info))
  await back.keyboard.press('Escape')
  await expect(ask).toBeHidden()
  await expect(back.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await expect(box(back)).toHaveValue(story)
  await back.getByRole('button', { name: 'Cancelar' }).click()
  await ask.getByRole('button', { name: 'Descartar' }).click()
  await expect(back).toHaveURL(/\/chronicles$/)

  await back.goto(writeNew(3))
  await expect(box(back)).toHaveValue('')
  await back.getByRole('button', { name: 'Cancelar' }).click()
  await expect(back).toHaveURL(/\/chronicles$/)
  expect(writes(server)).toHaveLength(0)
})

test('RYT-258 leaving by a link and signing out both say what stays and what goes', async ({
  page,
}, info) => {
  await open(page)
  await page.goto(writeNew(3))
  await box(page).fill(story)
  if (!phone(info.project.name)) {
    // Only a tablet keeps the links around the box.
    await page.locator('.app-header a[href*="/campaign/"]').first().click()
    await expect(keptNotice(page)).toBeVisible()
    await expect(box(page)).toHaveCount(0)
  } else await page.goto(`./campaign/${campaignId}`)
  await page.getByRole('button', { name: /^(Perfil|Menú de perfil|Cuenta)/ }).click()
  await page.getByRole('menuitem', { name: 'Cerrar sesión', exact: true }).click()
  const warning = page.getByRole('dialog')
  await expect(warning).toBeVisible()
  await warning.getByRole('button', { name: /cerrar sesión|salir/i }).click()
  await expect
    .poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.includes('summary'))))
    .toEqual([])
})

test('RYT-258 two pages tell the same episode: both texts show and the writer chooses', async ({
  page,
  context,
}, info) => {
  const server = await open(page)
  const second = await another(context, server)
  await page.goto(writeNew(3))
  await second.goto(writeNew(3))
  await box(page).fill(story)
  await box(second).fill('Contado desde el otro móvil.')
  await save(second).click()
  await expect(second.locator('#cov-episode-title')).toBeFocused()

  await save(page).click()
  const both = clash(page)
  await expect(both.getByRole('heading', { level: 2 })).toBeFocused()
  await expect(both.getByRole('article', { name: 'Su texto' })).toContainText('desde el otro móvil')
  await expect(both.getByRole('article', { name: 'El tuyo' })).toContainText(story)
  await audit(page)
  await shot(page, 'clash', width(info))
  await both.getByRole('button', { name: 'Sustituir por el mío' }).click()
  await expect(page.locator('#cov-episode-title')).toBeFocused()
  const told = server.book.chapters().filter((c) => c.episode === 3)
  expect(told).toHaveLength(1)
  expect(told[0]!.summary).toBe(story)
})

test('RYT-258 someone saved first: their picture stays, and theirs may be kept', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const server = await open(page, { campaign: 'nine' })
  await page.goto(writeTold(5))
  await box(page).fill(story)
  server.book.saveAs(vera, coverChapterId(5), {
    summary: 'Lo que contó Dani.',
    title: 'Otro título',
  })
  await save(page).click()
  const both = clash(page)
  await expect(both).toHaveAccessibleName('Dani lo cambió mientras escribías')
  // The title was never touched here, so saving over hers leaves her title.
  await expect(both.getByRole('article', { name: 'El tuyo' })).toContainText('Otro título')
  await both.getByRole('button', { name: 'Copiar el mío' }).click()
  await expect(page.getByText('Texto copiado.')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(story)

  // She saves again before the choice: hers on screen moves with it, and nothing goes unseen.
  server.book.saveAs(vera, coverChapterId(5), { summary: 'Lo corrigió después.' })
  await both.getByRole('button', { name: 'Sustituir por el mío' }).click()
  await expect(both.getByRole('article', { name: 'Su texto' })).toContainText(
    'Lo corrigió después.',
  )
  await expect(both.getByRole('heading', { level: 2 })).toBeFocused()
  // Keeping hers erases this one, so it takes a yes.
  await both.getByRole('button', { name: 'Quedarme con el suyo' }).click()
  const ask = page.getByRole('dialog', { name: '¿Descartar lo escrito?' })
  await expect(ask).toContainText('Se queda su texto y el tuyo se borra.')
  await expect(ask.getByRole('button', { name: 'Seguir escribiendo' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(ask).toBeHidden()
  await expect(both.getByRole('article', { name: 'El tuyo' })).toContainText(story)
  await both.getByRole('button', { name: 'Quedarme con el suyo' }).click()
  await ask.getByRole('button', { name: 'Descartar' }).click()
  await expect(heading(page, 'Otro título')).toBeFocused()
  expect(server.book.chapters().find((c) => c.id === coverChapterId(5))!.summary).toBe(
    'Lo corrigió después.',
  )
})

test('RYT-258 while someone writes there is their text and a turn to ask for', async ({
  page,
}, info) => {
  const live = await realtimeFixture(page)
  const server = await open(page, { campaign: 'nine' })
  const hold = () => {
    const now = new Date().toISOString()
    server.book.saveAs(vera, coverChapterId(5), {
      writer: vera,
      writer_since: now,
      writer_seen_at: now,
    })
  }
  hold()
  await page.goto(writeTold(5))
  await expect(page.getByText('Dani está escribiendo').last()).toBeVisible()
  await expect(box(page)).toHaveCount(0)
  await expect(save(page)).toHaveCount(0)
  await audit(page)
  await shot(page, 'held', width(info))
  await page.getByRole('button', { name: 'Pedir el turno' }).click()
  await expect(page.locator('#sum-pen')).toBeFocused()

  // She finishes: the box opens on what she left.
  server.book.saveAs(vera, coverChapterId(5), {
    summary: 'Terminado por Dani.',
    writer: null,
    request: null,
  })
  live.push('chronicle_signals', { campaign_id: campaignId, revision: 1, book_revision: 2 })
  await expect(box(page)).toHaveValue('Terminado por Dani.')
  await expect(box(page)).toBeFocused()

  // She takes the pen again: the save says so and loses nothing.
  await box(page).fill(story)
  hold()
  await save(page).click()
  const both = clash(page)
  await expect(both).toHaveAccessibleName('Tu texto no se ha guardado')
  await expect(both.getByRole('heading', { level: 2 })).toBeFocused()
  await expect(both.getByRole('button', { name: 'Sustituir por el mío' })).toHaveAttribute(
    'aria-disabled',
    'true',
  )
  await audit(page)
  await shot(page, 'clash-held', width(info))
})

test('RYT-258 slow answers never leave the keyboard nowhere, and by keyboard alone', async ({
  page,
}) => {
  const server = await open(page)
  await page.goto(writeNew(3))
  await expect(title(page)).toBeFocused()
  await slowRpcs(page, 1500)
  const lost = await watchFocus(page)
  await page.keyboard.type('La marea negra')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Subió el agua.')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'A quién conocisteis' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(box(page)).toBeFocused()
  await page.keyboard.type('Orsa.')
  await page.keyboard.press('Shift+Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(save(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(save(page)).toHaveAttribute('aria-busy', 'true')
  await expect(save(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(heading(page, 'La marea negra')).toBeFocused()
  expect(await lost()).toBe(0)
  expect(writes(server)).toHaveLength(1)
  expect(payload(server).summary).toBe('Subió el agua.\nConocimos a: Orsa.')
})

test('RYT-258 with Crónicas off the DM says whether Players read it, and the box tells the truth', async ({
  page,
}, info) => {
  const server = await open(page, { dm: true, modules: ['party'] })
  await page.goto(writeTold(2))
  const share = page.getByRole('checkbox', { name: 'Los jugadores lo leen como «La última vez»' })
  await expect(share).not.toBeChecked()
  await audit(page)
  await share.check()
  await shot(page, 'share', width(info))
  await save(page).click()
  await expect(page.locator('#cov-episode-title')).toBeFocused()
  expect(payload(server).share).toBe(true)

  // Shared before: a new text is not, unless the box says so again.
  await page.goto(writeTold(2))
  await expect(share).toBeChecked()
  await box(page).fill(story)
  await save(page).click()
  await expect(page.locator('#cov-episode-title')).toBeFocused()
  expect(payload(server)).toMatchObject({ share: true, summary: story })

  await page.goto(writeTold(2))
  await share.uncheck()
  await save(page).click()
  await expect(page.locator('#cov-episode-title')).toBeFocused()
  expect(payload(server).share).toBe(false)
})

test('RYT-258 an episode that is gone and a book that fails both have a way out', async ({
  page,
}) => {
  await open(page)
  await page.goto(writeTold(77))
  await expect(page.getByText('Este episodio ya no está en la crónica.')).toBeVisible()
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(page).toHaveURL(/\/chronicles$/)
  let fail = true
  await page.route('**/rpc/get_chronicle_book', (route) =>
    fail ? route.fulfill({ status: 500, json: { message: 'x' } }) : route.fallback(),
  )
  await page.goto(writeTold(2))
  const retry = page.getByRole('button', { name: 'Reintentar' })
  await expect(retry).toBeVisible({ timeout: 20_000 })
  await audit(page)
  fail = false
  await retry.click()
  await expect(box(page)).toBeVisible()
})

test('RYT-258 beside both texts, taking the pen saves nothing until the DM chooses', async ({
  page,
}) => {
  const server = await open(page, { campaign: 'nine', dm: true })
  await page.goto(writeTold(5))
  await box(page).fill(story)
  const now = new Date().toISOString()
  server.book.saveAs(vera, coverChapterId(5), {
    summary: 'Lo que contó Dani.',
    writer: vera,
    writer_since: now,
    writer_seen_at: now,
  })
  await save(page).click()
  const both = clash(page)
  await both.getByRole('button', { name: 'Tomar el turno' }).click()
  await expect(both.getByRole('button', { name: 'Tomar el turno' })).toHaveCount(0)
  await expect(both.getByRole('heading', { level: 2 })).toBeFocused()
  expect(writes(server)).toHaveLength(1)
  expect(server.book.chapters().find((c) => c.id === coverChapterId(5))!.summary).toBe(
    'Lo que contó Dani.',
  )
  await both.getByRole('button', { name: 'Sustituir por el mío' }).click()
  await expect(page.locator('#cov-episode-title')).toBeFocused()
  expect(payload(server).summary).toBe(story)
})

test('RYT-258 who writes is told when someone asks for the turn, and hands it over saved', async ({
  page,
}, info) => {
  const live = await realtimeFixture(page)
  const server = await open(page, { campaign: 'nine' })
  const id = coverChapterId(5)
  await page.goto(writeTold(5))
  const mine = () => server.book.chapters().find((c) => c.id === id)!
  await expect.poll(() => mine().writer?.id).toBe(playerId)
  let revision = 1
  const ask = async () => {
    server.book.saveAs(vera, id, { request: { by: vera, at: new Date().toISOString() } })
    revision += 1
    live.push('chronicle_signals', {
      campaign_id: campaignId,
      revision: 1,
      book_revision: revision,
    })
    await expect(page.getByText('Dani pide el turno')).toBeVisible()
  }
  await box(page).fill(story)
  await ask()
  await audit(page)
  await shot(page, 'asked', width(info))
  await page.getByRole('button', { name: 'Sigo escribiendo' }).click()
  await expect(page.getByText('Dani pide el turno')).toHaveCount(0)
  await expect(box(page)).toBeFocused()
  await expect(box(page)).toHaveValue(story)
  expect(writes(server)).toHaveLength(0)

  await ask()
  await page.getByRole('button', { name: 'Dárselo' }).click()
  await expect(page.locator('#cov-episode-title')).toBeFocused()
  expect(mine().summary).toBe(story)
})

for (const way of waysOut)
  for (const kept of [true, false])
    test(`RYT-258 leaving the editor by ${way.name}: ${kept ? 'kept here, it goes and says so once' : 'not kept, it asks first'}`, async ({
      page,
    }, info) => {
      test.skip(phone(info.project.name) && !way.phone, 'not on a phone')
      if (!kept) await refuseStorage(page)
      await open(page, { campaign: 'nine', dm: true })
      await page.goto(`./campaign/${campaignId}/party`)
      await expect(page.locator('.party-dm-grid')).toBeVisible()
      await goTo(page, '/chronicles/episode/new/write?e=10')
      await expect(title(page)).toBeFocused()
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
      await goTo(page, '/chronicles/episode/new/write?e=10')
      await expect(box(page)).toHaveValue(kept ? story : '')
    })

test('RYT-262 the Player view asked from the search and then given up leaves the text held as before', async ({
  page,
}, info) => {
  test.skip(phone(info.project.name), 'the editor of a phone is the whole screen')
  await refuseStorage(page)
  await open(page, { campaign: 'nine', dm: true })
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(page.locator('.party-dm-grid')).toBeVisible()
  await goTo(page, '/chronicles/episode/new/write?e=10')
  await expect(title(page)).toBeFocused()
  await box(page).fill(story)
  await page.locator('header').getByRole('button', { name: 'Buscar en la campaña' }).click()
  const search = page.getByRole('dialog', { name: 'Buscar en la campaña' })
  await search.getByRole('combobox').fill('vista jugador')
  await search.getByRole('option', { name: /Ver como jugador/ }).click()
  await question(page).getByRole('button', { name: 'Descartar' }).click()
  await expect(playerChoice(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(playerChoice(page)).toHaveCount(0)
  await expect(box(page)).toHaveValue(story)
  await page.waitForTimeout(300)
  // Still here, and held again: a link asks before it takes the text away.
  await page.locator('.app-layout nav a').filter({ hasText: 'Grupo' }).first().click()
  await expect(question(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(box(page)).toHaveValue(story)
})

for (const kept of [true, false])
  test(`RYT-258 closing the tab on the editor ${kept ? 'just closes it' : 'asks, and signing out too'}`, async ({
    page,
    context,
  }, info) => {
    if (!kept) await refuseStorage(page)
    const server = await open(page)
    await page.goto(writeNew(3))
    await box(page).click()
    await page.keyboard.type('El agua subió.')
    if (kept) {
      expect(await closeTab(page)).toBe(false)
      const back = await another(context, server)
      await back.goto(writeNew(3))
      await expect(box(back)).toHaveValue('El agua subió.')
      return
    }
    expect(await closeTab(page)).toBe(true)
    await expect(box(page)).toHaveValue('El agua subió.')
    if (phone(info.project.name)) return
    await page.getByRole('button', { name: /^Perfil/ }).click()
    await page.getByRole('menuitem', { name: 'Cerrar sesión', exact: true }).click()
    const warning = page.getByRole('dialog', { name: 'Hay cosas sin enviar' })
    await warning.getByRole('button', { name: 'Cancelar' }).click()
    await expect(box(page)).toHaveValue('El agua subió.')
    await page.getByRole('button', { name: /^Perfil/ }).click()
    await page.getByRole('menuitem', { name: 'Cerrar sesión', exact: true }).click()
    await warning.getByRole('button', { name: /perderlos/ }).click()
    await expect(page.getByRole('button', { name: 'Continuar con Google' })).toBeVisible()
    // It is gone, and nothing says otherwise.
    await page.waitForTimeout(200)
    await expect(keptNotice(page)).toHaveCount(0)
  })

test('RYT-258 not kept and saved, the page goes on without asking and Back leaves in one press', async ({
  page,
}) => {
  await refuseStorage(page)
  const server = await open(page)
  await page.goto(chronicles)
  await expect(page.getByRole('heading', { name: 'La última vez' })).toBeVisible()
  await goTo(page, '/chronicles/episode/new/write?e=3')
  await expect(title(page)).toBeFocused()
  await title(page).fill('La marea negra')
  await box(page).fill(story)
  const lost = await watchFocus(page)
  await save(page).click()
  await expect(heading(page, 'La marea negra')).toBeFocused()
  expect(await lost()).toBe(0)
  await expect(question(page)).toHaveCount(0)
  expect(writes(server)).toHaveLength(1)
  await page.evaluate(() => history.back())
  await expect(page).toHaveURL(/\/chronicles$/)
})

test('RYT-258 "Descartarlo" asks once something was written on what came back', async ({
  page,
}) => {
  await open(page)
  await page.goto(writeNew(3))
  await box(page).fill(story)
  await page.reload()
  await expect(box(page)).toHaveValue(story)
  const discard = page.getByRole('button', { name: 'Descartarlo' })
  await box(page).fill(`${story} Y volvimos.`)
  await discard.click()
  await question(page).getByRole('button', { name: 'Seguir escribiendo' }).click()
  await expect(box(page)).toHaveValue(`${story} Y volvimos.`)
  await discard.click()
  await question(page).getByRole('button', { name: 'Descartar' }).click()
  await expect(box(page)).toHaveValue('')
  await expect(box(page)).toBeFocused()
  await expect(discard).toHaveCount(0)
  // Untouched since it came back, one press is enough: it is what the notice says.
  await box(page).fill(story)
  await page.reload()
  await discard.click()
  await expect(question(page)).toHaveCount(0)
  await expect(box(page)).toHaveValue('')
})
