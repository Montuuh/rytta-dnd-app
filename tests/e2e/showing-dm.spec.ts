import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import {
  beaId,
  campaignId,
  dmId,
  hiddenPeerId,
  identityFixture,
  peerId,
  playerId,
} from './fixtures/identity.ts'
import { clippedLabels, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { andyId, chronicleServer } from './fixtures/chronicles.ts'
import { combatServer } from './fixtures/combat.ts'
import { enterPlayerView } from './fixtures/player-view.ts'
import { realtimeFixture } from './fixtures/realtime.ts'
import { photoTraces, photoWithPlace } from './fixtures/photo.ts'
import { tabletopServer } from './fixtures/tabletop.ts'
import { showingFixture, type ShowServer } from './fixtures/showing.ts'

// RYT-266: the DM shows something. From seeing it to the table seeing it, to whom and with which words;
// nothing twice, nothing lost; and what they have in front while it is shown.
const home = `./campaign/${campaignId}`
const album = `${home}/chronicles/album`

type Options = NonNullable<Parameters<typeof identityFixture>[1]>
async function dm(page: Page, options: Options = {}, install?: () => Promise<unknown>) {
  await identityFixture(page, {
    party: true,
    linkedPlayer: true,
    inventory: true,
    modules: ['party', 'inventory', 'chronicles', 'combat', 'tabletop'],
    ...options,
  })
  await chronicleServer({ album: true, dm: true }).install(page)
  await install?.()
  const realtime = await realtimeFixture(page)
  const shows = await showingFixture(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  return {
    shows,
    signal: () =>
      expect
        .poll(() => realtime.push('show_signals', shows.signal(dmId, campaignId)))
        .toBeGreaterThan(0),
  }
}
const sheet = (page: Page) => page.getByRole('dialog', { name: 'Mostrar a', exact: true })
const action = (page: Page) => sheet(page).locator('.show-dock button')
/** What `aria-disabled` or a held face keeps still can be pressed: it answers, or does nothing. */
const still = { force: true }
const face = (page: Page, name: string) => sheet(page).getByRole('checkbox', { name })
const tile = (page: Page) =>
  page.locator('.chr-tile').and(page.getByRole('button', { name: 'The tower at dawn' }))
const strip = (page: Page) => page.getByRole('region', { name: 'Mostrando' })
/** What the DM is told of what they did, read out also where the screen says it already. */
const said = (page: Page) =>
  page.getByRole('status').filter({ hasText: /^(Mostrado|Shown|No se ha mostrado|Ya no se)/ })
const notice = (page: Page) => page.locator('.show-notice')
/**
 * A press right after the sheet opens may be the second of a double tap, and is not heard for 450 ms
 * (`useStill`). They count from when it is drawn, which on a slow machine is well after the press or
 * the key that brought it.
 */
const settled = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 450))),
      ),
  )

type Sent = {
  what: {
    kind?: string
    again?: string
    content: Record<string, string>
    label: string
    full_path: string | null
  }
  people: string[] | null
  keep: boolean
  request_id: string
}
const sent = (shows: ShowServer) =>
  shows.sent('show_to_table').map(({ body }) => body as unknown as Sent)

async function fromAlbum(page: Page) {
  await page.goto(album)
  await tile(page).click()
  await page.getByRole('button', { name: 'Mostrar', exact: true }).click()
  await expect(sheet(page)).toBeVisible()
  await settled(page)
}
async function write(page: Page, paper = 'Carta') {
  await page.goto(home)
  await page.getByRole('button', { name: 'Mostrar', exact: true }).click()
  // On a phone a paper comes up right under this press: the moment counts from the sheet.
  const papers = page.getByRole('dialog', { name: 'Mostrar' })
  await expect(papers).toBeVisible()
  await settled(page)
  await papers.getByRole('button', { name: paper }).click()
  const dialog = page.getByRole('dialog', { name: 'Escribir algo' })
  await expect(dialog).toBeVisible()
  await settled(page)
  return dialog
}
async function audit(page: Page, scope: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const { violations } = await new AxeBuilder({ page })
    .include(scope)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze()
  expect(violations).toEqual([])
  await expectTouchTargets(page.locator(scope), 'button:visible, a:visible', {
    height: 44,
    width: 44,
  })
  expect(await clippedLabels(page.locator(scope), 'button')).toEqual([])
}
async function shot(page: Page, name: string) {
  if (!process.env.RYT_EVIDENCE) return
  await page.waitForLoadState('networkidle').catch(() => undefined)
  await page.waitForTimeout(400)
  await page.screenshot({
    path: `docs/evidence/ui-review/ryt-266/s5-${page.viewportSize()!.width}-${name}.png`,
  })
}

