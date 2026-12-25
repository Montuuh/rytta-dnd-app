import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture, peerId, playerId } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { coverCampaign } from './fixtures/chronicles-cover.ts'
import {
  andyId,
  andyPictureId,
  celiaId,
  chronicleServer,
  courtAlbumId,
  dungeonId,
  towerId,
} from './fixtures/chronicles.ts'

import { enterPlayerView } from './fixtures/player-view.ts'
import { showingFixture, type ShowServer } from './fixtures/showing.ts'

/** Evidence of an overlay waits for its opening transition; plain runs skip the wait. */
const settled = (page: Page) =>
  process.env.RYT_CAPTURE ? page.waitForTimeout(400) : Promise.resolve()

// RYT-009: the Crónicas album. Rolls per episode in a contact sheet, instant uploads with
// progress and retry, the full-screen viewer with details, removal to Removed with Undo, named
// albums, DM-only pictures and portraits on the cast.
const phone = (name: string) => name.endsWith('mobile')
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8UaHBgA0wYRUdtBIAHicBeAYWg8oAAAAASUVORK5CYII=',
  'base64',
)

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
  await expectTouchTargets(page.locator(scope).first(), 'button:visible, a:visible')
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

const album = `./campaign/${campaignId}/chronicles/album`
const player = { player: true, modules: ['party', 'chronicles'] }

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-009 a Player browses the rolls and files a picture in the viewer (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    await prefer(page, language, theme)
    await identityFixture(page, player)
    const server = chronicleServer({ album: true })
    await server.install(page)
    await page.goto(album)
    const tabs = page.getByRole('tablist', { name: es ? 'Álbumes' : 'Albums' })
    await expect(tabs.getByRole('tab', { name: es ? /^Rollos/ : /^Rolls/ })).toHaveAttribute(
      'aria-selected',
      'true',
    )
    await expect(tabs.getByRole('tab', { name: /Varn’s court/ })).toBeVisible()
    // One roll per episode, newest first; the DM-only picture never reaches a Player.
    const rolls = page.locator('.chr-roll')
    await expect(rolls.first()).toContainText('The tower of Varn')
    await expect(rolls.nth(1)).toContainText('The Leviathan')
    await expect(page.locator(`[data-picture="${dungeonId}"]`)).toHaveCount(0)
    await expect(page.locator('.chr-tile img').first()).toBeVisible()
    await audit(page)
    await capture(page, info.outputPath(`chronicles-album-${language}-${theme}.png`))

    // The viewer: full screen, keys move along the list, details edit in place.
    await page.locator(`[data-picture="${towerId}"]`).click()
    const viewer = page.getByRole('dialog', { name: 'The tower at dawn' })
    await expect(viewer).toBeVisible()
    await expect(viewer.getByText(es ? '1 de 4' : '1 of 4')).toBeVisible()
    if (phone(info.project.name))
      await viewer.getByRole('button', { name: es ? 'Detalles' : 'Details' }).click()
    const details = phone(info.project.name) ? page.locator('.chr-sheet') : viewer
    const caption = details.getByRole('textbox', { name: es ? 'Pie de foto' : 'Caption' })
    await caption.fill('The tower at dawn, from the boat')
    await caption.blur()
    await expect
      .poll(() => server.pictures().find((p) => p.id === towerId)?.caption)
      .toBe('The tower at dawn, from the boat')
    // People are found by alias.
    const people = details.getByRole('combobox', {
      name: es ? 'Añadir a alguien a la foto' : 'Add someone to the picture',
    })
    await people.fill('isol')
    await page.getByRole('option', { name: 'Celia' }).click()
    await expect
      .poll(() => server.pictures().find((p) => p.id === towerId)?.people)
      .toEqual([andyId, celiaId])
    // The search clears once someone is added.
    await expect(people).toHaveValue('')
    await capture(page, info.outputPath(`chronicles-details-${language}-${theme}.png`))
    if (phone(info.project.name)) {
      await details.getByRole('button', { name: es ? 'Cerrar' : 'Close' }).click()
      await expect(details).toBeHidden()
    }
    await audit(page, '.chr-viewer')
    await capture(page, info.outputPath(`chronicles-viewer-${language}-${theme}.png`))
    const frame = page.locator('.chr-viewer')
    await frame.getByRole('button', { name: es ? 'Foto siguiente' : 'Next picture' }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(frame.getByText(es ? '2 de 4' : '2 of 4')).toBeVisible()
    await page.keyboard.press('ArrowLeft')
    await expect(frame.getByText(es ? '1 de 4' : '1 of 4')).toBeVisible()
    await frame
      .getByRole('button', { name: es ? 'Cerrar' : 'Close' })
      .first()
      .click()
    await expect(frame).toBeHidden()
    // Focus goes back to the tile that opened the picture.
    await expect(page.locator(`[data-picture="${towerId}"]`)).toBeFocused()
  })
}

