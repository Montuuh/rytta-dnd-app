import { test, expect, type Locator, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { expectTouchTargets, worstContrast } from './fixtures/audit.ts'
import { rulerParty } from './fixtures/cheat-sheet.ts'
import { chronicleServer, person } from './fixtures/chronicles.ts'
import { bookServer } from './fixtures/chronicles-book.ts'
import { coverCampaign, coverPersonId } from './fixtures/chronicles-cover.ts'
import { combatServer } from './fixtures/combat.ts'
import {
  beaId,
  campaignId,
  characterId,
  identityFixture,
  peerId,
  slowRpcs,
} from './fixtures/identity.ts'
import { questServer } from './fixtures/quests.ts'
import { shopsFixture } from './fixtures/shops.ts'
import { tabletopServer } from './fixtures/tabletop.ts'
import { tradeServer } from './fixtures/trades.ts'

// RYT-269: a page with nothing in it yet opens on a painting, what is missing and the action the
// page already had. The painting is decoration: late or lost it moves nothing.
const modules = ['party', 'inventory', 'shops', 'quests', 'combat', 'tabletop', 'chronicles']
type Place = {
  path: string
  title: string
  painting: string
  dm?: boolean
  /** Nobody has a character. */
  nobody?: boolean
  /** The action of the page and what it leads to. */
  act?: (page: Page) => Promise<unknown>
}
const press = (page: Page, name: string | RegExp) =>
  page.locator('.empty-page').getByRole('button', { name }).click()
const dialog = (page: Page, name: string | RegExp) =>
  expect(page.getByRole('dialog', { name })).toBeVisible()

const places: Record<string, Place> = {
  'quests, Player': {
    path: 'quests',
    title: 'Aún no hay misiones',
    painting: 'empty-pages/quests',
  },
  'quests, DM': {
    path: 'quests',
    title: 'Aún no hay misiones',
    painting: 'empty-pages/quests',
    dm: true,
    act: async (page) => {
      await expect(page.getByRole('button', { name: 'Nueva misión' })).toHaveCount(1)
      await press(page, 'Nueva misión')
      const title = page.getByRole('textbox', { name: 'Título' })
      await expect(title).toBeVisible()
      // On a phone the sheet takes it, and gives it back to the button.
      if (page.viewportSize()!.width > 768) return expect(title).toBeFocused()
      await page.keyboard.press('Escape')
      await expect(
        page.locator('.empty-page').getByRole('button', { name: 'Nueva misión' }),
      ).toBeFocused()
    },
  },
  'shops, Player': {
    path: 'shops',
    title: 'Aún no hay tiendas abiertas para ti',
    painting: 'empty-pages/shops',
  },
  'shops, without a character': {
    path: 'shops',
    title: 'Aún no tienes personaje en esta campaña',
    painting: 'empty-pages/shops',
    nobody: true,
  },
  'shops, DM': {
    path: 'shops',
    title: 'Aún no hay tiendas',
    painting: 'empty-pages/shops',
    dm: true,
    act: async (page) => {
      await press(page, 'Nueva tienda')
      await dialog(page, 'Nueva tienda')
    },
  },
  'combat, Player': {
    path: 'combat',
    title: 'No hay combate ahora',
    painting: 'empty-pages/combat',
  },
  'combat, DM': {
    path: 'combat',
    title: 'Aún no hay encuentros',
    painting: 'empty-pages/combat',
    dm: true,
    act: async (page) => {
      const name = page.locator('.empty-page').getByRole('textbox', { name: 'Nuevo encuentro' })
      await name.fill('Emboscada')
      await name.press('Enter')
      await expect(page.getByRole('link', { name: /Emboscada/ })).toBeVisible()
      await expect(page.locator('.empty-page')).toHaveCount(0)
      // The form is over the list now, and the keyboard still in it.
      await expect(page.getByRole('textbox', { name: 'Nuevo encuentro' })).toBeFocused()
    },
  },
  'party, DM': {
    path: 'party',
    title: 'Aún no hay nadie en el grupo',
    painting: 'empty-pages/party',
    dm: true,
    nobody: true,
    act: async (page) => {
      await expect(
        page.locator('.empty-page').getByRole('link', { name: 'Invitar jugador' }),
      ).toBeVisible()
      await press(page, 'Nuevo personaje')
      await expect(page.getByRole('dialog')).toBeVisible()
    },
  },
  maps: {
    path: 'tabletop',
    title: 'Aún no hay escenas',
    painting: 'empty-pages/maps',
    dm: true,
    act: async (page) => {
      await press(page, 'Nueva escena')
      await dialog(page, 'Nueva escena')
    },
  },
  book: {
    path: 'chronicles/book',
    title: 'El libro aún no tiene capítulos',
    painting: 'empty-pages/book',
    act: async (page) => {
      await press(page, 'Escribir el capítulo 1')
      await expect(page.getByRole('textbox', { name: 'Título del capítulo' })).toBeFocused()
    },
  },
  cast: {
    path: 'chronicles/cast',
    title: 'Aún no hay nadie en el reparto',
    painting: 'empty-pages/cast',
    act: async (page) => {
      // Nobody to look for or to group: one way to start, and no more.
      await expect(page.getByRole('button', { name: 'Nueva persona' })).toHaveCount(1)
      await expect(page.locator('.chr-toolbar')).toHaveCount(0)
      await press(page, 'Nueva persona')
      await expect(page.getByRole('dialog')).toBeVisible()
    },
  },
  album: {
    path: 'chronicles/album',
    title: 'Aún no hay fotos',
    painting: 'empty-pages/album',
    act: async (page) => {
      const chooser = page.waitForEvent('filechooser')
      await press(page, 'Añadir fotos')
      await chooser
    },
  },
  'the last time': {
    path: 'session',
    title: 'Aún no hay resumen',
    painting: 'scenes/campfire',
  },
  'inventory, without a character': {
    path: 'inventory',
    title: 'Aún no tienes personaje en esta campaña',
    painting: 'empty/satchel',
    nobody: true,
    act: async (page) => {
      await page.locator('.empty-page').getByRole('link', { name: 'Ir a Grupo' }).click()
      await expect(page.getByRole('button', { name: 'Crear mi personaje' })).toBeVisible()
    },
  },
  'inventory, DM': {
    path: 'inventory',
    title: 'Aún no hay personajes',
    painting: 'empty/satchel',
    dm: true,
    nobody: true,
    act: async (page) => {
      await page.locator('.empty-page').getByRole('link', { name: 'Ir a Grupo' }).click()
      await expect(
        page.getByRole('heading', { name: 'Aún no hay nadie en el grupo' }),
      ).toBeVisible()
    },
  },
}

async function open(page: Page, { path, dm = false, nobody = false }: Place, theme = 'default') {
  await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const fixture = await identityFixture(page, {
    player: !dm,
    noCharacters: nobody,
    party: !nobody,
    sheet: nobody ? undefined : 'complete',
    inventory: true,
    modules,
  })
  if (path === 'shops' && !nobody) await shopsFixture(page, fixture, { noShops: true })
  await questServer({ dm, empty: true }).install(page)
  await combatServer().install(page)
  await tabletopServer().install(page)
  await coverCampaign(page, { dm, campaign: { summaries: 0 }, shelf: 'existing' })
  await page.goto(`./campaign/${campaignId}/${path}`)
}
const shape = (page: Page) =>
  page.locator('.empty-page').evaluate((node) => {
    const section = node.getBoundingClientRect()
    const art = node.querySelector('.page-painting')!.getBoundingClientRect()
    return [section.height, art.width, art.height].map(Math.round)
  })
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)

