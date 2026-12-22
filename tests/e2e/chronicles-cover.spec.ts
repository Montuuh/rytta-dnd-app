import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture, slowRpcs } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { gobtaId, person, picture } from './fixtures/chronicles.ts'
import { player as pina } from './fixtures/chronicles-book.ts'
import { realtimeFixture } from './fixtures/realtime.ts'
import {
  coverCampaign,
  coverChapterId,
  coverPersonId,
  coverPictureId,
  nineEpisodes,
} from './fixtures/chronicles-cover.ts'

// RYT-258: Crónicas opens on its cover and grows with the table. What shows in each state is decided
// and tested in src/features/chronicles/domain (shelf, cover); here the screens draw it.
const phone = (name: string) => name.endsWith('mobile')
const base = `./campaign/${campaignId}/chronicles`
const player = { player: true, modules: ['party', 'chronicles'] }
// Review captures go to the folder RYT_EVIDENCE names; without it nothing is written.
const evidence = process.env.RYT_EVIDENCE

async function settle(page: Page) {
  await page
    .locator('body')
    .evaluate((node) =>
      Promise.all(node.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))),
    )
}

async function audit(page: Page, scope = '#main-content') {
  await settle(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(
    page.locator(scope).first(),
    // A knot's link covers its whole row, which is what the finger meets.
    'button:visible:not(.cov-entry *), a:visible:not(.cov-entry *), .cov-entry:visible',
  )
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include(scope)
    .analyze()
  expect(axe.violations).toEqual([])
}

async function shot(page: Page, name: string, fullPage = true) {
  if (!evidence) return
  await settle(page)
  await page.waitForLoadState('networkidle')
  await page.screenshot({ path: `${evidence}/${name}.png`, fullPage })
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

const places = (page: Page) => page.getByRole('navigation', { name: 'Sitios de Crónicas' })
const last = (page: Page) => page.getByRole('region', { name: 'La última vez' })
const tabNames = (page: Page) => places(page).getByRole('link').allInnerTexts()
/** The same screen on the light theme, for what a capture or an audit must see in both. */
async function parchment(page: Page) {
  await page.evaluate(() => localStorage.setItem('rytta-theme', 'parchment'))
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'light')
}
/** Every write of the chronicle leaves through one of these. */
const isWrite = (method: string) => !/^(get|list)_/.test(method)

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`nine episodes open on the cover with every one of them threaded (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    await prefer(page, language, theme)
    await identityFixture(page, player)
    const { chronicle, book, map } = await coverCampaign(page)
    await page.goto(base)
    await expect(page).toHaveURL(/\/chronicles$/)
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(es ? 'Crónicas' : 'Chronicles')

    const shown = page.getByRole('region', { name: es ? 'La última vez' : 'Last time' })
    await expect(shown.getByRole('heading', { level: 3 })).toHaveText(nineEpisodes[8]![0])
    await expect(shown).toContainText(nineEpisodes[8]![2])
    // The other eight, newest first, under the two parts of the book.
    const knots = page.locator('.cov-part .cov-entry a')
    await expect(knots).toHaveText(
      nineEpisodes
        .slice(0, 8)
        .map(([title]) => title)
        .reverse(),
    )
    await expect(page.locator('.cov-part h3')).toHaveText(['El puente', 'El valle'])
    // The three latest carry their summary, two lines on a phone and three from a tablet on, and their picture if they have
    // one (episode 7 has none); the older ones are a title.
    const entries = page.locator('.cov-part .cov-entry')
    await expect(page.locator('.cov-part .cov-entry p')).toHaveText([
      nineEpisodes[7]![2],
      nineEpisodes[6]![2],
      nineEpisodes[5]![2],
    ])
    expect(
      await page
        .locator('.cov-part .cov-entry p')
        .evaluateAll(
          (all, lines) =>
            all.every(
              (p) => p.clientHeight <= lines * parseFloat(getComputedStyle(p).lineHeight) + 1,
            ),
          phone(info.project.name) ? 2 : 3,
        ),
    ).toBe(true)
    expect(
      await entries.evaluateAll((all) => all.map((li) => li.querySelectorAll('.cov-thumb').length)),
    ).toEqual([1, 0, 1, 0, 0, 0, 0, 0])
    await expect(
      page.getByRole('link', {
        name: `${es ? 'Episodio' : 'Episode'} 8, ${nineEpisodes[7]![0]}`,
        exact: true,
      }),
    ).toBeVisible()
    // Every chapter is reachable from here, and each opens the Libro where it always did.
    const links = await page
      .locator('.cov-last h3 a, .cov-part .cov-entry a')
      .evaluateAll((all) => all.map((a) => a.getAttribute('href')!.split('/chronicles/')[1]))
    expect(links.sort()).toEqual(nineEpisodes.map((_, i) => `book?c=${coverChapterId(i + 1)}`))
    // Nothing asks for the first step again, so no action is filled.
    await expect(page.locator('main .mantine-Button-root[data-variant="filled"]')).toHaveCount(0)
    await expect(page.locator('.cov-steps')).toHaveCount(0)
    await audit(page)
    await capture(page, info.outputPath(`cover-nine-${language}-${theme}.png`))
    await shot(page, `cover-nine-${language}-${theme}-${info.project.name}`)
    // Looking changes nothing, and the cover loads neither the album nor the map.
    const calls = [...chronicle.calls, ...book.calls, ...map.calls].map((call) => call.method)
    expect(calls.filter(isWrite)).toEqual([])
    expect(calls).not.toContain('get_chronicle_album')
    expect(calls).not.toContain('get_chronicle_map')
  })
}

test('every address from before opens its place, in a campaign that has everything and in a new one', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(90_000)
  const visit = async (target: Page, campaign: 'nine' | 'new') => {
    await identityFixture(target, player)
    const servers = await coverCampaign(target, { campaign })
    const current = (name: string) =>
      expect(places(target).getByRole('link', { name, exact: true })).toHaveAttribute(
        'aria-current',
        'page',
      )
    await target.goto(`${base}/cast${campaign === 'nine' ? `?person=${coverPersonId(3)}` : ''}`)
    await current('Reparto')
    if (campaign === 'nine') await expect(target.getByRole('article')).toBeVisible()
    await target.goto(`${base}/album${campaign === 'nine' ? `?picture=${coverPictureId(2)}` : ''}`)
    if (campaign === 'nine') await expect(target.getByRole('dialog')).toBeVisible()
    else await current('Álbum')
    await target.goto(`${base}/book${campaign === 'nine' ? `?c=${coverChapterId(4)}` : ''}`)
    await current('Libro')
    if (campaign === 'nine')
      await expect(target.locator('article.chr-book-page h2').first()).toHaveText(
        nineEpisodes[3]![0],
      )
    await target.goto(`${base}/threads`)
    await current('Hilos')
    if (campaign === 'new') expect(await tabNames(target)).toEqual(['Portada', 'Hilos'])
    // An address nobody knows lands on the cover.
    await target.goto(`${base}/nowhere`)
    await expect(target).toHaveURL(/\/chronicles$/)
    // A visit records nothing: back on the cover, a new campaign is still the cover alone.
    if (campaign === 'new') {
      await expect(target.getByRole('list', { name: 'Primeros pasos' })).toBeVisible()
      await expect(places(target)).toHaveCount(0)
    }
    const calls = [...servers.chronicle.calls, ...servers.book.calls, ...servers.map.calls]
    expect(calls.map((call) => call.method).filter(isWrite)).toEqual([])
  }
  await visit(page, 'nine')
  const other = await browser.newContext({
    baseURL: info.project.use.baseURL,
    viewport: info.project.use.viewport,
    serviceWorkers: 'block',
  })
  try {
    await visit(await other.newPage(), 'new')
  } finally {
    await other.close()
  }
})

test('a new campaign starts with three steps that tick, and its places appear for everyone', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(90_000)
  await identityFixture(page, player)
  const { chronicle, book, install } = await coverCampaign(page, { campaign: 'new' })
  await page.goto(base)
  const steps = page.getByRole('list', { name: 'Primeros pasos' })
  await expect(steps.getByRole('listitem')).toHaveCount(3)
  // One door for each step and nothing else: no tabs, no "+", one filled action.
  await expect(places(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Añadir a la crónica' })).toHaveCount(0)
  await expect(steps.locator('[data-lead]')).toHaveText(/Cuenta la primera sesión/)
  await expect(steps.getByRole('link', { name: /Cuenta la primera sesión/ })).toHaveAttribute(
    'href',
    /\/episode\/new\/write\?e=1$/,
  )
  await audit(page)
  await shot(page, `cover-new-${info.project.name}`)

  const context = await browser.newContext({
    baseURL: info.project.use.baseURL,
    viewport: info.project.use.viewport,
    serviceWorkers: 'block',
  })
  try {
    // The same table on a second screen.
    const second = await context.newPage()
    const live = await realtimeFixture(second)
    await identityFixture(second, player)
    await install(second)
    await second.goto(base)
    await expect(second.getByRole('list', { name: 'Primeros pasos' })).toBeVisible()
    await expect(places(second)).toHaveCount(0)

    // The second step opens New person in Reparto.
    await steps.getByRole('link', { name: 'Apunta a quien habéis conocido' }).click()
    const dialog = page.getByRole('dialog', { name: 'Nueva persona' })
    await dialog.getByRole('textbox', { name: 'Nombre' }).fill('Aldara de la Vela')
    await dialog.getByRole('button', { name: 'Crear' }).click()
    await expect(dialog).toBeHidden()
    await expect(page).toHaveURL(/\/chronicles\/cast(\?person=.*)?$/)
    expect(await tabNames(page)).toEqual(['Portada', 'Reparto'])

    // The second screen gets the place, the tick and who did it.
    await told(live)
    await expect(places(second)).toBeVisible()
    expect(await tabNames(second)).toEqual(['Portada', 'Reparto'])
    const met = second.getByRole('listitem').filter({ hasText: 'Apunta a quien habéis conocido' })
    await expect(met).toHaveAttribute('data-state', 'done')
    await expect(met).toContainText('hecho por pina')
    await expect(second.getByRole('status').filter({ hasText: 'Apunta a quien' })).toHaveText(
      'Apunta a quien habéis conocido: hecho',
    )

    // Someone tells the first session: "La última vez" and "+" are there, the steps go on.
    book.saveAs(pina, coverChapterId(1), {
      episode: 1,
      title: 'La posada sin puerta',
      summary: nineEpisodes[0]![2],
    })
    await told(live)
    await expect(last(second).getByRole('heading', { level: 3 })).toHaveText('La posada sin puerta')
    await expect(second.getByRole('button', { name: 'Añadir a la crónica' })).toBeVisible()
    // With a story to read no step is filled any more.
    await expect(second.locator('.cov-step[data-state="next"]')).toHaveText('Sube una foto')
    await expect(second.locator('.cov-step[data-lead]')).toHaveCount(0)
    await audit(second)
    await shot(second, `cover-first-${info.project.name}`)

    // The second episode ends them, with the picture still to upload (T5).
    book.saveAs(pina, coverChapterId(2), {
      episode: 2,
      title: 'El relojero sordo',
      summary: 'Dos.',
    })
    await told(live)
    await expect(second.getByRole('list', { name: 'Primeros pasos' })).toHaveCount(0)
    await expect(last(second).getByRole('heading', { level: 3 })).toHaveText('El relojero sordo')
    // A person gone for good leaves Reparto where it was.
    for (const who of chronicle.people()) chronicle.drop(who.id)
    await second.reload()
    await expect(places(second)).toBeVisible()
    expect(await tabNames(second)).toEqual(['Portada', 'Reparto'])
  } finally {
    await context.close()
  }
})

/** Someone else at the table wrote: the campaign's signal moves and the open screens read again. */
let revision = 100
async function told(live: Awaited<ReturnType<typeof realtimeFixture>>) {
  revision += 1
  await expect
    .poll(() =>
      live.push('chronicle_signals', {
        campaign_id: campaignId,
        revision,
        book_revision: revision,
        live_revision: 1,
      }),
    )
    .toBeGreaterThan(0)
}

test('"+" opens each place, which stays though nothing was added', async ({ page }, info) => {
  await identityFixture(page, player)
  const { chronicle } = await coverCampaign(page, { campaign: { summaries: 2 } })
  await page.goto(base)
  await expect(last(page)).toBeVisible()
  await expect(places(page)).toHaveCount(0)
  const add = page.getByRole('button', { name: 'Añadir a la crónica' })
  const row = (name: string) =>
    phone(info.project.name)
      ? page.getByRole('dialog').getByRole('button', { name })
      : page.getByRole('menuitem', { name })
  // Escape gives the focus back to the button.
  await add.focus()
  await page.keyboard.press('Enter')
  await expect(row('El episodio 3')).toBeVisible()
  await settle(page)
  if (phone(info.project.name)) await audit(page, '[role="dialog"]')
  await shot(page, `cover-add-${info.project.name}`, false)
  await page.keyboard.press('Escape')
  await expect(row('El episodio 3')).toBeHidden()
  await expect(add).toBeFocused()
  await parchment(page)
  await add.click()
  await expect(row('El episodio 3')).toBeVisible()
  if (phone(info.project.name)) await audit(page, '[role="dialog"]')
  await shot(page, `cover-add-parchment-${info.project.name}`, false)
  await page.keyboard.press('Escape')
  await expect(row('El episodio 3')).toBeHidden()

  await add.click()
  await row('Una foto').click()
  await expect(page).toHaveURL(/\/chronicles\/album$/)
  await expect(page.getByRole('button', { name: 'Añadir fotos' })).toBeFocused()
  expect(chronicle.calls.filter((call) => isWrite(call.method))).toMatchObject([
    { method: 'open_chronicle_place', body: { place: 'album' } },
  ])
  await page.reload()
  await places(page).getByRole('link', { name: 'Portada' }).click()
  await expect(last(page)).toBeVisible()
  expect(await tabNames(page)).toEqual(['Portada', 'Álbum'])
  // A refused record still opens the place.
  await page.route('**/rpc/open_chronicle_place', (route) =>
    route.fulfill({ status: 500, json: { message: 'down' } }),
  )
  await add.click()
  await row('Una persona').click()
  await expect(page.getByRole('dialog', { name: 'Nueva persona' })).toBeVisible()
})

test('one summary has its page, with a way to its title and date', async ({ page }, info) => {
  const live = await realtimeFixture(page)
  await identityFixture(page, player)
  const { book } = await coverCampaign(page, { campaign: { summaries: 1 } })
  await page.goto(base)
  await last(page).getByRole('link').click()
  await expect(page).toHaveURL(new RegExp(`/episode/${coverChapterId(1)}$`))
  const article = page.getByRole('article')
  await expect(article.getByRole('heading', { level: 1 })).toHaveText(nineEpisodes[0]![0])
  await expect(article).toContainText(nineEpisodes[0]![2])
  await expect(article).toContainText('Lo empezó Dani.')
  await expect(page.getByRole('link', { name: 'Editar' })).toHaveAttribute(
    'href',
    new RegExp(`/episode/${coverChapterId(1)}/write$`),
  )
  await audit(page)
  await shot(page, `episode-${info.project.name}`)
  // One measure in the middle of the page: the title stands over its prose.
  const middle = async (selector: string) => {
    const { x, width } = (await page.locator(selector).boundingBox())!
    return x + width / 2
  }
  const centre = await middle('main')
  for (const part of ['.cov-episode', '.cov-episode h1', '.cov-episode .cov-prose'])
    expect(Math.abs((await middle(part)) - centre)).toBeLessThan(2)
  await parchment(page)
  await expect(article).toBeVisible()
  await audit(page)
  await shot(page, `episode-parchment-${info.project.name}`)
  // With one episode there is no moment selector: its date opens the episodes sheet.
  await article.getByRole('button', { name: /^Cambiar la fecha|^Fecha/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Episodios' })
  await expect(sheet.getByRole('textbox', { name: 'Título del episodio 1' })).toHaveValue(
    nineEpisodes[0]![0],
  )
  await expect(sheet.getByLabel('Fecha del episodio 1')).toHaveValue('2023-01-06')
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()

  // Someone else touches it up, and the page says so.
  book.saveAs(pina, coverChapterId(1), { summary: 'Otra mano.' })
  await told(live)
  await expect(article).toContainText('Otra mano.')
  await expect(article).toContainText('Lo retocó pina.')
  await page.getByRole('link', { name: 'Portada' }).click()
  await expect(last(page)).toContainText('Otra mano.')
  // A chapter the DM deleted.
  await page.goto(`${base}/episode/${coverChapterId(77)}`)
  await expect(page.getByText('Este episodio ya no está en la crónica.')).toBeVisible()
})

test('a hundred episodes show the newest twenty and unfold in place', async ({ page }, info) => {
  await identityFixture(page, player)
  const { chronicle, book } = await coverCampaign(page, { campaign: { summaries: 100 } })
  await page.goto(base)
  await expect(last(page)).toContainText('Episodio 100')
  const knots = page.locator('.cov-part .cov-entry')
  await expect(knots).toHaveCount(20)
  await expect(knots.locator('p')).toHaveCount(3)
  await shot(page, `cover-hundred-${info.project.name}`)
  await page.getByRole('button', { name: 'Ver los 79 anteriores' }).click()
  await expect(knots).toHaveCount(99)
  await expect(knots.nth(20).getByRole('link')).toBeFocused()
  await expect(page.getByRole('button', { name: /anteriores/ })).toHaveCount(0)
  await audit(page)
  // One read of each, however long the story is.
  const count = (method: string) =>
    [...chronicle.calls, ...book.calls].filter((call) => call.method === method).length
  expect(['get_chronicles', 'get_chronicle_book', 'get_last_summary'].map(count)).toEqual([1, 1, 1])
})

test('last night untold, an old recap and a lost painting', async ({ page }, info) => {
  const live = await realtimeFixture(page)
  await identityFixture(page, player)
  await page.route('**/art/covers/**', (route) => route.abort())
  const text = `Os quedasteis en la posada.\n\n${'Queda una carta sin abrir. '.repeat(70)}Fin del diario.`
  const { chronicle, book } = await coverCampaign(page, {
    campaign: { summaries: 1 },
    shelf: 'existing',
    recap: { text },
  })
  book.saveAs(pina, coverChapterId(1), { summary: '' })
  await page.goto(base)
  // T1: until an episode has a summary, the recap is the last time, whole behind its fold.
  const prose = last(page).locator('.cov-prose')
  await expect(prose).toHaveText(text)
  const folded = (await prose.boundingBox())!.height
  await last(page).getByRole('button', { name: 'Leer entero' }).click()
  expect((await prose.boundingBox())!.height).toBeGreaterThan(folded * 1.5)
  // The painting never came: the title keeps its place on the band and nothing broken shows.
  await expect(page.locator('.cov-front img')).toHaveCount(0)
  expect((await page.locator('.cov-front').boundingBox())!.height).toBeGreaterThan(120)
  await audit(page)

  book.saveAs(pina, coverChapterId(1), { summary: 'Llegamos a la posada.' })
  chronicle.nameEpisode(2, '', null)
  await told(live)
  await expect(last(page)).toContainText('Llegamos a la posada.')
  // The newest episode is asked for above the thread; the recap is its last knot.
  await expect(page.getByRole('link', { name: 'Contar el episodio 2' })).toHaveAttribute(
    'href',
    /\/episode\/new\/write\?e=2$/,
  )
  const recap = page.locator('.cov-part .cov-entry').last()
  await recap.getByRole('button', { name: 'Resumen del diario' }).click()
  await expect(recap).toContainText('Fin del diario.')
  await page.unroute('**/art/covers/**')
  await page.reload()
  await expect(page.locator('.cov-front img')).toBeVisible()
  await shot(page, `cover-untold-${info.project.name}`)
})

test('slow answers: the row of places and the title do not move', async ({ page }) => {
  await identityFixture(page, player)
  await coverCampaign(page)
  await slowRpcs(page, 1500, ['get_chronicles', 'get_chronicle_book', 'get_last_summary'])
  // The pictures come well after the words.
  let pictures = 0
  await page.route('**/object/public-test/chronicle/**', async (route) => {
    await new Promise((done) => setTimeout(done, 1500))
    pictures += 1
    await route.fallback().catch(() => undefined)
  })
  await page.goto(base)
  await expect(page.locator('.chr-places.is-waiting')).toBeVisible()
  const box = async (selector: string) => {
    const { x, y, height } = (await page.locator(selector).first().boundingBox())!
    return [x, y, height].map(Math.round)
  }
  const before = {
    title: await box('.cov-front h1'),
    row: await box('.chr-places'),
    page: (await box('.cov-page')).slice(0, 2),
  }
  // The places come with the first answer, the book with the others: neither moves what is there.
  await expect(places(page)).toBeVisible()
  expect(await box('.cov-front h1')).toEqual(before.title)
  await expect(last(page)).toBeVisible()
  expect(await box('.cov-front h1')).toEqual(before.title)
  expect(await box('.chr-places')).toEqual(before.row)
  expect((await box('.cov-page')).slice(0, 2)).toEqual(before.page)
  // A picture that arrives late finds its box made.
  const knots = await page
    .locator('.cov-entry')
    .evaluateAll((all) => all.map((node) => Math.round(node.getBoundingClientRect().top)))
  expect(pictures).toBe(0)
  await expect(page.locator('.cov-thumb img').first()).toBeVisible()
  await expect
    .poll(() =>
      page
        .locator('.cov-thumb img')
        .first()
        .evaluate((img) => (img as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0)
  expect(
    await page
      .locator('.cov-entry')
      .evaluateAll((all) => all.map((node) => Math.round(node.getBoundingClientRect().top))),
  ).toEqual(knots)
})

test('a new campaign: the steps come where the page was waiting for them', async ({ page }) => {
  await identityFixture(page, player)
  await coverCampaign(page, { campaign: 'new' })
  await slowRpcs(page, 1200, ['get_chronicles', 'get_chronicle_book', 'get_last_summary'])
  await page.goto(base)
  await expect(page.locator('.chr-places.is-waiting')).toBeVisible()
  const top = async () => Math.round((await page.locator('.cov-body').boundingBox())!.y)
  const before = await top()
  await expect(page.getByRole('list', { name: 'Primeros pasos' })).toBeVisible()
  // The row of places is not there; the taller painting has its room.
  await expect(page.locator('.cov-front.is-tall')).toBeVisible()
  expect(await top()).toBe(before)
})

/** Relative luminance and contrast, as WCAG 2 defines them. */
const light = (rgb: number[]) => {
  const [r, g, b] = rgb.map((value) => {
    const c = value / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)

for (const theme of ['default', 'parchment'])
  test(`the title reads over every painting, at any size of text (${theme})`, async ({ page }) => {
    test.setTimeout(120_000)
    await prefer(page, 'es', theme)
    await identityFixture(page, player)
    await coverCampaign(page)
    const covers = [
      ...['city', 'coast', 'desert', 'forest', 'frost', 'mountains', 'swamp', 'underdark'],
      // The brightest a painting could ever be.
      'white',
    ]
    let cover = ''
    await page.route('**/art/covers/**', (route) =>
      cover === 'white'
        ? route.fulfill({
            contentType: 'image/svg+xml',
            body: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"><rect width="16" height="9" fill="#fff"/></svg>',
          })
        : route.fulfill({ path: `public/art/covers/${cover}.webp` }),
    )
    for (cover of covers) {
      await page.goto(base)
      await expect(last(page)).toBeVisible()
      await expect
        .poll(() =>
          page.locator('.cov-front img').evaluate((img) => (img as HTMLImageElement).naturalWidth),
        )
        .toBeGreaterThan(0)
      for (const size of ['100%', '150%']) {
        await page.evaluate((value) => (document.documentElement.style.fontSize = value), size)
        for (const [selector, least] of [
          ['.cov-front h1', 3],
          ['.cov-front-words p', 4.5],
        ] as const) {
          const words = page.locator(selector)
          const ink = await words.evaluate((node) =>
            getComputedStyle(node).color.match(/\d+/g)!.slice(0, 3).map(Number),
          )
          // The words step aside so the brightest pixel behind them can be read.
          const veil = await page.addStyleTag({
            content: '.cov-front-words > * { color: transparent !important }',
          })
          const behind = await words.screenshot({ type: 'png' })
          await veil.evaluate((node) => (node as Element).remove())
          const pixels = await page.evaluate(async (data) => {
            const image = new Image()
            image.src = `data:image/png;base64,${data}`
            await image.decode()
            const canvas = document.createElement('canvas')
            canvas.width = image.width
            canvas.height = image.height
            const context = canvas.getContext('2d')!
            context.drawImage(image, 0, 0)
            const { data: all } = context.getImageData(0, 0, image.width, image.height)
            // Each colour once: a band has few after the scrim.
            const seen = new Set<number>()
            for (let i = 0; i < all.length; i += 4)
              seen.add((all[i]! << 16) | (all[i + 1]! << 8) | all[i + 2]!)
            return [...seen]
          }, behind.toString('base64'))
          const brightest = Math.max(
            ...pixels.map((p) => light([p >> 16, (p >> 8) & 255, p & 255])),
          )
          expect(
            contrast(light(ink), brightest),
            `${selector} over ${cover} at ${size}`,
          ).toBeGreaterThanOrEqual(least)
        }
      }
    }
  })

test('warm caches: from the cover to the Libro and back without a wait', async ({ page }) => {
  await identityFixture(page, player)
  await coverCampaign(page)
  await page.goto(base)
  await expect(last(page)).toBeVisible()
  await places(page).getByRole('link', { name: 'Libro' }).click()
  await expect(page.locator('article.chr-book-page')).toBeVisible()
  // From here every answer takes long enough for a loader to be seen.
  await slowRpcs(page, 3000)
  await places(page).getByRole('link', { name: 'Portada' }).click()
  await expect(last(page)).toBeVisible({ timeout: 1500 })
  await expect(page.getByRole('status', { name: 'Cargando…' })).toHaveCount(0)
  await places(page).getByRole('link', { name: 'Libro' }).click()
  await expect(page.locator('article.chr-book-page')).toBeVisible({ timeout: 1500 })
})

test('a book that fails keeps the painting and the places, and tries again', async ({ page }) => {
  await identityFixture(page, player)
  await coverCampaign(page)
  let down = true
  await page.route('**/rpc/get_chronicle_book', (route) =>
    down ? route.fulfill({ status: 500, json: { message: 'down' } }) : route.fallback(),
  )
  await page.goto(base)
  const alert = page.getByRole('alert').filter({ hasText: 'No se pudo cargar la portada.' })
  await expect(alert).toBeVisible()
  await expect(places(page).getByRole('link')).toHaveCount(5)
  await expect(page.getByRole('heading', { level: 1, name: 'Crónicas' })).toBeVisible()
  await audit(page)
  down = false
  await alert.getByRole('button', { name: 'Reintentar' }).click()
  await expect(last(page)).toBeVisible()
})

test('the DM previewing as a Player sees no place that only DM-only things fill', async ({
  page,
}) => {
  await identityFixture(page, { party: true, modules: ['party', 'chronicles'] })
  const { chronicle } = await coverCampaign(page, { campaign: 'new', dm: true })
  chronicle.people().push(person(gobtaId, 'Quela el Tejo', { dm_only: true }))
  chronicle.pictures().push(picture(coverPictureId(1), { dm_only: true }))
  await page.goto(base)
  // The DM's own cover has the two places; the steps count what Players see.
  await expect(places(page)).toBeVisible()
  expect(await tabNames(page)).toEqual(['Portada', 'Álbum', 'Reparto'])
  await expect(page.locator('.cov-step[data-state="done"]')).toHaveCount(0)

  await page.getByRole('switch', { name: 'Vista jugador', exact: true }).click()
  const picker = page.getByRole('dialog', { name: 'Ver como jugador' })
  const banner = page.getByText('Viendo como jugador · Arin')
  await expect(banner.or(picker)).toBeVisible()
  if (await picker.isVisible())
    await picker.getByRole('button', { name: 'Arin', exact: true }).click()
  await expect(banner).toBeVisible()
  await page.getByRole('link', { name: 'Crónicas' }).first().click()
  await expect(page.getByRole('list', { name: 'Primeros pasos' })).toBeVisible()
  await expect(places(page)).toHaveCount(0)
  await expect(page.locator('.cov-step[data-state="done"]')).toHaveCount(0)
})

test('the keyboard crosses the cover in reading order', async ({ page }) => {
  await identityFixture(page, player)
  await coverCampaign(page, { campaign: { summaries: 3 } })
  await page.goto(base)
  await expect(last(page)).toBeVisible()
  await page.getByRole('button', { name: 'Añadir a la crónica' }).focus()
  const seen: string[] = []
  for (let i = 0; i < 4; i += 1) {
    await page.keyboard.press('Tab')
    seen.push(
      await page.evaluate(
        () =>
          document.activeElement!.getAttribute('aria-label') ??
          document.activeElement!.textContent!.trim(),
      ),
    )
  }
  expect(seen.slice(1)).toEqual([
    nineEpisodes[2]![0],
    `Episodio 2, ${nineEpisodes[1]![0]}`,
    `Episodio 1, ${nineEpisodes[0]![0]}`,
  ])
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(new RegExp(`/episode/${coverChapterId(1)}$`))
})

test('at 150% text the places scroll inside their row and nothing leaves the page', async ({
  page,
}, info) => {
  await page.addInitScript(() =>
    document.addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '150%'
    }),
  )
  await identityFixture(page, player)
  await coverCampaign(page)
  await page.goto(`${base}/cast`)
  const cast = places(page).getByRole('link', { name: 'Reparto' })
  await expect(cast).toBeVisible()
  const row = (await places(page).boundingBox())!
  const tab = (await cast.boundingBox())!
  expect(row.height).toBeLessThan(80)
  // The current place is in view, however far along the row it is.
  expect(tab.x + tab.width).toBeLessThanOrEqual(row.x + row.width + 1)
  await page.goto(base)
  await expect(last(page)).toBeVisible()
  // The painting ends where the page does, whatever the size of the text.
  const front = (await page.locator('.cov-front').boundingBox())!
  const body = (await page.locator('.cov-body').boundingBox())!
  const bleed = phone(info.project.name) ? 16 : 0
  expect(Math.round(front.x)).toBe(Math.round(body.x) - bleed)
  expect(Math.round(front.width)).toBe(Math.round(body.width) + 2 * bleed)
  await audit(page)
  await shot(page, `cover-150-${info.project.name}`)
})

test('Nueva persona from the first steps: Escape keeps the keyboard and one Back returns', async ({
  page,
}) => {
  await identityFixture(page, player)
  await coverCampaign(page, { campaign: 'new' })
  await page.goto(base)
  await page.getByRole('link', { name: 'Apunta a quien habéis conocido' }).click()
  const dialog = page.getByRole('dialog', { name: 'Nueva persona' })
  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL(/\/cast$/)
  await expect
    .poll(() => dialog.evaluate((node) => node.contains(document.activeElement)))
    .toBe(true)
  await page.evaluate(() => {
    const seen = window as unknown as { lostFocus: number }
    seen.lostFocus = 0
    const look = () => {
      if (!document.activeElement || document.activeElement === document.body) seen.lostFocus += 1
      requestAnimationFrame(look)
    }
    look()
  })
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  const start = page.locator('.chr-empty').getByRole('button', { name: 'Nueva persona' })
  await expect(start).toBeFocused()
  await page.waitForTimeout(400)
  await expect(start).toBeFocused()
  expect(await page.evaluate(() => (window as unknown as { lostFocus: number }).lostFocus)).toBe(0)
  await page.evaluate(() => history.back())
  await expect(page).toHaveURL(/\/chronicles$/)
})

test('a chapter not read before opens on its summary without a connection', async ({
  page,
  context,
}) => {
  await identityFixture(page, player)
  await coverCampaign(page)
  await page.goto(base)
  await expect(page.getByRole('heading', { name: 'La última vez' })).toBeVisible()
  // The Libro's part of the app is here; the chapter is not.
  await page.getByRole('link', { name: 'Libro' }).click()
  await expect(page.locator('article.chr-book-page')).toBeVisible()
  await page.getByRole('link', { name: 'Portada' }).first().click()
  await context.setOffline(true)
  await page.getByRole('link', { name: /El relojero sordo/ }).click()
  const article = page.locator('article.chr-book-page')
  await expect(article.getByRole('heading', { name: 'El relojero sordo' })).toBeVisible()
  await expect(article).toContainText('El relojero del valle repara relojes que no oye.')
  await expect(article.getByRole('status')).toContainText('Sin conexión.')
  await context.setOffline(false)
  await expect(article).toContainText('Y así fue.')
})

test('the drawn capital leaves numbers and dashes alone', async ({ page }) => {
  await identityFixture(page, player)
  const { book } = await coverCampaign(page, { campaign: { summaries: 1 } })
  for (const [summary, drawn] of [
    ['12 lobos bajaron del monte.', false],
    ['— Vamos —dijo, y fuimos.', false],
    ['¿Quién llamó a la puerta?', true],
  ] as const) {
    book.saveAs(pina, coverChapterId(1), { summary })
    await page.goto(base)
    const prose = page.locator('.cov-last .cov-prose')
    await expect(prose).toHaveText(summary)
    const [first, rest] = await prose.evaluate((node) => [
      parseFloat(getComputedStyle(node, '::first-letter').fontSize),
      parseFloat(getComputedStyle(node).fontSize),
    ])
    expect(first! > rest! * 2).toBe(drawn)
  }
})
