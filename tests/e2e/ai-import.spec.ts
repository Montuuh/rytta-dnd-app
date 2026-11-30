import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'

// RYT-191: the importer sheet against a stubbed server function. The model's entries arrive as
// server-sent events; nothing reaches the provider.
const glossaryUrl = `./campaign/${campaignId}/glossary`
const size = (project: string) =>
  project === 'identity-mobile' ? 'mobile' : project === 'identity-tablet' ? 'tablet' : null

const spell = {
  kind: 'spell',
  key: 'ember-dart',
  name_en: '',
  name_es: 'Dardo de ascuas',
  data: {
    index: {
      id: 'spell.ember-dart',
      cat: 'spell',
      en: '',
      es: 'Dardo de ascuas',
      lv: 1,
      sc: 'evocation',
    },
    es: {
      page: 1,
      summary: 'Un dardo de brasas golpea a una criatura y la quema.',
      blocks: [{ t: 'p', x: 'Haz un ataque de conjuro a distancia: 2d6 de daño de fuego.' }],
      spell: { time: '1 acción', range: '36 m', components: 'SV', duration: 'Instantánea' },
    },
  },
}
const subclass = {
  kind: 'subclass',
  key: 'oath-of-embers',
  name_en: '',
  name_es: 'Juramento de las ascuas',
  data: {
    index: { class: 'paladin' },
    es: {
      page: 1,
      summary: 'Paladines del fuego.',
      blocks: [{ t: 'p', x: 'Juran por la llama.' }],
    },
  },
}
const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

async function stubImporter(page: Page, entries: unknown[] = [spell, subclass]) {
  const requests: unknown[] = []
  await page.route(/\/rest\/v1\/rpc\/ai_my_status$/, (route) =>
    route.fulfill({
      json: {
        assistants: ['forge', 'importer', 'oracle'],
        campaign_spent_usd: 1.2,
        campaign_cap_usd: 30,
      },
    }),
  )
  await page.route(/\/functions\/v1\/ai(-pre)?$/, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 })
    requests.push(route.request().postDataJSON())
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body:
        entries.map((entry) => sse('entry', { entry })).join('') +
        sse('done', { result: { entries }, costUsd: 0.01 }),
    })
  })
  return requests
}