for (const [name, place] of Object.entries(places))
  test(`RYT-269 ${name}: the painting, the words and the action`, async ({ page }) => {
    await open(page, place)
    const empty = page.getByRole('region', { name: place.title, exact: true })
    await expect(empty.getByRole('heading', { name: place.title, exact: true })).toBeInViewport()
    const picture = empty.locator('.page-painting img')
    await expect(picture).toHaveAttribute('src', new RegExp(`/art/${place.painting}\\.webp$`))
    await expect(picture).toHaveAttribute('alt', '')
    await expect
      .poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0)
    expect(await fits(page)).toBe(true)
    // From edge to edge of the page.
    const [art, main] = await Promise.all(
      [empty.locator('.page-painting'), page.locator('#main-content')].map((one) =>
        one.boundingBox(),
      ),
    )
    expect(Math.round(art!.width)).toBe(Math.round(main!.width))
    const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    expect(axe.violations).toEqual([])
    await expectTouchTargets(page.locator('#main-content'), 'button:visible, a:visible')
    const painted = await shape(page)

    // With larger text nothing is cut nor goes sideways.
    await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
    expect(await fits(page)).toBe(true)
    expect(
      await empty
        .locator('h2, h3, p, a, button')
        .evaluateAll((all) => all.filter((one) => one.scrollWidth > one.clientWidth + 1).length),
    ).toBe(0)
    await page.evaluate(() => (document.documentElement.style.fontSize = ''))

    // Lost, it leaves the page readable and as tall as it was.
    await page.route(`**/art/${place.painting}.webp`, (route) => route.abort())
    await page.reload()
    await expect(empty.getByRole('heading', { name: place.title, exact: true })).toBeVisible()
    await expect(empty.locator('img')).toHaveCount(0)
    expect(await shape(page)).toEqual(painted)
    await place.act?.(page)
  })

