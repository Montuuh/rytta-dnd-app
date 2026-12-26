import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture, playerId } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { andyId, chronicleServer } from './fixtures/chronicles.ts'
import { coverCampaign } from './fixtures/chronicles-cover.ts'
import { bookServer, firstChapterId, thirdChapterId, vera } from './fixtures/chronicles-book.ts'

// RYT-216: the Libro. The latest chapter opens to read with the index beside it; Write takes the
// pen and Done gives it back; someone else's pen shows as a ribbon with a way to ask for the turn;
// versions mark what changed in place and restore with Undo; the index moves chapters and parts.
const phone = (name: string) => name.endsWith('mobile')
const settled = (page: Page) =>
  process.env.RYT_CAPTURE ? page.waitForTimeout(500) : Promise.resolve()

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
  // A mention is a word inside a sentence: WCAG 2.5.8 exempts inline targets.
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

async function open(page: Page, options: Parameters<typeof bookServer>[0] = {}) {
  // These cases cover the book without margin notes; chronicles-blocks covers the notes.
  await page.addInitScript(() => localStorage.setItem('rytta.book.notes', 'off'))
  await identityFixture(page, options.dm ? {} : { player: true, modules: ['party', 'chronicles'] })
  const chronicles = chronicleServer({ album: true, dm: options.dm })
  await chronicles.install(page)
  const book = bookServer({ ...options, pictures: () => chronicles.pictures() })
  await book.install(page)
  return Object.assign(book, { album: chronicles })
}

const bookUrl = `./campaign/${campaignId}/chronicles/book`

/** The index: a rail on tablet, a drawer on the phone. */
async function contents(page: Page, es: boolean) {
  if (phone(test.info().project.name)) {
    await page
      .getByRole('button', { name: es ? /^Índice, capítulo/ : /^Contents, chapter/ })
      .click()
    await settled(page)
  }
  return page.getByRole('navigation', { name: es ? 'Índice' : 'Contents' })
}

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-216 the latest chapter opens to read, with mentions, pictures and versions (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    await prefer(page, language, theme)
    const server = await open(page)
    await page.goto(bookUrl)

    const article = page.locator('article.chr-book-page')
    await expect(article.getByRole('heading', { level: 2 })).toHaveText('La torre de Varn')
    await expect(article).toContainText(
      es ? 'Capítulo tercero · episodio 9' : 'Chapter three · episode 9',
    )
    await expect(article).toContainText(es ? 'por pina y montufo' : 'by pina and montufo')
    // The first paragraph carries the drop cap; the picture beside the text shows its caption.
    await expect(article.locator('.chr-book-lead')).toContainText('La torre de Varn amaneció')
    await expect(article.locator('.chr-book-figure.is-beside figcaption')).toContainText(
      'The tower at dawn',
    )
    await expect(article.locator('.chr-book-asterism')).toHaveCount(1)
    if (!phone(info.project.name)) {
      const rail = page.getByRole('navigation', { name: es ? 'Índice' : 'Contents' })
      await expect(rail.getByText('La torre', { exact: true })).toBeVisible()
      await expect(rail.locator('[aria-current="page"]')).toContainText('La torre de Varn')
    }
    await audit(page)
    await capture(page, info.outputPath(`book-read-${language}-${theme}.png`))

    // A mention opens the person card (L11).
    await article.getByRole('button', { name: 'Andy' }).click()
    await settled(page)
    await expect(page.getByRole('dialog').filter({ hasText: 'Prince of Orvannis' })).toBeVisible()
    await capture(page, info.outputPath(`book-person-${language}-${theme}.png`))
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()

    // Versions: the older one marks what changed in the page itself (L7).
    await article.getByRole('button', { name: es ? 'Versiones' : 'Versions' }).click()
    const panel = phone(info.project.name)
      ? page.getByRole('dialog', { name: es ? 'Versiones' : 'Versions' })
      : page.getByRole('complementary', { name: es ? 'Versiones' : 'Versions' })
    await expect(panel.getByRole('button', { name: es ? /^Ahora/ : /^Now/ })).toBeVisible()
    await panel.getByRole('button', { name: /pina/ }).click()
    await expect(article.locator('.chr-book-compare ins').first()).toBeVisible()
    await settled(page)
    await capture(page, info.outputPath(`book-versions-${language}-${theme}.png`), {
      fullPage: false,
    })
    // The phone sheet gives the page to the comparison, with its two ways out at hand.
    const onPhone = phone(info.project.name)
    if (onPhone) await expect(panel).toBeHidden()
    await (onPhone ? article : panel)
      .getByRole('button', { name: es ? 'Restaurar esta versión' : 'Restore this version' })
      .click()
    await expect
      .poll(
        () => server.calls.filter((c) => c.method === 'restore_chronicle_chapter_version').length,
      )
      .toBe(1)
    await expect(page.getByRole('button', { name: es ? 'Deshacer' : 'Undo' })).toBeVisible()
    await expect(
      onPhone
        ? article.getByRole('button', { name: es ? 'Versiones' : 'Versions' })
        : panel.getByRole('button', { name: es ? /^Ahora/ : /^Now/ }),
    ).toBeFocused()
    if (onPhone) {
      // Undo from the notice, by the keyboard: once the notice goes, the keyboard is on Versions.
      await page.getByRole('button', { name: es ? 'Deshacer' : 'Undo' }).focus()
      await page.keyboard.press('Enter')
      await expect
        .poll(
          () => server.calls.filter((c) => c.method === 'restore_chronicle_chapter_version').length,
        )
        .toBe(2)
      await expect(
        article.getByRole('button', { name: es ? 'Versiones' : 'Versions' }),
      ).toBeFocused()
    } else {
      // Escape closes the panel from anywhere on the page.
      await page.keyboard.press('Escape')
      await expect(panel).toBeHidden()
    }
  })
}

