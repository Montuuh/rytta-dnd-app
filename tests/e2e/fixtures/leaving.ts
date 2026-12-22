import { expect, type Page } from '@playwright/test'
import { campaignId } from './identity.ts'

// RYT-258: every way out of a page where something is half written, for the summary's editor and the
// session's close. Kept on this device the person goes and is told so once; not kept, they are asked.
const campaign = `/rytta-dnd-app/campaign/${campaignId}`

/** A full or blocked storage, for what is being written only. Call it before the page opens. */
export const refuseStorage = (page: Page) =>
  page.addInitScript(() => {
    const set = Storage.prototype.setItem
    Storage.prototype.setItem = function (key: string, value: string) {
      if (/^rytta\.(book\.summary|session\.close)\./.test(key))
        throw new DOMException('full', 'QuotaExceededError')
      set.call(this, key, value)
    }
  })

/** From inside the app, so Back has somewhere to go and nothing reloads. */
export const go = (page: Page, path: string) =>
  page.evaluate((to) => {
    history.pushState({}, '', to)
    dispatchEvent(new PopStateEvent('popstate'))
  }, `${campaign}${path}`)

export type Way = {
  name: string
  /** A phone's editor is the whole screen: only Back is there. */
  phone: boolean
  leave: (page: Page) => Promise<void>
  left: (page: Page) => Promise<void>
}
const at = (page: Page, path: RegExp) => expect(page).toHaveURL(path)
const banner = (page: Page) => page.getByText(/^Viendo como jugador/)

export const waysOut: readonly Way[] = [
  {
    name: 'a link',
    phone: false,
    leave: (page) => page.locator('.app-layout nav a').filter({ hasText: 'Grupo' }).first().click(),
    left: (page) => at(page, /\/party$/),
  },
  {
    name: 'Back',
    phone: true,
    leave: async (page) => {
      await page.evaluate(() => history.back())
    },
    left: (page) => at(page, /\/party$/),
  },
  {
    name: 'the Player view',
    phone: false,
    leave: (page) => page.getByRole('switch', { name: 'Vista jugador', exact: true }).click(),
    left: async (page) => {
      const picker = page.getByRole('dialog', { name: 'Ver como jugador' })
      await expect(banner(page).or(picker)).toBeVisible()
      if (await picker.isVisible())
        await picker.getByRole('button', { name: 'Arin', exact: true }).click()
      await expect(banner(page)).toBeVisible()
    },
  },
  {
    name: 'a jump from the search',
    phone: false,
    leave: async (page) => {
      await page.locator('header').getByRole('button', { name: 'Buscar en la campaña' }).click()
      const search = page.getByRole('dialog', { name: 'Buscar en la campaña' })
      await search.getByRole('combobox').fill('Aldara de la Vela')
      await search
        .getByRole('option', { name: /Aldara de la Vela/ })
        .first()
        .click()
    },
    left: (page) => at(page, /\/chronicles\/cast\?person=/),
  },
]

export const question = (page: Page) => page.getByRole('dialog', { name: '¿Descartar lo escrito?' })
export const keptNotice = (page: Page) =>
  page.getByText('Tu texto se guarda en este dispositivo.', { exact: true })

/** Closes the tab as a person does; says whether the browser asked first, and stays if it did. */
export async function closeTab(page: Page) {
  let asked = false
  page.once('dialog', (dialog) => {
    asked = dialog.type() === 'beforeunload'
    void dialog.dismiss()
  })
  await page.close({ runBeforeUnload: true })
  await expect.poll(() => asked || page.isClosed()).toBe(true)
  return asked
}
