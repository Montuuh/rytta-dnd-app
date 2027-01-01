import { test, expect, type Locator, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import {
  identityFixture,
  campaignId,
  characterId,
  playerId,
  sampleSheet,
} from './fixtures/identity.ts'
import { expectNamesHoldText, expectTouchTargets, capture, limitMatrix } from './fixtures/audit.ts'

const sheetUrl = `./campaign/${campaignId}/party/${characterId}`
async function audit(page: Page, path: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await expectTouchTargets(
    page,
    'main button:visible, main a.mantine-Button-root:visible, [role="dialog"] button:visible',
  )
  await capture(page, path)
}

test('the assigned Player creates a 5.5e character through the full wizard', async ({
  page,
}, info) => {
  await identityFixture(page, { player: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/party`)
  // RYT-072: the sheet action opens the three doors over the party list (RYT-097 wording).
  const create = page.getByRole('button', { name: 'Terminar ficha' })
  await create.click()
  const doors = page.getByRole('dialog', { name: 'Nueva ficha para Arin' })
  await expect(doors.getByRole('radio', { name: /^Rápida/ })).toBeChecked()
  await audit(page, info.outputPath('doors.png'))
  await page.keyboard.press('Escape')
  await expect(create).toBeFocused()
  await create.click()
  await doors.getByText('Completa', { exact: true }).click()
  await expect(doors.getByRole('radio', { name: /^Completa/ })).toBeChecked()
  await doors.getByRole('button', { name: 'Empezar' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Clase y nivel')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await expect(page).toHaveTitle('Editor de ficha · Rytta')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('alert')).toContainText('Elige una clase.')
  await audit(page, info.outputPath('wizard-class-error.png'))
  // RYT-112: classes are picture cards; the radio sits visually hidden inside its label.
  await page.locator('label.class-pick').filter({ hasText: /Mago/ }).click()
  await expect(page.getByRole('radio', { name: /Mago/ })).toBeChecked()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Origen')
  await page.getByRole('button', { name: 'Guardar y salir' }).click()
  await expect(page.getByText('Arin todavía no tiene la ficha terminada.')).toBeVisible()
  await page.getByRole('link', { name: 'Continuar ficha' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Origen')
  await page.getByRole('button', { name: 'Anterior' }).click()
  // RYT-112: classes are picture cards; the radio sits visually hidden inside its label.
  await page.locator('label.class-pick').filter({ hasText: /Bardo/ }).click()
  await expect(page.getByRole('radio', { name: /Bardo/ })).toBeChecked()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Origen')
  await expect(page.getByText('Borrador guardado.', { exact: false })).toBeVisible()
  await page.getByLabel('Especie').selectOption('elf')
  await page.getByLabel('Trasfondo').selectOption('sage')
  await expect(page.getByText('Dote: Iniciado en la magia (mago).', { exact: false })).toBeVisible()
  await page.getByLabel('Aumento de Inteligencia').selectOption('2')
  await page.getByLabel('Aumento de Sabiduría').selectOption('1')
  // RYT-111: the elven lineage is asked here and the step cannot be left without it.
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Elige una opción de tu especie.')).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Origen')
  const lineage = page.getByRole('radiogroup', { name: 'Linaje élfico' })
  await expect(lineage.getByRole('radio')).toHaveCount(3)
  await expect(lineage).toContainText('prestidigitación')
  await lineage.getByRole('radio', { name: 'Alto elfo' }).check()
  await expect(page.getByText('Elige una opción de tu especie.')).toHaveCount(0)
  await audit(page, info.outputPath('wizard-origin.png'))
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Características')
  await audit(page, info.outputPath('wizard-abilities.png'))
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('0 de 3 elegidas')).toBeVisible()
  await expect(page.getByRole('checkbox', { name: 'Arcanos', exact: true })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Arcanos', exact: true })).toBeDisabled()
  for (const skill of ['Interpretación', 'Persuasión', 'Engaño'])
    await page.getByRole('checkbox', { name: skill, exact: true }).check()
  await expect(page.getByRole('checkbox', { name: 'Sigilo', exact: true })).toBeDisabled()
  await page.getByRole('checkbox', { name: 'Pericia en Interpretación' }).check()
  await audit(page, info.outputPath('wizard-skills.png'))
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Sugerido: 9 (media fija)')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Usar sugerido' })).toBeDisabled()
  await page.getByLabel('Puntos de golpe máximos').fill('12')
  await page.getByRole('button', { name: 'Usar sugerido' }).click()
  await expect(page.getByLabel('Puntos de golpe máximos')).toHaveValue('9')
  await audit(page, info.outputPath('wizard-combat.png'))
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Conjuros')
  // RYT-247: the Bard's suggested cantrips and spells are already there, counted; one more is added.
  await expect(page.getByText('2 de 2 trucos · 4 de 4 conjuros')).toBeVisible()
  await page.getByRole('button', { name: 'Añadir conjuro' }).click()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('alert')).toContainText('Pon nombre a cada conjuro')
  await page.getByLabel('Nombre del conjuro').last().fill('Burla cruel')
  await audit(page, info.outputPath('wizard-spells.png'))
  await page.getByRole('button', { name: 'Siguiente' }).click()
  // RYT-247: the starting equipment and gold of the class and the background, then the review.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Equipo')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByText('Bardo de nivel 1, Elfo, trasfondo Sabio.')).toBeVisible()
  await audit(page, info.outputPath('wizard-details.png'))
  await page.getByRole('button', { name: 'Terminar personaje' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeVisible()
  await expect(page.locator('.hp-current')).toHaveText('9')
  await expect(page.getByText('Bardo de nivel 1', { exact: false })).toBeVisible()
})

test('RYT-072 quick sheet: class, species, portrait and kit, then the sheet', async ({
  page,
}, info) => {
  await identityFixture(page, { player: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/party`)
  await page.getByRole('button', { name: 'Terminar ficha' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Empezar' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Clase')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await page.getByRole('radiogroup', { name: 'Clase' }).getByText('Monje', { exact: true }).click()
  await expect(page.getByRole('radio', { name: /^Monje/ })).toBeChecked()
  await audit(page, info.outputPath('quick-class.png'))
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Especie')
  // Nothing is pre-chosen (RYT-124): Next asks for the species first.
  await expect(page.getByRole('radio', { name: /^Humano/ })).not.toBeChecked()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('alert')).toContainText('Elige una especie')
  await page
    .getByRole('radiogroup', { name: 'Especie' })
    .getByText('Humano', { exact: true })
    .click()
  await expect(page.getByRole('radio', { name: /^Humano/ })).toBeChecked()
  await expect(page.getByText('9 m · ', { exact: false }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Siguiente' }).click()
  // RYT-247: the name was given in the chooser; step 3 shows it and changes it in place.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Retrato')
  await expect(page.getByText('Arin', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Cambiar el nombre' }).click()
  const name = page.getByLabel('Nombre del personaje')
  await expect(name).toBeFocused()
  await name.fill('')
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Retrato')
  await name.fill('Ilsa Brezo')
  const summary = page.getByRole('region', { name: 'Lo que ha preparado Rytta' })
  await expect(summary).toContainText('Humano, Criminal')
  await expect(summary).toContainText('Artes marciales')
  await audit(page, info.outputPath('quick-name.png'))
  await page.getByRole('button', { name: 'Siguiente' }).click()
  // A Monk casts nothing: the last step is equipment and gold.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Equipo y oro')
  await expect(page.getByText('Paso 4 de 4')).toBeVisible()
  await page.getByRole('button', { name: 'Crear ficha' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Ilsa Brezo' })).toBeVisible()
  await expect(page.getByText('Monje de nivel 1', { exact: false })).toBeVisible()
  await expect(page.locator('.hp-current')).toHaveText('10')
})

test('RYT-072 blank sheet: name, class and level only', async ({ page }, info) => {
  await identityFixture(page, { player: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/party`)
  await page.getByRole('button', { name: 'Terminar ficha' }).click()
  await page.getByRole('dialog').getByText('En blanco', { exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Empezar' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ficha en blanco')
  await page.getByRole('combobox', { name: 'Clase' }).click()
  await page.getByRole('option', { name: 'Paladín' }).click()
  for (let step = 0; step < 4; step++)
    await page.getByRole('button', { name: 'Subir nivel' }).click()
  await expect(page.locator('.step-row .amount-value')).toHaveText('5')
  await audit(page, info.outputPath('blank.png'))
  await page.getByRole('button', { name: 'Crear ficha' }).click()
  await expect(page.getByText('Paladín de nivel 5', { exact: false })).toBeVisible()
  // RYT-071: class resources follow the level (Lay on Hands = 5 × level, as a counter).
  const resources = page.getByRole('button', { name: /^Recursos/ })
  await expect(resources).toContainText('Imponer las manos')
  await expect(resources).toContainText('25/25')
})

for (const language of ['es', 'en'] as const)
  for (const scheme of ['dark', 'light'] as const)
    test(`${language} ${scheme} character sheet at 150%`, async ({ page }, info) => {
      limitMatrix(info, language === 'es' && scheme === 'dark')
      await page.addInitScript(
        ({ language, scheme }) => {
          localStorage.setItem('rytta-language', language)
          localStorage.setItem('rytta-color-scheme', scheme)
        },
        { language, scheme },
      )
      const fixture = await identityFixture(page, { player: true, sheet: 'complete' })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.goto(sheetUrl)
      await expect(page.locator('.hp-current')).toHaveText('30')
      await page.addStyleTag({ content: 'html { font-size: 150%; }' })
      const es = language === 'es'
      await audit(page, info.outputPath(`sheet-panel-${language}-${scheme}-150.png`))
      const damage = page.getByRole('button', { name: es ? 'Daño' : 'Damage', exact: true })
      await damage.click()
      await page.getByRole('dialog').getByRole('textbox').fill('8')
      await audit(page, info.outputPath(`sheet-damage-${language}-${scheme}-150.png`))
      await page
        .getByRole('dialog')
        .getByRole('button', { name: es ? 'Aplicar' : 'Apply' })
        .click()
      await expect(page.locator('.hp-current')).toHaveText('27')
      await expect(damage).toBeFocused()
      // RYT-073: each tile opens its block in a sheet; Escape returns focus to the tile.
      for (const tile of es
        ? ['Recursos', 'Habilidades', 'Rasgos y dotes', 'Conjuros', 'Notas']
        : ['Resources', 'Skills', 'Features and feats', 'Spells', 'Notes']) {
        const opener = page.getByRole('button', { name: new RegExp(`^${tile}`) })
        await opener.click()
        await expect(page.getByRole('dialog', { name: tile })).toBeVisible()
        await audit(page, info.outputPath(`sheet-${tile}-${language}-${scheme}-150.png`))
        await page.keyboard.press('Escape')
        await expect(page.getByRole('dialog')).toHaveCount(0)
        await expect(opener).toBeFocused()
      }
      await page
        .getByRole('button', { name: new RegExp(`^${es ? 'Recursos' : 'Resources'}`) })
        .click()
      const spend = page.getByRole('button', {
        name: es ? 'Gastar un espacio de nivel 1' : 'Spend a level 1 slot',
      })
      await spend.first().click()
      await expect(page.getByRole('dialog').getByText('2/4')).toBeVisible()
      fixture.staleVitals()
      await spend.first().click()
      const stale = es
        ? 'La ficha cambió en otro dispositivo'
        : 'This sheet changed on another device'
      // The error shows inside the open sheet, then on the page once the sheet closes.
      await expect(page.getByRole('dialog').getByRole('alert')).toContainText(stale)
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page.getByRole('alert')).toContainText(stale)
      // RYT-080: a rest is asked of the group; Arin is the only character at the table, so the
      // requester's own yes settles it at once.
      const longRest = page.getByRole('button', { name: es ? 'Descanso largo' : 'Long rest' })
      await longRest.click()
      await expect(
        page.getByRole('dialog', {
          name: es ? '¿Pedir un descanso largo al grupo?' : 'Ask the group for a long rest?',
        }),
      ).toBeVisible()
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(longRest).toBeFocused()
      await longRest.click()
      await page
        .getByRole('dialog')
        .getByRole('button', { name: es ? 'Pedir descanso' : 'Ask for the rest' })
        .click()
      const panel = page.getByRole('dialog', { name: es ? 'Descanso del grupo' : 'Group rest' })
      await expect(
        panel.getByRole('heading', { name: es ? 'El grupo ha descansado' : 'The group rested' }),
      ).toBeVisible()
      await audit(page, info.outputPath(`rest-done-${language}-${scheme}-150.png`))
      await page.keyboard.press('Escape')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(longRest).toBeFocused()
      await expect(page.locator('.hp-current')).toHaveText('38')
      await expect(page).toHaveTitle(es ? 'Ficha de personaje · Rytta' : 'Character sheet · Rytta')
    })

test('DM sees every sheet and Party summaries, edits in place; unknown characters are not found', async ({
  page,
}, info) => {
  await identityFixture(page, { sheet: 'complete' })
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(page.getByText('Bardo de nivel 5')).toBeVisible()
  // RYT-262: the DM's line reads HP as one meter and unfolds the way into the sheet.
  await expect(
    page.getByRole('img', { name: '30 de 38 puntos de golpe, +5 temporales' }),
  ).toBeVisible()
  await capture(page, info.outputPath('party-summary.png'))
  await page.getByRole('button', { name: 'Arin', exact: true }).click()
  await page.getByRole('link', { name: 'Abrir la ficha de Arin', exact: true }).click()
  // RYT-073 (P12): the pencil edits the sheet in place and saves once.
  const pencil = page.getByRole('button', { name: 'Editar la ficha' })
  await pencil.click()
  const bar = page.getByRole('region', { name: 'Editando la ficha' })
  await expect(bar).toBeVisible()
  await page.getByRole('button', { name: 'Subir nivel' }).click()
  await page.getByRole('button', { name: 'Subir puntuación de Sabiduría' }).click()
  await audit(page, info.outputPath('sheet-edit.png'))
  await bar.getByRole('button', { name: 'Guardar' }).click()
  await expect(bar).toHaveCount(0)
  await expect(page.getByText('Bardo de nivel 6', { exact: false })).toBeVisible()
  await page.goto(`./campaign/${campaignId}/party/40000000-0000-4000-8000-000000000099`)
  await expect(page.getByText('Este personaje no existe o no tienes acceso.')).toBeVisible()
})

test('RYT-070 a Player in a live encounter cannot change HP or rest', async ({ page }, info) => {
  await identityFixture(page, { player: true, sheet: 'complete', inEncounter: true })
  await page.goto(sheetUrl)
  await expect(page.getByRole('note')).toContainText('Hay un encuentro en curso')
  await expect(page.getByRole('button', { name: 'Daño', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Descanso largo' })).toHaveAttribute(
    'aria-disabled',
    'true',
  )
  await audit(page, info.outputPath('sheet-locked.png'))
  await page.getByRole('button', { name: /^Recursos/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(
    dialog.locator('section', { hasText: 'Dados de golpe' }).locator('.pip').first(),
  ).toBeDisabled()
  // Resources stay with the Player during the fight.
  await dialog.getByRole('button', { name: 'Gastar un espacio de nivel 1' }).first().click()
  await expect(dialog.getByText('2/4')).toBeVisible()
})

test('RYT-071/073 personalise blocks and resources, add from the library, read the history', async ({
  page,
}, info) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sheetUrl)
  await expect(page.locator('.hp-current')).toHaveText('30')
  // RYT-262: it waits in the header's "⋯", and only there.
  await expect(page.getByRole('button', { name: 'Personalizar la ficha' })).toHaveCount(0)
  const more = page.getByRole('button', { name: 'Más acciones para Arin' })
  await more.click()
  await page.getByRole('menuitem', { name: 'Personalizar la ficha' }).click()
  const drawer = page.getByRole('dialog', { name: 'Personalizar la ficha' })
  await drawer.getByRole('switch', { name: 'Notas' }).dispatchEvent('click')
  await expect(page.getByRole('button', { name: /^Notas/ })).toHaveCount(0)
  await drawer.getByLabel('Nombre del contador').fill('Suerte')
  await drawer
    .locator('label')
    .filter({ hasText: /^Contador$/ })
    .click()
  await audit(page, info.outputPath('personalise.png'))
  await drawer.getByRole('button', { name: 'Añadir recurso' }).click()
  await expect(page.getByRole('button', { name: /^Recursos/ })).toContainText('Suerte')
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
  await page.getByRole('button', { name: /^Conjuros/ }).click()
  await page.getByRole('button', { name: 'Añadir desde la biblioteca' }).click()
  const library = page.getByRole('dialog', { name: 'Biblioteca' })
  await library.getByLabel('Buscar').fill('curar heridas')
  await audit(page, info.outputPath('library.png'))
  await library.getByRole('button', { name: 'Añadir Curar heridas', exact: true }).click()
  // aria-disabled keeps keyboard focus on the row once it is added.
  await expect(
    library.getByRole('button', { name: 'Curar heridas ya está en la ficha', exact: true }),
  ).toHaveAttribute('aria-disabled', 'true')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Conjuros' })).toContainText('Curar heridas')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Historial/ }).click()
  const history = page.getByRole('dialog', { name: 'Historial' })
  await expect(history).toContainText('Conjuros: añadido Curar heridas')
  await expect(history).toContainText('Tú')
  await audit(page, info.outputPath('history.png'))
})

for (const [name, options, temporary] of [
  ['with temporary points', {}, 5],
  ['without them', {}, 0],
  ['with a portrait', { portrait: `pre/${campaignId}/portrait-1.webp` }, 5],
] as const)
  test(`RYT-272 a phone shows Damage, Heal and Temp HP without scrolling: ${name}`, async ({
    page,
  }, info) => {
    test.skip(!info.project.name.endsWith('mobile'), 'The height of a phone.')
    const server = await identityFixture(page, {
      player: true,
      sheet: 'complete',
      inventory: true,
      modules: ['party', 'inventory'],
      ...options,
    })
    Object.assign(server.vitalsOf(characterId)!, { temp_hp: temporary })
    await page.goto(sheetUrl)
    await expect(page.locator('.hp-temp')).toHaveCount(temporary ? 1 : 0)
    if ('portrait' in options) await expect(page.locator('.portrait-plate-open img')).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    const bar = (await page.locator('.bottom-nav').boundingBox())!
    for (const key of ['Daño', 'Curar', 'PG temp.']) {
      const box = (await page.getByRole('button', { name: key, exact: true }).boundingBox())!
      expect(box.y + box.height, key).toBeLessThan(bar.y)
    }
    expect(await page.evaluate(() => scrollY)).toBe(0)
  })

test('RYT-272 a failed death save is a cross in the tone of danger, not the metal of what is left', async ({
  page,
}) => {
  const server = await identityFixture(page, { player: true, sheet: 'complete' })
  Object.assign(server.vitalsOf(characterId)!, {
    current_hp: 0,
    temp_hp: 0,
    death_successes: 1,
    death_failures: 2,
  })
  await page.goto(sheetUrl)
  await expect(page.getByText('Agonizando: 1 éxito, 2 fallos').first()).toBeVisible()
  const marks = (kind: string) => page.locator(`.sheet-dying-row[data-kind="${kind}"] .pip-mark`)
  await expect(marks('death_successes').locator('svg')).toHaveCount(1)
  await expect(marks('death_failures').locator('svg.lucide-x')).toHaveCount(2)
  const looks = await Promise.all(
    ['death_successes', 'death_failures'].map((kind) =>
      marks(kind)
        .first()
        .evaluate((mark) => {
          const { backgroundColor, borderTopLeftRadius } = getComputedStyle(mark)
          return { backgroundColor, borderTopLeftRadius }
        }),
    ),
  )
  expect(looks[0]!.backgroundColor).not.toBe(looks[1]!.backgroundColor)
  expect(looks[0]!.borderTopLeftRadius).not.toBe(looks[1]!.borderTopLeftRadius)
})

test('RYT-025 sheet widgets: HP number pad, hit-die pips and condition chips', async ({
  page,
}, info) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sheetUrl)
  await expect(page.locator('.hp-current')).toHaveText('30')
  // The ring is the quickest way to the pad (RYT-124): it opens the damage tab.
  await page.getByRole('button', { name: /^30\/38 .*abrir/ }).click()
  await expect(page.getByRole('dialog').getByRole('radio', { name: 'Daño' })).toBeChecked()
  await page.keyboard.press('Escape')
  const damage = page.getByRole('button', { name: 'Daño', exact: true })
  await damage.click()
  const dialog = page.getByRole('dialog')
  const pad = dialog.getByRole('group', { name: 'Teclado numérico' })
  await pad.getByRole('button', { name: '1', exact: true }).click()
  await pad.getByRole('button', { name: '2', exact: true }).click()
  await expect(dialog.getByRole('textbox')).toHaveValue('12')
  await expect(dialog.getByText('Quedará en 23/38 PG')).toBeVisible()
  await dialog
    .getByRole('group', { name: 'Cantidades rápidas' })
    .getByRole('button', { name: '−5' })
    .click()
  await expect(dialog.getByRole('textbox')).toHaveValue('17')
  await pad.getByRole('button', { name: 'Borrar último dígito' }).click()
  await expect(dialog.getByRole('textbox')).toHaveValue('1')
  await dialog
    .locator('.hp-mode label')
    .filter({ hasText: /^Curar$/ })
    .click()
  await pad.getByRole('button', { name: 'Borrar', exact: true }).click()
  await pad.getByRole('button', { name: '5', exact: true }).click()
  await expect(dialog.getByText('Quedará en 35/38 PG')).toBeVisible()
  await capture(page, info.outputPath('hp-keypad.png'))
  await dialog.getByRole('button', { name: 'Aplicar', exact: true }).click()
  await expect(page.locator('.hp-current')).toHaveText('35')
  await expect(damage).toBeFocused()

  await page.getByRole('button', { name: /^Recursos/ }).click()
  const dice = page.getByRole('dialog').locator('section', { hasText: 'Dados de golpe' })
  // RYT-124: outside a rest the dice only show; a tap would spend one without healing.
  await expect(dice.locator('.pip-count')).toHaveText('5/5')
  await expect(dice.locator('.pip:not([disabled])')).toHaveCount(0)
  await expect(dice).toContainText(/se gastan en un descanso corto/)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Condiciones/ }).click()

  // RYT-112: the conditions are a grid of toggle buttons (icon and name) in a fixed order.
  const grid = page.getByRole('dialog').locator('.condition-grid')
  const orderBefore = await grid.locator('button').allInnerTexts()
  const poisoned = page.getByRole('button', { name: 'Envenenado', exact: true })
  await expect(poisoned).toHaveAttribute('aria-pressed', 'false')
  await poisoned.click()
  await expect(poisoned).toHaveAttribute('aria-pressed', 'true')
  // The toggled condition keeps its place (a tap never lands on a moved control) and its focus.
  expect(await grid.locator('button').allInnerTexts()).toEqual(orderBefore)
  await expect(poisoned).toBeFocused()
  await expect(page.getByRole('dialog').locator('.condition-links')).toContainText('Envenenado')
  // An active toggle is tinted with the accent and keeps AA text contrast in dark and light themes. Each theme is set with its own scheme (RYT-069).
  for (const [scheme, theme] of [
    ['dark', 'default'],
    ['light', 'parchment'],
    ['light', 'warlock'],
    ['dark', 'druid'],
  ] as const) {
    await page.locator('html').evaluate(
      (el, [s, t]) => {
        el.setAttribute('data-mantine-color-scheme', s)
        el.setAttribute('data-rytta-theme', t)
      },
      [scheme, theme] as const,
    )
    expect(
      (
        await new AxeBuilder({ page })
          .include('.condition-grid')
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
          .analyze()
      ).violations,
      `${scheme} ${theme}`,
    ).toEqual([])
  }
})

test('RYT-099 a large photo is saved as a sharp 1024px portrait under 1 MB', async ({ page }) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.goto(sheetUrl)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Arin')
  // A 2400x1600 photo with fine detail, drawn in the page (no binary fixture in the repository).
  const photo = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 2400
    canvas.height = 1600
    const context = canvas.getContext('2d')!
    const gradient = context.createLinearGradient(0, 0, 2400, 1600)
    gradient.addColorStop(0, '#6e3410')
    gradient.addColorStop(1, '#f6c478')
    context.fillStyle = gradient
    context.fillRect(0, 0, 2400, 1600)
    context.strokeStyle = '#140f0b'
    for (let x = 0; x < 2400; x += 6) {
      context.beginPath()
      context.moveTo(x, 0)
      context.lineTo(x + 400, 1600)
      context.stroke()
    }
    const blob = await new Promise<Blob>((resolve) =>
      canvas.toBlob((b) => resolve(b!), 'image/png'),
    )
    const bytes = new Uint8Array(await blob.arrayBuffer())
    let binary = ''
    for (const byte of bytes) binary += String.fromCharCode(byte)
    return btoa(binary)
  })
  const uploaded = page.waitForRequest(
    (request) =>
      request.method() === 'POST' &&
      request.url().includes('/storage/v1/object/character-portraits/'),
  )
  await page.locator('.sheet-plate input[type=file]').setInputFiles({
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: Buffer.from(photo, 'base64'),
  })
  const editor = page.getByRole('dialog', { name: 'Retrato de Arin' })
  await editor.getByRole('button', { name: 'Guardar retrato' }).click()
  const request = await uploaded
  const body = request.postDataBuffer()!
  // The upload is multipart: take the WebP file out of it by its RIFF header.
  const start = body.indexOf('RIFF')
  expect(start).toBeGreaterThanOrEqual(0)
  const webp = body.subarray(start, start + 8 + body.readUInt32LE(start + 4))
  expect(webp.subarray(8, 12).toString()).toBe('WEBP')
  expect(webp.length).toBeLessThanOrEqual(1_048_576)
  const size = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/webp' }))
    return { width: bitmap.width, height: bitmap.height }
  }, webp.toString('base64'))
  expect(size).toEqual({ width: 1024, height: 1024 })
  await expect(editor).toHaveCount(0)
})

test('RYT-099 cancelling while the portrait is being prepared uploads nothing', async ({
  page,
}) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.goto(sheetUrl)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Arin')
  const uploads: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/storage/v1/object/character-portraits/'))
      uploads.push(request.url())
  })
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8UaHBgA0wYRUdtBIAHicBeAYWg8oAAAAASUVORK5CYII=',
    'base64',
  )
  await page.locator('.sheet-plate input[type=file]').setInputFiles({
    name: 'arin.png',
    mimeType: 'image/png',
    buffer: png,
  })
  const editor = page.getByRole('dialog', { name: 'Retrato de Arin' })
  await expect(editor.getByRole('button', { name: 'Guardar retrato' })).toBeEnabled()
  // Save, then Cancel in the same moment: the picture is still being encoded when the editor closes.
  await editor.evaluate((node) => {
    const button = (text: string) =>
      [...node.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!
    button('Guardar retrato').click()
    button('Cancelar').click()
  })
  await expect(editor).toHaveCount(0)
  await page.waitForTimeout(1000)
  expect(uploads).toEqual([])
  await expect(page.getByText('Añadir retrato')).toBeVisible()
})

test('RYT-090 the portrait plate leads the sheet: add, view, remove and inspiration', async ({
  page,
}, info) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sheetUrl)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Arin')
  const inspiration = page.getByRole('button', { name: 'Inspiración heroica' })
  await expect(inspiration).toHaveAttribute('aria-pressed', 'false')
  await inspiration.click()
  await expect(inspiration).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText('Añadir retrato')).toBeVisible()
  await audit(page, info.outputPath('sheet-plate-empty.png'))
  // RYT-230: the camera opens the picture window: add a portrait or copy the art prompt.
  const camera = page.locator('.portrait-plate-camera')
  await camera.click()
  const empty = page.getByRole('dialog', { name: 'Arin', exact: true })
  await expect(empty.getByRole('button', { name: 'Añadir retrato' })).toBeVisible()
  await expect(empty.getByRole('button', { name: 'Copiar prompt de arte' })).toBeVisible()
  await expect(empty.getByRole('button', { name: 'Quitar retrato' })).toHaveCount(0)
  await audit(page, info.outputPath('sheet-plate-window-empty.png'))
  await page.keyboard.press('Escape')
  await expect(empty).toHaveCount(0)
  await expect(camera).toBeFocused()
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8UaHBgA0wYRUdtBIAHicBeAYWg8oAAAAASUVORK5CYII=',
    'base64',
  )
  await page.locator('.sheet-plate input[type=file]').setInputFiles({
    name: 'arin.png',
    mimeType: 'image/png',
    buffer: png,
  })
  const editor = page.getByRole('dialog', { name: 'Retrato de Arin' })
  await editor.getByRole('button', { name: 'Guardar retrato' }).click()
  await expect(editor).toHaveCount(0)
  const plate = page.getByRole('button', { name: 'Ver el retrato de Arin' })
  await expect(plate).toBeFocused()
  await plate.click()
  const viewer = page.getByRole('dialog', { name: 'Arin' })
  // The picture opens the zoom; its name is read once, as text beside it.
  await expect(viewer.locator('.art-window-picture img')).toBeVisible()
  await expect(viewer).toContainText('Retrato de Arin')
  await expect(viewer.getByRole('button', { name: 'Cambiar retrato' })).toBeVisible()
  await expect(viewer.getByRole('button', { name: 'Copiar prompt de arte' })).toBeVisible()
  await audit(page, info.outputPath('sheet-plate-viewer.png'))
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(plate).toBeFocused()
  await plate.click()
  await viewer.getByRole('button', { name: 'Quitar retrato' }).click()
  await expect(viewer.getByText('¿Quitar el retrato de Arin?')).toBeVisible()
  await viewer.getByRole('button', { name: 'Sí, quitar' }).click()
  await expect(viewer).toHaveCount(0)
  await expect(page.getByText('Añadir retrato')).toBeVisible()
  await expect(page.locator('.portrait-plate-camera')).toBeFocused()
  // At 150% text the plate grows and the hit points stay inside the hero, never clipped.
  await page.addStyleTag({ content: 'html { font-size: 150%; }' })
  const hero = await page.locator('.panel-hero').boundingBox()
  const health = await page.locator('.sheet-health').boundingBox()
  // J2-41: "Add portrait" is a camera badge; it keeps its name and a 44px target.
  await expect(page.getByRole('button', { name: 'Añadir retrato' })).toHaveCount(1)
  const add = await page.locator('.portrait-plate-camera').boundingBox()
  expect(add!.width).toBeGreaterThanOrEqual(44)
  expect(add!.height).toBeGreaterThanOrEqual(44)
  const name = await page.locator('#sheet-name').boundingBox()
  expect(health!.x + health!.width).toBeLessThanOrEqual(hero!.x + hero!.width)
  expect(add!.y + add!.height).toBeLessThanOrEqual(name!.y)
  await audit(page, info.outputPath('sheet-plate-150.png'))
})

test('RYT-098, RYT-230 the portrait opens in a window over the page; View larger zooms on the same curtain in Parchment', async ({
  page,
}, info) => {
  await page.addInitScript(() => localStorage.setItem('rytta-theme', 'parchment'))
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sheetUrl)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Arin')
  await page.locator('.sheet-plate input[type=file]').setInputFiles({
    name: 'arin.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8UaHBgA0wYRUdtBIAHicBeAYWg8oAAAAASUVORK5CYII=',
      'base64',
    ),
  })
  await page.getByRole('button', { name: 'Guardar retrato' }).click()
  const plate = page.getByRole('button', { name: 'Ver el retrato de Arin' })
  await expect(plate).toBeFocused()
  await expect(plate).toHaveAttribute('aria-haspopup', 'dialog')

  await plate.click()
  // RYT-230: a window over the page, not full screen; View larger opens the zoom viewer.
  const win = page.getByRole('dialog', { name: 'Arin', exact: true })
  await expect(win).toBeVisible()
  const winBox = (await win.boundingBox())!
  expect(winBox.width).toBeLessThan(page.viewportSize()!.width)
  await win.getByRole('button', { name: 'Ver en grande' }).click()
  const viewer = page.locator('.image-viewer-content')
  const picture = viewer.getByRole('img', { name: 'Retrato de Arin' })
  // The whole picture, never cropped, on a dark curtain even in a light theme; no animation with
  // reduced motion.
  await expect(picture).toHaveCSS('object-fit', 'contain')
  expect(
    await picture.evaluate((img) => parseFloat(getComputedStyle(img).transitionDuration)),
  ).toBeLessThan(0.001)
  await expect(viewer).toHaveCSS('background-color', 'rgb(13, 10, 7)')
  await expect(viewer.getByRole('button', { name: 'Cerrar la imagen' })).toBeFocused()
  await audit(page, info.outputPath('viewer-parchment.png'))
  await expectTouchTargets(page, '.image-viewer-content button:visible')

  const scale = () => picture.evaluate((img) => new DOMMatrix(getComputedStyle(img).transform).a)
  const zoom = viewer.getByRole('button', { name: 'Ampliar' })
  await expect(zoom).toHaveAttribute('aria-pressed', 'false')
  // A double tap zooms 2× where it lands; another one shows the whole picture again.
  const stage = viewer.locator('.image-viewer-stage')
  const box = (await stage.boundingBox())!
  const at = { x: box.x + box.width / 2 + 30, y: box.y + box.height / 2 }
  await page.touchscreen.tap(at.x, at.y)
  await page.touchscreen.tap(at.x, at.y)
  await expect.poll(scale).toBe(2)
  await expect(zoom).toHaveAttribute('aria-pressed', 'true')
  await stage.dblclick({ position: { x: box.width / 2, y: box.height / 2 } })
  await expect.poll(scale).toBe(1)
  await expect(zoom).toHaveAttribute('aria-pressed', 'false')
  // Two fingers pinch between 1× and 4×.
  const pinch = (from: number, to: number) =>
    stage.evaluate(
      (node, [from, to]) => {
        const r = node.getBoundingClientRect()
        const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2]
        const fire = (type: string, pointerId: number, dx: number) =>
          node.dispatchEvent(
            new PointerEvent(type, {
              pointerId,
              pointerType: 'touch',
              isPrimary: pointerId === 1,
              clientX: cx + (pointerId === 1 ? -dx : dx),
              clientY: cy,
              bubbles: true,
            }),
          )
        fire('pointerdown', 1, from!)
        fire('pointerdown', 2, from!)
        fire('pointermove', 1, to!)
        fire('pointermove', 2, to!)
        fire('pointerup', 1, to!)
        fire('pointerup', 2, to!)
      },
      [from, to],
    )
  await pinch(40, 120)
  await expect.poll(scale).toBe(3)
  await pinch(20, 200)
  await expect.poll(scale).toBe(4)
  // The zoom key works from the keyboard too.
  await zoom.press('Enter')
  await expect.poll(scale).toBe(1)
  await zoom.press('Enter')
  await expect.poll(scale).toBe(2)

  // Escape closes the zoom alone, then the window, which gives focus back to the portrait.
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(win).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(win).toHaveCount(0)
  await expect(plate).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(win).toBeVisible()

  // A double tap on Remove never removes: Keep takes Remove's place, so the second tap keeps it,
  // and the confirmation ignores taps for a moment after the question appears.
  const removals: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/rpc/set_character_portrait')) removals.push(request.url())
  })
  const remove = win.getByRole('button', { name: 'Quitar retrato' })
  const removeBox = (await remove.boundingBox())!
  const middle = { x: removeBox.x + removeBox.width / 2, y: removeBox.y + removeBox.height / 2 }
  await page.touchscreen.tap(middle.x, middle.y)
  await page.touchscreen.tap(middle.x, middle.y)
  await expect(remove).toBeVisible()
  await remove.dblclick()
  await expect(remove).toBeVisible()
  // The confirmation ignores taps for a moment after the question appears. Open the question and
  // tap the confirmation inside the page, well within that moment, so a slow runner cannot race it.
  const guarded = await win.evaluate(async (node) => {
    const button = (text: string) =>
      [...node.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
    button('Quitar retrato')!.click()
    for (let tries = 0; tries < 10 && !button('Sí, quitar'); tries++)
      await new Promise((resolve) => setTimeout(resolve, 0))
    const confirm = button('Sí, quitar')
    const state = confirm?.getAttribute('aria-disabled') ?? null
    confirm?.click()
    return state
  })
  expect(guarded).toBe('true')
  // Keep sits exactly where Remove was; the confirmation is the other slot.
  const keep = win.getByRole('button', { name: 'Mantener' })
  const confirm = win.getByRole('button', { name: 'Sí, quitar' })
  await expect(keep).toBeFocused()
  const keepBox = (await keep.boundingBox())!
  for (const side of ['x', 'y', 'width', 'height'] as const)
    expect(Math.abs(keepBox[side] - removeBox[side])).toBeLessThan(1)
  await expect(confirm).toHaveCSS('opacity', '1')
  await expect(confirm).not.toHaveAttribute('aria-disabled')
  expect(removals).toEqual([])
  await expect(win.locator('.art-window-picture img')).toBeVisible()
  await keep.click()
  await expect(remove).toBeFocused()
  await win.getByRole('button', { name: 'Cerrar la imagen' }).click()
  await expect(win).toHaveCount(0)
  await expect(plate).toBeFocused()
})

test('RYT-101 blank sheet keeps species and background optional and lets the player edit identity and auto AC on the sheet', async ({
  page,
}, info) => {
  await identityFixture(page, { player: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/party`)
  await page.getByRole('button', { name: 'Terminar ficha' }).click()
  await page.getByRole('dialog').getByText('En blanco', { exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Empezar' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Ficha en blanco')
  await page.getByRole('combobox', { name: 'Clase' }).click()
  await page.getByRole('option', { name: 'Guerrero' }).click()
  // RYT-130: a finished sheet changes level by leveling up, so the level is set while creating it.
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Subir nivel' }).click()
  await page.getByRole('button', { name: 'Crear ficha' }).click()

  // RYT-247: the open origin is a line of "Te falta" now, no longer a button of its own.
  const completeOrigin = page
    .getByRole('region', { name: 'Te falta' })
    .getByRole('button', { name: 'Completar el origen' })
  await expect(completeOrigin).toBeVisible()
  await audit(page, info.outputPath('blank-unset-origin.png'))

  await completeOrigin.click()
  const bar = page.getByRole('region', { name: 'Editando la ficha' })
  await expect(bar).toBeVisible()
  await page.getByLabel('Nombre del personaje').fill('Kaelen Senda')
  await page.getByRole('combobox', { name: 'Clase', exact: true }).click()
  await page.getByRole('option', { name: 'Monje' }).click()
  await page.getByRole('combobox', { name: 'Especie', exact: true }).click()
  await page.getByRole('option', { name: 'Elfo' }).click()
  await page.getByRole('combobox', { name: 'Trasfondo', exact: true }).click()
  await page.getByRole('option', { name: 'Acólito' }).click()

  for (let i = 0; i < 6; i++)
    await page.getByRole('button', { name: 'Subir puntuación de Destreza' }).click()
  for (let i = 0; i < 4; i++)
    await page.getByRole('button', { name: 'Subir puntuación de Sabiduría' }).click()
  await page.getByRole('button', { name: 'Subir Bonificador a la CA' }).click()
  await bar.getByRole('button', { name: 'Guardar' }).click()
  await expect(bar).toHaveCount(0)

  await expect(page.getByRole('heading', { level: 1, name: 'Kaelen Senda' })).toBeVisible()
  await expect(page.locator('.sheet-plate-sub')).toContainText(/Monje de nivel 5\s+Elfo, Acólito/)
  await expect(completeOrigin).toHaveCount(0)

  const acButton = page.getByRole('button', { name: /Clase de Armadura 16/i })
  await expect(acButton).toContainText('10+3+2+1')
  const speedButton = page.getByRole('button', { name: /Velocidad 12 m/ })
  await expect(speedButton).toContainText('9+3')

  await acButton.click()
  const acTooltip = page.locator('.stat-breakdown')
  await expect(acTooltip).toContainText('Defensa sin armadura (Monje: 10 + DES + SAB)')
  await expect(acTooltip).toContainText('Bonificador en ficha')
  await audit(page, info.outputPath('monk-ac-breakdown.png'))
  await page.keyboard.press('Escape')
  await expect(page.locator('.stat-breakdown')).toHaveCount(0)

  await speedButton.click()
  await expect(page.locator('.stat-breakdown')).toContainText('Movimiento sin armadura (Monje)')
  await page.keyboard.press('Escape')
  await expect(page.locator('.stat-breakdown')).toHaveCount(0)
})

test('RYT-101 equipped gear, attack bonuses and encumbrance flow into sheet breakdowns', async ({
  page,
}, info) => {
  const fixture = await identityFixture(page, { player: true, sheet: 'complete', inventory: true })
  const byName = (name: string) => fixture.inventory.definitions.find((d) => d.name === name)!
  const leather = byName('Armadura de cuero')
  const shield = byName('Escudo')
  const sword = byName('Espada larga')
  const ring = byName('Anillo de la marea')
  // RYT-290: a bard does not know shields; this one does, and then it counts.
  const sheet = fixture.sheetOf(characterId)!
  sheet.build = { ...sheet.build, training: { shield: true } }
  // RYT-104: weight_lb is the source of truth; the server keeps weight_tenths in step.
  leather.weight_lb = 30
  leather.weight_tenths = 300
  ring.properties = { ...(ring.properties as Record<string, unknown>), acBonus: 1 }
  sword.properties = {
    ...(sword.properties as Record<string, unknown>),
    attackBonus: 1,
    damageBonus: 1,
  }
  for (const [def, slot] of [
    [shield, 'off_hand'],
    [sword, 'main_hand'],
    [ring, 'ring_1'],
  ] as const) {
    fixture.inventory.stacks.find((s) => s.definition_id === def.id)!.equipped_slot = slot
  }

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sheetUrl)

  await page.getByRole('button', { name: 'Editar la ficha' }).click()
  const bar = page.getByRole('region', { name: 'Editando la ficha' })
  await page.getByRole('switch', { name: 'Fijar CA manual' }).click()
  await bar.getByRole('button', { name: 'Guardar' }).click()
  await expect(bar).toHaveCount(0)

  const acButton = page.getByRole('button', { name: /Clase de Armadura 16/i })
  await expect(acButton).toContainText('13+2+1')
  const speedButton = page.getByRole('button', { name: /Velocidad 6 m/ })
  await expect(speedButton).toContainText('9−3')

  await speedButton.click()
  await expect(page.locator('.stat-breakdown')).toContainText('Cargado (peso > 5 × FUE)')
  await expect(page.locator('.stat-breakdown')).toContainText('−3 m')
  await page.keyboard.press('Escape')

  // J2-28: the tile and the block read one list, and the block labels attack and damage.
  const attacksTile = page.getByRole('button', { name: /^Ataques/ })
  const tileBonus = /Espada larga ([+−]\d+)/.exec((await attacksTile.textContent()) ?? '')?.[1]
  expect(tileBonus).toBeTruthy()
  await attacksTile.click()
  const attacksDrawer = page.getByRole('dialog', { name: 'Ataques' })
  await expect(attacksDrawer).toContainText('Espada larga')
  const longsword = attacksDrawer.locator('.attack-lines li', { hasText: 'Espada larga' })
  // RYT-133: with physical dice the block says what to roll: the same bonus as the tile.
  const formula = `d20 ${tileBonus!.slice(0, 1)} ${tileBonus!.slice(1)}`
  await expect(longsword.locator('.attack-bonus')).toContainText(`Ataque ${formula}`)
  await expect(longsword.locator('.attack-damage')).toContainText('Daño')
  await expect(attacksDrawer).toContainText('Objeto +1')
  await audit(page, info.outputPath('sheet-gear-attacks.png'))
})

/** A level 5 Goliath Monk with Savage Attacker, saved before its class resources existed. */
async function monkSheet(page: Page) {
  const base = sampleSheet()
  const row = {
    ...base,
    level: 5,
    build: {
      ...base.build,
      classKey: 'monk',
      classLabel: 'Monje',
      subclass: 'Mano Abierta',
      subclassKey: 'open-hand',
      speciesKey: 'goliath',
      speciesLabel: 'Goliat',
      backgroundKey: 'soldier',
      backgroundLabel: 'Soldado',
      casterKind: 'none',
      spellAbility: null,
      spells: [],
      hitDie: 8,
      speed: 35,
      choices: { giantAncestry: 'fire' },
      features: [
        { id: 'species-giantAncestry', name: 'Linaje gigante', source: 'species', description: '' },
        {
          id: 'background-savageAttacker',
          name: 'Atacante salvaje',
          source: 'feat',
          description: '',
        },
      ],
      trackers: [],
    } as Record<string, unknown>,
  }
  await page.route('https://rytta-test.supabase.co/rest/v1/**', async (route) => {
    const url = new URL(route.request().url())
    const method = url.pathname.split('/').pop()
    const select = url.searchParams.get('select') ?? ''
    if (
      method === 'character_sheets' &&
      route.request().method() === 'GET' &&
      select.includes('build')
    )
      return route.fulfill({
        json: [{ character_id: characterId, campaign_id: campaignId, ...row, portrait_path: null }],
      })
    if (method === 'save_character_sheet') {
      const body = route.request().postDataJSON()
      Object.assign(row, {
        level: body.new_level,
        max_hp: body.new_max_hp,
        armor_class: body.new_armor_class,
        build: body.new_build,
        revision: row.revision + 1,
      })
      return route.fulfill({ json: row.revision })
    }
    return route.fallback()
  })
}
/** A level 5 Sorcerer with its Sorcery Points tracker (RYT-110). */
async function sorcererSheet(page: Page) {
  const base = sampleSheet()
  const row = {
    ...base,
    level: 5,
    build: {
      ...base.build,
      classKey: 'sorcerer',
      classLabel: 'Hechicero',
      subclass: '',
      subclassKey: '',
      casterKind: 'full',
      spellAbility: 'cha',
      spells: [],
      hitDie: 6,
      trackers: [
        {
          id: 'tracker-sorcerer-sorcery-points',
          key: 'sorcerer-sorcery-points',
          name: 'Puntos de hechicería',
          max: 5,
          reset: 'long',
          display: 'counter',
        },
      ],
    } as Record<string, unknown>,
  }
  await page.route('https://rytta-test.supabase.co/rest/v1/**', async (route) => {
    const url = new URL(route.request().url())
    const method = url.pathname.split('/').pop()
    const select = url.searchParams.get('select') ?? ''
    if (
      method === 'character_sheets' &&
      route.request().method() === 'GET' &&
      select.includes('build')
    )
      return route.fulfill({
        json: [{ character_id: characterId, campaign_id: campaignId, ...row, portrait_path: null }],
      })
    if (method === 'save_character_sheet') {
      const body = route.request().postDataJSON()
      Object.assign(row, { build: body.new_build, revision: row.revision + 1 })
      return route.fulfill({ json: row.revision })
    }
    return route.fallback()
  })
}

test('RYT-110 Sorcerer: known Metamagic spends points and Font of Magic converts both ways', async ({
  page,
}, info) => {
  await identityFixture(page, { sheet: 'complete' })
  await sorcererSheet(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sheetUrl)
  await page
    .getByRole('button', { name: /^Recursos/ })
    .first()
    .click()
  const sheet = page.getByRole('dialog')
  // Metamagic: two known at level 5; a third cannot be ticked.
  const metamagic = sheet.getByRole('region', { name: /Metamagia/ })
  await expect(metamagic).toContainText('0 de 2')
  // Saved at once: each tick waits for the save before the next.
  for (const name of [/Conjuro sutil/, /Conjuro acelerado/]) {
    await metamagic.getByRole('checkbox', { name }).click()
    await expect(metamagic.getByRole('checkbox', { name })).toBeChecked()
  }
  await expect(metamagic).toContainText('2 de 2')
  // All known: only the chosen ones stay listed; Change shows the rest, which cannot be ticked.
  await expect(metamagic.getByRole('checkbox', { name: /Conjuro gemelo/ })).toHaveCount(0)
  await metamagic.getByRole('button', { name: 'Cambiar Metamagia' }).click()
  await expect(metamagic.getByRole('checkbox', { name: /Conjuro gemelo/ })).toBeDisabled()
  await metamagic.getByRole('button', { name: 'Listo' }).click()
  const points = sheet.getByRole('region', { name: 'Puntos de hechicería' })
  const options = points.getByRole('list', { name: 'Opciones que gastan Puntos de hechicería' })
  await expect(options).toContainText('Conjuro sutil')
  await expect(options).toContainText('Conjuro acelerado')
  await expect(options).not.toContainText('Conjuro gemelo')
  await audit(page, info.outputPath('sorcerer-metamagic.png'))

  // Font of Magic: the sample has a spent level 1 slot, so the first slot refills it and the
  // second is an extra one; each costs 2 points.
  const font = page.getByRole('dialog', { name: 'Fuente de Magia' })
  const level = (n: number) => font.locator('label.pick-line', { hasText: `Nivel ${n}` })
  for (const left of ['3/5', '1/5']) {
    await points.getByRole('button', { name: 'Convertir' }).click()
    // Level 4 needs Sorcerer level 7, and an unaffordable level says why.
    await expect(level(4).locator('input')).toBeDisabled()
    await expect(level(4)).toContainText('Desde hechicero de nivel 7')
    await level(1).click()
    await audit(page, info.outputPath('sorcerer-font-of-magic.png'))
    await font.getByRole('button', { name: 'Crear un espacio de nivel 1' }).click()
    await expect(font).toBeHidden()
    await expect(points).toContainText(left)
  }
  // With 1 point left a level 1 slot cannot be paid; Escape closes only the dialog.
  await points.getByRole('button', { name: 'Convertir' }).click()
  await expect(level(1)).toContainText('Cuesta 2; te quedan 1')
  await page.keyboard.press('Escape')
  await expect(font).toBeHidden()
  await expect(sheet).toBeVisible()
  await expect(points.getByRole('button', { name: 'Convertir' })).toBeVisible()
  const created = sheet.getByRole('button', { name: /Usar un espacio creado de nivel 1/ })
  await expect(created).toHaveCount(1)
  await expect(sheet).toContainText('4/4 +1')
  await audit(page, info.outputPath('sorcerer-created-slot.png'))
  // Quickened needs 2 points and is refused with 1 left; Subtle spends the last one.
  await options.getByRole('button', { name: /^Usar Conjuro sutil/ }).click()
  await expect(points).toContainText('0/5')
  // The created slot back into 1 point: it goes first, the table's slots stay.
  await points.getByRole('button', { name: 'Convertir' }).click()
  await font.getByText('A puntos').click()
  // F8: at 150 % text neither mode label is cut.
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  const cut = await font
    .locator('.mantine-SegmentedControl-label')
    .evaluateAll((labels) => labels.filter((l) => l.scrollWidth > l.clientWidth + 1).length)
  expect(cut).toBe(0)
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))
  // Only the slot levels the sheet has (1st to 3rd at level 5).
  await expect(font.locator('label.pick-line')).toHaveCount(3)
  await level(1).click()
  await font.getByRole('button', { name: 'Convertir un espacio de nivel 1 en puntos' }).click()
  await expect(font).toBeHidden()
  await expect(points).toContainText('1/5')
  await expect(created).toHaveCount(0)
  await expect(sheet).toContainText('4/4')
  await expect(page.getByRole('dialog', { name: 'Fuente de Magia' })).toHaveCount(0)
})

const focusOnBody = (page: Page) => page.evaluate(() => document.activeElement === document.body)

test('RYT-102 resources: add the missing ones, refused options, once-per-turn marks and focus', async ({
  page,
}, info) => {
  await identityFixture(page, { sheet: 'complete' })
  await monkSheet(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sheetUrl)
  await page
    .getByRole('button', { name: /^Recursos/ })
    .first()
    .click()
  const sheet = page.getByRole('dialog')
  // "Add them" disappears with its success; focus lands on the first tracker it brought.
  const add = sheet.getByRole('button', { name: 'Añadirlos' })
  await add.focus()
  await page.keyboard.press('Enter')
  await expect(add).toBeHidden()
  await expect(sheet.locator('[data-tracker-name]:focus')).toHaveCount(1)
  expect(await focusOnBody(page)).toBe(false)

  // Spend all Focus Points: every option paid from them reads unavailable and says why.
  const focus = sheet.getByRole('region', { name: 'Puntos de concentración' })
  for (let n = 0; n < 5; n++)
    await focus
      .getByRole('button', { name: /^Gastar un uso de Puntos de concentración/ })
      .first()
      .click()
  await expect(focus.getByText('0/5')).toBeVisible()
  const flurry = focus
    .getByRole('button', { name: /^Necesita 1 de Puntos de concentración; quedan 0/ })
    .first()
  await expect(flurry).toHaveAttribute('aria-disabled', 'true')
  await expect(flurry).toHaveCSS('font-weight', '500')
  // No body: a dashed edge would be a place to put something.
  await expect(flurry).toHaveCSS('background-image', 'none')
  // aria-disabled keeps it focusable; a press names the reason and outlines the resource.
  await flurry.focus()
  await page.keyboard.press('Enter')
  await expect(focus.locator('.resource-refused')).toHaveText(
    'Necesita 1 de Puntos de concentración; quedan 0',
  )
  await expect(focus.locator('.resource-meter[data-refused]')).toHaveCount(1)
  await expect(flurry).toBeFocused()
  await audit(page, info.outputPath('focus-empty.png'))

  // The once-per-turn mark: an open box while available, ticked and struck once used.
  const marks = sheet.getByRole('region', { name: 'Una vez por turno' })
  const savage = marks.getByRole('button', { name: 'Atacante salvaje, usado este turno' })
  const name = marks.locator('.turn-mark-name').first()
  await expect(savage).toHaveAttribute('aria-pressed', 'false')
  await expect(savage.locator('svg')).toHaveCount(0)
  await expect(name).not.toHaveCSS('text-decoration-line', 'line-through')
  await savage.focus()
  await page.keyboard.press('Enter')
  await expect(savage).toHaveAttribute('aria-pressed', 'true')
  await expect(savage.locator('svg')).toHaveCount(1)
  await expect(name).toHaveCSS('text-decoration-line', 'line-through')
  await audit(page, info.outputPath('mark-used.png'))
  // "New turn" disappears once nothing is marked; focus returns to the first mark.
  const newTurn = marks.getByRole('button', {
    name: 'Nuevo turno: borra las marcas de una vez por turno',
  })
  await newTurn.focus()
  await page.keyboard.press('Enter')
  await expect(newTurn).toBeHidden()
  await expect(savage).toHaveAttribute('aria-pressed', 'false')
  await expect(savage).toBeFocused()
  expect(await focusOnBody(page)).toBe(false)
})

/** RYT-124: the player journey fixes (double submit, open choices, class change, 0 HP, notes). */
const savesOf = (page: Page) => {
  const saves: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/rpc/save_character_sheet')) saves.push(request.url())
  })
  return saves
}
/** Two clicks in the same tick, before React can re-render a disabled state. */
const tapTwice = (button: ReturnType<Page['getByRole']>) =>
  button.evaluate((element: HTMLElement) => {
    element.click()
    element.click()
  })

async function openFullWizard(page: Page) {
  await identityFixture(page, { player: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/party`)
  await page.getByRole('button', { name: 'Terminar ficha' }).click()
  const doors = page.getByRole('dialog', { name: 'Nueva ficha para Arin' })
  await doors.getByText('Completa', { exact: true }).click()
  await doors.getByRole('button', { name: 'Empezar' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Clase y nivel')
}
const pickClass = (page: Page, name: RegExp) =>
  page.locator('label.class-pick').filter({ hasText: name }).click()
const next = (page: Page) => page.getByRole('button', { name: 'Siguiente' }).click()

test('RYT-124 a double tap on Create sends one save and one kit claim, and Back does not reopen the wizard', async ({
  page,
}) => {
  await identityFixture(page, { player: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const saves = savesOf(page)
  const claims: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/rpc/claim_starting_kit')) claims.push(request.url())
  })
  await page.goto(`./campaign/${campaignId}/party`)
  await page.getByRole('button', { name: 'Terminar ficha' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Empezar' }).click()
  await page.getByRole('radiogroup', { name: 'Clase' }).getByText('Monje', { exact: true }).click()
  await next(page)
  await page
    .getByRole('radiogroup', { name: 'Especie' })
    .getByText('Humano', { exact: true })
    .click()
  await next(page)
  await page.getByRole('button', { name: 'Cambiar el nombre' }).click()
  await page.getByLabel('Nombre del personaje').fill('Ilsa Brezo')
  await next(page)
  await tapTwice(page.getByRole('button', { name: 'Crear ficha' }))
  await expect(page.getByRole('heading', { level: 1, name: 'Ilsa Brezo' })).toBeVisible()
  expect(saves).toHaveLength(1)
  expect(claims).toHaveLength(1)
  await expect(page.getByText('cambió en otro dispositivo', { exact: false })).toHaveCount(0)
  await page.goBack()
  await expect(page).not.toHaveURL(/\/create/)
  await expect(page.getByRole('heading', { level: 1, name: 'Clase' })).toHaveCount(0)
})

test('RYT-124 a double tap on Save changes saves once without a false conflict', async ({
  page,
}) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  const saves = savesOf(page)
  await page.goto(sheetUrl)
  await page.getByRole('button', { name: 'Editar la ficha' }).click()
  await page.getByRole('button', { name: 'Subir velocidad' }).click()
  await tapTwice(page.getByRole('button', { name: 'Guardar', exact: true }))
  await expect(page.getByRole('region', { name: 'Editando la ficha' })).toHaveCount(0)
  expect(saves).toHaveLength(1)
  await expect(page.getByRole('alert')).toHaveCount(0)
})

/** The question after "Siguiente" or "Terminar personaje" must be where the player is looking. */
async function expectNoticeInViewAndFocused(notice: Locator) {
  await expect(notice).toBeFocused()
  const box = await notice.boundingBox()
  const viewport = notice.page().viewportSize()!
  expect(box!.y).toBeGreaterThanOrEqual(0)
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height)
}

test('RYT-124 the full wizard names open choices, keeps scores per method and lets the player finish anyway', async ({
  page,
}, info) => {
  await openFullWizard(page)
  await pickClass(page, /Mago/)
  await next(page)
  await page.getByLabel('Especie').selectOption('elf')
  await page.getByRole('radio', { name: 'Alto elfo' }).check()
  await page.getByLabel('Trasfondo').selectOption('sage')
  // Ability increases left at "—" are named and need a deliberate "continue".
  await next(page)
  const gap = page.getByRole('alert').filter({ hasText: 'elecciones sin hacer' })
  await expect(gap).toContainText('aumentos de característica')
  await expectNoticeInViewAndFocused(gap)
  await audit(page, info.outputPath('wizard-gap.png'))
  await gap.getByRole('button', { name: 'Continuar sin elegir' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Características')
  // The standard array is placed for a Wizard, and picking a taken score swaps.
  const int = page.getByRole('combobox', { name: 'Inteligencia' })
  const str = page.getByRole('combobox', { name: 'Fuerza' })
  await expect(int).toHaveValue('15')
  await str.selectOption('15')
  await expect(str).toHaveValue('15')
  await expect(int).toHaveValue('8')
  // Point buy shows the cost, and each method remembers its own scores.
  await page.getByText('Compra de puntos', { exact: true }).click()
  await expect(page.getByText('cuesta 0', { exact: false }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Subir puntuación de Fuerza' }).click()
  await expect(page.getByText('cuesta 1', { exact: false }).first()).toBeVisible()
  await audit(page, info.outputPath('wizard-pointbuy.png'))
  await page.getByText('Estándar', { exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Fuerza' })).toHaveValue('15')
  await expect(page.getByRole('combobox', { name: 'Inteligencia' })).toHaveValue('8')
  await next(page)
  await expect(page.getByText('0 de 2 elegidas')).toBeVisible()
  await next(page)
  await expect(page.getByRole('alert').filter({ hasText: 'elecciones sin hacer' })).toContainText(
    'Te faltan 2 habilidades',
  )
  await page.getByRole('button', { name: 'Continuar sin elegir' }).click()
  // Maximum HP follows the suggestion until typed; leaving the field empty restores the number.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Combate')
  const hp = page.getByLabel('Puntos de golpe máximos')
  await expect(page.getByText('Sigue a la clase', { exact: false })).toBeVisible()
  const suggested = await hp.inputValue()
  await hp.fill('')
  await hp.blur()
  await expect(hp).toHaveValue(suggested)
  await hp.fill('20')
  await expect(page.getByText('Escrito a mano', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Usar sugerido' }).click()
  await expect(hp).toHaveValue(suggested)
  await next(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Conjuros')
  // The step offers the existing library and flags a spell above the available slots.
  await page.getByRole('button', { name: 'Añadir desde la biblioteca' }).click()
  await expect(page.getByRole('dialog', { name: 'Biblioteca' })).toBeVisible()
  await page.keyboard.press('Escape')
  // RYT-247: the Wizard's suggested spells came in, so the new one is the last of the list.
  await page.getByRole('button', { name: 'Añadir conjuro' }).click()
  await page.getByLabel('Nombre del conjuro').last().fill('Deseo')
  await page.getByLabel('Nivel del conjuro').last().selectOption('9')
  await expect(page.getByText('Por encima de tus espacios', { exact: false })).toBeVisible()
  await page.getByLabel('Nivel del conjuro').last().selectOption('1')
  await next(page)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Equipo')
  await next(page)
  // Review: the same summary as the quick path, the name, and what is still open.
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Detalles y revisión')
  // RYT-260 (F-013): the name already given is a line, not a question asked again.
  const name = page.getByLabel('Nombre del personaje')
  await expect(name).toHaveCount(0)
  await expect(page.locator('.kit-name-value')).toHaveText('Arin')
  expect((await page.locator('.kit-name').boundingBox())!.height).toBeLessThan(100)
  await page.getByRole('button', { name: 'Cambiar el nombre' }).click()
  await expect(name).toBeFocused()
  await name.fill('Arin Vael')
  const summary = page.getByRole('region', { name: 'Revisión' })
  await expect(summary).toContainText('Elfo, Sabio')
  const pending = page.getByRole('region', { name: 'Elecciones pendientes' })
  await expect(pending).toContainText('aumentos de característica')
  await expect(pending).toContainText('2 habilidades')
  await audit(page, info.outputPath('wizard-review.png'))
  await page.getByRole('button', { name: 'Terminar personaje' }).click()
  const finishAsk = page.getByRole('alert').filter({ hasText: 'terminar con elecciones' })
  await expect(finishAsk).toBeVisible()
  await expectNoticeInViewAndFocused(finishAsk)
  await page.getByRole('button', { name: 'Terminar así' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Arin Vael' })).toBeVisible()
})

test('RYT-124 changing class clears the subclass and class skills, re-suggests HP and says so once', async ({
  page,
}, info) => {
  await openFullWizard(page)
  await pickClass(page, /Mago/)
  // The subclass is asked from the level the class gives it; one of the table's own is typed.
  await expect(page.getByRole('combobox', { name: 'Subclase' })).toHaveCount(0)
  for (let i = 0; i < 2; i++) await page.getByRole('button', { name: 'Subir nivel' }).click()
  await page.getByRole('combobox', { name: 'Subclase' }).click()
  await page.getByRole('option', { name: 'Otra subclase (casera)' }).click()
  await page.getByRole('textbox', { name: 'Nombre de la subclase' }).fill('Evocador')
  await capture(page, `docs/evidence/ui-review/ryt-175/wizard-subclass-${info.project.name}.png`)
  await next(page)
  await page.getByLabel('Especie').selectOption('elf')
  await page.getByRole('radio', { name: 'Alto elfo' }).check()
  await page.getByLabel('Trasfondo').selectOption('sage')
  await page.getByLabel('Aumento de Inteligencia').selectOption('2')
  await page.getByLabel('Aumento de Sabiduría').selectOption('1')
  await next(page)
  await next(page)
  await page.getByRole('checkbox', { name: 'Medicina', exact: true }).check()
  await page.getByRole('button', { name: 'Anterior' }).click()
  await page.getByRole('button', { name: 'Anterior' }).click()
  await page.getByRole('button', { name: 'Anterior' }).click()
  await pickClass(page, /Guerrero/)
  const loss = page.getByRole('status').filter({ hasText: 'Al cambiar de clase se quita' })
  await expect(loss).toContainText('Evocador')
  await expect(loss).toContainText('1 habilidad de clase')
  // The recalculated HP is not something that was removed: it sits outside the list.
  await expect(loss).toContainText('Los PG máximos se han recalculado')
  await expect(loss.locator('li').filter({ hasText: 'PG máximos' })).toHaveCount(0)
  // Shown below the grid on a phone, so it is scrolled into view; focus stays on the class card.
  const lossBox = (await loss.boundingBox())!
  expect(lossBox.y).toBeGreaterThanOrEqual(0)
  expect(lossBox.y + lossBox.height).toBeLessThanOrEqual(page.viewportSize()!.height)
  await expect(page.getByRole('combobox', { name: 'Subclase' })).toHaveValue('Aún sin subclase')
  await expect(page.getByRole('textbox', { name: 'Nombre de la subclase' })).toHaveCount(0)
  await next(page)
  await expect(page.getByRole('status').filter({ hasText: 'Al cambiar de clase' })).toHaveCount(0)
})

test('RYT-124 leaving the wizard with an unsaved change asks first', async ({ page }) => {
  await openFullWizard(page)
  await pickClass(page, /Mago/)
  await page.getByRole('link', { name: 'Ficha de personaje' }).click()
  const dialog = page.getByRole('dialog', { name: '¿Salir sin guardar?' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Seguir editando' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Clase y nivel')
})

test('RYT-186 discarding on the way out opens the link in the app, without a reload', async ({
  page,
}) => {
  await openFullWizard(page)
  await pickClass(page, /Mago/)
  const prompts: string[] = []
  page.on('dialog', (prompt) => {
    prompts.push(prompt.type())
    void prompt.dismiss()
  })
  await page.evaluate(() => ((window as { rytta186?: boolean }).rytta186 = true))
  await page.getByRole('link', { name: 'Ficha de personaje' }).click()
  const dialog = page.getByRole('dialog', { name: '¿Salir sin guardar?' })
  await dialog.getByRole('button', { name: 'Descartar y salir' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page).toHaveURL(
    new RegExp(`/rytta-dnd-app/campaign/${campaignId}/party(/${characterId})?$`),
  )
  await expect(page.getByRole('heading', { level: 1 })).not.toHaveText('Clase y nivel')
  // Same document: no full load and no browser "leave site" prompt after the person agreed.
  expect(await page.evaluate(() => (window as { rytta186?: boolean }).rytta186)).toBe(true)
  expect(prompts).toEqual([])
})

test('RYT-124 notes are written in play with their own save', async ({ page }) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  const saves = savesOf(page)
  await page.goto(sheetUrl)
  await page.getByRole('button', { name: /^Notas/ }).click()
  const drawer = page.getByRole('dialog', { name: 'Notas' })
  const notes = drawer.getByRole('textbox', { name: 'Notas', exact: true })
  await notes.fill('El portal se abre con la luna.')
  await expect(drawer).toContainText('Cambios sin guardar')
  await drawer.getByRole('button', { name: 'Guardar notas' }).click()
  await expect(drawer).toContainText('Todo guardado')
  expect(saves).toHaveLength(1)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: /^Notas/ })).toContainText('El portal se abre')
})

test('RYT-124 Cancel on a dirty draft asks before discarding', async ({ page }) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.goto(sheetUrl)
  await page.getByRole('button', { name: 'Editar la ficha' }).click()
  // Nothing changed yet: Cancel just closes.
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await expect(page.getByRole('region', { name: 'Editando la ficha' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Editar la ficha' }).click()
  await page.getByRole('button', { name: 'Subir velocidad' }).click()
  await page.getByRole('button', { name: 'Cancelar' }).click()
  const dialog = page.getByRole('dialog', { name: '¿Descartar los cambios?' })
  await dialog.getByRole('button', { name: 'Seguir editando' }).click()
  await expect(page.getByRole('region', { name: 'Editando la ficha' })).toBeVisible()
  await page.getByRole('button', { name: 'Cancelar' }).click()
  await dialog.getByRole('button', { name: 'Descartar cambios' }).click()
  await expect(page.getByRole('region', { name: 'Editando la ficha' })).toHaveCount(0)
})

test('RYT-124 0 HP shows a dying strip, the last HP change can be undone and hit dice only show', async ({
  page,
}, info) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sheetUrl)
  await expect(page.locator('.hp-current')).toHaveText('30')
  const pad = async (amount: string) => {
    await page.getByRole('button', { name: 'Daño', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').fill(amount)
    await dialog.getByRole('button', { name: 'Aplicar' }).click()
  }
  // Typing past the maximum stops at it and says what it is.
  await page.getByRole('button', { name: 'Daño', exact: true }).click()
  const amount = page.getByRole('dialog').getByRole('textbox')
  await amount.fill('99999')
  await expect(amount).not.toHaveValue('99999')
  await amount.fill('9999')
  await expect(page.getByRole('dialog')).toContainText('El máximo es 9999')
  await page.keyboard.press('Escape')
  // The 5 temporary points absorb first: 8 damage leaves 27.
  await pad('8')
  await expect(page.locator('.hp-current')).toHaveText('27')
  const undo = page.getByRole('status').filter({ hasText: 'PG 30/38' })
  await expect(undo).toBeVisible()
  await undo.getByRole('button', { name: 'Deshacer' }).click()
  await expect(page.locator('.hp-current')).toHaveText('30')
  await pad('500')
  await expect(page.locator('.hp-current')).toHaveText('0')
  const strip = page.locator('.sheet-dying')
  await expect(strip).toBeVisible()
  await audit(page, info.outputPath('dying.png'))
  for (let pip = 1; pip <= 3; pip++)
    await strip
      .getByRole('button', { name: `Fallos: +1 (${pip}/3)`, exact: false })
      .first()
      .click()
  await expect(strip).toContainText('Muerto')
  await expect(page.getByRole('button', { name: /^Condiciones/ })).toContainText('Muerto')
  // Hit dice are spent in a short rest: the row only shows them.
  await page.getByRole('button', { name: /^Recursos/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Recursos' })
  await expect(sheet).toContainText(/se gastan en un descanso corto/)
  await expect(
    sheet.locator('section[aria-labelledby="panel-hit-dice"] .pip:not([disabled])'),
  ).toHaveCount(0)
})

test('RYT-124 a save that brings class resources up to date says so inside the open sheet', async ({
  page,
}) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.goto(sheetUrl)
  await page.getByRole('button', { name: /^Conjuros/ }).click()
  const drawer = page.getByRole('dialog', { name: 'Conjuros' })
  await drawer.getByRole('checkbox', { name: 'Preparado' }).first().click()
  const note = drawer.getByRole('status').filter({ hasText: 'puesto al día' })
  await expect(note).toBeVisible()
  await expect(note).toContainText('Inspiración bárdica')
})

test('RYT-124 the creation wizard reads in a class theme', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('rytta-theme', 'warlock'))
  await identityFixture(page, { player: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(`./campaign/${campaignId}/party`)
  await page.getByRole('button', { name: 'Terminar ficha' }).click()
  const doors = page.getByRole('dialog', { name: 'Nueva ficha para Arin' })
  await doors.getByText('Completa', { exact: true }).click()
  await doors.getByRole('button', { name: 'Empezar' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Clase y nivel')
  await expect(page.locator('html')).toHaveAttribute('data-rytta-theme', 'warlock')
  await page.locator('label.class-pick').filter({ hasText: /Brujo/ }).click()
  await audit(page, info.outputPath('wizard-class-warlock.png'))
  await page.getByRole('button', { name: 'Siguiente' }).click()
  await page.getByLabel('Especie').selectOption('tiefling')
  await page.getByRole('radio', { name: 'Infernal' }).check()
  await audit(page, info.outputPath('wizard-origin-warlock.png'))
})

test('RYT-260 the sheet writes one minus sign and its controls are named with what they show', async ({
  page,
}) => {
  await identityFixture(page, {
    player: true,
    sheet: 'complete',
    diceMode: 'app',
    sheetAbilities: { dex: 6, wis: 8 },
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sheetUrl)
  const initiative = page.getByRole('button', { name: /^Iniciativa .*desglose/ })
  await expect(initiative).toHaveAccessibleName('Iniciativa −2 DES — ver desglose de modificadores')
  await expect(page.getByRole('button', { name: /puntos de golpe: abrir/ })).toHaveAccessibleName(
    '30/38 puntos de golpe: abrir para recibir daño o curar',
  )
  await expectNamesHoldText(page, '#main-content')
  await initiative.click()
  await expect(page.locator('.stat-breakdown')).toContainText('−2')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Habilidades/ }).click()
  const skills = page.getByRole('dialog', { name: 'Habilidades' })
  await skills.getByRole('switch', { name: 'Mostrar las 18' }).press('Space')
  await expect(skills).toContainText('−2')
  // No figure carries a hyphen for its sign, in what is read or in what is heard.
  const hyphens = await page.evaluate(() =>
    [
      document.body.innerText,
      ...[...document.querySelectorAll('[aria-label]')].map((el) => el.getAttribute('aria-label')!),
    ].flatMap((text) => text.match(/(?<![\p{L}\p{N}])-\d+/gu) ?? []),
  )
  expect(hyphens).toEqual([])
})

for (const [unit, before, after] of [
  [null, '9 m', '10,5 m'],
  ['ft', '30 pies', '35 pies'],
  ['sq', '6 casillas', '7 casillas'],
] as const)
  test(`RYT-262 the speed reads and changes in ${unit ?? 'the language’s unit'}, and is stored in feet`, async ({
    page,
  }) => {
    if (unit)
      await page.addInitScript(
        ([key, value]) => localStorage.setItem(key!, value!),
        [`rytta.distance-unit:${playerId}`, unit],
      )
    await identityFixture(page, { player: true, sheet: 'complete' })
    const speeds: unknown[] = []
    page.on('request', (request) => {
      if (request.url().includes('/rpc/save_character_sheet'))
        speeds.push(/"speed":(\d+)/.exec(request.postData() ?? '')?.[1])
    })
    await page.goto(sheetUrl)
    await expect(
      page.getByRole('button', { name: new RegExp(`Velocidad ${before}`) }),
    ).toBeVisible()
    await page.getByRole('button', { name: 'Editar la ficha' }).click()
    const stepper = page.getByRole('group', { name: 'Velocidad', exact: true })
    await expect(stepper).toContainText(before)
    await stepper.getByRole('button', { name: 'Subir velocidad' }).click()
    await expect(stepper).toContainText(after)
    await page.getByRole('button', { name: 'Guardar', exact: true }).click()
    await expect(page.getByRole('button', { name: new RegExp(`Velocidad ${after}`) })).toBeVisible()
    expect(speeds).toEqual(['35'])
    await page.getByRole('button', { name: /^Historial/ }).click()
    await expect(page.getByRole('dialog', { name: 'Historial' })).toContainText(
      `Velocidad: ${before} → ${after}`,
    )
  })

test('RYT-262 the wizard refuses a speed that is not whole feet and keeps the one it had', async ({
  page,
}) => {
  await openFullWizard(page)
  await pickClass(page, /Guerrero/)
  await next(page)
  await page.getByLabel('Especie').selectOption('human')
  await expect(page.getByText('Velocidad 9 m. Rasgos:', { exact: false })).toBeVisible()
  await page.getByLabel('Trasfondo').selectOption('soldier')
  // Each step may name choices left open: here they are left open on purpose.
  for (const step of ['Características', 'Habilidades', 'Combate']) {
    await next(page)
    const heading = page.getByRole('heading', { level: 1 })
    const gap = page.getByRole('button', { name: 'Continuar sin elegir' })
    await expect(gap.or(heading.filter({ hasText: step })).first()).toBeVisible()
    if (await gap.isVisible()) await gap.click()
    await expect(heading).toHaveText(step)
  }
  const speed = page.getByRole('textbox', { name: 'Velocidad (m)' })
  await expect(speed).toHaveValue('9')
  await speed.fill('10')
  await speed.blur()
  await expect(page.getByText('10 m no se puede guardar. Prueba con 9 m o 10,5 m.')).toBeVisible()
  await expect(speed).toHaveValue('9')
  // The start of a refused number is a distance by itself ("3"): it does not stay as the speed.
  await speed.fill('')
  await speed.pressSequentially('31')
  await speed.blur()
  await expect(page.getByText('31 m no se puede guardar. Prueba con 30 m o 31,5 m.')).toBeVisible()
  await expect(speed).toHaveValue('9')
  // Over the most it can be, it says so and offers nothing beyond it.
  await speed.fill('61')
  await speed.blur()
  await expect(page.getByText('Máximo 60 m', { exact: false })).toBeVisible()
  // The press on "Siguiente" that leaves the field stays, with the reason over the bar.
  await speed.fill('10')
  await page.getByRole('button', { name: 'Siguiente', exact: true }).click()
  const reason = page.getByText('10 m no se puede guardar. Prueba con 9 m o 10,5 m.')
  await expect(reason).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Combate')
  const [line, bar] = [
    await reason.boundingBox(),
    await page.locator('.wizard-actions').boundingBox(),
  ]
  expect(line!.y + line!.height).toBeLessThanOrEqual(bar!.y)
  await speed.fill('7,5')
  await speed.blur()
  await expect(page.getByText('no se puede guardar', { exact: false })).toHaveCount(0)
  await expect(speed).toHaveValue('7,5')
})

test('RYT-262 a long step of the wizard fits a small phone at 150% text', async ({ page }) => {
  await openFullWizard(page)
  await page.setViewportSize({ width: 360, height: 780 })
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  await page.evaluate(() => {
    // The longest name of a step, whichever step is open.
    document.querySelector('.wizard-head h1')!.textContent = 'Características'
  })
  expect(
    await page.evaluate(() => {
      const { scrollWidth, clientWidth } = document.documentElement
      return scrollWidth - clientWidth
    }),
  ).toBeLessThanOrEqual(0)
  const [title, wizard] = [
    await page.locator('.wizard-head h1').boundingBox(),
    await page.locator('.creation-wizard').boundingBox(),
  ]
  expect(title!.x + title!.width).toBeLessThanOrEqual(wizard!.x + wizard!.width + 1)
})

/** RYT-262 (B4): the sheet is edited with one line fixed to the bottom of the screen. */
const editLine = (page: Page) => page.getByRole('region', { name: 'Editando la ficha' })
const pencilOf = (page: Page) => page.getByRole('button', { name: 'Editar la ficha' })

for (const player of [true, false])
  test(`RYT-262 the edit line stays at hand and hides nothing (${player ? 'Player' : 'DM'})`, async ({
    page,
  }, info) => {
    await identityFixture(page, { player, sheet: 'complete' })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(sheetUrl)
    await pencilOf(page).click()
    await expect(page.getByRole('heading', { level: 1, name: 'Arin' })).toBeFocused()
    await expect(page.locator('[aria-live]').getByText('Editando la ficha')).toHaveCount(1)
    const line = editLine(page)
    await expect(page.getByRole('button', { name: 'Guardar', exact: true })).toHaveCount(1)
    await expect(page.getByRole('button', { name: 'Cancelar' })).toHaveCount(1)
    const nav = page.locator('.bottom-nav')
    const floor = (await nav.isVisible())
      ? (await nav.boundingBox())!.y
      : page.viewportSize()!.height
    const bottomOf = async () => {
      const box = (await line.boundingBox())!
      return Math.round(box.y + box.height)
    }
    expect(await bottomOf()).toBe(Math.round(floor))
    // Every control the keyboard reaches is clear of the line, both ways.
    const covered = () =>
      page.evaluate(() => {
        const active = document.activeElement as HTMLElement
        const top = document.querySelector('.edit-line')!.getBoundingClientRect().top
        if (!active.closest('.panel-sheet') || active.closest('.edit-line')) return null
        const box = active.getBoundingClientRect()
        return box.height < top && box.bottom > top + 1 ? active.outerHTML.slice(0, 160) : null
      })
    for (const key of ['Tab', 'Shift+Tab'])
      for (let step = 0; step < 45; step++) {
        await page.keyboard.press(key)
        expect(await covered()).toBeNull()
      }
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    expect(await bottomOf()).toBe(Math.round(floor))
    const last = (await page.locator('.srd-license').boundingBox())!
    expect(last.y + last.height).toBeLessThanOrEqual((await line.boundingBox())!.y)
    await audit(page, info.outputPath('edit-line.png'))
    await page.getByRole('button', { name: 'Cancelar' }).click()
    await expect(line).toHaveCount(0)
    await expect(pencilOf(page)).toBeFocused()
  })

test('RYT-262 the edit line rises with the on-screen keyboard and the field stays above it', async ({
  page,
}) => {
  // Headless browsers have no on-screen keyboard: the visual viewport says what it would.
  await page.addInitScript(() => {
    const viewport = window.visualViewport!
    let keyboard = 0
    Object.defineProperty(viewport, 'height', { get: () => window.innerHeight - keyboard })
    Object.assign(window, {
      raiseKeyboard: (height: number) => {
        keyboard = height
        viewport.dispatchEvent(new Event('resize'))
      },
    })
  })
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.goto(sheetUrl)
  await pencilOf(page).click()
  const raise = (height: number) =>
    page.evaluate(
      (value) =>
        (window as unknown as { raiseKeyboard: (height: number) => void }).raiseKeyboard(value),
      height,
    )
  const name = page.getByLabel('Nombre del personaje')
  await name.evaluate((field) => {
    field.focus({ preventScroll: true })
    window.scrollBy(0, field.getBoundingClientRect().bottom - window.innerHeight + 150)
  })
  await raise(320)
  const line = editLine(page)
  const bottom = page.viewportSize()!.height - 320
  await expect
    .poll(async () => {
      const box = (await line.boundingBox())!
      return Math.round(box.y + box.height)
    })
    .toBe(bottom)
  const field = (await name.boundingBox())!
  expect(field.y + field.height).toBeLessThanOrEqual((await line.boundingBox())!.y)
  await raise(0)
  await expect
    .poll(async () => {
      const box = (await line.boundingBox())!
      return Math.round(box.y + box.height)
    })
    .toBeGreaterThan(bottom)
})

test('RYT-262 the full wizard waits in the menu, behind the unsaved-changes question', async ({
  page,
}) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.goto(sheetUrl)
  const more = page.getByRole('button', { name: 'Más acciones para Arin' })
  const wizard = page.getByRole('menuitem', { name: 'Asistente completo' })
  await more.click()
  await expect(wizard).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(more).toBeFocused()
  await pencilOf(page).click()
  await page.getByRole('button', { name: 'Subir velocidad' }).click()
  await more.press('Enter')
  await expect(page.getByRole('menuitem')).toHaveCount(1)
  await wizard.press('Enter')
  const ask = page.getByRole('dialog', { name: '¿Salir sin guardar?' })
  await expect(ask).toBeVisible()
  await expect(page.getByRole('menu')).toHaveCount(0)
  await ask.getByRole('button', { name: 'Seguir editando' }).click()
  await expect(ask).toHaveCount(0)
  await expect(more).toBeFocused()
  await expect(editLine(page)).toBeVisible()
  await more.click()
  await wizard.click()
  await ask.getByRole('button', { name: 'Descartar y salir' }).click()
  await expect(page).toHaveURL(/\/create\?mode=full/)
})

/** The line says it, on screen, and nothing else on the page repeats it. */
async function expectSaidInLine(page: Page, text: string | RegExp) {
  await expect(page.getByRole('alert')).toHaveCount(1)
  await expect(editLine(page).getByRole('alert')).toHaveText(text)
  await expect(editLine(page).getByRole('alert')).toBeInViewport({ ratio: 1 })
}

test('RYT-262 a save that fails or lacks a name says so in the line', async ({ page }) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.goto(sheetUrl)
  await pencilOf(page).click()
  const save = page.getByRole('button', { name: 'Guardar', exact: true })
  const name = page.getByLabel('Nombre del personaje')
  await name.fill('')
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await save.click()
  await expectSaidInLine(page, 'El personaje necesita un nombre.')
  await name.fill('Arin')
  await page.getByRole('button', { name: 'Subir velocidad' }).click()
  await page.route('**/rpc/save_character_sheet', (route) => route.abort())
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await save.click()
  await expectSaidInLine(page, /^No se pudo guardar/)
  await page.unroute('**/rpc/save_character_sheet')
  await save.click()
  await expect(editLine(page)).toHaveCount(0)
})

for (const known of [false, true])
  test(`RYT-262 another device's change is not replaced without saying it (${known ? 'already read' : 'found on saving'})`, async ({
    page,
  }) => {
    const fixture = await identityFixture(page, { player: true, sheet: 'complete' })
    const saves = savesOf(page)
    await page.goto(sheetUrl)
    await pencilOf(page).click()
    await page.getByRole('button', { name: 'Subir velocidad' }).click()
    fixture.setSheetDex(18)
    if (known) {
      const read = page.waitForResponse((response) =>
        response.url().includes('/rest/v1/character_sheets'),
      )
      await page.getByRole('button', { name: 'Actualizar' }).click()
      await read
      await expect(page.getByRole('button', { name: 'Actualizar' })).not.toHaveAttribute(
        'aria-busy',
        'true',
      )
    }
    const save = page.getByRole('button', { name: 'Guardar', exact: true })
    await tapTwice(save)
    await expectSaidInLine(
      page,
      'La ficha ha cambiado en otro dispositivo. Si guardas otra vez, se queda tu versión; si cancelas, la otra.',
    )
    expect(saves).toHaveLength(known ? 0 : 1)
    await page.waitForTimeout(1100)
    await save.click()
    await expect(editLine(page)).toHaveCount(0)
    expect(saves).toHaveLength(known ? 1 : 2)
  })

test('RYT-262 with 150% text on a narrow phone the header and the edit line still fit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await page.addInitScript(() =>
    addEventListener('DOMContentLoaded', () => {
      document.documentElement.style.fontSize = '150%'
    }),
  )
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.goto(sheetUrl)
  await pencilOf(page).click()
  const tops = await editLine(page)
    .getByRole('button')
    .evaluateAll((buttons) => buttons.map((button) => button.getBoundingClientRect().top))
  expect(new Set(tops).size).toBe(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