test('RYT-216 writing: Write takes the pen, the text saves on its own, Done gives it back', async ({
  page,
}, info) => {
  const server = await open(page)
  await page.goto(bookUrl)
  const article = page.locator('article.chr-book-page')
  await article.getByRole('button', { name: 'Escribir' }).click()
  const body = page.getByRole('textbox', { name: 'Texto del capítulo' })
  await expect(body).toBeFocused()
  await expect(page.locator('.chr-book-ribbon')).toBeVisible()
  await body.locator('p').last().click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('Al alba, el barco ya no estaba.')
  if (phone(info.project.name)) {
    // The line being written stays above the keyboard bar.
    const bar = await page.getByRole('toolbar', { name: 'Herramientas de escritura' }).boundingBox()
    const caret = await page.evaluate(
      () => window.getSelection()!.getRangeAt(0).getBoundingClientRect().bottom,
    )
    expect(caret).toBeLessThan(bar!.y)
  }
  await expect(article.locator('.chr-book-status')).toHaveText('Guardado', { timeout: 8_000 })
  const saved = server.chapters().find((c) => c.id === thirdChapterId)!
  expect(JSON.stringify(saved.body)).toContain('Al alba, el barco ya no estaba.')
  // A mention by @, kept as the person id.
  await page.keyboard.press('Enter')
  await page.keyboard.type('@and')
  await page.getByRole('option', { name: /Andy/ }).click()
  await expect
    .poll(() => JSON.stringify(server.chapters().find((c) => c.id === thirdChapterId)!.body), {
      timeout: 8_000,
    })
    .toContain(`{"type":"mention","attrs":{"id":"${andyId}"}}`)
  await audit(page)
  await capture(page, info.outputPath('book-write.png'))

  // The picture beside the text keeps its few changes behind one button; its side applies on
  // the tablet, where it floats (the phone column is too narrow to share).
  await article.getByRole('button', { name: 'Opciones de la foto' }).click()
  if (phone(info.project.name)) {
    await expect(page.getByRole('menuitem', { name: 'Pasar a la izquierda' })).toHaveCount(0)
    await page.keyboard.press('Escape')
  } else {
    await expect(article.locator('.chr-book-figure.is-beside')).toHaveCSS('float', 'right')
    await page.getByRole('menuitem', { name: 'Pasar a la izquierda' }).click()
    await expect
      .poll(() => JSON.stringify(server.chapters().find((c) => c.id === thirdChapterId)!.body), {
        timeout: 8_000,
      })
      .toContain('"side":"start"')
    // The caption field beside the floating picture wraps its words instead of cutting them.
    const caption = article.getByRole('textbox', { name: 'Pie de foto' })
    expect(await caption.evaluate((field) => field.scrollHeight <= field.clientHeight + 1)).toBe(
      true,
    )
    // With large text the column is too narrow to share: the side is not offered there.
    await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
    await expect(article.locator('.chr-book-figure.is-beside')).toHaveCSS('float', 'none')
    await article.getByRole('button', { name: 'Opciones de la foto' }).click()
    await expect(page.getByRole('menuitem', { name: 'Quitar la foto' })).toBeVisible()
    await expect(page.getByRole('menuitem', { name: /Pasar a la/ })).toHaveCount(0)
    await page.keyboard.press('Escape')
    await page.evaluate(() => (document.documentElement.style.fontSize = ''))
  }
  await body.locator('p').last().click()
  await page.keyboard.press('Control+End')

  if (phone(info.project.name)) {
    // Phone: the tools ride above the keyboard; + opens the blocks.
    const tools = page.getByRole('toolbar', { name: 'Herramientas de escritura' })
    await expect(tools).toBeVisible()
    await tools.getByRole('button', { name: 'Insertar' }).click()
    await settled(page)
    await capture(page, info.outputPath('book-insert.png'), { fullPage: false })
    await page.getByRole('button', { name: 'Separador' }).click()
  } else {
    // Tablet: / on an empty line.
    await page.keyboard.press('Enter')
    await page.keyboard.type('/sep')
    await expect(page.getByRole('listbox', { name: 'Bloques' })).toBeVisible()
    await capture(page, info.outputPath('book-slash.png'))
    await page.keyboard.press('Enter')
  }
  await expect(article.locator('.tiptap .chr-book-asterism')).toHaveCount(2)

  // A paste keeps only what the book has: the link and the table go.
  await body.evaluate((node) => {
    const data = new DataTransfer()
    data.setData(
      'text/html',
      '<p>Pegado <a href="https://example.com">enlace</a></p><table><tr><td>celda</td></tr></table>',
    )
    node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true }))
  })
  await expect
    .poll(() => JSON.stringify(server.chapters().find((c) => c.id === thirdChapterId)!.body), {
      timeout: 8_000,
    })
    .toContain('celda')
  const pasted = JSON.stringify(server.chapters().find((c) => c.id === thirdChapterId)!.body)
  expect(pasted).not.toContain('link')
  expect(pasted).not.toContain('table')

  await article.getByRole('button', { name: 'Listo' }).click()
  await expect(article.getByRole('button', { name: 'Escribir' })).toBeFocused()
  expect(
    server.calls.filter((c) => c.method === 'set_chronicle_pen').map((c) => c.body.action),
  ).toEqual(['take', 'release'])
  expect(server.chapters().find((c) => c.id === thirdChapterId)!.writer).toBeNull()
})