test('RYT-009 pictures go up at once with progress, retry in place and land in a roll', async ({
  page,
}, info) => {
  await identityFixture(page, player)
  const server = chronicleServer({ album: true, uploadFails: 1 })
  await server.install(page)
  await page.goto(album)
  await page.locator('input[type=file]').setInputFiles([
    { name: 'tavern.png', mimeType: 'image/png', buffer: png },
    { name: 'bridge.png', mimeType: 'image/png', buffer: png },
  ])
  // The first send fails and waits in place; the second lands.
  const failed = page.locator('.chr-upload.is-failed')
  await expect(failed).toBeVisible()
  await expect(failed).toContainText('No se subió.')
  await capture(page, info.outputPath('chronicles-upload-failed.png'))
  await failed.getByRole('button', { name: 'Reintentar' }).click()
  await expect(failed).toHaveCount(0)
  // Both landed: the batch sheet files them.
  const sheet = page.getByRole('dialog', { name: '2 fotos subidas' })
  await expect(sheet).toBeVisible()
  await sheet.getByRole('combobox', { name: 'También en' }).click()
  await page.getByRole('option', { name: 'Mapas' }).click()
  await settled(page).then(() => capture(page, info.outputPath('chronicles-batch.png')))
  await sheet.getByRole('button', { name: 'Listo' }).click()
  await expect(sheet).toBeHidden()
  const added = server.calls.filter((c) => c.method === 'add_chronicle_picture')
  expect(added).toHaveLength(2)
  expect(added[0]!.body.payload).toMatchObject({ episode: 9, dm_only: false })
  await expect.poll(() => server.pictures().filter((p) => p.albums.includes('maps')).length).toBe(4)
  // Two files per picture: the full picture and its thumbnail.
  expect(server.uploads().filter((name) => name.endsWith('/thumb.webp')).length).toBe(2)
  await page.getByRole('tab', { name: /^Mapas/ }).click()
  await expect(page.locator('.chr-contact > li')).toHaveCount(3)
})