test('RYT-269 the words read over the brightest painting there could be', async ({ page }) => {
  await page.route('**/art/empty-pages/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="3" height="2"><rect width="3" height="2" fill="#fff"/></svg>',
    }),
  )
  await open(page, places.maps!)
  const empty = page.locator('.empty-page')
  await expect
    .poll(() => empty.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0)
  const upright = page.viewportSize()!
  for (const view of [upright, { width: 844, height: 390 }])
    for (const theme of ['default', 'rogue', 'druid', 'paladin'])
      for (const size of ['100%', '150%']) {
        await page.setViewportSize(view)
        await page.evaluate(
          ([name, value]) => {
            document.documentElement.dataset.ryttaTheme = name
            document.documentElement.style.fontSize = value!
          },
          [theme, size],
        )
        for (const selector of ['h3', 'p'])
          expect(
            await worstContrast(
              page,
              empty.locator(selector),
              '.empty-page-words > :not(.empty-page-actions)',
            ),
            `${selector} in ${theme} at ${size}, ${view.width}px`,
          ).toBeGreaterThanOrEqual(4.5)
      }
})

test('RYT-269 with the phone lying down the title and the action are in the first screen', async ({
  page,
}) => {
  await page.setViewportSize({ width: 844, height: 390 })
  for (const theme of ['default', 'parchment']) {
    await open(page, places.maps!, theme)
    const empty = page.locator('.empty-page')
    await expect(empty.getByRole('heading')).toBeInViewport({ ratio: 1 })
    await expect(empty.getByRole('button', { name: 'Nueva escena' })).toBeInViewport({ ratio: 1 })
  }
})

test('RYT-269 in a light theme the painting is a framed print over the words', async ({ page }) => {
  await open(page, places['party, DM']!, 'parchment')
  const empty = page.locator('.empty-page')
  const art = (await empty.locator('.page-painting').boundingBox())!
  const title = (await empty.getByRole('heading').boundingBox())!
  const main = (await page.locator('#main-content').boundingBox())!
  expect(art.x).toBeGreaterThan(main.x)
  expect(title.y).toBeGreaterThanOrEqual(art.y + art.height)
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
  expect(axe.violations).toEqual([])
})