test('RYT-216 an unsaved local copy comes back and can be dropped', async ({ page }) => {
  await page.addInitScript(({ key, draft }) => localStorage.setItem(key, JSON.stringify(draft)), {
    key: `rytta.book.draft.${playerId}.${thirdChapterId}`,
    draft: {
      revision: 3,
      at: Date.parse('2026-11-28T23:40:00Z'),
      episode: 9,
      title: 'La torre de Varn (sin guardar)',
      summary: '',
      cover_id: null,
      body: { type: 'doc', content: [] },
    },
  })
  await open(page)
  await page.goto(bookUrl)
  const article = page.locator('article.chr-book-page')
  await article.getByRole('button', { name: 'Escribir' }).click()
  await expect(article.getByText(/Ha vuelto tu texto sin guardar/)).toBeVisible()
  await expect(article.getByRole('textbox', { name: 'Título del capítulo' })).toHaveValue(
    'La torre de Varn (sin guardar)',
  )
  await article.getByRole('button', { name: 'Descartarlo' }).click()
  await expect(article.getByRole('textbox', { name: 'Título del capítulo' })).toHaveValue(
    'La torre de Varn',
  )
  await expect(article.getByText(/Ha vuelto tu texto/)).toBeHidden()
  await expect
    .poll(() =>
      page.evaluate(
        (key) => localStorage.getItem(key),
        `rytta.book.draft.${playerId}.${thirdChapterId}`,
      ),
    )
    .toBeNull()
})