for (const [language, theme] of [
  ['es', 'default'],
  ['es', 'parchment'],
  ['en', 'default'],
] as const)
  test(`RYT-266 from an Album picture to the table in two touches (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    await page.addInitScript(
      ([language, theme]) => {
        localStorage.setItem('rytta-language', language!)
        localStorage.setItem('rytta-theme', theme!)
      },
      [language, theme],
    )
    const { shows } = await dm(page)
    await page.goto(album)
    await tile(page).click()
    await shot(page, `viewer-${language}-${theme}`)
    const open = page.getByRole('button', { name: es ? 'Mostrar' : 'Show', exact: true })
    await open.click()
    const dialog = page.getByRole('dialog', { name: es ? 'Mostrar a' : 'Show to', exact: true })
    await expect(dialog.getByRole('textbox', { name: es ? 'Título' : 'Title' })).toHaveValue(
      'The tower at dawn',
    )
    await expect(dialog.getByRole('checkbox', { checked: true })).toHaveCount(3)
    await audit(page, '.show-sheet')
    await shot(page, `send-${language}-${theme}`)
    await settled(page)
    await dialog.getByRole('button', { name: es ? 'Mostrar a los 3' : 'Show to all 3' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(said(page)).toHaveText(
      es ? 'Mostrado a Arin, Bea y Cato' : 'Shown to Arin, Bea, and Cato',
    )
    // What it was shown from is still there; its button is now the one that stops it.
    const here = page.locator('.show-here')
    await expect(here).toContainText(es ? 'Mostrando' : 'Showing')
    await expect(here).toContainText('0/3')
    await expect(open).toHaveCount(0)
    await expect(here.getByRole('button')).toBeFocused()
    await audit(page, '.chr-viewer-caption')
    await shot(page, `viewer-live-${language}-${theme}`)
    const [one] = sent(shows)
    expect(sent(shows)).toHaveLength(1)
    // Everybody is nobody in particular: whoever comes later gets it too.
    expect(one).toMatchObject({
      people: null,
      keep: true,
      what: { kind: 'picture', content: { title: 'The tower at dawn' } },
    })
    // The picture and its thumbnail, each once, at an address that says nothing.
    expect(shows.copies).toHaveLength(2)
    expect(one!.what.full_path).toMatch(
      new RegExp(`^(pre|public)/${campaignId}/[0-9a-f-]{36}/full[.]webp$`),
    )
    await page.keyboard.press('Escape')
    await expect(page.locator('.show-strip')).toBeVisible()
    await audit(page, '.show-strip')
    await shot(page, `strip-${language}-${theme}`)
  })

test('RYT-266 what only the DM may see goes without a word of its own', async ({ page }) => {
  const { shows } = await dm(page)
  await page.goto(album)
  await page.getByRole('button', { name: 'Under the tower, Solo DM' }).click()
  await page.getByRole('button', { name: 'Mostrar', exact: true }).click()
  const title = sheet(page).getByRole('textbox', { name: 'Título' })
  await expect(title).toHaveValue('')
  await title.fill('Lo que hay detrás de la puerta')
  await settled(page)
  await action(page).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(sent(shows)[0]!.what.content).toEqual({ title: 'Lo que hay detrás de la puerta', alt: '' })
})

/** What a Player's phone is told, whole. */
const forPlayer = (shows: ShowServer) =>
  JSON.stringify(
    shows.handle(
      'get_my_shows',
      {},
      {
        actor: playerId,
        campaignId,
        campaign: 'La Puerta de Sal',
        members: [{ user_id: playerId, role: 'player' }],
        characters: [],
        chronicles: true,
      },
    ).data,
  )

test('RYT-266 a creature is shown without its name, and Escape closes only the sheet', async ({
  page,
}) => {
  const server = combatServer()
  const { shows } = await dm(page, {}, () => server.install(page))
  await page.goto(`${home}/members?panel=bestiary`)
  await page.getByRole('searchbox', { name: 'Buscar criatura' }).fill('lobo')
  await page.locator('.bst-row', { hasText: /^Lobo/ }).first().locator('.bst-row-main').click()
  await page.getByRole('button', { name: 'Ver la imagen de Lobo' }).click()
  const window = page.locator('.art-window')
  const open = window.getByRole('button', { name: 'Mostrar', exact: true })
  await open.click()
  await expect(sheet(page)).toBeVisible()
  // The arrows of the window behind stay still too.
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  await expect(window).toHaveAccessibleName(/^Lobo/)
  await expect(open).toBeFocused()
  await settled(page)
  await open.click()
  await settled(page)
  await shot(page, 'send-creature')
  await action(page).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(window).toBeVisible()
  const [one] = sent(shows)
  expect(one!.what).toMatchObject({ label: 'Lobo', content: { title: '', alt: '' } })
  expect(shows.copies[0]!.from).toEqual({ bucket: 'paintings', path: 'bestiary/art/wolf.webp' })
  expect(JSON.stringify({ ...one!.what, label: '' })).not.toMatch(/lobo|wolf/i)
  expect(forPlayer(shows)).toContain(one!.what.full_path!)
  expect(forPlayer(shows)).not.toMatch(/lobo|wolf/i)
})

test('RYT-266 an item, a portrait and a person of the chronicle offer it too', async ({ page }) => {
  const { shows } = await dm(page, { catalogue: true })
  await page.route('**/rest/v1/rpc/list_character_portraits', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify([
        { character_id: beaId, portrait_path: `public/${campaignId}/${beaId}.png` },
      ]),
    }),
  )
  const show = async (name: string) => {
    await expect(sheet(page).getByRole('textbox', { name: 'Título' })).toHaveValue('')
    await settled(page)
    await action(page).click()
    await expect(sheet(page)).toHaveCount(0)
    const last = sent(shows).at(-1)!
    expect(last.what).toMatchObject({ label: name, content: { title: '', alt: '' } })
  }
  await page.goto(`${home}/members?panel=items`)
  await page
    .getByRole('button', { name: /^Cuerda de cáñamo/ })
    .first()
    .click()
  const actions = page.locator('.item-sheet-actions')
  // Giving is still what the sheet is for: the metal is on it, and showing is leather.
  await expect(actions.locator('.btn-metal')).toHaveText(['Dar'])
  await expect(actions.getByRole('button', { name: 'Mostrar', exact: true })).toHaveClass(
    /btn-leather/,
  )
  await shot(page, 'item')
  await actions.getByRole('button', { name: 'Mostrar', exact: true }).click()
  await show('Cuerda de cáñamo')
  expect(shows.copies.at(-1)!.from.bucket).toBe('paintings')

  await page.goto(`${home}/party`)
  // The first press opens the line; the next, the portrait.
  const bea = page.getByRole('button', { name: 'Ver el retrato de Bea', exact: true })
  await page.locator('.portrait-plate-open').first().click({ force: true })
  await bea.click()
  await page.locator('.art-window').getByRole('button', { name: 'Mostrar', exact: true }).click()
  await show('Bea')
  expect(shows.copies.at(-1)!.from.bucket).toBe('character-portraits')

  await page.goto(`${home}/chronicles/cast?person=${andyId}`)
  const mark = page.locator('.chr-portrait-button').first()
  await mark.click()
  await page.getByRole('menuitem', { name: 'Mostrar', exact: true }).click()
  await show('Andy')
  // The entry left with its menu: the keyboard is on the button of the menu.
  await expect(mark).toBeFocused()
})

test('RYT-266 to whom: everybody, some, one, nobody', async ({ page }) => {
  const { shows } = await dm(page)
  await fromAlbum(page)
  await expect(action(page)).toHaveText('Mostrar a los 3')
  await sheet(page).getByText('Arin').click()
  await expect(face(page, 'Arin')).not.toBeChecked()
  await expect(sheet(page).getByText('No lo verá')).toHaveCount(1)
  await expect(action(page)).toHaveText('Mostrar a 2')
  await sheet(page).getByText('Bea').click()
  await expect(action(page)).toHaveText('Mostrar solo a Cato')
  await face(page, 'Cato').focus()
  await page.keyboard.press('Space')
  await action(page).click(still)
  await expect(sheet(page).getByRole('alert')).toHaveText('Elige a alguien.')
  expect(sent(shows)).toHaveLength(0)
  await shot(page, 'send-nobody')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Mostrar', exact: true }).click()
  await settled(page)
  await sheet(page).getByText('Arin').click()
  await sheet(page).getByText('Bea').click()
  await sheet(page).getByRole('switch').click()
  await action(page).click()
  await expect(said(page)).toHaveText('Mostrado a Cato')
  expect(sent(shows)[0]).toMatchObject({ people: [hiddenPeerId], keep: false })
})

test('RYT-266 one Player at the table, one absent, and a table without accounts', async ({
  page,
}) => {
  const { shows } = await dm(page, { party: false })
  await fromAlbum(page)
  // The only one there is: it is for everybody, and says who.
  await expect(action(page)).toHaveText('Mostrar a Arin')
  await action(page).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(sent(shows)[0]!.people).toBeNull()

  const away = await page.context().newPage()
  await dm(away, { absent: true })
  await fromAlbum(away)
  await expect(action(away)).toHaveText('Mostrar a los 2')
  await expect(face(away, 'Arin')).toHaveCount(0)
  await expect(sheet(away).getByText('Ausente')).toBeVisible()
  await shot(away, 'send-absent')

  const alone = await page.context().newPage()
  const table = await dm(alone, { party: false, absent: true, modules: ['party'] })
  await fromAlbum(alone)
  await expect(sheet(alone).getByText('Saldrá en la pantalla de la mesa.')).toBeVisible()
  // Without Crónicas there is nowhere to keep it.
  await expect(sheet(alone).getByRole('switch')).toBeDisabled()
  await expect(sheet(alone).getByText('Tus jugadores no tienen Crónicas')).toBeVisible()
  await shot(alone, 'send-table-only')
  await expect(action(alone)).toHaveText('Mostrar')
  await action(alone).click()
  await expect(sheet(alone)).toHaveCount(0)
  expect(sent(table.shows)[0]).toMatchObject({ people: null, keep: false })
})

/** The DM's other device marks somebody absent, or back. */
const mark = (page: Page, character: string, absent: boolean) =>
  page.evaluate(
    ([target_character, make_absent]) =>
      fetch('https://rytta-test.supabase.co/rest/v1/rpc/set_character_absent', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ target_character, make_absent }),
      }).then(({ ok }) => ok),
    [character, absent] as const,
  )

test('RYT-266 who the DM takes out stays out, absent and back, and it is not for the table', async ({
  page,
}) => {
  const { shows, signal } = await dm(page)
  await fromAlbum(page)
  await sheet(page).getByText('Bea').click()
  await expect(action(page)).toHaveText('Mostrar a 2')
  expect(await mark(page, beaId, true)).toBe(true)
  await signal()
  await expect(sheet(page).getByText('Ausente')).toBeVisible()
  // All that are left are ticked, and it is still only for them.
  await expect(action(page)).toHaveText('Mostrar a 2')
  expect(await mark(page, beaId, false)).toBe(true)
  await signal()
  await expect(face(page, 'Bea')).toBeVisible()
  await expect(face(page, 'Bea')).not.toBeChecked()
  await mark(page, beaId, true)
  await signal()
  await expect(sheet(page).getByText('Ausente')).toBeVisible()
  await action(page).click()
  await expect(said(page)).toHaveText('Mostrado a Arin y Cato')
  expect(sent(shows)[0]!.people).toEqual([playerId, hiddenPeerId])
})

test('RYT-266 a double tap opens it and shows nothing; another shows it once', async ({ page }) => {
  const { shows } = await dm(page)
  await page.goto(album)
  await tile(page).click()
  await page.getByRole('button', { name: 'Mostrar', exact: true }).dblclick()
  await expect(sheet(page)).toBeVisible()
  await settled(page)
  await expect(sheet(page)).toBeVisible()
  expect(sent(shows)).toHaveLength(0)
  shows.delay('show_to_table', 500)
  await action(page).dblclick()
  await expect(action(page)).toHaveText('Enviando…')
  // On its way nothing closes it.
  await page.keyboard.press('Escape')
  await page.goBack()
  await expect(sheet(page)).toBeVisible()
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.locator('.chr-viewer')).toBeVisible()
  expect(sent(shows)).toHaveLength(1)
})

test('RYT-266 pressed before the copy is ready, it goes when it is; closed before, it does not', async ({
  page,
}) => {
  const { shows } = await dm(page)
  shows.delay('copy', 2500)
  await fromAlbum(page)
  await action(page).click()
  await expect(action(page)).toHaveText('Enviando…')
  await sheet(page).getByText('Arin').click(still)
  await expect(face(page, 'Arin')).toBeChecked()
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)
  await expect(said(page)).toHaveText('No se ha mostrado.')
  await page.getByRole('button', { name: 'Mostrar', exact: true }).click()
  await settled(page)
  await action(page).click()
  await expect(said(page)).toHaveText('Mostrado a Arin, Bea y Cato')
  await page.waitForTimeout(1500)
  expect(sent(shows)).toHaveLength(1)
})

test('RYT-266 a copy that fails says so, and its retry goes on to show it', async ({ page }) => {
  const { shows } = await dm(page)
  // The picture and its thumbnail, twice.
  shows.fail('copy', { times: 4 })
  await fromAlbum(page)
  const problem = sheet(page).getByRole('alert')
  await expect(problem).toHaveText('No se ha podido preparar la imagen.')
  // Nobody has asked to show it yet: it only tries the picture again.
  await action(page).click()
  await expect(problem).toHaveText('No se ha podido preparar la imagen.')
  await expect(action(page)).toHaveText('Reintentar')
  await action(page).click()
  await expect(action(page)).toHaveText('Mostrar a los 3')
  await action(page).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(sent(shows)).toHaveLength(1)
})

test('RYT-266 done and never answered: the list says it was shown, once', async ({ page }) => {
  const { shows } = await dm(page)
  shows.fail('show_to_table', { lost: true })
  await fromAlbum(page)
  await action(page).click()
  await expect(said(page)).toHaveText('Mostrado a Arin, Bea y Cato')
  await expect(sheet(page)).toHaveCount(0)
  expect(sent(shows)).toHaveLength(1)
})

test('RYT-266 without an answer it is not known: the same request, and nothing changes', async ({
  page,
}) => {
  const { shows } = await dm(page)
  await fromAlbum(page)
  // It was done; neither the answer nor the list comes.
  shows.fail('show_to_table', { lost: true })
  shows.fail('get_dm_shows', { times: 20 })
  await action(page).click()
  const problem = sheet(page).getByRole('alert')
  const lost = 'No ha llegado la respuesta. Reintenta: no se mostrará dos veces.'
  await expect(problem).toHaveText(lost)
  await expect(action(page)).toHaveText('Reintentar')
  await shot(page, 'send-lost')
  await sheet(page).getByText('Arin').click(still)
  await expect(face(page, 'Arin')).toBeChecked()
  await sheet(page).getByText('Se lo quedan').click(still)
  await expect(sheet(page).getByRole('switch')).toBeChecked()
  await expect(sheet(page).getByRole('textbox')).not.toBeEditable()
  // Tried again without connection it is as unknown as before.
  await page.context().setOffline(true)
  await action(page).click()
  await expect(problem).toHaveText(lost)
  await page.context().setOffline(false)
  // Closed and opened again it goes on from there.
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Mostrar', exact: true }).click()
  await expect(problem).toHaveText(lost)
  await settled(page)
  await action(page).click()
  await expect(sheet(page)).toHaveCount(0)
  const all = sent(shows)
  expect(all).toHaveLength(2)
  expect(all[1]).toEqual(all[0])
})

test('RYT-266 an answer that never comes does not hold the DM', async ({ page }, info) => {
  test.skip(info.project.name !== 'identity-mobile', 'it takes as long as the app waits')
  const { shows } = await dm(page)
  await fromAlbum(page)
  shows.delay('show_to_table', 18_000)
  await action(page).click()
  await expect(sheet(page).getByRole('alert')).toContainText('No ha llegado la respuesta.', {
    timeout: 25_000,
  })
  shows.delay('show_to_table', 0)
  await action(page).click()
  await expect(said(page)).toHaveText('Mostrado a Arin, Bea y Cato')
  await expect.poll(() => sent(shows).length).toBe(2)
  const [first, second] = sent(shows)
  expect(second!.request_id).toBe(first!.request_id)
})

test('RYT-266 a letter changed after no answer came says the first may have been seen', async ({
  page,
}) => {
  const { shows } = await dm(page)
  const letter = await write(page)
  const next = letter.getByRole('button', { name: 'Elegir a quién' })
  await letter.getByRole('textbox', { name: 'Texto' }).fill('Venid al faro.')
  await next.click()
  await settled(page)
  const warning = sheet(page).getByText('Quizá ya han visto lo que mandaste antes')
  await expect(warning).toHaveCount(0)
  shows.fail('show_to_table', { lost: true })
  shows.fail('get_dm_shows', { times: 20 })
  await action(page).click()
  await expect(sheet(page).getByRole('alert')).toContainText('No ha llegado la respuesta.')
  await page.keyboard.press('Escape')
  await letter.getByRole('textbox', { name: 'Texto' }).fill('No vengáis al faro.')
  await next.click()
  await expect(warning).toBeVisible()
  await settled(page)
  await audit(page, '.show-sheet')
  await shot(page, 'send-former')
  await action(page).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent(shows).map(({ what }) => what.content.body)).toEqual([
    'Venid al faro.',
    'No vengáis al faro.',
  ])
})

for (const ended of [false, true])
  test(`RYT-266 a map event's card without an answer is shown once (${ended ? 'over by then' : 'on screen'})`, async ({
    page,
  }, info) => {
    const table = tabletopServer()
    const { shows, signal } = await dm(page, {}, () => table.install(page))
    const scene = table.act('save_tabletop_scene', {
      target_campaign: campaignId,
      target_scene: null,
      expected_revision: null,
      request_id: 'scene',
      fields: {
        name: 'La cala del faro',
        map_kind: 'blank',
        ground: 'grass',
        cols: 12,
        rows: 8,
        items: [{ kind: 'event', x: 4, y: 4, w: 1, h: 1, label: 'Campana', secret: {} }],
      },
    }) as { id: string }
    const card = table.act('save_tabletop_card', {
      target_campaign: campaignId,
      target_card: null,
      request_id: 'card',
      fields: { title: 'Suena la campana', body: 'Tres golpes.', image_path: null },
    }) as { id: string }
    table.items.find(({ kind }) => kind === 'event')!.secret = { actions: { card_id: card.id } }
    await page.goto(`${home}/tabletop/${scene.id}`)
    const pin = page.getByRole('button', { name: 'Evento: Campana' })
    await expect(pin).toBeVisible({ timeout: 15_000 })
    await pin.focus()
    await page.keyboard.press('Enter')
    const inspector =
      info.project.name === 'identity-mobile'
        ? page.getByRole('dialog', { name: 'Selección' })
        : page.locator('.tt-inspector')
    shows.fail('show_to_table', { lost: true })
    // The list fails when it is looked at, and comes later.
    shows.fail('get_dm_shows', { times: 20 })
    await inspector.getByRole('button', { name: 'Activar el evento' }).click()
    const failure = page.getByRole('alert').filter({ hasText: 'No ha llegado la respuesta.' })
    await expect(failure).toBeVisible()
    shows.fail('get_dm_shows', { times: 0 })
    if (ended) shows.stop()
    await signal()
    await expect(strip(page)).toHaveCount(ended ? 0 : 1)
    await failure.getByRole('button', { name: 'Reintentar' }).click()
    await expect(failure).toHaveCount(0)
    expect(new Set(sent(shows).map(({ request_id }) => request_id)).size).toBe(1)
    await expect(strip(page)).toHaveCount(ended ? 0 : 1)
  })