for (const theme of ['default', 'parchment'])
  test(`RYT-269 the emblem fills the plate and the name reads over any picture (${theme})`, async ({
    page,
  }) => {
    await page.addInitScript((value) => localStorage.setItem('rytta-theme', value), theme)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.route('https://media.rytta.app/paintings/classes/**', (route) =>
      route.fulfill({
        contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#fff"/></svg>',
      }),
    )
    await identityFixture(page, { player: true, party: true, sheet: 'complete', modules })
    for (const [path, plate, words] of [
      [
        'party',
        '.party-hero-art',
        ['.party-plate-eyebrow', '.party-plate-name', '.party-plate-sub'],
      ],
      [`party/${characterId}`, '.sheet-plate', ['h1', '.sheet-plate-sub']],
    ] as const) {
      await page.goto(`./campaign/${campaignId}/${path}`)
      const art = page.locator(plate)
      await expect
        .poll(() =>
          art
            .locator('.portrait-plate-emblem')
            .evaluate((img: HTMLImageElement) => img.naturalWidth),
        )
        .toBeGreaterThan(0)
      await expect(art.locator('.portrait-plate-monogram')).toHaveCount(0)
      for (const selector of words)
        expect(
          await worstContrast(page, art.locator(selector), '.portrait-plate-words *'),
          `${selector} on ${plate}`,
        ).toBeGreaterThanOrEqual(4.5)
    }
  })

test('RYT-269 who has no portrait wears their emblem where an initial was drawn', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const fixture = await identityFixture(page, {
    party: true,
    sheet: 'complete',
    inventory: true,
    modules,
  })
  await shopsFixture(page, fixture)
  // The header of the inventory and the chips of the DM.
  await page.goto(`./campaign/${campaignId}/inventory`)
  const main = page.locator('#main-content')
  // RYT-273: for the DM the page opens on the stash; Arin is beside it.
  await main.getByRole('button', { name: 'Arin', exact: true }).click()
  await expect(main.locator('.inventory-head img[src*="/classes/bard"]')).toHaveCount(1)
  await expect(main.locator('.inventory-roster-key img[src*="/classes/thumbs/bard"]')).toHaveCount(
    3,
  )
  await expect(main.locator('.portrait-initials')).toHaveCount(0)
  // Who placed an order.
  await page.goto(`./campaign/${campaignId}/shops`)
  await main.getByRole('tab', { name: /Bitácora/ }).click()
  await expect(
    main.locator('.order-heading img[src*="/classes/thumbs/bard"]').first(),
  ).toBeVisible()
  await expect(main.locator('.portrait-initials')).toHaveCount(0)
})

test('RYT-269 the partner of a trade wears their emblem beside its title', async ({
  browser,
}, info) => {
  const server = tradeServer()
  const open = async (as: string | undefined, character: string) => {
    const context = await browser.newContext({
      baseURL: info.project.use.baseURL,
      viewport: info.project.use.viewport,
      serviceWorkers: 'block',
    })
    const page = await context.newPage()
    await identityFixture(page, { player: true, party: true, sheet: 'complete', as })
    await server.install(page, character)
    await page.goto(`./campaign/${campaignId}/party`)
    return page
  }
  const arin = await open(undefined, characterId)
  const bea = await open(peerId, beaId)
  await arin.getByRole('button', { name: 'Comerciar con Bea' }).click()
  await bea.getByRole('button', { name: 'Abrir el trueque' }).click({ timeout: 20_000 })
  const title = bea.getByRole('dialog', { name: 'Trueque con Arin' }).locator('.trade-title')
  await expect(title.locator('img[src*="/classes/thumbs/bard"]')).toBeVisible()
  await Promise.all([arin, bea].map((page) => page.context().close()))
})