test('RYT-216 someone else holds the pen: a ribbon, a notice and asking for the turn', async ({
  page,
}, info) => {
  const server = await open(page, { writer: vera })
  await page.goto(bookUrl)
  const article = page.locator('article.chr-book-page')
  await expect(page.locator('.chr-book-ribbon')).toBeVisible()
  await expect(article.locator('.chr-book-pen-who')).toContainText('Dani está escribiendo')
  await expect(article.getByRole('button', { name: 'Escribir' })).toBeDisabled()
  await article.getByRole('button', { name: 'Pedir el turno' }).click()
  await expect(article.getByText(/Te pasa en 1:5\d si no responde/)).toBeVisible()
  // The clock ticks outside the live region; the notice takes the keyboard.
  await expect(article.getByRole('status')).toHaveText(/Has pedido el turno/)
  await expect(article.locator('.chr-book-pen')).toBeFocused()
  expect(server.calls.at(-1)).toMatchObject({
    method: 'set_chronicle_pen',
    body: { action: 'request' },
  })
  await audit(page)
  await capture(page, info.outputPath('book-pen.png'))
})

test('RYT-216 an empty book offers chapter 1, dated today, with the writer in the title', async ({
  page,
}, info) => {
  const server = await open(page, { empty: true })
  await page.goto(bookUrl)
  await expect(page.getByRole('heading', { name: 'El libro aún no tiene capítulos' })).toBeVisible()
  await audit(page)
  await capture(page, info.outputPath('book-empty.png'))
  await page.getByRole('button', { name: 'Escribir el capítulo 1' }).click()
  const title = page.getByRole('textbox', { name: 'Título del capítulo' })
  await expect(title).toBeFocused()
  const created = server.calls.find((c) => c.method === 'create_chronicle_chapter')!
  // The album fixture's chronicle has episodes 8 and 9: the next is 10.
  expect(created.body.payload).toMatchObject({ episode: 10, title: '' })
  await title.fill('La vuelta')
  await expect.poll(() => server.chapters()[0]?.title, { timeout: 8_000 }).toBe('La vuelta')
})

test('RYT-216 the index moves chapters and starts a part, with the same moves in its menu', async ({
  page,
}, info) => {
  const server = await open(page, { dm: true })
  await page.goto(bookUrl)
  await expect(page.locator('article.chr-book-page h2')).toHaveText('La torre de Varn')
  let index = await contents(page, true)
  await capture(page, info.outputPath('book-index.png'), { fullPage: false })
  await index.getByRole('button', { name: 'Opciones de «El puerto gris»' }).click()
  await page.getByRole('menuitem', { name: 'Bajar' }).click()
  await expect
    .poll(() => server.calls.filter((c) => c.method === 'order_chronicle_book').length)
    .toBe(1)
  const order = server.calls.find((c) => c.method === 'order_chronicle_book')!.body
    .entries as string[]
  expect(order.indexOf(firstChapterId)).toBe(1)

  await index.getByRole('button', { name: 'Opciones de «El Leviatán»' }).click()
  await page.getByRole('menuitem', { name: 'Empezar parte aquí' }).click()
  await page.getByRole('textbox', { name: 'Título de la parte' }).fill('El mar')
  await page.getByRole('button', { name: 'Guardar' }).click()
  await expect.poll(() => server.parts().map((p) => p.title)).toContain('El mar')
  await index.getByRole('button', { name: 'Opciones de «El Leviatán»' }).click()
  await page.getByRole('menuitem', { name: 'Borrar el capítulo' }).click()
  // L2 A: it goes at once, with Undo, and waits in «Quitados» for 30 days.
  await expect.poll(() => server.chapters().length).toBe(2)
  await expect(page.getByText('Capítulo «El Leviatán» quitado.')).toBeVisible()
  await index.getByRole('button', { name: 'Quitado (1)' }).click()
  await index.getByRole('button', { name: 'Recuperar' }).click()
  await expect.poll(() => server.chapters().length).toBe(3)
})