test('RYT-009 removing a portrait warns first; Undo and Removed bring it back', async ({
  page,
}, info) => {
  await identityFixture(page, player)
  const server = chronicleServer({ album: true })
  await server.install(page)
  const removeAndyPicture = async () => {
    await page.goto(`${album}?picture=${andyPictureId}`)
    const viewer = page.getByRole('dialog', { name: 'Andy before the duel' })
    await expect(viewer).toBeVisible()
    if (phone(info.project.name)) await viewer.getByRole('button', { name: 'Detalles' }).click()
    const details = phone(info.project.name) ? page.locator('.chr-sheet') : viewer
    await expect(details.getByText('Retrato de Andy.')).toBeVisible()
    await details.getByRole('button', { name: 'Quitar del álbum' }).click()
    const confirm = page.getByRole('dialog', { name: '¿Quitar esta foto?' })
    await expect(confirm).toContainText('Es el retrato de Andy')
    // The arrows stay with the confirm: the picture behind it does not change.
    await page.keyboard.press('ArrowRight')
    await expect(confirm).toBeVisible()
    await expect(viewer).toBeVisible()
    await settled(page).then(() => capture(page, info.outputPath('chronicles-remove-confirm.png')))
    await confirm.getByRole('button', { name: 'Quitar del álbum' }).click()
    // The viewer moves on to the next picture.
    await expect(viewer).toBeHidden()
    await expect(page.locator('.chr-viewer')).toBeVisible()
  }
  await removeAndyPicture()
  await expect(page.getByText('Foto quitada. Pasa 30 días en Quitadas.')).toBeVisible()
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect
    .poll(() => server.pictures().find((p) => p.id === andyPictureId)?.removed_at)
    .toBeNull()
  // Removed again: the card keeps the caption where the portrait was.
  await removeAndyPicture()
  await expect
    .poll(() => server.pictures().find((p) => p.id === andyPictureId)?.removed_at)
    .not.toBeNull()
  await page.goto(`./campaign/${campaignId}/chronicles/cast?person=${andyId}`)
  await expect(page.getByText('Retrato quitado del álbum: «Andy before the duel».')).toBeVisible()
  await page.goto(album)
  await page.getByRole('button', { name: 'Quitadas (1)' }).click()
  await expect(page.locator('#chr-removed')).toContainText('Se borra en 30 días')
  await capture(page, info.outputPath('chronicles-removed.png'))
  await page.locator('#chr-removed').getByRole('button', { name: 'Devolver' }).click()
  await expect(page.getByRole('button', { name: /^Quitadas/ })).toHaveCount(0)
})

test('RYT-260 Back right after removing a picture still removes it, and never leaves it on screen', async ({
  page,
}, info) => {
  await identityFixture(page, player)
  const server = chronicleServer({ album: true })
  await server.install(page)
  for (const wait of [0, 15, 60, 150]) {
    await page.goto(`${album}?picture=${andyPictureId}`)
    const viewer = page.getByRole('dialog', { name: 'Andy before the duel' })
    await expect(viewer).toBeVisible()
    if (phone(info.project.name)) await viewer.getByRole('button', { name: 'Detalles' }).click()
    const details = phone(info.project.name) ? page.locator('.chr-sheet') : viewer
    await details.getByRole('button', { name: 'Quitar del álbum' }).click()
    const confirm = page.getByRole('dialog', { name: '¿Quitar esta foto?' })
    await confirm.getByRole('button', { name: 'Quitar del álbum' }).evaluate((button, wait) => {
      ;(button as HTMLElement).click()
      setTimeout(() => history.back(), wait)
    }, wait)
    const removedAt = () => server.pictures().find((p) => p.id === andyPictureId)?.removed_at
    await expect.poll(removedAt, `Back after ${wait} ms`).not.toBeNull()
    await expect(viewer).toHaveCount(0)
    await page.getByRole('button', { name: 'Deshacer' }).click()
    await expect.poll(removedAt).toBeNull()
  }
})