test('RYT-266 people who changed, no connection and no room', async ({ page }) => {
  const { shows } = await dm(page)
  await fromAlbum(page)
  const problem = sheet(page).getByRole('alert')
  await page.context().setOffline(true)
  await action(page).click()
  await expect(problem).toHaveText('Sin conexión: no se ha mostrado.')
  await page.context().setOffline(false)
  expect(sent(shows)).toHaveLength(0)
  shows.fail('show_to_table', { message: 'People changed', status: 400 })
  await action(page).click()
  await expect(problem).toHaveText('Ha cambiado quién está. Mira las caras y vuelve a mostrarlo.')
  // A change takes the message away, and nothing is held.
  await sheet(page).getByText('Arin').click()
  await expect(problem).toHaveCount(0)
  await expect(action(page)).toHaveText('Mostrar a 2')
  shows.fail('show_to_table', { message: 'Quota exceeded', status: 400 })
  await action(page).click()
  await expect(problem).toHaveText('No cabe nada más. Quita algo de Crónicas, Álbum, Mostrado.')
  await action(page).click()
  await expect(said(page)).toHaveText('Mostrado a Bea y Cato')
})

test('RYT-266 a photo leaves its place on the phone', async ({ page }) => {
  const { shows } = await dm(page)
  await page.goto(home)
  const photo = await photoWithPlace(page)
  // The test is worth something only if the photo has it, and the browser opens it.
  expect(photo.includes('Exif')).toBe(true)
  expect(photo.includes('RyttaPhone')).toBe(true)
  await page.getByRole('button', { name: 'Mostrar', exact: true }).click()
  const start = page.getByRole('dialog', { name: 'Mostrar', exact: true })
  await expect(start.getByRole('button', { name: 'The tower at dawn' })).toBeVisible()
  await audit(page, '.show-sheet')
  await shot(page, 'choose')
  await settled(page)
  shows.delay('upload', 800)
  const chooser = page.waitForEvent('filechooser')
  await start.getByRole('button', { name: /^Del móvil|^De este dispositivo/ }).click()
  await (
    await chooser
  ).setFiles({
    name: 'puerta de casa.jpg',
    mimeType: 'image/jpeg',
    buffer: photo,
  })
  await expect(sheet(page).getByRole('progressbar')).toBeVisible()
  await settled(page)
  await action(page).click()
  await expect(said(page)).toHaveText('Mostrado a Arin, Bea y Cato')
  // Both sheets are gone and the keyboard is on the tile.
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Mostrar', exact: true })).toBeFocused()
  expect(shows.uploads).toHaveLength(2)
  for (const { body, path } of shows.uploads) {
    expect(body.length).toBeGreaterThan(100)
    for (const trace of photoTraces)
      expect(body.includes(trace), `${path} has ${trace}`).toBe(false)
    expect(path).not.toContain('casa')
  }
  const [one] = sent(shows)
  expect(JSON.stringify(one)).not.toContain('casa')
  expect(one!.what).toMatchObject({ label: 'Foto', content: { title: '', alt: '' } })
})

