import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { andyId, chronicleServer } from './fixtures/chronicles.ts'
import { mapServer } from './fixtures/chronicles-map.ts'
import { bookServer, gullPlotId, noteIds, thirdChapterId } from './fixtures/chronicles-book.ts'

// RYT-217: the special blocks of a chapter, notes in the margin (a mark and a sheet on the phone),
// DM notes only the DM receives, orphaned notes that stay in sight, and mentions that change the
// world from the chapter's episode.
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

async function open(page: Page, options: { dm?: boolean } = {}) {
  await identityFixture(page, options.dm ? {} : { player: true, modules: ['party', 'chronicles'] })
  const chronicles = chronicleServer({ album: true, dm: options.dm })
  await chronicles.install(page)
  const map = mapServer({ dm: options.dm })
  await map.install(page)
  const book = bookServer({ ...options, blocks: true, pictures: () => chronicles.pictures() })
  await book.install(page)
  return { book, map, chronicles }
}

const bookUrl = `./campaign/${campaignId}/chronicles/book?c=${thirdChapterId}`
const secretTexts = [
  'El trono está caliente porque Celia acaba de irse.',
  'La posada es de la Mano: Gobta los vigila.',
]

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`RYT-217 a chapter with its special blocks, notes and what changed (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, (language === 'es' && theme === 'default') || !!process.env.RYT_CAPTURE)
    const es = language === 'es'
    await prefer(page, language, theme)
    await open(page, { dm: true })
    await page.goto(bookUrl)
    const article = page.locator('article.chr-book-page')
    await expect(article.getByRole('heading', { level: 2 })).toHaveText('La torre de Varn')

    // Each block in its own book form (B1 A).
    await expect(article.locator('.chr-book-say')).toContainText('Firmad, y la torre será vuestra.')
    await expect(article.locator('.chr-book-letter')).toContainText('Carta sellada con cera negra')
    const card = article.locator('.chr-book-card')
    await expect(card).toContainText(es ? 'Abierta desde el episodio 6' : 'Open since episode 6')
    // A named card reads folded: its name and state, the text on a tap (round ten, L4 A).
    const prophecy = card.locator('blockquote')
    await expect(prophecy).toBeHidden()
    const read = card.getByRole('button', { name: es ? 'Leer la profecía' : 'Read the prophecy' })
    await expect(read).toHaveAttribute('aria-expanded', 'false')
    await read.click()
    await expect(prophecy).toHaveText('Who sank the Gull?')
    await expect(
      card.getByRole('button', { name: es ? 'Ocultar la profecía' : 'Hide the prophecy' }),
    ).toHaveAttribute('aria-expanded', 'true')
    await expect(article.locator('.chr-book-roll')).toContainText(es ? '20 natural' : 'natural 20')
    await expect(article.locator('.chr-book-milestone')).toContainText(
      es ? 'En su línea de vida desde el episodio 9' : 'On their life line since episode 9',
    )
    await expect(article.locator('.chr-book-threadmap li')).toHaveCount(2)

    // A mention that changed in the chapter carries a mark; the changes close the chapter (B13).
    await expect(
      article
        .getByRole('button', {
          name: es ? 'Andy (cambió en este capítulo)' : 'Andy (changed in this chapter)',
        })
        .first(),
    ).toBeVisible()
    const changes = article.getByRole('region', {
      name: es ? 'Lo que cambió en este capítulo' : 'What changed in this chapter',
    })
    // Each person once, with all of theirs; threads and plots gathered apart (round ten, L1 A).
    await expect(changes).toContainText(
      es ? 'Andy: Ha muerto · Goes after Celia' : 'Andy: Dead · Goes after Celia',
    )
    const people = changes.getByRole('button', { name: es ? /^Personas/ : /^People/ })
    await expect(people).toHaveAttribute('aria-expanded', 'true')
    const started = changes.getByRole('button', { name: es ? /^Empieza/ : /thread(s)? start/ })
    await expect(started).toHaveAttribute('aria-expanded', 'false')
    await started.click()
    await expect(started).toHaveAttribute('aria-expanded', 'true')

    // Notes: shared, DM-only with a lock, and one whose paragraph was deleted (B7, B9, B11).
    // L1 A: they wait behind "Notas (n)".
    await article.getByRole('button', { name: es ? /^Notas \(\d+\)$/ : /^Notes \(\d+\)$/ }).click()
    await expect(
      article.locator(
        phone(info.project.name) ? '.chr-book-nmark.is-dm' : '.chr-book-sticky.is-dm',
      ),
    ).toBeVisible()
    await expect(article.locator('.chr-book-dmnote')).toContainText(secretTexts[1]!)
    const orphan = article.getByRole('group', {
      name: es ? 'Nota sin su párrafo' : 'Note without its paragraph',
    })
    if (phone(info.project.name)) {
      // The phone keeps the page's width: a mark at the paragraph's edge opens a sheet (B8 A).
      await article
        .getByRole('button', { name: es ? /^1 nota junto a/ : /^1 note beside/ })
        .first()
        .click()
      const sheet = page.getByRole('dialog', {
        name: es ? 'Notas de este párrafo' : 'Notes on this paragraph',
      })
      await expect(sheet).toContainText('¿Quién dobló el mapa?')
      await expect(
        sheet.getByRole('button', { name: es ? 'Añadir una nota aquí' : 'Add a note here' }),
      ).toBeVisible()
      await settled(page)
      await capture(page, info.outputPath(`blocks-sheet-${language}-${theme}.png`), {
        fullPage: false,
      })
      await page.keyboard.press('Escape')
      await expect(sheet).toBeHidden()
    } else {
      await expect(orphan).toContainText(es ? 'Su párrafo se borró' : 'Its paragraph was deleted')
      // L1 A: with the notes in the margin, the index stays at the left.
      await expect(page.getByRole('navigation', { name: es ? 'Índice' : 'Contents' })).toBeVisible()
      // Every note control names its own block, pictures, separators and milestones included.
      const beside = (what: string) =>
        es ? `Añadir una nota junto a «${what}»` : `Add a note beside “${what}”`
      for (const what of [
        // The block has no caption of its own: the album picture's caption names it.
        'The tower at dawn',
        es ? 'Separador' : 'Separator',
        es ? 'Hito de Andy: Goes after Celia' : "Andy's milestone: Goes after Celia",
      ])
        await expect(article.getByRole('button', { name: beside(what), exact: true })).toHaveCount(
          1,
        )
      // The prophecy's state reads on one line.
      const lines = await article.locator('.chr-book-card-state').evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size
      })
      expect(lines).toBe(1)
    }
    await audit(page)
    await capture(page, info.outputPath(`blocks-read-${language}-${theme}.png`))
  })
}

test('RYT-217 a Player receives no DM note, not even a gap', async ({ page }) => {
  await open(page)
  const answer = page.waitForResponse(/rpc\/get_chronicle_chapter$/)
  await page.goto(bookUrl)
  const body = await (await answer).text()
  for (const text of secretTexts) expect(body).not.toContain(text)
  expect(body).not.toContain(noteIds.secret)
  expect(body).not.toContain(noteIds.page)
  expect(JSON.parse(body).dm_notes).toEqual([])
  const article = page.locator('article.chr-book-page')
  await expect(article.locator('.chr-book-say')).toBeVisible()
  await expect(article.locator('.chr-book-sticky.is-dm, .chr-book-dmnote')).toHaveCount(0)
  // Nothing marks where the DM wrote: the page has no empty dashed box.
  await expect(article.locator('[class*="is-dm"]')).toHaveCount(0)
  // The query cache holds what the server sent: no DM note text anywhere in the page.
  const html = await page.content()
  for (const text of secretTexts) expect(html).not.toContain(text)
})

test('RYT-217 marking a prophecy fulfilled closes its plot thread from the chosen episode', async ({
  page,
}, info) => {
  const { map } = await open(page)
  await page.goto(bookUrl)
  const card = page.locator('article.chr-book-page .chr-book-card')
  const fulfil = card.getByRole('button', { name: 'Marcar cumplida' })
  const dialog = page.getByRole('dialog', { name: 'Marcar la profecía cumplida' })
  // Escape returns focus to the card.
  await fulfil.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(fulfil).toBeFocused()
  await fulfil.click()
  // The chapter's episode by default (B3 A).
  await expect(dialog.getByRole('textbox', { name: 'Se cumplió en el episodio' })).toHaveValue('9')
  await settled(page)
  await capture(page, info.outputPath('blocks-fulfil.png'), { fullPage: false })
  await dialog.getByRole('button', { name: 'Marcar cumplida' }).click()
  await expect(card).toContainText('Cumplida en el episodio 9')
  await expect(card.getByRole('button', { name: 'Reabrir' })).toBeFocused()
  const saved = map.calls.filter((c) => c.method === 'save_chronicle_plot')
  expect(saved).toHaveLength(1)
  expect(saved[0]!.body.target_plot).toBe(gullPlotId)
  expect((saved[0]!.body.payload as { closed_episode: number }).closed_episode).toBe(9)
  // Undo reopens it.
  await page.getByRole('button', { name: 'Deshacer' }).click()
  await expect(card).toContainText('Abierta desde el episodio 6')
  await expect(card.getByRole('button', { name: 'Marcar cumplida' })).toBeVisible()
})

test('RYT-217 notes: write one beside a paragraph, hide them per device, re-anchor an orphan', async ({
  page,
}, info) => {
  const { book } = await open(page, { dm: true })
  await page.goto(bookUrl)
  const article = page.locator('article.chr-book-page')
  const onPhone = phone(info.project.name)
  // L1 A: notes start hidden behind "Notas (n)".
  const toggle = article.getByRole('button', { name: /^Notas \(\d+\)$/ })
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await toggle.click()

  // Add a note to the first paragraph.
  if (onPhone) {
    await article.locator('.chr-book-nrow').first().locator('.chr-book-lead').click()
    await article
      .getByRole('button', { name: /^1 nota junto a/ })
      .first()
      .click()
    await page.getByRole('button', { name: 'Añadir una nota aquí' }).click()
  } else {
    await article
      .getByRole('button', { name: /^Añadir una nota junto a/ })
      .first()
      .click()
  }
  const dialog = page.getByRole('dialog', { name: 'Nota en el margen' })
  await dialog.getByRole('textbox', { name: 'Nota' }).fill('Andy sube primero, siempre.')
  await dialog.getByRole('radio', { name: 'Verde' }).click()
  await settled(page)
  await capture(page, info.outputPath('blocks-note-dialog.png'), { fullPage: false })
  await dialog.getByRole('button', { name: 'Guardar la nota' }).click()
  await expect(dialog).toBeHidden()
  const added = book.notes().find((n) => n.body === 'Andy sube primero, siempre.')!
  expect(added.block_id).toBe('tower001')
  expect(added.colour).toBe('green')
  expect(added.dm_only).toBe(false)
  // Focus lands on the saved note, or back on the paragraph's mark on the phone.
  await expect(
    page.locator(onPhone ? '.chr-book-nmark:focus' : `[data-note="${added.id}"]:focus`),
  ).toHaveCount(1)

  // The orphan stays in sight and re-anchors to the block above its old place (B11 A).
  if (!onPhone) {
    const orphan = article.getByRole('group', { name: 'Nota sin su párrafo' })
    await orphan.getByRole('button', { name: 'Anclar al párrafo de arriba' }).click()
    await expect(orphan).toHaveCount(0)
    await expect(page.locator(`[data-note="${noteIds.orphan}"]`)).toBeFocused()
    const moved = book.notes().find((n) => n.id === noteIds.orphan)!
    expect(moved.block_id).toBe('tower004')
  }

  // Notes: shown or hidden, remembered on this device (B10 A).
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await toggle.click()
  await expect(article.locator('.chr-book-sticky, .chr-book-nmark, .chr-book-dmnote')).toHaveCount(
    0,
  )
  await page.reload()
  await expect(article.getByRole('button', { name: /^Notas \(\d+\)$/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await expect(article.locator('.chr-book-sticky')).toHaveCount(0)
  if (!onPhone) await expect(page.getByRole('navigation', { name: 'Índice' })).toBeVisible()
})

test('RYT-217 a mention changes the world from the chapter: status, milestone and a new thread', async ({
  page,
}, info) => {
  const { chronicles, map } = await open(page)
  await page.goto(bookUrl)
  const article = page.locator('article.chr-book-page')
  await article
    .getByRole('button', { name: /^Celia/ })
    .first()
    .click()
  const card = page.getByRole('dialog').filter({ hasText: 'Witch, the great enemy' })
  await expect(card.getByRole('group', { name: 'Cambiar desde el libro' })).toBeVisible()
  await settled(page)
  await capture(page, info.outputPath('blocks-person.png'), { fullPage: false })
  const newThread = card.getByRole('button', { name: 'Nuevo hilo con…' })
  const thread = page.getByRole('dialog', { name: /Celia/ })
  // One Escape closes it: the person list does not open by itself.
  await newThread.click()
  await expect(thread).toBeVisible()
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(thread).toBeHidden()
  // Focus is back on the mention that opened the card.
  const celia = article.getByRole('button', { name: /^Celia/ }).first()
  await expect(celia).toBeFocused()
  await celia.click()
  await page.getByRole('button', { name: 'Nuevo hilo con…' }).click()
  await expect(thread).toContainText('Desde el episodio 9')
  await thread.getByRole('combobox', { name: 'Persona' }).click()
  await page.getByRole('option', { name: 'Andy' }).click()
  await thread.getByRole('radio').first().click()
  await settled(page)
  await capture(page, info.outputPath('blocks-thread.png'), { fullPage: false })
  await thread.getByRole('button', { name: 'Trazar el hilo' }).click()
  await expect(thread).toBeHidden()
  const created = map.calls.find((c) => c.method === 'save_chronicle_thread')!
  const payload = created.body.payload as { from_episode: number; to_person: string }
  // A change made from chapter 9 is valid from episode 9.
  expect(payload.from_episode).toBe(9)
  expect(payload.to_person).toBe(andyId)

  await article.getByRole('button', { name: /^Andy/ }).first().click()
  await page.getByRole('button', { name: 'Cambiar su estado' }).click()
  // The card's own composer opens on a status from this chapter's episode, with focus on it.
  const composer = page.getByRole('form', { name: 'Añadir al hilo de vida' })
  await expect(composer.getByRole('radio', { name: 'Estado' })).toBeChecked()
  await expect(composer.getByRole('radio', { name: 'Estado' })).toBeFocused()
  await expect(composer.getByRole('textbox', { name: 'Desde el episodio' })).toHaveValue('9')
  expect(chronicles.calls.filter((c) => c.method === 'save_chronicle_fact')).toHaveLength(0)

  // A milestone from the book, then Undo deletes it.
  await page.getByRole('button', { name: 'Añadir un hito' }).click()
  await expect(composer.getByRole('radio', { name: 'Hito' })).toBeChecked()
  await composer.getByRole('textbox', { name: 'Qué pasó' }).fill('Sube la torre')
  await composer.getByRole('button', { name: 'Añadir', exact: true }).click()
  await expect(page.getByText(/^Andy: .*Sube la torre, desde el episodio 9\.$/)).toBeVisible()
  const fact = chronicles.calls.find((c) => c.method === 'save_chronicle_fact')!
  expect((fact.body.payload as { from_episode: number }).from_episode).toBe(9)
  // Focus lands on the new entry of the life line.
  await expect(page.locator(`[data-fact="${String(fact.body.target_fact)}"]`)).toBeFocused()
  const undo = page
    .locator('.mantine-Notification-root')
    .filter({ hasText: 'Sube la torre' })
    .getByRole('button', { name: 'Deshacer' })
  // The notice's Undo is whole on screen, even at 390px.
  await expect(undo).toBeInViewport({ ratio: 1 })
  await undo.click()
  await expect
    .poll(() => chronicles.calls.filter((c) => c.method === 'delete_chronicle_fact').length)
    .toBe(1)
})

test('RYT-217 writing: each special block is removed from its own corner, by keyboard too', async ({
  page,
}) => {
  await open(page)
  await page.goto(bookUrl)
  const article = page.locator('article.chr-book-page')
  await article.getByRole('button', { name: 'Escribir' }).click()
  const card = article.locator('.chr-book-card')
  const remove = article.getByRole('button', { name: 'Quitar el bloque: Profecía «La Torre»' })
  await expect(remove).toBeVisible()
  // The icon sits beside the card, never over it or its field, on the phone too.
  const a = (await remove.boundingBox())!
  const b = (await card.boundingBox())!
  expect(a.x >= b.x + b.width || a.y + a.height <= b.y).toBe(true)
  const text = page.getByRole('textbox', { name: 'Texto del capítulo' })
  const special = text.locator('.chr-book-special')
  const before = await special.count()
  // Removing by keyboard leaves a caret in the text: the next key types, it replaces no block.
  await remove.focus()
  await page.keyboard.press('Enter')
  await expect(card).toHaveCount(0)
  await expect(text).toBeFocused()
  await page.keyboard.type('x')
  await expect(special).toHaveCount(before - 1)
  // The same with a click while the caret is in a paragraph.
  await text.locator('p').first().click()
  await article
    .getByRole('button', { name: /^Quitar el bloque: Tirada/ })
    .first()
    .click()
  await expect(special).toHaveCount(before - 2)
  await page.keyboard.type('y')
  await expect(special).toHaveCount(before - 2)
  await expect(text.locator('.chr-book-milestone')).toHaveCount(1)
  await expect(text.locator('.chr-book-threadmap')).toHaveCount(1)
  await audit(page)
})

test('RYT-217 writing: a roll and a dialogue from the blocks, and @ creates someone new', async ({
  page,
}, info) => {
  test.skip(phone(info.project.name), 'The phone inserts through the same list in a sheet')
  const { book, chronicles } = await open(page)
  await page.goto(bookUrl)
  const article = page.locator('article.chr-book-page')
  await article.getByRole('button', { name: 'Escribir' }).click()
  const body = page.getByRole('textbox', { name: 'Texto del capítulo' })
  await expect(body).toBeFocused()
  await body.locator('p').last().click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/')
  await settled(page)
  await capture(page, info.outputPath('blocks-slash.png'), { fullPage: false })
  await page.keyboard.type('tira')
  await page.getByRole('option', { name: 'Tirada' }).click()
  const roll = page.getByRole('dialog', { name: 'Tirada' })
  await roll.getByRole('textbox', { name: 'Resultado' }).fill('3')
  await roll.getByRole('textbox', { name: 'Qué se tiró' }).fill('Sigilo')
  await settled(page)
  await capture(page, info.outputPath('blocks-roll.png'), { fullPage: false })
  await roll.getByRole('button', { name: 'Poner la tirada' }).click()
  await expect(article.locator('.chr-book-roll').last()).toContainText('Sigilo')
  await expect
    .poll(() => JSON.stringify(book.chapters().find((c) => c.id === thirdChapterId)!.body), {
      timeout: 8_000,
    })
    .toContain('"check":"Sigilo"')

  // @ offers to create a name that is not in the cast, from this chapter's episode (B12 A).
  await body.locator('p').last().click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('@Ismene')
  await settled(page)
  await capture(page, info.outputPath('blocks-create.png'), { fullPage: false })
  await page.getByRole('option', { name: 'Crear «Ismene» en el reparto' }).click()
  await expect
    .poll(() => chronicles.calls.filter((c) => c.method === 'save_chronicle_person').length)
    .toBe(1)
  const person = chronicles.calls.find((c) => c.method === 'save_chronicle_person')!
  expect((person.body.payload as { first_episode: number; name: string }).first_episode).toBe(9)
  await expect(body.locator('.chr-book-mention').last()).toHaveText('Ismene')
  await audit(page)
  await capture(page, info.outputPath('blocks-write.png'))
})