test('RYT-269 on the ruler of the cheat sheet a face of 36px or more is the emblem', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, linkedPlayer: true, sheet: 'complete', modules })
  await rulerParty(page, [
    { name: 'Sael', wis: 16, armor: 16 },
    { name: 'Bruna', wis: 12, armor: 18 },
  ])
  await page.goto(`./campaign/${campaignId}/party`)
  await page.locator('header [data-cheat-trigger]').click()
  await page.locator('.chs-content').getByRole('tab', { name: 'Pruebas', exact: true }).click()
  const face = page.locator('.chs-face > .combat-token').first()
  await expect(face.locator('img[src*="/classes/thumbs/"]')).toBeVisible()
  expect((await face.boundingBox())!.width).toBeGreaterThanOrEqual(36)
  // In the table of the party the faces are 28px: there the initial says more.
  const small = page.locator('.chs-companion .combat-token').first()
  await expect(small.locator('.combat-token-monogram')).toHaveText('S')
  await expect(small.locator('img')).toHaveCount(0)
})

test('RYT-269 the archived people stay at hand when nobody is left in the cast', async ({
  page,
}) => {
  await identityFixture(page, { player: true, modules })
  const server = chronicleServer({
    shelf: 'existing',
    campaign: { people: [person(coverPersonId(1), 'Aldara', { archived: true })] },
  })
  await server.install(page)
  await page.goto(`./campaign/${campaignId}/chronicles/cast`)
  await expect(page.getByRole('heading', { name: 'Aún no hay nadie en el reparto' })).toBeVisible()
  await page.getByRole('button', { name: /^Archivad/ }).click()
  await page.getByRole('button', { name: /Aldara/ }).click()
  await expect(page.getByText('Aldara').last()).toBeVisible()
})

/** Every initial and class picture that a face has drawn, in the order they came. */
const facesDrawn = async (page: Page) => {
  await page.addInitScript(() => {
    const seen: string[] = ((window as unknown as { drawn: string[] }).drawn = [])
    const look = () => {
      for (const one of document.querySelectorAll(
        '#main-content :is(.portrait-initials, .portrait-plate-monogram, .portrait-emblem, .portrait-plate-emblem)',
      )) {
        const what = one instanceof HTMLImageElement ? one.src : 'initial'
        if (seen.at(-1) !== what) seen.push(what)
      }
      requestAnimationFrame(look)
    }
    look()
  })
  return () => page.evaluate(() => [...new Set((window as unknown as { drawn: string[] }).drawn)])
}
const packPicture =
  'pre/80000000-0000-4000-8000-000000000001/7a000000-0000-4000-8000-000000000001.webp'

test('RYT-269 while the pictures of the packs are on their way no painting takes their place', async ({
  page,
}) => {
  const drawn = await facesDrawn(page)
  await identityFixture(page, {
    player: true,
    party: true,
    sheet: 'complete',
    modules,
    packImages: [{ kind: 'class', id: 'bard', path: packPicture }],
  })
  await slowRpcs(page, 1500, ['get_campaign_pack_images'])
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(page.getByRole('heading', { name: 'Arin' })).toBeVisible()
  await expect(page.locator('.party-hero-art .portrait-plate-emblem')).toHaveAttribute(
    'src',
    /public-test/,
  )
  for (const what of await drawn()) expect(what).toContain('public-test')
})

test('RYT-269 without the list of pack pictures the painting stands', async ({ page }) => {
  await identityFixture(page, { player: true, party: true, sheet: 'complete', modules })
  await page.route('**/rpc/get_campaign_pack_images', (route) =>
    route.fulfill({ status: 500, json: { message: 'Unavailable' } }),
  )
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(page.locator('.party-hero-art .portrait-plate-emblem')).toHaveAttribute(
    'src',
    /classes\/bard/,
  )
})

test('RYT-269 an uploaded portrait comes after nothing: no initial and no emblem before it', async ({
  page,
}) => {
  const drawn = await facesDrawn(page)
  await identityFixture(page, {
    player: true,
    sheet: 'complete',
    inventory: true,
    modules,
    portrait: `pre/${campaignId}/${characterId}/face.webp`,
  })
  // Which faces there are, and then the address of each.
  await slowRpcs(page, 1000, ['list_character_portraits'])
  await page.route('**/storage/v1/object/sign/**', async (route) => {
    await new Promise((done) => setTimeout(done, 1000))
    await route.fallback().catch(() => undefined)
  })
  for (const [path, face] of [
    ['party', '.party-hero-art .portrait-plate-open img'],
    ['inventory', '.inventory-head .portrait-medallion img'],
  ] as const) {
    await page.goto(`./campaign/${campaignId}/${path}`)
    await expect(page.locator(face)).toHaveAttribute('src', /public-test/)
    expect(await drawn(), path).toEqual([])
  }
})