test('RYT-266 a file that is no picture says it cannot be opened', async ({ page }) => {
  const { shows } = await dm(page)
  await page.goto(home)
  await page.getByRole('button', { name: 'Mostrar', exact: true }).click()
  await settled(page)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: /^Del móvil|^De este dispositivo/ }).click()
  await (
    await chooser
  ).setFiles({
    name: 'foto.heic',
    mimeType: 'image/heic',
    buffer: Buffer.from('not a picture'),
  })
  await expect(sheet(page).getByRole('alert')).toHaveText('Esta foto no se puede abrir.')
  await expect(action(page)).toHaveAttribute('aria-disabled', 'true')
  // Back to where another one is chosen.
  await page.goBack()
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Mostrar', exact: true })).toBeVisible()
  expect(sent(shows)).toHaveLength(0)
})

test('RYT-266 a letter is kept through closing, a reload and a failed send', async ({ page }) => {
  const { shows } = await dm(page)
  let letter = await write(page)
  const next = () => letter.getByRole('button', { name: 'Elegir a quién' })
  await next().click(still)
  await expect(letter.getByText('Escribe algo primero.')).toBeVisible()
  await expect(letter.getByRole('textbox', { name: 'Texto' })).toBeFocused()
  await letter.getByRole('textbox', { name: 'Saludo' }).fill('A quien lleve el farol:')
  await letter.getByRole('textbox', { name: 'Texto' }).fill('Baja con la marea muerta.\n\nSolo.')
  await letter.getByRole('textbox', { name: 'Firma' }).fill('El farero')
  await audit(page, '.show-compose')
  // The text is the same on another paper, and each one remembers the rest.
  await letter.getByRole('radio', { name: 'Nota' }).check({ force: true })
  await expect(letter.getByRole('textbox')).toHaveCount(1)
  await expect(letter.getByRole('textbox', { name: 'Texto' })).toHaveValue(/^Baja con/)
  await letter.getByRole('radio', { name: 'Carta' }).check({ force: true })
  await page.keyboard.press('Escape')
  await expect(letter).toHaveCount(0)

  await page.reload()
  letter = await write(page)
  await expect(letter.getByRole('textbox', { name: 'Saludo' })).toHaveValue(
    'A quien lleve el farol:',
  )
  if (page.viewportSize()!.width < 768) {
    await letter.getByRole('button', { name: 'Ver cómo queda' }).click()
    const look = page.locator('.shown-content')
    await expect(look.getByText('El farero')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(look).toHaveCount(0)
  } else await expect(letter.locator('.show-seen-as').getByText('El farero')).toBeVisible()
  await expect(letter).toBeVisible()
  await next().click()
  await settled(page)
  shows.fail('show_to_table', { message: 'Too many requests', status: 400 })
  await action(page).click()
  await expect(sheet(page).getByRole('alert')).toContainText('Espera un minuto.')
  await page.keyboard.press('Escape')
  await expect(next()).toBeFocused()
  await expect(letter.getByRole('textbox', { name: 'Texto' })).toHaveValue(/^Baja con/)
  await next().click()
  await settled(page)
  await action(page).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent(shows).at(-1)!.what).toMatchObject({
    kind: 'letter',
    full_path: null,
    content: {
      greeting: 'A quien lleve el farol:',
      body: 'Baja con la marea muerta.\n\nSolo.',
      signature: 'El farero',
    },
  })
  await settled(page)
  // Shown, it goes.
  letter = await write(page)
  await expect(letter.getByRole('textbox', { name: 'Texto' })).toHaveValue('')
})