test('RYT-009 named albums: create, refuse a taken name, delete keeping the pictures', async ({
  page,
}, info) => {
  await identityFixture(page, player)
  const server = chronicleServer({ album: true })
  await server.install(page)
  await page.goto(album)
  await page.getByRole('button', { name: 'Nuevo álbum' }).click()
  const dialog = page.getByRole('dialog', { name: 'Nuevo álbum' })
  await dialog.getByRole('textbox', { name: 'Nombre del álbum' }).fill('varn’s COURT')
  await dialog.getByRole('button', { name: 'Guardar' }).click()
  await expect(dialog.getByText('Ya hay un álbum con este nombre.')).toBeVisible()
  await dialog.getByRole('textbox', { name: 'Nombre del álbum' }).fill('The sea')
  await dialog.getByRole('button', { name: 'Guardar' }).click()
  await expect(page.getByRole('tab', { name: /The sea/ })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('Nada en este álbum todavía.')).toBeVisible()
  // A picture sent into the empty album shows in a roll while it goes up and after.
  await page
    .locator('input[type=file]')
    .setInputFiles([{ name: 'wave.png', mimeType: 'image/png', buffer: png }])
  const sheet = page.getByRole('dialog', { name: '1 foto subida' })
  await expect(sheet).toBeVisible()
  await sheet.getByRole('button', { name: 'Listo' }).click()
  await expect(sheet).toBeHidden()
  await expect(page.locator('.chr-contact > li')).toHaveCount(1)
  await page.getByRole('tab', { name: /Varn’s court/ }).click()
  await page.getByRole('button', { name: 'Álbum Varn’s court: opciones' }).click()
  await page.getByRole('menuitem', { name: /Borrar el álbum/ }).click()
  const drop = page.getByRole('dialog', { name: '¿Borrar «Varn’s court»?' })
  await expect(drop).toContainText('Sus fotos se quedan')
  await settled(page).then(() => capture(page, info.outputPath('chronicles-album-delete.png')))
  await drop.getByRole('button', { name: 'Borrar el álbum' }).click()
  await expect(page.getByRole('tab', { name: /Varn’s court/ })).toHaveCount(0)
  expect(
    server.calls.some(
      (c) => c.method === 'delete_chronicle_album' && c.body.target_album === courtAlbumId,
    ),
  ).toBe(true)
  expect(server.pictures()).toHaveLength(6)
})

test('RYT-009 the DM sees DM-only pictures and uploads hidden from the table', async ({
  page,
}, info) => {
  await identityFixture(page)
  const server = chronicleServer({ dm: true, album: true })
  await server.install(page)
  await page.goto(album)
  const secret = page.locator(`[data-picture="${dungeonId}"]`)
  await expect(secret).toHaveAccessibleName('Under the tower, Solo DM')
  await page.getByRole('switch', { name: 'Subir solo para el DM' }).check()
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'secret.png', mimeType: 'image/png', buffer: png })
  const sheet = page.getByRole('dialog', { name: '1 foto subida' })
  await expect(sheet).toBeVisible()
  expect(
    server.calls.find((c) => c.method === 'add_chronicle_picture')?.body.payload,
  ).toMatchObject({
    dm_only: true,
  })
  await expect(sheet.getByRole('switch', { name: 'Solo DM' })).toBeChecked()
  await sheet.getByRole('button', { name: 'Listo' }).click()
  await audit(page)
  await capture(page, info.outputPath('chronicles-album-dm.png'))
})

