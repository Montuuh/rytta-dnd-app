import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { identityFixture, campaignId, characterId } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'
import { forgeToEnd } from './fixtures/storeroom.ts'

// RYT-220 to RYT-224: proposal pictures, change proposals, a Player's own copy and pack items a
// Player takes on their own.
const satchel = `./campaign/${campaignId}/inventory`
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8UaHBgA0wYRUdtBIAHicBeAYWg8oAAAAASUVORK5CYII=',
  'base64',
)

async function audit(page: Page, path: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await expectTouchTargets(page, 'main button:visible, [role="dialog"] button:visible')
  await capture(page, path)
}

const settle = (page: Page) => page.waitForTimeout(600)

for (const language of ['es', 'en'] as const)
  for (const theme of ['dark', 'light'] as const)
    test(`RYT-220 a Player proposal carries a picture, the art prompt and a balance note: ${language} ${theme}`, async ({
      page,
    }, info) => {
      limitMatrix(info, language === 'es' && theme === 'dark')
      const es = language === 'es'
      await page.addInitScript(
        ({ language, theme }) => {
          localStorage.setItem('rytta-language', language)
          localStorage.setItem('rytta-color-scheme', theme)
        },
        { language, theme },
      )
      const fixture = await identityFixture(page, {
        player: true,
        inventory: true,
        catalogue: true,
        sheet: 'complete',
      })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const pictures: { new_path: string | null }[] = []
      await page.route('**/rpc/set_proposal_image', async (route) => {
        pictures.push(route.request().postDataJSON())
        await route.fallback()
      })
      await page.goto(satchel)
      await page
        .locator('main')
        .getByRole('button', { name: es ? 'Añadir objeto' : 'Add item', exact: true })
        .click()
      await page
        .getByRole('dialog')
        .getByRole('textbox', { name: es ? 'Buscar objetos básicos' : 'Search basic items' })
        .fill('Laúd')
      await page
        .getByRole('button', { name: es ? /Propón un objeto nuevo/ : /Propose a new item/ })
        .click()
      const form = page.getByRole('dialog', {
        name: es ? 'Proponer un objeto para Arin' : 'Propose an item for Arin',
      })
      // No AI for this campaign: the form shows no Forge control.
      await expect(form.locator('.forge-describe')).toHaveCount(0)
      // The picture, its art prompt and the balance note sit on the first step, with the name.
      await form
        .locator('input[type=file]')
        .setInputFiles({ name: 'lute.png', mimeType: 'image/png', buffer: png })
      await expect(
        form.getByRole('img', { name: es ? 'Vista previa de la imagen' : 'Image preview' }),
      ).toBeVisible()
      await expect(
        form.getByRole('button', { name: es ? 'Copiar prompt de arte' : 'Copy art prompt' }),
      ).toBeVisible()
      await form
        .getByRole('textbox', {
          name: es ? 'Por qué es justo (opcional)' : 'Why it is fair (optional)',
        })
        .fill(es ? 'Solo da ventaja a Interpretación.' : 'It only gives advantage on Performance.')
      await settle(page)
      await audit(page, info.outputPath('proposal-form.png'))
      await forgeToEnd(form, es)
      await form
        .getByRole('button', { name: es ? 'Enviar al DM' : 'Send to the DM', exact: true })
        .click()
      await expect(page.getByRole('dialog')).toHaveCount(0)
      const shelf = page.getByRole('region', { name: es ? 'Tus propuestas' : 'Your proposals' })
      await expect(shelf).toContainText('Laúd')
      // The picture is uploaded into the proposal's own folder and attached to it.
      expect(pictures).toHaveLength(1)
      const sent = fixture.inventory.proposals.find((p) => p.draft.name === 'Laúd')!
      expect(pictures[0]!.new_path).toMatch(new RegExp(`^pre/${campaignId}/${sent.id}/`))
      expect(sent.image_path).toBe(pictures[0]!.new_path)
      expect(sent.draft.balance_note ?? sent.balance_note).toBeTruthy()
      await audit(page, info.outputPath('proposal-sent.png'))
    })