test('RYT-269 shops that cannot read the characters do not say there is none', async ({ page }) => {
  const fixture = await identityFixture(page, { player: true, inventory: true, modules })
  await shopsFixture(page, fixture)
  await page.route(/\/rest\/v1\/characters\?/, (route) =>
    route.fulfill({ status: 500, json: { message: 'Unavailable' } }),
  )
  await page.goto(`./campaign/${campaignId}/shops`)
  await expect(page.getByRole('button', { name: 'Reintentar' }).first()).toBeVisible()
  await expect(page.locator('.empty-page')).toHaveCount(0)
})

/** What cannot be read is not waited for: the initial says who it is, as it did before. */
const refuse = (page: Page, address: RegExp) =>
  page.route(address, (route) => route.fulfill({ status: 500, json: { message: 'Unavailable' } }))

test('RYT-269 a face whose class cannot be read shows the initial (orders)', async ({ page }) => {
  const fixture = await identityFixture(page, {
    party: true,
    sheet: 'complete',
    inventory: true,
    modules,
  })
  await shopsFixture(page, fixture)
  await refuse(page, /rpc\/get_party_overview/)
  await page.goto(`./campaign/${campaignId}/shops`)
  await page.getByRole('tab', { name: /Bitácora/ }).click()
  await expect(page.locator('.order-heading .portrait-initials').first()).toHaveAttribute(
    'data-letters',
    'A',
  )
})

test('RYT-269 who asked and has left the party keeps the initial', async ({ page }) => {
  const fixture = await identityFixture(page, {
    party: true,
    sheet: 'complete',
    inventory: true,
    modules,
  })
  await shopsFixture(page, fixture)
  await page.route(/rpc\/get_party_overview/, (route) => route.fulfill({ json: [] }))
  await page.goto(`./campaign/${campaignId}/shops`)
  await page.getByRole('tab', { name: /Bitácora/ }).click()
  await expect(page.locator('.order-heading .portrait-initials').first()).toHaveAttribute(
    'data-letters',
    'A',
  )
})

test('RYT-269 a face whose class cannot be read shows the initial (my characters)', async ({
  page,
}) => {
  await identityFixture(page, { player: true, sheet: 'complete', modules })
  await refuse(page, /character_sheets\?.*class_label/)
  await page.goto(`./campaign/${campaignId}/party/roster`)
  await expect(page.locator('.roster-medallion .portrait-initials').first()).toHaveAttribute(
    'data-letters',
    'A',
  )
})

test('RYT-269 the lines of the DM wait for the class instead of drawing the adventurer', async ({
  page,
}) => {
  const drawn = await facesDrawn(page)
  await identityFixture(page, { party: true, sheet: 'complete', modules })
  await slowRpcs(page, 1200, ['get_party_overview'])
  await page.route(/character_sheets\?.*class_label/, async (route) => {
    await new Promise((done) => setTimeout(done, 1200))
    await route.fallback().catch(() => undefined)
  })
  await page.goto(`./campaign/${campaignId}/party`)
  await expect(page.locator('.party-line-face .portrait-plate-emblem').first()).toHaveAttribute(
    'src',
    /classes\/bard/,
  )
  for (const what of await drawn()) expect(what).toMatch(/classes\/bard/)
})

test('RYT-269 while the stash loads nothing is said of the character yet', async ({ page }) => {
  await identityFixture(page, { player: true, noCharacters: true, inventory: true, modules })
  await slowRpcs(page, 1200, ['get_stash'])
  await page.addInitScript(() => {
    const look = () => {
      const seen = window as unknown as { early?: boolean }
      seen.early ||= Boolean(
        document
          .querySelector('.stash-table[aria-busy]')
          ?.parentElement?.querySelector('.inventory-nobody'),
      )
      requestAnimationFrame(look)
    }
    look()
  })
  await page.goto(`./campaign/${campaignId}/inventory`)
  await expect(
    page.getByRole('heading', { name: 'Aún no tienes personaje en esta campaña' }),
  ).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { early: boolean }).early)).toBe(false)
})

