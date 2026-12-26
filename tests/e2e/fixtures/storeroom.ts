import { expect, type Locator, type Page } from '@playwright/test'

/** The storeroom's ⋯ menu: imports and Manage catalogue (RYT-181, RYT-206). */
export const storeMenu = (page: Page, es = true) =>
  page.getByRole('button', { name: es ? 'Acciones del almacén' : 'Storeroom actions' })

/** RYT-206: New item opens the ways to start; "blank" goes straight to the form's first step. */
export async function storeAction(page: Page, action: 'new' | 'manage', es = true) {
  if (action === 'new') {
    // The empty storeroom offers New item again under its message; the toolbar's comes first.
    await page
      .getByRole('button', { name: es ? 'Nuevo objeto' : 'New item', exact: true })
      .first()
      .click()
    await page.getByRole('button', { name: es ? /^En blanco/ : /^Blank/ }).click()
    return
  }
  await storeMenu(page, es).click()
  await page
    .getByRole('menuitem', { name: es ? 'Gestionar catálogo' : 'Manage catalogue', exact: true })
    .click()
}

/** RYT-206: opens a step of the item form by its name ("Tipo y reglas", "Valor y entrega"). */
export async function forgeStep(scope: Page | Locator, name: string) {
  const step = scope.getByRole('list', { name: /^(Pasos|Steps)$/ }).getByRole('button', { name })
  // A new item reaches a step it has not visited through Next; an edit opens any step.
  for (let tries = 0; tries < 2 && (await step.isDisabled()); tries++)
    await scope.getByRole('button', { name: /^(Siguiente|Next)$/ }).click()
  await step.click()
}

/** RYT-206: moves the item form on with Next until its save button shows. */
export async function forgeToEnd(scope: Page | Locator, es = true) {
  const next = scope.getByRole('button', { name: es ? 'Siguiente' : 'Next', exact: true })
  for (let step = 0; step < 2 && (await next.isVisible()); step++) await next.click()
}

/** The row of an item in the list: one button that opens the item sheet. */
export const itemRow = (page: Page, name: string): Locator =>
  page.locator('.store-row').filter({ hasText: name }).first()

/** The open item: a pane beside the list on wide panels (RYT-206), a sheet otherwise. */
export const itemSheet = (page: Page, name?: string) =>
  name
    ? page
        .getByRole('complementary', { name, exact: true })
        .or(page.getByRole('dialog', { name, exact: true }))
    : page.locator('#store-pane').or(page.getByRole('dialog'))

/** Opens the item sheet of a row and returns it. */
export async function openItem(page: Page, name: string) {
  await expect(itemRow(page, name)).toBeVisible()
  await itemRow(page, name).getByRole('button').click()
  await expect(itemSheet(page, name)).toBeVisible()
  // The sheet's title changes on the give step, so later steps hold the sheet itself.
  return itemSheet(page)
}

/** Opens an item's sheet and chooses an entry of its ⋯ menu ("Eliminar", "Fusionar con…"). */
export async function itemMenu(page: Page, name: string, label: string) {
  const sheet = await openItem(page, name)
  await sheet.getByRole('button', { name: `Más acciones para ${name}`, exact: true }).click()
  await page.getByRole('menuitem', { name: label, exact: true }).click()
}

/** The item sheet's Edit button: opens the forge as before. */
export async function editItem(page: Page, name: string) {
  const sheet = await openItem(page, name)
  await sheet.getByRole('button', { name: 'Editar', exact: true }).click()
}

/** Row, Give, character, Give to {character}: the four taps of giving one item. */
export async function giveItem(page: Page, name: string, character: string) {
  const sheet = await openItem(page, name)
  await sheet.getByRole('button', { name: 'Dar', exact: true }).click()
  await sheet.getByRole('radio', { name: character, exact: true }).check()
  // "Give to" may lie where "Give" was: for 400 ms a press there is the second of a double tap.
  await page.waitForTimeout(450)
  await sheet.getByRole('button', { name: `Dar a ${character}`, exact: true }).click()
}