test('RYT-269 with a part left, the last chapter that goes is found once, in the open index', async ({
  page,
}) => {
  await open(page, {
    dm: true,
    book: {
      chapters: [{ id: firstChapterId, title: 'El puerto gris', position: 2 }],
      parts: [{ title: 'La torre', position: 1 }],
    },
  })
  await page.goto(bookUrl)
  const index = await contents(page, true)
  await index.getByRole('button', { name: 'Opciones de «El puerto gris»' }).click()
  await page.getByRole('menuitem', { name: 'Borrar el capítulo' }).click()
  const gone = index.getByRole('button', { name: 'Quitado (1)' })
  await expect(gone).toBeFocused()
  await expect(page.locator('.chr-book-removed-toggle')).toHaveCount(1)
  if (!phone(test.info().project.name)) return
  // With the index closed it is under the book, which has no other way to it.
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Quitado (1)' })).toBeVisible()
})

for (const way of ['Deshacer', 'Recuperar'])
  test(`RYT-269 the last chapter that goes leaves its way back under the empty book (${way})`, async ({
    page,
  }) => {
    await identityFixture(page)
    const { book } = await coverCampaign(page, {
      dm: true,
      campaign: { summaries: 1 },
      shelf: 'existing',
    })
    await page.goto(bookUrl)
    const index = await contents(page, true)
    await index.getByRole('button', { name: /^Opciones de/ }).click()
    await page.getByRole('menuitem', { name: 'Borrar el capítulo' }).click()
    await expect(
      page.getByRole('heading', { name: 'El libro aún no tiene capítulos' }),
    ).toBeVisible()
    const gone = page.getByRole('button', { name: 'Quitado (1)' })
    await expect(gone).toBeFocused()
    await audit(page)
    if (way === 'Recuperar') await gone.click()
    await page.getByRole('button', { name: way, exact: true }).click()
    await expect.poll(() => book.chapters().length).toBe(1)
    await expect(page.locator('article.chr-book-page')).toBeVisible()
    // The index does not open by itself; the keyboard is on the chapter, or on what opens its index.
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(
      phone(test.info().project.name)
        ? page.getByRole('button', { name: /^Índice, capítulo/ })
        : index.locator('[data-entry]'),
    ).toBeFocused()
  })

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8UaHBgA0wYRUdtBIAHicBeAYWg8oAAAAASUVORK5CYII=',
  'base64',
)

test('L3 a picture uploaded from the chapter goes to the episode roll and into the text', async ({
  page,
}) => {
  const server = await open(page)
  await page.goto(bookUrl)
  const article = page.locator('article.chr-book-page')
  await article.getByRole('button', { name: 'Escribir' }).click()
  const body = page.getByRole('textbox', { name: 'Texto del capítulo' })
  await body.locator('p').last().click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/foto')
  await page.keyboard.press('Enter')
  const picker = page.getByRole('dialog', { name: 'Foto' })
  await picker.getByRole('button', { name: 'A todo lo ancho' }).click()
  const chooser = page.waitForEvent('filechooser')
  await picker.getByRole('button', { name: 'Subir foto' }).click()
  await (await chooser).setFiles({ name: 'harbour.png', mimeType: 'image/png', buffer: png })
  // Once it lands in the album, it goes straight into the chapter.
  await expect(picker).toBeHidden({ timeout: 10_000 })
  const added = server.album.calls.find((c) => c.method === 'add_chronicle_picture')!
  const chapter = server.chapters().find((c) => c.id === thirdChapterId)!
  expect((added.body.payload as { episode: number | null }).episode).toBe(chapter.episode)
  await expect
    .poll(() => JSON.stringify(server.chapters().find((c) => c.id === thirdChapterId)!.body), {
      timeout: 8_000,
    })
    .toContain(added.body.target_picture as string)
})

test('a link to a chapter that is not there says so', async ({ page }) => {
  await open(page)
  await page.goto(`${bookUrl}?c=00000000-0000-4000-8000-00000000dead`)
  await expect(page.getByText('Ese capítulo ya no está en el libro.')).toBeVisible()
  await expect(page).not.toHaveURL(/c=00000000-0000-4000-8000-00000000dead/)
})