test('RYT-266 a poster with a picture of the Album, and a text over its limit', async ({
  page,
}) => {
  const { shows } = await dm(page)
  const poster = await write(page, 'Cartel')
  await expect(poster.getByRole('textbox', { name: 'Título' })).toHaveValue('Se busca')
  await poster.getByRole('button', { name: 'Del Álbum' }).click()
  const picker = page.getByRole('dialog', { name: 'Del Álbum' })
  await picker.getByRole('button', { name: 'The tower at dawn' }).click()
  await expect(picker).toHaveCount(0)
  await expect(poster.locator('.show-poster-chosen img')).toBeVisible()
  // With one chosen there are two things to do with it; where from comes back with "Cambiar".
  await expect(poster.getByRole('button', { name: 'Del Álbum' })).toHaveCount(0)
  await poster.getByRole('button', { name: 'Cambiar', exact: true }).click()
  await expect(poster.getByRole('button', { name: 'Del Álbum' })).toBeVisible()
  await poster.getByRole('button', { name: 'Cambiar', exact: true }).click()
  await expect(poster.getByRole('textbox', { name: 'Quién' })).toHaveAttribute(
    'placeholder',
    'al farero',
  )
  await poster.getByRole('textbox', { name: 'Recompensa' }).fill('5'.repeat(41))
  await expect(poster.getByText('41 de 40')).toBeVisible()
  await poster.getByRole('button', { name: 'Elegir a quién' }).click()
  await expect(poster.getByText('Es demasiado largo.')).toBeVisible()
  await expect(poster.getByRole('textbox', { name: 'Recompensa' })).toBeFocused()
  await poster.getByRole('textbox', { name: 'Recompensa' }).fill('50 po')
  await shot(page, 'compose-poster')
  await poster.getByRole('button', { name: 'Elegir a quién' }).click()
  await settled(page)
  await action(page).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(sent(shows)[0]!.what).toMatchObject({
    kind: 'poster',
    content: { title: 'Se busca', reward: '50 po' },
    full_path: expect.stringMatching(/full[.]webp$/),
  })
})

test('RYT-266 a former one is shown again with its own words and file', async ({ page }) => {
  const { shows } = await dm(page)
  const id = shows.put({ kind: 'picture', label: 'Ahogado', ended: true, minutesAgo: 90 })
  await page.goto(`${album}?shown`)
  await page.getByRole('button', { name: /^Ahogado/ }).click()
  const again = page.getByRole('button', { name: 'Mostrar otra vez' })
  await again.click()
  // It goes as it went: its title is read, not written.
  await expect(sheet(page).getByText('El faro, desde la barca')).toBeVisible()
  await expect(sheet(page).getByRole('textbox')).toHaveCount(0)
  await settled(page)
  await shot(page, 'send-again')
  await action(page).click()
  await expect(said(page)).toHaveText('Mostrado a Arin, Bea y Cato')
  // The curtain it was asked from stays, with the keyboard where it was.
  await expect(again).toBeFocused()
  expect(sent(shows)[0]!.what).toEqual({ again: id })
  expect(shows.copies).toHaveLength(0)
})

test('RYT-266 the picture of a poster outlives its address', async ({ page }) => {
  const { shows } = await dm(page)
  const poster = await write(page, 'Cartel')
  await poster.getByRole('button', { name: 'Del Álbum' }).click()
  await page
    .getByRole('dialog', { name: 'Del Álbum' })
    .getByRole('button', { name: 'The tower at dawn' })
    .click()
  const chosen = poster.locator('.show-poster-chosen img')
  await expect(chosen).toBeVisible()
  const old = (await chosen.getAttribute('src'))!
  // An hour later the address it came with answers nothing; a new one does.
  await page.route('**/object/sign/chronicle-pictures/**', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ signedURL: '/object/public-test/chronicle/tower.svg?token=later' }),
    }),
  )
  await chosen.evaluate((image) => image.dispatchEvent(new Event('error')))
  await expect(chosen).toBeVisible()
  await expect(chosen).not.toHaveAttribute('src', old)
  await expect(poster.getByText('Esta foto no se puede abrir.')).toHaveCount(0)
  // With none to draw it, it is still the one that was chosen.
  await chosen.evaluate((image) => image.dispatchEvent(new Event('error')))
  await expect(chosen).toHaveCount(0)
  await expect(poster.getByRole('button', { name: 'Quitar', exact: true })).toBeVisible()
  await poster.getByRole('button', { name: 'Elegir a quién' }).click()
  await settled(page)
  await action(page).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(shows.copies[0]!.from.bucket).toBe('chronicle-pictures')
  expect(sent(shows)[0]!.what.full_path).not.toBeNull()
})

test('RYT-266 a stop without an answer says so and can be tried again', async ({ page }, info) => {
  test.skip(info.project.name !== 'identity-mobile', 'it takes as long as the app waits')
  const { shows } = await dm(page)
  shows.put({ kind: 'note' })
  await page.goto(`${home}/party`)
  shows.delay('stop_showing', 40_000)
  await expect(strip(page)).toBeVisible()
  await settled(page)
  await strip(page).getByRole('button', { name: 'Dejar de mostrar' }).click()
  await expect(strip(page).getByRole('alert')).toHaveText('No se ha podido quitar.', {
    timeout: 20_000,
  })
  shows.delay('stop_showing', 0)
  await strip(page).getByRole('button', { name: 'Reintentar' }).click()
  await expect(strip(page)).toHaveCount(0)
})