test('RYT-269 a fight that arrives while another is being named leaves the keyboard where it was', async ({
  page,
}) => {
  await identityFixture(page, { party: true, sheet: 'complete', modules })
  const server = combatServer()
  await server.install(page)
  await page.goto(`./campaign/${campaignId}/combat`)
  const name = page.getByRole('textbox', { name: 'Nuevo encuentro' })
  await name.fill('Embocada')
  await name.press('ArrowLeft')
  await name.press('ArrowLeft')
  server.seedActive()
  // The page reads the list again when somebody comes back to it.
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
  await expect(page.locator('.empty-page')).toHaveCount(0, { timeout: 40_000 })
  await expect(name).toBeFocused()
  await page.keyboard.type('s')
  await expect(name).toHaveValue('Embocasda')
})

const newQuest = (page: Page) => page.getByRole('button', { name: 'Nueva misión' })
async function firstQuest(page: Page) {
  await open(page, places['quests, DM']!)
  await press(page, 'Nueva misión')
  await page.getByRole('textbox', { name: 'Título' }).fill('El faro')
  await page.getByRole('button', { name: /^Guardar/ }).click()
  await expect(page.getByText('Guardado.', { exact: false })).toBeVisible()
}

test('RYT-269 the first quest saved, the keyboard stays with it and then goes to the button for another', async ({
  page,
}) => {
  await firstQuest(page)
  await expect
    .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('.quest-editor'))))
    .toBe(true)
  // The tablet has it beside the list; the phone in a sheet, which closes.
  if (page.viewportSize()!.width > 768) return
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(newQuest(page)).toBeFocused()
})

test('RYT-269 the last quest deleted, the keyboard is on the button of the empty page', async ({
  page,
}) => {
  await firstQuest(page)
  await page.getByRole('button', { name: 'Borrar misión' }).click()
  await page.getByRole('button', { name: 'Borrar', exact: true }).click()
  await expect(page.locator('.empty-page')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(
    page.locator('.empty-page').getByRole('button', { name: 'Nueva misión' }),
  ).toBeFocused()
  await page.waitForTimeout(600)
  await expect(newQuest(page)).toBeFocused()
})

test('RYT-269 the first quest can be left unwritten', async ({ page }) => {
  test.skip(page.viewportSize()!.width <= 768, 'On a phone the sheet closes')
  await open(page, places['quests, DM']!)
  await press(page, 'Nueva misión')
  const cancel = page.getByRole('button', { name: 'Cancelar' })
  await cancel.click()
  await expect(newQuest(page)).toBeFocused()
  // What is written is not lost without asking.
  await page.keyboard.press('Enter')
  await page.getByRole('textbox', { name: 'Título' }).fill('El faro')
  await cancel.click()
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Descartar/ })
    .click()
  await expect(page.locator('.empty-page')).toBeVisible()
  await expect(newQuest(page)).toBeFocused()
})

