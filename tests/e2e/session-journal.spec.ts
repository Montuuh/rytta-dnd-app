import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { identityFixture, campaignId } from './fixtures/identity.ts'
import { capture, expectTouchTargets, handOff } from './fixtures/audit.ts'
import { goldServer } from './fixtures/gold.ts'
import { coverCampaign } from './fixtures/chronicles-cover.ts'
import { liveServer } from './fixtures/chronicles-live.ts'
import { enterPlayerView } from './fixtures/player-view.ts'

/** The close ends in the episode (RYT-258): a campaign with a chronicle nobody has begun. */
async function chronicle(page: Page) {
  const server = await coverCampaign(page, { campaign: 'new', dm: true })
  await liveServer({ dm: true, book: server.book }).install(page)
  return server
}

test('RYT-145 the DM can skip combat, grant loot, and carry private notes and the table’s summary across sessions', async ({
  page,
  browser,
}, info) => {
  const url = `./campaign/${campaignId}/session`
  let saved = {
    lastEncounter: null,
    privateNote: '',
    nextScene: '',
    pendingReward: '',
    sharedRecap: '',
    revision: 0,
  }
  await identityFixture(page, { inventory: true, party: true })
  // RYT-211: the pending reward is a promise now; the journal keeps them.
  await goldServer().install(page)
  const server = await chronicle(page)
  await page.route('**/rpc/list_encounters', (r) => r.fulfill({ json: [] }))
  await page.route('**/rpc/get_session_continuity', (r) => r.fulfill({ json: saved }))
  await page.route('**/rpc/save_session_continuity', (r) => {
    const payload = r.request().postDataJSON()
    expect(payload.expected_revision).toBe(saved.revision)
    // RYT-258: the journal shares no recap any more; null leaves an older one alone.
    expect(payload.shared_recap).toBeNull()
    saved = {
      lastEncounter: null,
      privateNote: payload.private_note,
      nextScene: payload.next_scene,
      pendingReward: payload.pending_reward,
      sharedRecap: saved.sharedRecap,
      revision: saved.revision + 1,
    }
    return r.fulfill({ json: { revision: saved.revision } })
  })
  await page.goto(url)
  // RYT-262: a journal nobody has written shows an example, named as one, with the journal's labels.
  const example = page.getByRole('region', { name: 'Ejemplo' })
  await expect(example.getByRole('term')).toHaveText([
    'Último encuentro',
    'Prometido al grupo',
    'Próxima escena',
    'Cabo suelto privado',
    'La última vez',
  ])
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await capture(page, info.outputPath('session-example.png'))
  await page.getByRole('button', { name: 'Terminar la partida de hoy', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Revisar combate' })).toBeFocused()
  await page.getByRole('button', { name: 'Omitir' }).click()
  await page.getByRole('button', { name: 'Prometer una recompensa' }).click()
  const promise = page.getByRole('dialog', { name: 'Prometer una recompensa' })
  await promise.getByLabel('Objetos o favores').fill('Dos monedas para Bea')
  await promise.getByRole('button', { name: 'Guardar la promesa' }).click()
  await expect(promise).toHaveCount(0)
  await expect(page.getByText('Dos monedas para Bea', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Repartir objetos ahora' }).click()
  const loot = page.getByRole('dialog')
  // RYT-265: from the journal too, things start for the stash.
  await expect(loot.getByRole('button', { name: 'Al alijo', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await loot.getByRole('button', { name: /^Poción de curación/ }).click()
  if (page.viewportSize()!.width < 768)
    await loot.getByRole('button', { name: 'Ver el carrito' }).click()
  await handOff(page)
  await loot.getByRole('button', { name: 'Entregar 1 cosa' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Objetos entregados' })).toBeVisible()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await page.getByLabel('Cabo suelto privado').fill('El cuervo es un espía')
  await page.getByLabel('Próxima escena').fill('El molino')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('heading', { name: 'Episodio 1' })).toBeFocused()
  await page.getByRole('textbox', { name: 'Resumen para la mesa' }).fill('Llegasteis al río')
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await expectTouchTargets(page, 'main button:visible')
  await capture(page, info.outputPath('session-wizard.png'))
  await page.getByRole('button', { name: 'Guardar y terminar' }).click()
  await expect(page.getByText('Partida terminada')).toBeVisible()
  await page.reload()
  await expect(page.getByText('El molino', { exact: true })).toBeVisible()
  await expect(example).toHaveCount(0)
  for (const value of ['El molino', 'El cuervo es un espía', 'Dos monedas para Bea'])
    await expect(page.getByText(value, { exact: true })).toBeVisible()
  const other = await browser.newContext({ baseURL: info.project.use.baseURL })
  try {
    const player = await other.newPage()
    await identityFixture(player, { player: true, modules: ['party', 'chronicles'] })
    await server.install(player)
    let dmReads = 0
    player.on('request', (req) => {
      if (req.url().includes('/rpc/get_session_continuity')) dmReads++
    })
    await player.goto(url)
    await expect(player.getByText('Llegasteis al río')).toBeVisible()
    await expect(player.getByText('El cuervo es un espía')).toHaveCount(0)
    await expect(player.getByText('El molino')).toHaveCount(0)
    expect(dmReads).toBe(0)
    await page.getByRole('button', { name: 'Terminar la partida de hoy', exact: true }).click()
    await page.getByRole('button', { name: 'Omitir', exact: true }).click()
    await page.getByRole('button', { name: 'Omitir', exact: true }).click()
    // A changed step can no longer be skipped, only gone on from.
    await page.getByLabel('Cabo suelto privado').fill('Borrador que se omite')
    await expect(page.getByRole('button', { name: 'Omitir', exact: true })).toHaveCount(0)
    await page.getByLabel('Cabo suelto privado').fill('El cuervo es un espía')
    await page.getByRole('button', { name: 'Omitir', exact: true }).click()
    // The same night: the episode already told, as it was told, and nothing is written again.
    await expect(page.getByRole('textbox', { name: 'Resumen para la mesa' })).toHaveValue(
      'Llegasteis al río',
    )
    const writes = () =>
      server.book.calls.filter((c) => c.method === 'write_chronicle_summary').length
    expect(writes()).toBe(1)
    await page.getByRole('button', { name: 'Guardar y terminar' }).click()
    await expect(page.getByText('El cuervo es un espía', { exact: true })).toBeVisible()
    expect(writes()).toBe(1)
    await player.reload()
    await expect(player.getByText('Llegasteis al río')).toBeVisible()
    expect(dmReads).toBe(0)
  } finally {
    await other.close()
  }
})
test('RYT-145 a stale close keeps the DM draft and offers the current saved version', async ({
  page,
}) => {
  const url = `./campaign/${campaignId}/session?close=1`
  const server = {
    lastEncounter: null,
    privateNote: 'Mesa anterior',
    sharedRecap: '',
    pendingReward: '',
    nextScene: '',
    revision: 1,
  }
  await identityFixture(page)
  await chronicle(page)
  await page.route('**/rpc/list_encounters', (r) => r.fulfill({ json: [] }))
  await page.route('**/rpc/get_session_continuity', (r) => r.fulfill({ json: server }))
  await page.route('**/rpc/save_session_continuity', (r) => {
    server.privateNote = 'Cambio desde la tableta'
    server.revision = 2
    return r.fulfill({ status: 400, json: { code: 'P0001', message: 'Stale revision' } })
  })
  await page.goto(url)
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await page.getByLabel('Cabo suelto privado').fill('Cambio desde el móvil')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await page.getByRole('textbox', { name: 'Resumen para la mesa' }).fill('Llegasteis al río')
  await page.getByRole('button', { name: 'Guardar y terminar' }).click()
  await expect(page.getByRole('alert')).toContainText('Tus cambios siguen aquí')
  await expect(page.getByRole('textbox', { name: 'Resumen para la mesa' })).toHaveValue(
    'Llegasteis al río',
  )
  await page.getByRole('button', { name: 'Atrás' }).click()
  await expect(page.getByLabel('Cabo suelto privado')).toHaveValue('Cambio desde el móvil')
  await page
    .getByRole('button', { name: 'Descartar mi borrador y cargar el diario guardado' })
    .click()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByLabel('Cabo suelto privado')).toHaveValue('Cambio desde la tableta')
})
test('RYT-145 the DM can read the published recap in player preview', async ({ page }) => {
  await identityFixture(page, { party: true, modules: ['party', 'combat'] })
  await chronicle(page)
  await page.route('**/rpc/get_last_summary', (r) =>
    r.fulfill({
      json: {
        source: 'recap',
        episode: null,
        title: '',
        summary: 'Resumen publicado',
        played_on: null,
        at: null,
        author: null,
      },
    }),
  )
  await page.goto(`./campaign/${campaignId}/members`)
  await enterPlayerView(page)
  await page.getByRole('link', { name: 'RYTTA The Sunken Coast · Inicio' }).click()
  let dmReads = 0
  page.on('request', (r) => {
    if (r.url().includes('/rpc/get_session_continuity')) dmReads++
  })
  // Crónicas is off for Players here, so the card opens the page that reads it (T3).
  await page.getByRole('link', { name: 'La última vez' }).click()
  await expect(page.getByRole('heading', { name: 'La última vez' })).toBeVisible()
  await expect(page.getByText('Resumen publicado')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Diario de sesión' })).toBeHidden()
  expect(dmReads).toBe(0)
})
test('RYT-145 a failed save can be retried with the same request and private note', async ({
  page,
}) => {
  await identityFixture(page)
  await chronicle(page)
  await page.route('**/rpc/list_encounters', (r) => r.fulfill({ json: [] }))
  let attempt: string | undefined
  await page.route('**/rpc/save_session_continuity', (r) => {
    const payload = r.request().postDataJSON()
    expect(payload.private_note).toBe('Llave oculta')
    if (!attempt) {
      attempt = payload.request_id
      return r.fulfill({ status: 500, json: { code: 'XX000', message: 'Unavailable' } })
    }
    expect(payload.request_id).toBe(attempt)
    return r.fulfill({ json: { revision: 1 } })
  })
  await page.goto(`./campaign/${campaignId}/session?close=1`)
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await page.getByLabel('Cabo suelto privado').fill('Llave oculta')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await page.getByRole('button', { name: 'Guardar y terminar' }).click()
  await expect(page.getByRole('alert')).toContainText('Tus cambios siguen aquí')
  await page.getByRole('button', { name: 'Guardar y terminar' }).click()
  await expect(page.getByText('Partida terminada')).toBeVisible()
})