test('RYT-266 the strip says who has opened it and stops it on every phone', async ({ page }) => {
  const { shows, signal } = await dm(page)
  const id = shows.put({ kind: 'picture', label: 'Ahogado', opened: [peerId] })
  await page.goto(`${home}/party`)
  await expect(strip(page)).toContainText('Ahogado')
  const people = page.locator('.show-seen li')
  await expect(people).toHaveText(['ArinSin abrir', 'BeaAbierto', 'CatoSin abrir'])
  shows.open(id, playerId)
  shows.open(id, hiddenPeerId)
  await signal()
  await expect(people.first()).toContainText('Abierto')
  // Said once, and together.
  await expect(page.getByText('Arin y Cato lo han abierto')).toBeAttached()
  const stop = strip(page).getByRole('button', { name: 'Dejar de mostrar' })
  shows.fail('stop_showing')
  await settled(page)
  await stop.click()
  await expect(strip(page).getByRole('alert')).toHaveText('No se ha podido quitar.')
  await strip(page).getByRole('button', { name: 'Reintentar' }).click()
  await expect(strip(page)).toHaveCount(0)
  await expect(said(page)).toHaveText('Ya no se muestra')
  // The keyboard is on the page, never on its body.
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest('#main-content') !== null))
    .toBe(true)
  expect(shows.sent('stop_showing').map(({ body }) => body.target_show)).toEqual([id, id])
})

/** Four more Players at the table: seven in all. */
function crowd(shows: ShowServer) {
  const more = ['Ilse', 'Tomás', 'Bruna', 'Maximiliano de Robles'].map((name, at) => ({
    name,
    user_id: `10000000-0000-4000-8000-0000000000a${at}`,
    id: `40000000-0000-4000-8000-0000000000a${at}`,
  }))
  const { handle } = shows
  shows.handle = (method, body, world) =>
    handle(method, body, {
      ...world,
      members: [...world.members, ...more.map(({ user_id }) => ({ user_id, role: 'player' }))],
      characters: [...world.characters, ...more.map((one) => ({ ...one, is_active: true }))],
    })
  return more
}

test('RYT-266 a note for one of seven, and the row that stays says how many', async ({ page }) => {
  const { shows } = await dm(page)
  const [ilse] = crowd(shows)
  await fromAlbum(page)
  await expect(action(page)).toHaveText('Mostrar a los 7')
  await sheet(page).getByRole('button', { name: 'Ninguno' }).click()
  await expect(sheet(page).getByRole('checkbox', { checked: true })).toHaveCount(0)
  await sheet(page).getByRole('button', { name: 'Todos' }).click()
  await expect(action(page)).toHaveText('Mostrar a los 7')
  await sheet(page).getByRole('button', { name: 'Ninguno' }).click()
  await sheet(page).getByText('Ilse').click()
  await expect(action(page)).toHaveText('Mostrar solo a Ilse')
  // No name is broken in the middle of a word.
  expect(
    await sheet(page)
      .locator('.show-face-name')
      .evaluateAll((names) =>
        names.flatMap((name) => {
          const text = name.firstChild!
          return [...text.textContent!.matchAll(/\S+/g)]
            .filter(({ 0: word, index }) => {
              const range = document.createRange()
              range.setStart(text, index)
              range.setEnd(text, index + word.length)
              // One cut with "…" has two pieces, on the same line.
              const lines = [...range.getClientRects()].map(({ top }) => Math.round(top))
              return new Set(lines).size > 1
            })
            .map(([word]) => word)
        }),
      ),
  ).toEqual([])
  await audit(page, '.show-sheet')
  await shot(page, 'send-seven')
  await action(page).click()
  await expect(sheet(page)).toHaveCount(0)
  expect(sent(shows)[0]!.people).toEqual([ilse!.user_id])
  await settled(page)

  shows.stop()
  shows.put({ kind: 'letter' })
  await page.goto(`${home}/party`)
  await expect(strip(page)).toContainText('0/7')
  await expect(strip(page)).toContainText('Lo han abierto 0 de 7')
  await expect(page.locator('.show-strip-faces')).toHaveCount(0)
  await expect(page.locator('.show-count svg')).toHaveCount(0)
  await shot(page, 'strip-seven')
  await strip(page).getByRole('button', { name: /Ver$/ }).click()
  await expect(page.getByRole('dialog').locator('.show-seen li')).toHaveCount(7)
})

test('RYT-266 for two it says how many, the faces say who, and all have a tick', async ({
  page,
}) => {
  const { shows, signal } = await dm(page)
  const id = shows.put({ kind: 'letter', people: [playerId, peerId], opened: [playerId] })
  await page.goto(`${home}/party`)
  await expect(strip(page)).toContainText('Carta, solo a 2')
  await expect(page.locator('.show-seen li')).toHaveCount(2)
  const stop = (await strip(page).getByRole('button', { name: 'Dejar de mostrar' }).boundingBox())!
  if (page.viewportSize()!.width < 768) {
    await expect(strip(page)).toContainText('1/2')
    await expect(page.locator('.show-count svg')).toHaveCount(0)
    const look = (await strip(page).getByRole('button', { name: /Ver$/ }).boundingBox())!
    expect(stop.x - look.x - look.width).toBeGreaterThanOrEqual(20)
    shows.open(id, peerId)
    await signal()
    await expect(page.locator('.show-count svg')).toHaveCount(1)
  }
  // One row on both, whatever the names.
  expect((await strip(page).boundingBox())!.height).toBeLessThanOrEqual(66)
  await shot(page, 'strip-two-people')
})

test('RYT-266 what was stopped can be shown again to the same people, for a moment', async ({
  page,
}) => {
  const { shows, signal } = await dm(page)
  const id = shows.put({ kind: 'note', people: [playerId], keep: false })
  await page.goto(`${home}/party`)
  await expect(strip(page)).toBeVisible()
  await settled(page)
  await strip(page).getByRole('button', { name: 'Dejar de mostrar' }).click()
  const undo = notice(page).getByRole('button', { name: 'Deshacer' })
  await expect(notice(page)).toContainText('Ya no se muestra')
  // It comes still: a press meant for what was there does nothing.
  await undo.click(still)
  await expect(undo).not.toHaveAttribute('aria-disabled')
  expect(sent(shows)).toHaveLength(0)
  await audit(page, '.show-notice')
  await shot(page, 'undo')
  await undo.click()
  await expect(strip(page)).toContainText('Nota, solo a Arin')
  await expect(notice(page)).toHaveCount(0)
  expect(sent(shows)).toHaveLength(1)
  expect(sent(shows)[0]).toMatchObject({ what: { again: id }, people: [playerId], keep: false })

  await settled(page)
  // Something else is shown meanwhile, from another device: it can no longer be put in its place.
  await strip(page).getByRole('button', { name: 'Dejar de mostrar' }).click()
  await expect(undo).toBeVisible()
  shows.put({ kind: 'letter', people: [playerId] })
  await signal()
  await expect(strip(page)).toContainText('Carta, solo a Arin')
  await undo.click({ ...still, timeout: 1000 }).catch(() => undefined)
  await expect(notice(page)).toHaveCount(0)
  expect(sent(shows)).toHaveLength(1)
})

