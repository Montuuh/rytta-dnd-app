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
const said = (page: Page) => page.locator('.show-said')
/** A press right after the sheet opens may be the second of a double tap, and is not heard. */
const settled = (page: Page) => page.waitForTimeout(450)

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
  await settled(page)
  await page.getByRole('dialog', { name: 'Mostrar' }).getByRole('button', { name: paper }).click()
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
    await dialog.getByRole('button', { name: es ? 'Mostrar a los 3' : 'Show all 3' }).click()
    await expect(dialog).toHaveCount(0)
    await expect(said(page)).toHaveText(
      es ? 'Mostrado a Arin, Bea y Cato' : 'Shown to Arin, Bea, and Cato',
    )
    // What it was shown from is still there, with the keyboard where it was.
    await expect(open).toBeFocused()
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
  // Giving is still what the sheet is for.
  const ground = (name: string) =>
    actions
      .getByRole('button', { name, exact: true })
      .evaluate((button) => getComputedStyle(button).backgroundColor)
  expect(await ground('Mostrar')).toBe('rgba(0, 0, 0, 0)')
  expect(await ground('Dar')).not.toBe('rgba(0, 0, 0, 0)')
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

/** A JPEG as a phone writes it: 64 × 48, with its GPS position and the model in EXIF. */
async function photoWithPlace(page: Page) {
  const plain = Buffer.from(
    await page.evaluate(() => {
      const canvas = document.createElement('canvas')
      canvas.width = 640
      canvas.height = 480
      const context = canvas.getContext('2d')!
      context.fillStyle = '#6a7f52'
      context.fillRect(0, 0, 640, 480)
      context.fillStyle = '#e2b04a'
      context.fillRect(180, 120, 200, 200)
      return canvas.toDataURL('image/jpeg', 0.9).split(',')[1]!
    }),
    'base64',
  )
  // TIFF, little endian: IFD0 with Make and the GPS pointer; the GPS IFD with N, W and both angles.
  const tiff = Buffer.alloc(160)
  tiff.write('II', 0, 'latin1')
  tiff.writeUInt16LE(42, 2)
  tiff.writeUInt32LE(8, 4)
  const entry = (at: number, tag: number, type: number, count: number, value: number | string) => {
    tiff.writeUInt16LE(tag, at)
    tiff.writeUInt16LE(type, at + 2)
    tiff.writeUInt32LE(count, at + 4)
    if (typeof value === 'string') tiff.write(value, at + 8, 'latin1')
    else tiff.writeUInt32LE(value, at + 8)
  }
  tiff.writeUInt16LE(2, 8)
  entry(10, 0x010f, 2, 10, 98)
  entry(22, 0x8825, 4, 1, 38)
  tiff.writeUInt16LE(4, 38)
  entry(40, 1, 2, 2, 'N\0')
  entry(52, 2, 5, 3, 108)
  entry(64, 3, 2, 2, 'W\0')
  entry(76, 4, 5, 3, 132)
  tiff.write('RyttaPhone', 98, 'latin1')
  for (const [at, parts] of [
    [108, [43, 1, 21, 1, 4242, 100]],
    [132, [8, 1, 24, 1, 2424, 100]],
  ] as const)
    parts.forEach((part, step) => tiff.writeUInt32LE(part, at + step * 4))
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff])
  const head = Buffer.from([0xff, 0xe1, 0, 0])
  head.writeUInt16BE(body.length + 2, 2)
  return Buffer.concat([plain.subarray(0, 2), head, body, plain.subarray(2)])
}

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
    for (const trace of ['Exif', 'EXIF', 'RyttaPhone', 'GPS', 'II*\0'])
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
  await stop.click()
  await expect(strip(page).getByRole('alert')).toHaveText('No se ha podido quitar.')
  await strip(page).getByRole('button', { name: 'Reintentar' }).click()
  await expect(strip(page)).toHaveCount(0)
  await expect(page.getByText('Ya no se muestra')).toBeAttached()
  // The keyboard is on the page, never on its body.
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.closest('#main-content') !== null))
    .toBe(true)
  expect(shows.sent('stop_showing').map(({ body }) => body.target_show)).toEqual([id, id])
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

test('RYT-266 on a fight the strip never says what is only for some', async ({ page }) => {
  const server = combatServer()
  const { shows } = await dm(page, {}, () => server.install(page))
  shows.put({ kind: 'note', people: [playerId], opened: [playerId] })
  await page.goto(`${home}/combat`)
  await expect(strip(page)).toContainText('Mostrando algo')
  for (const word of ['Nota', 'Arin', 'Abierto', '1/1'])
    await expect(strip(page)).not.toContainText(word)
  await expect(strip(page).getByRole('button', { name: 'Dejar de mostrar' })).toBeVisible()
  await expect(page.locator('.show-strip-faces')).toHaveCount(0)
  await shot(page, 'strip-fight-some')
  await strip(page).getByRole('button', { name: /Ver$/ }).click()
  await expect(page.getByRole('dialog').getByText('Nota, solo a Arin')).toBeVisible()
  await page.keyboard.press('Escape')
  // For everybody it reads as everywhere, but for the name the DM gives it.
  shows.put({ kind: 'picture', label: 'Ahogado', content: { title: '', alt: '' } })
  await page.reload()
  await expect(strip(page)).toContainText('Imagen')
  await expect(strip(page)).not.toContainText('Ahogado')
  await page.goto(`${home}/party`)
  await expect(strip(page)).toContainText('Ahogado')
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