test('RYT-224 a Player proposes a change to a carried item and personalizes their own copy', async ({
  page,
}, info) => {
  const fixture = await identityFixture(page, {
    player: true,
    inventory: true,
    sheet: 'complete',
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(satchel)
  await page.getByRole('button', { name: /Poción de curación, cantidad 3/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Proponer un cambio' }).click()
  const form = page.getByRole('dialog', { name: 'Proponer un cambio a Poción de curación' })
  // The form starts from the item as it is.
  await expect(form.getByRole('textbox', { name: 'Nombre', exact: true })).toHaveValue(
    'Poción de curación',
  )
  await form.getByRole('textbox', { name: 'Nombre', exact: true }).fill('Poción de la abuela')
  await forgeToEnd(form)
  await settle(page)
  await audit(page, info.outputPath('change-form.png'))
  await form.getByRole('button', { name: 'Enviar el cambio al DM', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const change = fixture.inventory.proposals.find((p) => p.kind === 'change')!
  expect(change.draft.name).toBe('Poción de la abuela')
  await expect(page.getByRole('region', { name: 'Tus propuestas' })).toContainText(
    'Poción de la abuela',
  )
  // A second change of the same copy waits for the first.
  await page.getByRole('button', { name: /Poción de curación, cantidad 3/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Personalizar' }).click()
  const copy = page.getByRole('dialog', { name: 'Personalizar Poción de curación' })
  await copy.getByRole('textbox', { name: 'Tu nombre para este objeto' }).fill('Lágrima de Arin')
  await copy
    .locator('input[type=file]')
    .setInputFiles({ name: 'tear.png', mimeType: 'image/png', buffer: png })
  await expect(copy.getByRole('img', { name: 'Vista previa de la imagen' })).toBeVisible()
  await settle(page)
  await audit(page, info.outputPath('copy-editor.png'))
  await copy.getByRole('button', { name: 'Guardar', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.locator('.inventory-notice')).toHaveText('Lágrima de Arin guardado.')
  const potion = fixture.inventory.stacks.find((s) => s.custom_name === 'Lágrima de Arin')!
  expect(potion.image_path).toMatch(new RegExp(`^pre/${campaignId}/${potion.id}/`))
  // The copy keeps the campaign's item: its mechanics did not change.
  expect(fixture.inventory.definitions.find((d) => d.id === potion.definition_id)!.name).toBe(
    'Poción de curación',
  )
  await expect(page.getByRole('button', { name: /Lágrima de Arin/ }).first()).toBeVisible()
  await audit(page, info.outputPath('satchel-copy.png'))
})

test('RYT-221 the Player Forge drafts a proposal without leaving the form', async ({ page }) => {
  await identityFixture(page, { player: true, inventory: true, catalogue: true, sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const lute = {
    kind: 'item',
    key: 'tide-lute',
    name_en: 'Tide Lute',
    name_es: 'Laúd de la marea',
    data: {
      index: {
        category: 'gear',
        icon: 'music',
        slot_kind: 'none',
        rarity: 'uncommon',
        weightLb: 2,
      },
      es: { description: 'Suena a olas; una vez al día da ventaja en Interpretación.' },
    },
    balance_note: 'Solo da ventaja una vez al día en una tirada que no es de combate.',
  }
  const sent: Record<string, unknown>[] = []
  await page.route(/\/rest\/v1\/rpc\/ai_my_status$/, (route) =>
    route.fulfill({ json: { assistants: ['forge', 'oracle'], oracle_remaining_usd: null } }),
  )
  await page.route(/\/functions\/v1\/ai(-pre)?$/, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 })
    sent.push(route.request().postDataJSON() as Record<string, unknown>)
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body:
        `event: entry\ndata: ${JSON.stringify({ entry: lute })}\n\n` +
        `event: done\ndata: ${JSON.stringify({ result: { entries: [lute] }, costUsd: 0.02 })}\n\n`,
    })
  })
  await page.goto(satchel)
  await page.locator('main').getByRole('button', { name: 'Añadir objeto', exact: true }).click()
  await page
    .getByRole('dialog')
    .getByRole('textbox', { name: 'Buscar objetos básicos' })
    .fill('Laúd')
  await page.getByRole('button', { name: /Propón un objeto nuevo/ }).click()
  const form = page.getByRole('dialog', { name: 'Proponer un objeto para Arin' })
  const url = page.url()
  await form.getByRole('textbox', { name: 'Describe el objeto' }).fill('Un laúd que suena a mar')
  await form.getByRole('button', { name: 'Crear borrador', exact: true }).click()
  // The Forge is not a form inside the proposal form: no page load, the request goes out.
  await expect(form.getByRole('button', { name: 'Abrir en el editor' })).toBeVisible()
  expect(page.url()).toBe(url)
  expect((sent[0]!.input as Record<string, unknown>).purpose).toBe('proposal')
  // The Forge scrolls with the form: its action bar stays on screen at both widths.
  for (const width of [390, 820]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1180 })
    await expect(form.getByRole('button', { name: 'Siguiente', exact: true })).toBeInViewport()
  }
  await form.getByRole('button', { name: 'Abrir en el editor' }).click()
  await expect(form.getByRole('textbox', { name: /Nombre/ }).first()).toHaveValue(
    'Laúd de la marea',
  )
  await expect(form.getByRole('textbox', { name: /Por qué es justo/ })).toHaveValue(
    lute.balance_note,
  )
})

test('RYT-224 the DM sees what a change does and applies it to one copy', async ({
  page,
}, info) => {
  const fixture = await identityFixture(page, {
    inventory: true,
    catalogue: true,
    sheet: 'complete',
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { definitions, stacks, proposals } = fixture.inventory
  const potion = definitions.find((d) => d.name === 'Poción de curación')!
  const held = stacks.find((s) => s.definition_id === potion.id && s.character_id === characterId)!
  proposals.length = 0
  const now = new Date().toISOString()
  proposals.push({
    id: 'b0000000-0000-4000-8000-00000000c0de',
    character_id: characterId,
    proposed_by: 'player',
    draft: {
      name: 'Poción de la abuela',
      description: 'Sabe a menta y cura un poco más.',
      category: potion.category,
      icon: potion.icon,
      rarity: potion.rarity,
      slot_kind: potion.slot_kind,
      properties: potion.properties,
      weight_lb: potion.weight_lb,
    },
    quantity: held.quantity,
    status: 'pending',
    dm_note: '',
    resolved_definition_id: null,
    revision: 0,
    created_at: now,
    updated_at: now,
    resolved_at: null,
    kind: 'change',
    balance_note: 'Cura lo mismo que una poción normal.',
    target_item_id: held.id,
    target_definition_id: potion.id,
    base_revision: potion.revision as number,
  })
  await page.goto(`./campaign/${campaignId}/members?panel=items`)
  await page.locator('.store-proposals').click()
  const drawer = page.getByRole('dialog', { name: 'Propuestas de jugadores' })
  await expect(drawer).toContainText('Qué cambia')
  await expect(drawer).toContainText('Poción de la abuela')
  await expect(drawer).toContainText('Cura lo mismo que una poción normal.')
  // No one else carries the potion: the change starts on the whole campaign; the DM picks the copy.
  await expect(drawer.getByRole('radio', { name: /Toda la campaña/ })).toBeChecked()
  await expect(drawer).toContainText('Nadie más lo lleva ahora.')
  await drawer.getByRole('radio', { name: /Solo la copia de Arin/ }).click()
  await expect(drawer.getByRole('radio', { name: /Solo la copia de Arin/ })).toBeChecked()
  await settle(page)
  await audit(page, info.outputPath('change-review.png'))
  await drawer.getByRole('button', { name: 'Cambiar la copia de Arin', exact: true }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Poción de la abuela' })).toBeVisible()
  // Only Arin's stack moves to the variant; the campaign's potion stays as it was.
  const variant = definitions.find((d) => d.name === 'Poción de la abuela')!
  expect(held.definition_id).toBe(variant.id)
  expect(potion.name).toBe('Poción de curación')
})

const packItems = [
  {
    pack_id: 'a1000000-0000-4000-8000-000000000001',
    key: 'torch',
    reference: 'srd',
    name_en: 'Torch',
    name_es: 'Antorcha',
    category: 'gear',
    icon: 'flame',
    weight_lb: 1,
  },
]

test('RYT-222 the DM sees what Players can take and turns the switch on', async ({
  page,
}, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const dm = await identityFixture(page, {
    inventory: true,
    sheet: 'complete',
    takeable: { enabled: false, items: packItems },
  })
  await page.goto(`./campaign/${campaignId}/members?panel=items`)
  const notice = page.locator('.takes-notice')
  await expect(notice).toContainText('Tus jugadores aún no pueden coger nada por su cuenta')
  const toggle = notice.getByRole('switch', {
    name: 'Los jugadores cogen objetos comunes de los paquetes',
  })
  await expect(toggle).not.toBeChecked()
  await settle(page)
  await audit(page, info.outputPath('takes-notice.png'))
  await toggle.check({ force: true })
  await expect(toggle).toBeChecked()
  expect(dm.inventory.takeable.enabled).toBe(true)
  // Turned on here, the notice says so and can be hidden; focus goes back to the storeroom.
  await expect(notice).toContainText('Tus jugadores ya cogen lo común de los paquetes')
  await notice.getByRole('button', { name: 'Ocultar el aviso', exact: true }).click()
  await expect(notice).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.store-search input, input[type="search"]').first()).toBeVisible()
  await expect(page.locator('.takes-notice')).toHaveCount(0)
})

test('RYT-222 with the switch on a Player takes a common pack item', async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const player = await identityFixture(page, {
    player: true,
    inventory: true,
    sheet: 'complete',
    takeable: { enabled: true, items: packItems },
  })
  await page.goto(satchel)
  await page.locator('main').getByRole('button', { name: 'Añadir objeto', exact: true }).click()
  const drawer = page.getByRole('dialog')
  await drawer.getByRole('textbox', { name: 'Buscar objetos básicos' }).fill('antor')
  await expect(drawer).toContainText('De los paquetes')
  await drawer.getByRole('button', { name: /Antorcha/ }).click()
  await settle(page)
  await audit(page, info.outputPath('take-pack-item.png'))
  await drawer.getByRole('button', { name: /Añadir 1 a la mochila/ }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const torch = player.inventory.definitions.find((d) => d.name === 'Antorcha')!
  expect(
    player.inventory.stacks.some((s) => s.definition_id === torch.id && s.quantity === 1),
  ).toBe(true)
})