test('RYT-266 what was for everybody has no way back over a note shown apart', async ({ page }) => {
  const { shows } = await dm(page)
  shows.put({ kind: 'letter' })
  shows.put({ kind: 'note', people: [playerId] })
  await page.goto(`${home}/party`)
  await strip(page).getByRole('button', { name: /Ver$/ }).click()
  const list = page.getByRole('dialog', { name: 'Mostrando' })
  await settled(page)
  await list.getByRole('button', { name: /^Dejar de mostrar: Carta/ }).click()
  await expect(list.getByRole('listitem').filter({ hasText: 'Carta' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Deshacer' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  // The note of one stays, and has a way back of its own.
  await expect(strip(page)).toContainText('Nota, solo a Arin')
  await settled(page)
  await strip(page).getByRole('button', { name: 'Dejar de mostrar' }).click()
  await expect(notice(page).getByRole('button', { name: 'Deshacer' })).toBeVisible()
  expect(sent(shows)).toHaveLength(0)
})

test('RYT-266 the undo goes by itself, and a late press lands on nothing', async ({ page }) => {
  const { shows } = await dm(page)
  shows.put({ kind: 'note' })
  await page.goto(`${home}/party`)
  await expect(strip(page)).toBeVisible()
  await settled(page)
  await strip(page).getByRole('button', { name: 'Dejar de mostrar' }).click()
  await page.mouse.move(5, 700)
  const undo = notice(page).getByRole('button', { name: 'Deshacer' })
  await expect(undo).toBeVisible()
  const { x, y, width, height } = (await undo.boundingBox())!
  const at = { x: x + width / 2, y: y + height / 2 }
  // Under the finger, it waits.
  await page.mouse.move(at.x, at.y)
  await page.waitForTimeout(9000)
  await expect(undo).toBeVisible()
  await page.mouse.move(5, 700)
  // It lasts less than the half second a locator waits between two looks.
  await page.waitForFunction(() => document.querySelector('.show-notice[data-phase="going"]'))
  expect(
    await page.evaluate(
      ({ x, y }) => document.elementFromPoint(x, y)?.closest('.show-notice') !== null,
      at,
    ),
  ).toBe(true)
  await page.mouse.click(at.x, at.y)
  await expect(notice(page)).toHaveCount(0)
  expect(sent(shows)).toHaveLength(0)
  await expect(page).toHaveURL(/\/party$/)
})

test('RYT-266 stopped from the picture itself, its button comes back', async ({ page }) => {
  const { shows } = await dm(page)
  await fromAlbum(page)
  await action(page).click()
  const here = page.locator('.show-here')
  await expect(here).toBeVisible()
  // Another picture of the Album is not the one that is being shown.
  await page.keyboard.press('ArrowRight')
  await expect(here).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Mostrar', exact: true })).toBeVisible()
  await page.keyboard.press('ArrowLeft')
  await settled(page)
  await here.getByRole('button', { name: 'Dejar de mostrar' }).click()
  await expect(page.getByRole('button', { name: 'Mostrar', exact: true })).toBeFocused()
  await expect(notice(page).getByRole('button', { name: 'Deshacer' })).toBeVisible()
  await shot(page, 'viewer-stopped')
  expect(shows.sent('stop_showing')).toHaveLength(1)
})

test('RYT-266 with large text a tablet writes as a phone does', async ({ page }, info) => {
  test.skip(info.project.name !== 'identity-tablet', 'a tablet')
  await dm(page)
  await page.addInitScript(() => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style')
      style.textContent = 'html { font-size: 150% !important; }'
      document.head.append(style)
    })
  })
  const poster = await write(page, 'Cartel')
  await expect(poster.locator('.show-seen-as')).toHaveCount(0)
  await expect(poster.getByRole('button', { name: 'Ver cómo queda' })).toBeVisible()
  await expect(poster.getByRole('button', { name: 'De este dispositivo' })).toBeVisible()
  await audit(page, '.show-compose')
  await shot(page, 'compose-150')
})

