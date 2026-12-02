import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { expectTouchTargets } from './fixtures/audit.ts'

// RYT-192 to RYT-195: the Forge, the Oracle and the DM Center's adventures against a stubbed
// server function. Nothing reaches the provider.
const glossaryUrl = `./campaign/${campaignId}/glossary`
const size = (project: string) =>
  project === 'identity-mobile' ? 'mobile' : project === 'identity-tablet' ? 'tablet' : null
const sse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`

const spell = {
  kind: 'spell',
  key: 'frost-snare',
  name_en: '',
  name_es: 'Lazo de escarcha',
  data: {
    index: {
      id: 'spell.frost-snare',
      cat: 'spell',
      en: '',
      es: 'Lazo de escarcha',
      lv: 1,
      sc: 'evocation',
    },
    es: {
      page: 1,
      summary: 'Un lazo de hielo frena a una criatura.',
      blocks: [{ t: 'p', x: 'La criatura hace una salvación de Fuerza o queda apresada.' }],
      spell: { time: '1 acción', range: '18 m', components: 'SV', duration: '1 minuto' },
    },
  },
}

const adventure = {
  title: 'Lo que duerme bajo Veta Honda',
  premise: 'Un culto reabre unas minas para despertar a un guardián.',
  sessions: [
    {
      title: 'El pueblo callado',
      summary: 'Los mineros desaparecen.',
      quests: [
        { title: 'Los mineros perdidos', summary: 'Encontrarlos.', body: 'Bajan de noche.' },
      ],
      npcs: [{ name: 'Hermana Ilse', look: 'Anciana', wants: 'Paz', knows: 'El culto' }],
      encounters: [],
      loot: [],
    },
  ],
}

type Reply = (input: Record<string, unknown>) => string
async function stubAi(
  page: Page,
  options: { assistants: string[]; remaining?: number; reply: Reply },
) {
  const requests: Record<string, unknown>[] = []
  await page.route(/\/rest\/v1\/rpc\/ai_my_status$/, (route) =>
    route.fulfill({
      json: {
        assistants: options.assistants,
        campaign_spent_usd: 1.2,
        campaign_cap_usd: 30,
        oracle_remaining_usd: options.remaining ?? null,
      },
    }),
  )
  await page.route(/\/functions\/v1\/ai(-pre)?$/, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 })
    const body = route.request().postDataJSON() as Record<string, unknown>
    requests.push(body)
    if (body.job)
      return route.fulfill({
        json: {
          job:
            body.job === 'poll'
              ? { state: 'done', result: adventure, costUsd: 0.04 }
              : { state: 'queued' },
        },
      })
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: options.reply(body),
    })
  })
  return requests
}

test('the DM describes a spell, sees it as a glossary card and opens it in the editor', async ({
  page,
}, info) => {
  test.setTimeout(60_000)
  await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  const requests = await stubAi(page, {
    assistants: ['forge', 'importer', 'oracle'],
    reply: () =>
      sse('step', { tool: 'search_entries' }) +
      sse('entry', { entry: spell }) +
      sse('done', { result: { entries: [spell] }, costUsd: 0.05 }),
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(glossaryUrl)
  await page.getByRole('button', { name: 'Nueva entrada' }).click()
  const editor = page.getByRole('dialog', { name: 'Nueva entrada' })
  const describe = editor.getByRole('region', { name: 'Describir' })
  await expect(describe.getByText('Este mes, campaña: 1,20 US$ de 30,00 US$')).toBeVisible()
  await describe.getByLabel('Describe el hechizo').fill('Un truco de hielo que frena al objetivo')
  const shot = size(info.project.name)
  if (shot && process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `docs/evidence/RYT-192/describe-spell-${shot}.png` })
  await describe.getByRole('button', { name: 'Crear borrador' }).click()
  const draft = describe.getByLabel('Borrador')
  await expect(draft).toContainText('Lazo de escarcha')
  await expect(draft).toBeFocused()
  expect(requests[0]).toMatchObject({
    assistant: 'forge',
    campaignId,
    input: {
      kind: 'spell',
      target: 'campaign',
      language: 'es',
      fields: { level: '1', school: 'evocation' },
    },
  })
  if (shot && process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `docs/evidence/RYT-192/describe-draft-${shot}.png` })
  await expectTouchTargets(page, '[role="dialog"] .afg-panel button:visible')
  const axe = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze()
  expect(axe.violations).toEqual([])

  // A paid draft on screen is not thrown away by Escape without asking.
  await page.keyboard.press('Escape')
  const discard = page.getByRole('dialog', { name: '¿Descartar los cambios?' })
  await expect(discard).toBeVisible()
  await discard.getByRole('button', { name: 'Seguir editando' }).click()
  await expect(discard).toBeHidden()
  await describe.getByRole('button', { name: 'Abrir en el editor' }).click()
  await expect(editor.getByRole('region', { name: 'Describir' })).toHaveCount(0)
  await expect(editor.getByLabel('Nombre', { exact: false }).first()).toHaveValue(
    'Lazo de escarcha',
  )
})

test('"Stop" ends the draft in progress without sending another request', async ({ page }) => {
  test.setTimeout(60_000)
  await identityFixture(page, { modules: ['party', 'glossary'], homebrew: true })
  await page.route(/\/rest\/v1\/rpc\/ai_my_status$/, (route) =>
    route.fulfill({
      json: { assistants: ['forge'], campaign_spent_usd: 0, campaign_cap_usd: 30 },
    }),
  )
  let calls = 0
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  await page.route(/\/functions\/v1\/ai(-pre)?$/, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 })
    calls++
    await held
    await route.abort().catch(() => {})
  })
  await page.goto(glossaryUrl)
  await page.getByRole('button', { name: 'Nueva entrada' }).click()
  const describe = page
    .getByRole('dialog', { name: 'Nueva entrada' })
    .getByRole('region', { name: 'Describir' })
  await describe.getByLabel('Describe el hechizo').fill('Un truco de hielo')
  await describe.getByRole('button', { name: 'Crear borrador' }).click()
  const stop = describe.getByRole('button', { name: 'Detener' })
  await expect(stop).toBeFocused()
  await stop.click()
  await expect(describe.getByRole('button', { name: 'Crear borrador' })).toBeVisible()
  await page.waitForTimeout(500)
  expect(calls).toBe(1)
  release()
})

test('a Player asks the Oracle from the glossary and opens the entry it cites', async ({
  page,
}, info) => {
  test.setTimeout(60_000)
  await identityFixture(page, { modules: ['party', 'glossary'], player: true })
  const requests = await stubAi(page, {
    assistants: ['oracle'],
    remaining: 1.5,
    reply: () =>
      sse('step', { tool: 'search_entries' }) +
      sse('done', {
        result: {
          answer: 'Las tiradas de ataque contra ti tienen ventaja si el atacante está a 1,5 m.',
          cites: [{ id: 'condition.prone', name: 'Derribado' }],
        },
        costUsd: 0.03,
      }),
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(glossaryUrl)
  await page.getByRole('button', { name: 'Preguntar', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: 'Oráculo' })
  await expect(sheet.getByRole('note')).toContainText('proveedor del modelo de IA')
  await sheet.getByRole('button', { name: 'Entendido' }).click()
  await expect(sheet.getByText('Te quedan unas 50 preguntas este mes.')).toBeVisible()
  await sheet.getByLabel('Tu pregunta').fill('¿Qué pasa si estoy derribado y me atacan?')
  await sheet.getByRole('button', { name: 'Preguntar' }).click()
  await expect(sheet.getByText('tienen ventaja si el atacante')).toBeVisible()
  expect(requests[0]).toMatchObject({
    assistant: 'oracle',
    campaignId,
    input: { language: 'es', question: '¿Qué pasa si estoy derribado y me atacan?' },
  })
  const shot = size(info.project.name)
  if (shot && process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `docs/evidence/RYT-194/oracle-answer-${shot}.png` })
  await expectTouchTargets(page, '[role="dialog"] button:visible')
  const axe = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze()
  expect(axe.violations).toEqual([])
  // Clearing the questions can be undone.
  await sheet.getByRole('button', { name: 'Borrar preguntas' }).click()
  await expect(sheet.getByText('tienen ventaja si el atacante')).toHaveCount(0)
  await sheet.getByRole('button', { name: 'Deshacer' }).click()
  await expect(sheet.getByText('tienen ventaja si el atacante')).toBeVisible()
  // The cited entry opens on the glossary page and the sheet steps aside.
  await sheet.getByRole('link', { name: 'Derribado' }).click()
  await expect(page).toHaveURL(/\/glossary\/condition\.prone$/)
  await expect(sheet).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Derribado' }).first()).toBeVisible()
})

test('the DM prepares an adventure in the background and reviews it piece by piece', async ({
  page,
}, info) => {
  test.setTimeout(60_000)
  await identityFixture(page, { modules: ['party', 'glossary', 'quests'] })
  let saved = 0
  await page.route(/\/rest\/v1\/rpc\/save_quest$/, (route) => {
    saved++
    return route.fulfill({
      json: {
        id: crypto.randomUUID(),
        title: 'x',
        summary: '',
        status: 'active',
        published: false,
        revision: 1,
        note: '',
        changed_at: '2026-11-30T10:00:00Z',
        updated_at: null,
        seen_at: null,
        objectives: [],
      },
    })
  })
  const requests = await stubAi(page, {
    assistants: ['forge', 'importer', 'oracle'],
    reply: () => '',
  })
  await page.route(/\/rest\/v1\/rpc\/ai_my_jobs$/, (route) =>
    route.fulfill({
      json: [
        {
          id: '7d2c1e0a-1111-4222-8333-944455556666',
          assistant: 'forge',
          kind: 'adventure',
          state: 'settled',
          cost_usd: 0.04,
          created_at: '2026-11-30T10:00:00Z',
          settled_at: '2026-11-30T10:10:00Z',
          has_result: true,
        },
      ],
    }),
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/members?panel=content`)
  const jobs = page.getByRole('region', { name: 'Aventuras con IA' })
  await expect(jobs.getByText('Lista · 0,04 US$')).toBeVisible()
  await jobs.getByRole('button', { name: 'Nueva aventura' }).click()
  await jobs.getByLabel('Premisa').fill('Un culto despierta algo bajo las minas')
  await jobs.getByRole('button', { name: 'Preparar' }).click()
  await expect(page.getByText('Aventura en preparación.', { exact: false })).toBeVisible()
  expect(requests.find((r) => r.job === 'submit')).toMatchObject({
    assistant: 'forge',
    input: { kind: 'adventure', target: 'campaign', fields: { sessions: 3 } },
  })
  const shot = size(info.project.name)
  if (shot && process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `docs/evidence/RYT-195/jobs-${shot}.png` })

  await jobs.getByRole('button', { name: 'Revisar Aventura' }).click()
  const review = page.getByRole('dialog', { name: 'Lo que duerme bajo Veta Honda' })
  await expect(review.getByText('Sesión 1 · El pueblo callado')).toBeVisible()
  await expect(review.getByRole('checkbox', { name: 'Incluir Hermana Ilse' })).toBeChecked()
  if (shot && process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `docs/evidence/RYT-195/adventure-review-${shot}.png` })
  const axe = await new AxeBuilder({ page })
    .include('[role="dialog"]')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze()
  expect(axe.violations).toEqual([])
  await review.getByRole('button', { name: 'Añadir 2' }).click()
  await expect(page.getByText('2 piezas añadidas.')).toBeVisible()
  expect(saved).toBe(2)
})

