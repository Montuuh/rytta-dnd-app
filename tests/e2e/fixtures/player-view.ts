import { expect, type Page } from '@playwright/test'

// RYT-262 (B9): the DM's Player view. It is entered from the profile menu (also from the search and
// the modules panel) and left from the line under the header.

export const profileMenu = (page: Page) =>
  page.locator('.header-actions').getByRole('button', { name: /^(Perfil|Profile) · / })
/** The line that stays on every page meanwhile. */
export const playerLine = (page: Page) => page.locator('.preview-line')
export const playerChoice = (page: Page) =>
  page.getByRole('dialog', { name: /^(Ver como jugador|View as a player)$/ })
export const wayBack = (page: Page) =>
  playerLine(page).getByRole('button', { name: /^(Volver a vista DM|Back to DM view)$/ })

/** The menu entry alone: what follows (a question, the choice of a Player) is the caller's. */
export async function askPlayerView(page: Page) {
  await profileMenu(page).click()
  await page.getByRole('menuitem', { name: /^(Ver como jugador|View as a player)$/ }).click()
}

/** Chooses `name` when the table has several Players, and waits for the line. */
export async function settlePlayerView(page: Page, name: string | null = 'Arin') {
  const line = playerLine(page)
  const choice = playerChoice(page)
  await expect(line.or(choice).first()).toBeVisible()
  // With the line on, a dialog still in sight is on its way out.
  if (name && !(await line.isVisible()))
    await choice.getByRole('button', { name, exact: true }).click()
  await expect(line.getByRole('status')).toHaveText(
    name ? new RegExp(`^(Ves lo que ve ${name}|You see what ${name} sees)$`) : /^(Ves|You see) /,
  )
  await expect(choice).toHaveCount(0)
}

/** Without a name: whoever it shows, for tables with one Player or none. */
export async function enterPlayerView(page: Page, name: string | null = 'Arin') {
  await askPlayerView(page)
  await settlePlayerView(page, name)
}

export async function leavePlayerView(page: Page) {
  await wayBack(page).click()
  await expect(playerLine(page)).toHaveCount(0)
}