test('RYT-266 two things at once are stopped one by one', async ({ page }) => {
  const { shows } = await dm(page)
  shows.put({ kind: 'note', people: [playerId] })
  shows.put({ kind: 'letter', people: [peerId] })
  await page.goto(home)
  await expect(strip(page)).toContainText('Mostrando 2 cosas')
  await strip(page).getByRole('button', { name: /Ver$/ }).click()
  const list = page.getByRole('dialog', { name: 'Mostrando' })
  await expect(list.getByText('Nota, solo a Arin')).toBeVisible()
  await audit(page, '.show-sheet')
  await shot(page, 'strip-several')
  await settled(page)
  await list.getByRole('button', { name: 'Dejar de mostrar: Carta, solo a Bea' }).click()
  await expect(list.getByRole('listitem').filter({ hasText: 'Carta' })).toHaveCount(0)
  await expect(list.getByText('Nota, solo a Arin')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(strip(page)).toContainText('Nota, solo a Arin')
})

test('RYT-266 on a fight the strip is the same for everybody, for some and for several', async ({
  page,
}) => {
  const server = combatServer()
  const { shows, signal } = await dm(page, {}, () => server.install(page))
  const look = async (word?: string) => {
    await expect(strip(page)).toContainText(word ?? 'Mostrando algo')
    const { width, height } = (await strip(page).boundingBox())!
    return { html: await strip(page).evaluate((node) => node.outerHTML), width, height }
  }
  shows.put({ kind: 'note', people: [playerId], opened: [playerId] })
  await page.goto(`${home}/combat`)
  const some = await look()
  for (const word of ['Nota', 'Arin', 'Abierto', '1/1']) expect(some.html).not.toContain(word)
  await expect(page.locator('.show-strip-faces')).toHaveCount(0)
  await shot(page, 'strip-fight-some')
  // Behind "Ver", all of it.
  await strip(page).getByRole('button', { name: /Ver$/ }).click()
  await expect(page.getByRole('dialog').getByText('Nota, solo a Arin')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  shows.put({ kind: 'picture', label: 'Ahogado', opened: [peerId] })
  await page.reload()
  const all = await look()
  await shot(page, 'strip-fight-all')
  shows.put({ kind: 'letter', people: [playerId] })
  await page.reload()
  const several = await look()
  expect(all).toEqual(some)
  expect(several).toEqual(some)
  // An opening is not said there either, whoever it is of.
  shows.open(shows.put({ kind: 'note' }), playerId)
  await signal()
  await page.waitForTimeout(600)
  await expect(page.getByText('lo ha abierto')).toHaveCount(0)
  // With several, the same button asks which.
  shows.put({ kind: 'letter', people: [playerId] })
  await page.reload()
  await look()
  await settled(page)
  await strip(page).getByRole('button', { name: 'Dejar de mostrar' }).click()
  await expect(page.getByRole('dialog').getByRole('listitem').first()).toBeVisible()
  expect(shows.sent('stop_showing')).toHaveLength(0)
  await page.goto(`${home}/party`)
  await look('Mostrando 2 cosas')
})

test('RYT-266 a press on its way does not stop what has just taken its place', async ({ page }) => {
  const { shows, signal } = await dm(page)
  shows.put({ kind: 'note' })
  await page.goto(`${home}/party`)
  const stop = strip(page).getByRole('button', { name: 'Dejar de mostrar' })
  const { x, y, width, height } = (await stop.boundingBox())!
  const letter = shows.put({ kind: 'letter' })
  await signal()
  await page.waitForFunction(() =>
    document.querySelector('.show-strip-words')?.textContent?.includes('Carta'),
  )
  await page.mouse.click(x + width / 2, y + height / 2)
  await settled(page)
  expect(shows.sent('stop_showing')).toHaveLength(0)
  await expect(strip(page)).toContainText('Carta')
  await stop.click()
  await expect(strip(page)).toHaveCount(0)
  expect(shows.sent('stop_showing').map(({ body }) => body.target_show)).toEqual([letter])
})

/** Stops what the strip shows and undoes it. */
async function stopAndUndo(page: Page) {
  await expect(strip(page)).toBeVisible()
  await settled(page)
  await strip(page).getByRole('button', { name: 'Dejar de mostrar' }).click()
  const undo = notice(page).getByRole('button', { name: 'Deshacer' })
  await expect(undo).not.toHaveAttribute('aria-disabled')
  await undo.click()
  await expect(notice(page)).toHaveCount(0)
  await expect(strip(page)).toBeVisible()
}

test('RYT-266 shown again after an undo it is once in "Mostrado"', async ({ page }) => {
  const { shows } = await dm(page)
  const former = shows.put({ kind: 'note', people: [playerId, peerId] })
  await page.goto(`${home}/party`)
  await stopAndUndo(page)
  await expect
    .poll(() => shows.sent('remove_shown').map(({ body }) => body.target_show))
    .toEqual([former])
  await expect(strip(page)).toContainText('Nota, solo a 2')
  await page.goto(`${album}?shown`)
  await expect(page.locator('[data-shown]')).toHaveCount(1)
})

test('RYT-266 the former stays when somebody who keeps it was not given the new one', async ({
  page,
}) => {
  const { shows } = await dm(page)
  shows.put({ kind: 'note', people: [playerId, peerId] })
  // Bea goes on to something else, which ends before the note does.
  const other = shows.put({ kind: 'letter', people: [peerId] })
  shows.stop(other)
  await page.goto(`${home}/party`)
  await stopAndUndo(page)
  expect(sent(shows)[0]!.people).toEqual([playerId])
  await expect.poll(() => shows.sent('list_shown').length).toBeGreaterThan(0)
  await page.waitForTimeout(500)
  expect(shows.sent('remove_shown')).toHaveLength(0)
})

test('RYT-266 a former one that cannot be taken away is not told', async ({ page }) => {
  const { shows } = await dm(page)
  shows.put({ kind: 'note' })
  shows.fail('remove_shown')
  await page.goto(`${home}/party`)
  await stopAndUndo(page)
  await expect.poll(() => shows.sent('remove_shown').length).toBe(1)
  await page.waitForTimeout(500)
  await expect(page.getByText('No se ha podido quitar.')).toHaveCount(0)
  await expect(strip(page)).toContainText('Nota')
})

test('RYT-266 with large text the notice is under the header, and on a narrow phone the count is whole', async ({
  page,
}, info) => {
  const { shows } = await dm(page)
  shows.put({ kind: 'letter', opened: [playerId] })
  if (info.project.name === 'identity-mobile') {
    for (const width of [320, 335, 349, 375]) {
      await page.setViewportSize({ width, height: 740 })
      await page.goto(`${home}/party`)
      const words = strip(page).locator('.show-strip-words')
      await expect(words).toContainText('1/3')
      expect(await words.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)
      if (width === 320) await shot(page, 'strip')
    }
    return
  }
  await page.goto(`${home}/party`)
  await page.addStyleTag({ content: 'html { font-size: 150% !important; }' })
  await expect(strip(page)).toBeVisible()
  await settled(page)
  await strip(page).getByRole('button', { name: 'Dejar de mostrar' }).click()
  await expect(notice(page)).toBeVisible()
  const header = (await page.locator('.app-header').boundingBox())!
  expect((await notice(page).boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height)
  await shot(page, 'undo-150')
})

test('RYT-266 lying down the strip takes one row', async ({ page }, info) => {
  test.skip(info.project.name !== 'identity-mobile', 'a phone on its side')
  const { shows } = await dm(page)
  shows.put({ kind: 'picture', label: 'Ahogado', opened: [peerId] })
  await page.setViewportSize({ width: 844, height: 390 })
  await page.goto(`${home}/party`)
  await expect(strip(page)).toContainText('Ahogado')
  await expect(strip(page)).toContainText('Lo han abierto 1 de 3')
  expect((await strip(page).boundingBox())!.height).toBeLessThanOrEqual(56)
  await shot(page, 'strip-lying')
})

test('RYT-266 at 150% nothing is cut, and the action is always in sight', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'identity-mobile', 'phone only')
  const { shows } = await dm(page)
  const larger = () => page.addStyleTag({ content: 'html { font-size: 150% !important; }' })
  await page.goto(album)
  await larger()
  await tile(page).click()
  await page.getByRole('button', { name: 'Mostrar', exact: true }).click()
  await settled(page)
  await audit(page, '.show-sheet')
  await expect(action(page)).toBeInViewport({ ratio: 1 })
  await shot(page, 'send-150')
  await action(page).click()
  await expect(sheet(page)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(strip(page)).toBeVisible()
  await audit(page, '.show-strip')
  await shot(page, 'strip-150')
  await page.goto(home)
  await larger()
  await page.getByRole('button', { name: 'Mostrar', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Carta' })).toBeVisible()
  await settled(page)
  await audit(page, '.show-sheet')
  await shot(page, 'choose-150')
  await page.getByRole('button', { name: 'Carta' }).click()
  await expect(page.getByRole('dialog', { name: 'Escribir algo' })).toBeVisible()
  await audit(page, '.show-compose')
  await shot(page, 'compose-150')
  expect(sent(shows)).toHaveLength(1)
})

test('RYT-266 the search opens it, and nobody but the DM is offered it', async ({ page }) => {
  const { shows } = await dm(page)
  shows.put({ kind: 'note' })
  await page.goto(`${album}?do=show`)
  await expect(page.getByRole('dialog', { name: 'Mostrar', exact: true })).toBeVisible()
  await expect(page).not.toHaveURL(/do=show/)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(strip(page)).toBeVisible()
  await enterPlayerView(page)
  await expect(strip(page)).toHaveCount(0)
  await tile(page).click()
  await expect(page.locator('.chr-viewer')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Mostrar', exact: true })).toHaveCount(0)

  const player = await page.context().newPage()
  await identityFixture(player, { player: true, party: true, modules: ['party', 'chronicles'] })
  await chronicleServer({ album: true }).install(player)
  await showingFixture(player)
  await player.goto(`${album}?do=show`)
  await tile(player).click()
  await expect(player.locator('.chr-viewer')).toBeVisible()
  await expect(player.getByRole('button', { name: 'Mostrar', exact: true })).toHaveCount(0)
  await expect(player.getByRole('dialog', { name: 'Mostrar', exact: true })).toHaveCount(0)
})