test('RYT-269 the last encounter deleted, the keyboard is in the field of the empty page', async ({
  page,
}) => {
  await open(page, places['combat, DM']!)
  const name = page.getByRole('textbox', { name: 'Nuevo encuentro' })
  await name.fill('Emboscada')
  await name.press('Enter')
  await page.getByRole('link', { name: /Emboscada/ }).click()
  await page.getByRole('button', { name: 'Acciones del encuentro' }).first().click()
  await page.getByRole('menuitem', { name: 'Borrar encuentro' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Borrar encuentro' }).click()
  await expect(page.locator('.empty-page')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(name).toBeFocused()
})

test('RYT-269 the first person met, the keyboard is with them or on the button for another', async ({
  page,
}) => {
  await open(page, places.cast!)
  await press(page, 'Nueva persona')
  const dialog = page.getByRole('dialog', { name: 'Nueva persona' })
  await dialog.getByRole('textbox', { name: 'Nombre' }).fill('Celina')
  await dialog.getByRole('button', { name: 'Crear' }).click()
  await expect(dialog).toHaveCount(0)
  if (page.viewportSize()!.width > 768)
    return expect(page.locator('.chr-layout > .chr-card')).toBeFocused()
  await expect(page.locator('.chr-sheet-body').getByText('Celina').first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Nueva persona' })).toBeFocused()
})

test('RYT-269 the stash is slow: the way to a character comes once and does not move', async ({
  page,
}) => {
  await identityFixture(page, { player: true, noCharacters: true, inventory: true, modules })
  await slowRpcs(page, 1500, ['get_stash'])
  await page.addInitScript(() => {
    const seen: number[] = ((window as unknown as { at: number[] }).at = [])
    const look = () => {
      const link = [...document.querySelectorAll('#main-content a')].find(
        (one) => one.textContent === 'Ir a Grupo',
      )
      const top = link && Math.round(link.getBoundingClientRect().top + scrollY)
      if (top !== undefined && seen.at(-1) !== top) seen.push(top)
      requestAnimationFrame(look)
    }
    look()
  })
  await page.goto(`./campaign/${campaignId}/inventory`)
  await expect(page.locator('.empty-page')).toBeVisible()
  await page.waitForTimeout(800)
  expect(await page.evaluate(() => (window as unknown as { at: number[] }).at.length)).toBe(1)
})

test('RYT-269 lying down with large text the words keep a line of their own', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await open(page, places['party, DM']!)
  const empty = page.locator('.empty-page')
  const words = async () => (await empty.locator('p').boundingBox())!.width
  const actions = empty.locator('.empty-page-actions')
  expect(await words()).toBeGreaterThan(256)
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  await expect.poll(words).toBeGreaterThan(24 * 16)
  const text = (await empty.locator('p').boundingBox())!
  expect((await actions.boundingBox())!.y).toBeGreaterThanOrEqual(text.y + text.height)
  expect(await fits(page)).toBe(true)
})

test('RYT-269 the last scene deleted, the keyboard is on the button of the empty page', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await identityFixture(page, { party: true, sheet: 'complete', modules })
  await combatServer().install(page)
  const server = tabletopServer()
  await server.install(page)
  server.act('save_tabletop_scene', {
    target_campaign: campaignId,
    target_scene: null,
    expected_revision: null,
    request_id: 'scene',
    fields: { name: 'El vado', map_kind: 'blank', ground: 'grass', cols: 20, rows: 12 },
  })
  await page.goto(`./campaign/${campaignId}/tabletop`)
  await page.getByRole('button', { name: 'Más opciones de El vado' }).click()
  await page.getByRole('menuitem', { name: 'Borrar la escena' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Borrar la escena' }).click()
  await expect(page.locator('.empty-page')).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(
    page.locator('.empty-page').getByRole('button', { name: 'Nueva escena' }),
  ).toBeFocused()
})

test('a book with parts and no chapters keeps its words in line with the title of the page', async ({
  page,
}) => {
  await identityFixture(page, { party: true, sheet: 'complete', modules })
  const chronicle = chronicleServer({ dm: true })
  await chronicle.install(page)
  const book = { chapters: [], parts: [{ title: 'La torre', position: 1 }] }
  await bookServer({ dm: true, book }).install(page)
  await page.goto(`./campaign/${campaignId}/chronicles/book`)
  const words = page.locator('.empty-page').getByRole('heading')
  await expect(words).toBeVisible()
  const left = async (at: Locator) => Math.round((await at.boundingBox())!.x)
  const title = await left(page.locator('main h1'))
  if (page.viewportSize()!.width < 600) expect(await left(words)).toBe(title)
  else expect(await left(words)).toBeGreaterThanOrEqual(title)
})