test('the DM imports a pasted spell into the campaign glossary and sees why a subclass is refused', async ({
  page,
}, info) => {
  test.setTimeout(60_000)
  const f = await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  const requests = await stubImporter(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(glossaryUrl)
  await page.getByRole('button', { name: 'Importar desde texto, web, foto o PDF' }).click()
  const sheet = page.getByRole('dialog', { name: 'Importar' })
  await expect(sheet.getByText('Este mes, campaña: 1,20 US$ de 30,00 US$')).toBeVisible()
  const shot = size(info.project.name)
  if (shot && process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `docs/evidence/RYT-191/import-idle-${shot}.png` })

  await sheet.getByLabel('Texto o enlace').fill('Dardo de ascuas. Conjuro de nivel 1…')
  await sheet.getByRole('button', { name: 'Leer' }).click()
  const card = sheet.getByRole('article').filter({ hasText: 'Dardo de ascuas' })
  await expect(card).toContainText('Conjuro, al glosario')
  await expect(card).toContainText('Nivel 1')
  await expect(card.getByRole('checkbox', { name: 'Incluir Dardo de ascuas' })).toBeChecked()
  const refused = sheet.getByRole('article').filter({ hasText: 'Juramento de las ascuas' })
  await expect(refused).toContainText('solo se importan en la Biblioteca')
  await expect(refused.getByRole('checkbox')).toHaveCount(0)
  expect(requests[0]).toMatchObject({
    assistant: 'importer',
    campaignId,
    input: { mode: 'read', target: 'campaign', language: 'es', hint: 'spell' },
  })
  if (shot && process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `docs/evidence/RYT-191/import-review-${shot}.png` })
  await expectTouchTargets(page, '[role="dialog"] button:visible')
  await expectTouchTargets(page, '[role="dialog"] [role="checkbox"]:visible')

  // Closing over paid proposals asks first; keeping them leaves the review as it was.
  await page.keyboard.press('Escape')
  const ask = sheet.getByRole('alertdialog')
  await expect(ask).toContainText('¿Descartar las 2 propuestas?')
  await ask.getByRole('button', { name: 'Seguir revisando' }).click()
  await expect(card).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Añadir 1' })).toBeFocused()

  // At 150% text the pinned footer wraps instead of cutting its buttons.
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  for (const name of ['Importar otra cosa', 'Añadir 1']) {
    const button = sheet.getByRole('button', { name })
    const fits = await button.evaluate((node) => {
      const box = node.getBoundingClientRect()
      const label = node.querySelector('.mantine-Button-label') ?? node
      return box.right <= innerWidth && label.scrollWidth <= label.clientWidth + 1
    })
    expect(fits, name).toBe(true)
  }
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))
  const axe = await new AxeBuilder({ page }).include('[role="dialog"]').analyze()
  expect(axe.violations).toEqual([])

  await sheet.getByRole('button', { name: 'Añadir 1' }).click()
  await expect(page.getByText('1 entrada añadida.')).toBeVisible()
  const saves = f.calls.filter((call) => call.method === 'save_glossary_entry')
  expect(saves).toHaveLength(1)
  expect(saves[0]!.body.payload).toMatchObject({
    category: 'spell',
    name: 'Dardo de ascuas',
    facts: expect.arrayContaining([{ label: 'Fuente', value: 'texto pegado' }]),
  })
})

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const) {
  test(`the import sheet reads in each language and theme (${language}, ${theme})`, async ({
    page,
  }, info) => {
    limitMatrix(info, language === 'es' && theme === 'default')
    const es = language === 'es'
    await page.addInitScript(
      ({ language, theme }) => {
        localStorage.setItem('rytta-language', language)
        localStorage.setItem('rytta-theme', theme)
      },
      { language, theme },
    )
    await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
    await stubImporter(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(glossaryUrl)
    await page
      .getByRole('button', {
        name: es ? 'Importar desde texto, web, foto o PDF' : 'Import from text, web, photo or PDF',
      })
      .click()
    const sheet = page.getByRole('dialog', { name: es ? 'Importar' : 'Import' })
    const base = `docs/evidence/ui-review/ryt-191/${info.project.name}-${language}-${theme}`
    await capture(page, `${base}-idle.png`, { fullPage: false })
    await sheet.getByLabel(es ? 'Texto o enlace' : 'Text or link').fill('Dardo de ascuas')
    await sheet.getByRole('button', { name: es ? 'Leer' : 'Read' }).click()
    // The stubbed spell is Spanish only, so in English it waits for its translation.
    await expect(
      sheet.getByRole('button', { name: es ? 'Importar otra cosa' : 'Import something else' }),
    ).toBeVisible()
    await capture(page, `${base}-review.png`, { fullPage: false })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    const axe = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze()
    expect(axe.violations.map((v) => v.id)).toEqual([])
  })
}

test('a source with nothing to import returns to the box and says what to try', async ({
  page,
}) => {
  await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await stubImporter(page, [])
  await page.goto(glossaryUrl)
  await page.getByRole('button', { name: 'Importar desde texto, web, foto o PDF' }).click()
  const sheet = page.getByRole('dialog', { name: 'Importar' })
  const box = sheet.getByLabel('Texto o enlace')
  await box.fill('https://example.com/nada')
  await sheet.getByRole('button', { name: 'Leer' }).click()
  await expect(sheet.getByRole('alert')).toContainText('No hay nada que importar')
  await expect(box).toHaveValue('https://example.com/nada')
  await expect(sheet.getByRole('button', { name: /Añadir/ })).toHaveCount(0)
})

test('discarding a review closes the sheet and the next import starts empty', async ({ page }) => {
  await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await stubImporter(page)
  await page.goto(glossaryUrl)
  const open = page.getByRole('button', { name: 'Importar desde texto, web, foto o PDF' })
  await open.click()
  const sheet = page.getByRole('dialog', { name: 'Importar' })
  await sheet.getByLabel('Texto o enlace').fill('Dardo de ascuas')
  await sheet.getByRole('button', { name: 'Leer' }).click()
  await expect(sheet.getByRole('button', { name: 'Añadir 1' })).toBeVisible()
  await sheet.getByRole('button', { name: 'Cerrar' }).click()
  await sheet.getByRole('alertdialog').getByRole('button', { name: 'Descartar' }).click()
  await expect(sheet).toBeHidden()
  await open.click()
  await expect(
    page.getByRole('dialog', { name: 'Importar' }).getByLabel('Texto o enlace'),
  ).toHaveValue('')
})