test('a new quest offers a proposed hook inside its own form and takes it', async ({
  page,
}, info) => {
  test.setTimeout(60_000)
  await identityFixture(page, { modules: ['party', 'quests'] })
  const hooks = [
    { title: 'Los mineros perdidos', summary: 'Desaparecen de noche.', body: 'Bajan.' },
    { title: 'La mina sellada', summary: 'Algo despierta abajo.', body: 'Suben.' },
  ]
  let asked = 0
  await stubAi(page, {
    assistants: ['forge', 'importer', 'oracle'],
    reply: () => sse('done', { result: hooks[Math.min(asked++, 1)], costUsd: 0.02 }),
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route(/\/rest\/v1\/rpc\/list_quests$/, (route) =>
    route.fulfill({ json: { dm: true, quests: [] } }),
  )
  await page.goto(`./campaign/${campaignId}/quests`)
  await page.getByRole('button', { name: 'Nueva misión' }).first().click()
  const form = page.getByRole('form', { name: 'Nueva misión' })
  // The proposals live in the quest's form, so the page keeps one editor column.
  await expect(form.getByRole('button', { name: 'Proponer gancho' })).toBeVisible()
  await form.getByRole('button', { name: 'Proponer gancho' }).click()
  await form.getByRole('button', { name: 'Proponer', exact: true }).click()
  await form.getByRole('button', { name: 'Usar Los mineros perdidos' }).click()
  await expect(form.getByLabel('Título')).toHaveValue('Los mineros perdidos')
  await expect(form.getByLabel('Título')).toBeFocused()
  const shot = size(info.project.name)
  if (shot && process.env.RYT_EVIDENCE)
    await page.screenshot({ path: `docs/evidence/RYT-193/quest-hook-${shot}.png` })
  // A second proposal replaces what the first one wrote, never what the DM typed.
  await form.getByLabel('Título').fill('Mi título')
  await form.getByRole('button', { name: 'Proponer otra vez' }).click()
  await form.getByRole('button', { name: 'Usar La mina sellada' }).click()
  await expect(form.getByLabel('Título')).toHaveValue('Mi título')
  await expect(form.getByLabel('Lo que ven los jugadores')).toHaveValue('Algo despierta abajo.')
})

test('RYT-206 an item described in a Spanish campaign opens in the form with its English name', async ({
  page,
}) => {
  test.setTimeout(60_000)
  await identityFixture(page, { inventory: true, sheet: 'complete' })
  const blade = {
    kind: 'item',
    key: 'ember-blade',
    name_en: 'Ember Blade',
    name_es: 'Hoja de ascuas',
    data: {
      index: { category: 'weapon', icon: 'sword', rarity: 'rare', costCp: 50000 },
      es: { description: 'La hoja humea y prende la yesca al tocarla.' },
    },
  }
  await stubAi(page, {
    assistants: ['forge'],
    reply: () => sse('entry', { entry: blade }) + sse('done', { result: { entries: [blade] } }),
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/members?panel=items`)
  await page.getByRole('button', { name: 'Más formas de crear' }).click()
  await page.getByRole('menuitem', { name: 'Describir con IA' }).click()
  const editor = page.getByRole('dialog', { name: 'Forjar objeto' })
  const describe = editor.getByRole('region', { name: 'Describir' })
  await describe.getByLabel('Describe el objeto').fill('Una espada que humea')
  await describe.getByRole('button', { name: 'Crear borrador' }).click()
  await expect(describe.getByLabel('Borrador')).toContainText('Hoja de ascuas')
  await describe.getByRole('button', { name: 'Abrir en el editor' }).click()
  // The draft opens on the first step with both names; the description stays in Spanish only.
  await expect(editor.getByRole('textbox', { name: 'Nombre', exact: true })).toHaveValue(
    'Hoja de ascuas',
  )
  const english = editor.getByRole('textbox', { name: 'Nombre en inglés', exact: true })
  // Phones keep the second language in its own tab.
  if (!(await english.isVisible())) await editor.getByRole('tab', { name: /English/ }).click()
  await expect(english).toHaveValue('Ember Blade')
})
