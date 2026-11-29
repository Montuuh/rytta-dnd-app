import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, characterId, identityFixture, rulePackState } from './fixtures/identity.ts'
import { capture, expectTouchTargets, limitMatrix } from './fixtures/audit.ts'

// RYT-188: the Tarot Master keeps the cards in hand, the major arcana drawn at random after a long
// rest and the class uses in a "Tarot hand" block of the sheet (Rytta Homebrew pack).
const sheetUrl = `./campaign/${campaignId}/party/${characterId}`
const evidence = 'docs/evidence/ui-review/ryt-188'
const held = {
  'tarot-hand-strength-4': 1,
  'tarot-hand-wisdom-ace': 1,
  'tarot-hand-intelligence-king': 1,
  'tarot-hand-charisma-7': 1,
  'tarot-major-the-sun': 1,
  'tarot-major-death': 2,
  'tarot-reservoir': 1,
}

async function audit(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const dialog = page.getByRole('dialog')
  await expectTouchTargets(dialog, 'button:visible')
  const result = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('[role="dialog"]')
    .analyze()
  expect(result.violations).toEqual([])
}

test.beforeEach(() => {
  rulePackState.tarot = true
})
test.afterEach(() => {
  rulePackState.tarot = false
})

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'default'],
  ['es', 'parchment'],
  ['en', 'parchment'],
] as const)
  test(`RYT-188 the tarot hand reads, adds and burns cards (${language}, ${theme})`, async ({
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
    const fixture = await identityFixture(page, {
      player: true,
      sheet: 'complete',
      sheetLevel: 7,
      sheetTarot: held,
    })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(sheetUrl)
    const tile = page.getByRole('button', { name: es ? /Mano de tarot/ : /Tarot hand/ })
    await expect(tile).toContainText(es ? '4 de 7 cartas' : '4 of 7 cards')
    await tile.click()
    const dialog = page.getByRole('dialog')
    // Drawn major arcana: Death is spent (one use at 7th level), so The Sun waits.
    await expect(dialog.getByText(es ? 'Activados 1 de 1' : 'Activated 1 of 1')).toBeVisible()
    await expect(
      dialog.getByRole('button', { name: es ? 'Activar El Sol' : 'Activate The Sun' }),
    ).toBeDisabled()
    // The hand, in deck order; a card opens its text from the pack.
    const four = dialog.getByRole('button', { name: es ? 'Cuatro de Fuerza' : 'Four of Strength' })
    await four.click()
    await expect(four).toHaveAttribute('aria-pressed', 'true')
    await expect(dialog.getByText(es ? /mandoble espectral/ : /spectral greatsword/)).toBeVisible()
    await audit(page)
    await capture(page, `${evidence}/hand-cards-${language}-${theme}-${info.project.name}.png`)

    // The list view shows each card's line.
    await dialog.getByRole('button', { name: es ? 'Lista' : 'List', exact: true }).click()
    await expect(
      dialog.getByText(es ? /La siguiente carta que juegues/ : /The next card you play/),
    ).toBeVisible()
    await capture(page, `${evidence}/hand-list-${language}-${theme}-${info.project.name}.png`)

    // Adding: suit, then card, then its text before it joins the hand.
    await dialog.getByRole('button', { name: es ? 'Cartas' : 'Cards', exact: true }).click()
    await dialog.getByRole('button', { name: es ? 'Añadir carta' : 'Add card' }).click()
    // Focus follows the player into the picker and back to the hand.
    await expect(page.locator('#tarot-add-title')).toBeFocused()
    await dialog
      .getByRole('group', { name: es ? 'Palo' : 'Suit' })
      .getByRole('button', { name: es ? 'Sabiduría' : 'Wisdom' })
      .click()
    await dialog.getByRole('button', { name: es ? 'Rey de Sabiduría' : 'King of Wisdom' }).click()
    await expect(
      dialog.getByText(es ? /Mira las 3 cartas/ : /Look at the next 3 cards/),
    ).toBeVisible()
    await audit(page)
    await capture(page, `${evidence}/add-${language}-${theme}-${info.project.name}.png`)
    await dialog.getByRole('button', { name: es ? 'Añadir a la mano' : 'Add to hand' }).click()
    // A card already held is marked in the picker and cannot be added twice.
    const king = dialog
      .getByRole('group', { name: es ? 'Carta' : 'Card' })
      .getByRole('button', { name: es ? 'Rey de Sabiduría' : 'King of Wisdom' })
    await expect(king).toHaveAttribute('data-held', 'true')
    await king.click()
    await expect(
      dialog.getByRole('button', { name: es ? 'Ya la tienes en la mano' : 'Already in your hand' }),
    ).toBeDisabled()
    await dialog.getByRole('button', { name: es ? 'Cancelar' : 'Cancel' }).click()
    await expect(page.locator('#tarot-hand')).toBeFocused()
    await expect(dialog.getByText(es ? '5 de 7' : '5 of 7')).toBeVisible()

    // Burning two: 2d4+2 at 7th level, one card drawn after, or two stored in the reservoir.
    await dialog.getByRole('button', { name: es ? 'Quemar cartas' : 'Burn cards' }).click()
    await expect(page.locator('#tarot-burn-pick')).toBeFocused()
    // Three chosen do not fit the two free places: storing waits until the player chooses fewer.
    await dialog.getByRole('button', { name: es ? 'As de Sabiduría' : 'Ace of Wisdom' }).click()
    await four.click()
    await dialog
      .getByRole('button', { name: es ? 'Siete de Carisma' : 'Seven of Charisma' })
      .click()
    await expect(
      dialog.getByRole('button', { name: es ? 'Guardar en la reserva' : 'Store in the reservoir' }),
    ).toBeDisabled()
    await expect(
      dialog.getByText(es ? /En la reserva caben 2 cartas/ : /room for 2 cards/),
    ).toBeVisible()
    await dialog.getByRole('button', { name: es ? 'As de Sabiduría' : 'Ace of Wisdom' }).click()
    await four.click()
    await dialog
      .getByRole('button', { name: es ? 'Siete de Carisma' : 'Seven of Charisma' })
      .click()
    await four.click()
    await dialog
      .getByRole('button', { name: es ? 'Siete de Carisma' : 'Seven of Charisma' })
      .click()
    await expect(dialog.locator('.tarot-burn').getByText('2d4 + 2').first()).toBeVisible()
    await capture(page, `${evidence}/burn-${language}-${theme}-${info.project.name}.png`)
    await dialog
      .getByRole('button', { name: es ? 'Guardar en la reserva' : 'Store in the reservoir' })
      .click()
    await expect(dialog.getByText(es ? '3 de 7' : '3 of 7')).toBeVisible()
    await expect(dialog.getByText(es ? '3 de 3 guardadas' : '3 of 3 stored')).toBeVisible()
    const last = fixture.calls.filter((call) => call.method === 'set_character_vitals').at(-1)
    expect(JSON.stringify(last?.body)).toContain('"tarot-reservoir":3')

    // Escape closes the block and focus returns to its tile.
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(tile).toBeFocused()
  })

test('RYT-188 a long rest leaves the draw of new major arcana to the player', async ({ page }) => {
  await identityFixture(page, { player: true, sheet: 'complete', sheetLevel: 15, sheetTarot: {} })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(sheetUrl)
  await page.getByRole('button', { name: /Mano de tarot/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Robar 3 arcanos mayores' }).click()
  await expect(dialog.getByRole('button', { name: /^Activar / })).toHaveCount(3)
  await expect(dialog.getByText('Activados 0 de 2')).toBeVisible()
  // Activating hands focus to the Undo of the same card, and Undo back to its Activate.
  const first = dialog.locator('.tarot-major').first()
  await first.getByRole('button', { name: /^Activar / }).click()
  await expect(first.getByRole('button', { name: /^Deshacer la activación/ })).toBeFocused()
  await first.getByRole('button', { name: /^Deshacer la activación/ }).click()
  await expect(first.getByRole('button', { name: /^Activar / })).toBeFocused()
})

test('RYT-188 other classes have no tarot hand', async ({ page }) => {
  await identityFixture(page, { player: true, sheet: 'complete' })
  await page.goto(sheetUrl)
  await expect(page.getByRole('button', { name: /Habilidades/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Mano de tarot/ })).toHaveCount(0)
})