test('RYT-009 portraits: the cast shows them, the card changes them and lists the pictures', async ({
  page,
}, info) => {
  await identityFixture(page, player)
  const server = chronicleServer({ album: true })
  await server.install(page)
  await page.goto(`./campaign/${campaignId}/chronicles/cast?person=${andyId}`)
  const cast = page.getByRole('navigation', { name: 'Reparto' })
  await expect(cast.getByRole('button', { name: /^Andy/ }).locator('.chr-mono img')).toBeVisible()
  const card = page.getByRole('article', { name: 'Andy' })
  await expect(card.getByRole('heading', { name: 'En 2 fotos' })).toBeVisible()
  await card.getByRole('button', { name: 'Retrato de Andy: cambiar' }).click()
  expect(await page.getByRole('menuitem', { name: 'Ver la foto' }).getAttribute('href')).toMatch(
    `/chronicles/album?picture=${andyPictureId}`,
  )
  await settled(page).then(() => capture(page, info.outputPath('chronicles-portrait-menu.png')))
  await page.getByRole('menuitem', { name: 'Elegir del álbum' }).click()
  const picker = page.getByRole('dialog', { name: 'Retrato de Andy' })
  await expect(picker.getByRole('button', { name: 'Andy before the duel' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await settled(page).then(() => capture(page, info.outputPath('chronicles-portrait-picker.png')))
  await picker.getByRole('button', { name: 'The tower at dawn' }).click()
  await expect(picker).toBeHidden()
  expect(server.calls.find((c) => c.method === 'set_chronicle_portrait')?.body.target_picture).toBe(
    towerId,
  )
  await audit(page, phone(info.project.name) ? '.chr-sheet' : '#main-content')
  await capture(page, info.outputPath('chronicles-portrait.png'))
  // A picture of the strip opens in the album viewer.
  await card.locator('.chr-strip-link').first().click()
  await expect(page).toHaveURL(/\/chronicles\/album\?picture=/)
  await expect(page.locator('.chr-viewer')).toBeVisible()
})

test('A fresh album is one invitation; the DM keeps the DM only switch for the first picture', async ({
  page,
}, info) => {
  await identityFixture(page)
  const server = chronicleServer({ dm: true })
  await server.install(page)
  await page.goto(album)
  // No tabs at zero until the first picture (round ten, A1 A).
  await expect(page.getByRole('heading', { name: 'Aún no hay fotos' })).toBeVisible()
  await expect(page.getByRole('tablist')).toHaveCount(0)
  const secret = page.getByRole('switch', { name: 'Subir solo para el DM' })
  // The switch is a 44px row to tap, like every other target (review F1).
  const row = (await page.locator('.chr-secret-switch .mantine-Switch-body').boundingBox())!
  expect(row.height).toBeGreaterThanOrEqual(44)
  await secret.check()
  await audit(page)
  await capture(page, info.outputPath('chronicles-album-fresh.png'))
  await page
    .locator('input[type=file]')
    .setInputFiles({ name: 'first.png', mimeType: 'image/png', buffer: png })
  const sheet = page.getByRole('dialog', { name: '1 foto subida' })
  await expect(sheet).toBeVisible()
  expect(
    server.calls.find((c) => c.method === 'add_chronicle_picture')?.body.payload,
  ).toMatchObject({ dm_only: true })
  await sheet.getByRole('button', { name: 'Listo' }).click()
  await expect(page.getByRole('tab', { name: /^Rollos/ })).toBeVisible()
})

for (const language of ['es', 'en'])
  test(`RYT-256 the album stays inside the screen at 150% text, whatever a chapter is called (${language})`, async ({
    page,
  }) => {
    await prefer(page, language, 'default')
    await identityFixture(page, player)
    await coverCampaign(page)
    await page.goto(album)
    await expect(page.locator('.chr-tile').first()).toBeVisible()
    await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
    // Nothing of the album passes its own edge, so the page never scrolls sideways.
    await expect
      .poll(() =>
        page.locator('.chr-album').evaluate((node) => {
          const edge = node.getBoundingClientRect().right + 1
          return [...node.querySelectorAll('.chr-album-bar, .chr-roll, .chr-roll-head')].filter(
            (part) => part.getBoundingClientRect().right > edge,
          ).length
        }),
      )
      .toBe(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })

// RYT-266 (M6): "Mostrado", what the DM showed and stays. The two Players here are Arin (the one signed
// in) and Bea; what each may read is decided and tested in the database.
const day = 24 * 60
const faro = { number: 9, title: 'El faro sin luz' }
function hang(server: ShowServer) {
  return {
    poster: server.put({
      kind: 'poster',
      picture: { width: 900, height: 700 },
      ended: true,
      minutesAgo: 9 * day,
      episode: faro,
    }),
    trap: server.put({
      kind: 'picture',
      content: { title: '', alt: '' },
      label: 'Ahogado',
      people: [peerId],
      keep: false,
      ended: true,
      minutesAgo: 20 * day,
    }),
    // Seconds apart, so that a run at midnight keeps them on one day.
    note: server.put({ kind: 'note', people: [playerId], ended: true, minutesAgo: 0.03 }),
    letter: server.put({ kind: 'letter', ended: true, minutesAgo: 0.02 }),
    picture: server.put({ picture: { width: 1024, height: 1365 }, ended: true, minutesAgo: 0.01 }),
  }
}
const wallTab = (page: Page) => page.getByRole('tab', { name: /^(Mostrado|Shown)/ })
const tile = (page: Page, id: string) => page.locator(`[data-shown="${id}"]`)
const curtain = (page: Page) => page.locator('.shown-viewer').getByRole('dialog')
const evidence = async (page: Page, name: string) => {
  if (process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `${process.env.RYT_EVIDENCE}/s6-${name}.png`, fullPage: true })
}

for (const [language, theme, text] of [
  ['es', 'default', 100],
  ['es', 'parchment', 100],
  ['en', 'default', 150],
  ['es', 'parchment', 150],
] as const)
  test(`RYT-266 a Player finds in Mostrado what they keep, and only that (${language}, ${theme}, ${text}%)`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    await prefer(page, language, theme)
    await identityFixture(page, { ...player, party: true })
    await chronicleServer({ album: true }).install(page)
    const shown = hang(await showingFixture(page))
    await page.goto(album)
    if (text > 100)
      await page.evaluate((size) => (document.documentElement.style.fontSize = `${size}%`), text)
    // First, and yet the Album opens on Rollos as always.
    const tabs = page.locator('.chr-album-tabs').getByRole('tab')
    await expect(tabs.first()).toHaveText(es ? 'Mostrado4' : 'Shown4')
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
    await tabs.first().click()
    await expect(
      page.getByRole('heading', {
        name: es ? 'Lo que os han mostrado' : 'What you have been shown',
      }),
    ).toBeVisible()
    const heads = page.locator('.shown-wall-head')
    await expect(heads).toHaveText([
      es ? 'Hoy3' : 'Today3',
      es ? 'Episodio 9El faro sin luz1' : 'Episode 9El faro sin luz1',
    ])
    await expect(tile(page, shown.trap)).toHaveCount(0)
    await expect(tile(page, shown.note)).toContainText(es ? 'Nota, solo a ti' : 'Note, only to you')
    await expect(tile(page, shown.picture).locator('img')).toBeVisible()
    await expect(page.locator('body')).not.toContainText('Ahogado')
    await expect(page.locator('.shown-wall-who')).toHaveCount(0)
    await audit(page)
    await evidence(page, `wall-player-${language}-${theme}-${text}-${info.project.name}`)

    // The viewer says when, not who; the arrows go on; closing comes back to what was open.
    await tile(page, shown.letter).click()
    await expect(curtain(page)).toBeVisible()
    await expect(curtain(page)).not.toHaveAccessibleName(/Olga/)
    await expect(
      curtain(page).getByRole('button', { name: /^(Quitar|Remove|Mostrar otra vez|Show again)$/ }),
    ).toHaveCount(0)
    await page.keyboard.press('ArrowRight')
    await expect(curtain(page)).toContainText('No bajéis por la escalera')
    await settled(page)
    await evidence(page, `viewer-player-${language}-${theme}-${text}-${info.project.name}`)
    await page.keyboard.press('Escape')
    await expect(curtain(page)).toHaveCount(0)
    await expect(tile(page, shown.note)).toBeFocused()
  })

test('RYT-266 the DM sees with whom, shows again and takes away for everybody', async ({
  page,
}, info) => {
  await identityFixture(page, { party: true, linkedPlayer: true, modules: ['party', 'chronicles'] })
  await chronicleServer({ album: true, dm: true }).install(page)
  const server = await showingFixture(page)
  const shown = hang(server)
  await page.goto(`${album}?shown`)
  await expect(page.getByRole('heading', { name: 'Lo que has mostrado' })).toBeVisible()
  await expect(wallTab(page)).toHaveText('Mostrado5')
  await expect(tile(page, shown.letter)).toContainText('A todos')
  await expect(tile(page, shown.note)).toContainText('Solo a Arin')
  await expect(tile(page, shown.trap)).toContainText('Ahogado')
  await expect(tile(page, shown.trap)).toContainText('No se lo quedaron')
  await audit(page)
  await evidence(page, `wall-dm-${info.project.name}`)

  await tile(page, shown.picture).click()
  await settled(page)
  await audit(page, '.shown-viewer [role="dialog"]')
  await evidence(page, `viewer-dm-${info.project.name}`)
  await curtain(page).getByRole('button', { name: 'Mostrar otra vez' }).click()
  const send = page.getByRole('dialog', { name: 'Mostrar a', exact: true })
  // A second tap on what opened the sheet is ignored for a moment.
  await page.waitForTimeout(450)
  await send.getByRole('button', { name: /^Mostrar/ }).click()
  await expect
    .poll(() => server.sent('show_to_table').at(-1)?.body.what)
    .toEqual({
      again: shown.picture,
    })
  await expect(send).toHaveCount(0)

  // A press right after the sheet goes may be the second of a double tap, and is not heard.
  await page.waitForTimeout(450)
  // Escape leaves the question and not what is under it; a failure stays in the question.
  await curtain(page).getByRole('button', { name: 'Quitar', exact: true }).click()
  const ask = page.getByRole('dialog', { name: 'Quitar', exact: true })
  await expect(ask).toContainText('Desaparece también para quien lo tenía.')
  await settled(page)
  await evidence(page, `ask-${info.project.name}`)
  await page.keyboard.press('Escape')
  await expect(ask).toHaveCount(0)
  await expect(curtain(page)).toBeVisible()
  await curtain(page).getByRole('button', { name: 'Quitar', exact: true }).click()
  server.fail('remove_shown')
  await ask.getByRole('button', { name: 'Quitar', exact: true }).click()
  await expect(ask.getByRole('alert')).toHaveText('No se ha podido quitar.')
  await ask.getByRole('button', { name: 'Reintentar' }).click()
  await expect(ask).toHaveCount(0)
  await expect(curtain(page)).toHaveCount(0)
  await expect(tile(page, shown.picture)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Lo que has mostrado' })).toBeFocused()
})

test('RYT-266 a picture without a title is called by when it was, for both', async ({ page }) => {
  await identityFixture(page, { party: true, linkedPlayer: true, modules: ['party', 'chronicles'] })
  await chronicleServer({ album: true, dm: true }).install(page)
  const server = await showingFixture(page)
  const bare = { kind: 'picture', content: { title: '', alt: '' }, ended: true } as const
  const photo = server.put({ ...bare, label: 'Foto' })
  const creature = server.put({ ...bare, label: 'Ahogado', minutesAgo: 20 * day })
  await page.goto(`${album}?shown`)
  await expect(tile(page, photo)).toContainText(/^Hoy, \d{1,2}:\d{2}/)
  // The DM reads their own name for it; a Player, never.
  await expect(tile(page, creature)).toContainText('Ahogado')
  await enterPlayerView(page)
  await expect(tile(page, photo)).toHaveText(/^Hoy, \d{1,2}:\d{2}$/)
  await expect(tile(page, creature)).toHaveText(/^\d{1,2} \S+, \d{1,2}:\d{2}$/)
  await expect(page.locator('body')).not.toContainText('Ahogado')
})

test('RYT-266 with the last one gone, the tab goes too and Rollos has the keyboard', async ({
  page,
}) => {
  await identityFixture(page, { party: true, linkedPlayer: true, modules: ['party', 'chronicles'] })
  await chronicleServer({ album: true, dm: true }).install(page)
  const server = await showingFixture(page)
  const only = server.put({ kind: 'note', ended: true })
  await page.goto(`${album}?shown`)
  await tile(page, only).click()
  await curtain(page).getByRole('button', { name: 'Quitar', exact: true }).click()
  await page
    .getByRole('dialog', { name: 'Quitar', exact: true })
    .getByRole('button', { name: 'Quitar', exact: true })
    .click()
  await expect(wallTab(page)).toHaveCount(0)
  await expect(page.getByRole('tab', { name: /^Rollos/ })).toBeFocused()
})

test('RYT-266 the Player view is that Player’s, from the list the DM already has', async ({
  page,
}) => {
  await identityFixture(page, { party: true, linkedPlayer: true, modules: ['party', 'chronicles'] })
  await chronicleServer({ album: true, dm: true }).install(page)
  const server = await showingFixture(page)
  const shown = hang(server)
  await page.goto(`${album}?shown`)
  await expect(wallTab(page)).toHaveText('Mostrado5')
  const asked = server.sent('list_shown').length
  await enterPlayerView(page)
  await expect(wallTab(page)).toHaveText('Mostrado4')
  await expect(page.getByRole('heading', { name: 'Lo que os han mostrado' })).toBeVisible()
  await expect(tile(page, shown.trap)).toHaveCount(0)
  await tile(page, shown.note).click()
  await expect(curtain(page).getByRole('button', { name: 'Quitar', exact: true })).toHaveCount(0)
  expect(server.sent('list_shown').length).toBe(asked)
})

test('RYT-266 nothing shown draws no tab, and Crónicas closed asks for nothing', async ({
  page,
}) => {
  await identityFixture(page, player)
  await chronicleServer({ album: true }).install(page)
  const server = await showingFixture(page)
  server.put({ kind: 'note', people: [peerId], ended: true })
  await page.goto(`${album}?shown`)
  await expect(page.getByRole('tab', { name: /^Rollos/ })).toHaveAttribute('aria-selected', 'true')
  await expect(wallTab(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Añadir fotos' })).toBeVisible()
})

test('RYT-266 a Player without Crónicas has nowhere to look, and nothing is asked', async ({
  page,
}) => {
  await identityFixture(page, { player: true, modules: ['party'] })
  await chronicleServer({ album: true }).install(page)
  const server = await showingFixture(page)
  server.put({ kind: 'note', ended: true })
  await page.goto(album)
  await expect(page.locator('#main-content')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(wallTab(page)).toHaveCount(0)
  expect(server.sent('list_shown')).toEqual([])
})

test('RYT-266 an Album with no pictures keeps its tabs when something was shown', async ({
  page,
}) => {
  await identityFixture(page, player)
  await chronicleServer({ campaign: {}, shelf: 'existing' }).install(page)
  const server = await showingFixture(page)
  server.put({ kind: 'letter', ended: true })
  await page.goto(album)
  await expect(page.getByText('Aún no hay fotos.')).toBeVisible()
  await wallTab(page).click()
  await expect(page.locator('.shown-wall-tile')).toHaveCount(1)
})

test('RYT-266 sixty at a time, and what cannot be read says so', async ({ page }) => {
  await identityFixture(page, player)
  await chronicleServer({ album: true }).install(page)
  const server = await showingFixture(page)
  for (let at = 0; at < 63; at += 1)
    server.put({ kind: 'note', ended: true, minutesAgo: 10 * day + at })
  // The Album asks twice, and so does the tab when it opens.
  server.fail('list_shown', { times: 4 })
  await page.goto(album)
  await wallTab(page).click()
  const failure = page.getByRole('alert').filter({ hasText: 'No se ha podido cargar lo mostrado.' })
  await failure.getByRole('button', { name: 'Reintentar' }).click()
  await expect(wallTab(page)).toHaveText('Mostrado60+')
  await expect(page.locator('.shown-wall-tile')).toHaveCount(60)
  await page.getByRole('button', { name: 'Ver más' }).click()
  await expect(page.locator('.shown-wall-tile')).toHaveCount(63)
  await expect(page.locator('.shown-wall-tile').nth(60)).toBeFocused()
  await expect(page.getByRole('button', { name: 'Ver más' })).toHaveCount(0)
})

test('RYT-266 opening a person to the table is called Revelar', async ({ page }) => {
  await identityFixture(page, { modules: ['party', 'chronicles'] })
  await chronicleServer({ dm: true }).install(page)
  await page.goto(`./campaign/${campaignId}/chronicles/cast`)
  await page
    .getByRole('navigation', { name: 'Reparto' })
    .getByRole('button', { name: /^Gobta/ })
    .click()
  await page.getByRole('button', { name: 'Más de Gobta' }).click()
  await page.getByRole('menuitem', { name: 'Revelar' }).click()
  const ask = page.getByRole('dialog', { name: '¿Revelar a Gobta?' })
  await expect(ask.getByRole('button', { name: 'Revelar' })).toBeVisible()
})
