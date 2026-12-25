import { test, expect, type Locator, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets } from './fixtures/audit.ts'
import { combatServer } from './fixtures/combat.ts'
import { libraryServer, srdLibraryPackId } from './fixtures/library.ts'
import { shopIds, shopsFixture } from './fixtures/shops.ts'

// RYT-200: paintings and pack pictures come from media.rytta.app and private files from
// files.rytta.app (the fixture Storage routes in test builds), origins that can fail while the app
// works. Each screen is shown with the hosts answering (a stand-in picture, so no internet is
// needed), then with them refusing: every tile falls back to what it shows without a picture, in
// the same box, and no broken image is left anywhere.
const mediaHosts = /^https:\/\/(media|files)\.rytta\.app\//
const privateFiles = 'https://rytta-test.supabase.co/storage/v1/object/public-test/**'
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8UaHBgA0wYRUdtBIAHicBeAYWg8oAAAAASUVORK5CYII=',
  'base64',
)

/** The hosts answer with a stand-in picture; returns the addresses asked for. */
async function reachable(page: Page) {
  const asked: string[] = []
  await page.route(mediaHosts, (route) => {
    asked.push(route.request().url())
    return route.fulfill({
      status: 200,
      contentType: 'image/png',
      headers: { 'cache-control': 'no-store' },
      body: png,
    })
  })
  return asked
}

/** From now on the hosts refuse every request; returns the addresses refused. */
async function unreachable(page: Page) {
  const refused: string[] = []
  await page.unroute(mediaHosts)
  const refuse = (route: Parameters<Parameters<Page['route']>[1]>[0]) => {
    refused.push(route.request().url())
    return route.abort('connectionrefused')
  }
  await page.route(mediaHosts, refuse)
  await page.route(privateFiles, refuse)
  return refused
}

/** No image is broken, and none shown on screen still points at a host that refused it. */
async function expectNoBrokenImage(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        // A lazy picture that is hidden or off screen is never asked for, so it cannot fail.
        const onScreen = (r: DOMRect) =>
          r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight
        return [...document.images]
          .filter(
            (img) =>
              (img.complete && img.naturalWidth === 0) ||
              (/^https:\/\/(media|files)\.rytta\.app\/|\/object\/public-test\//.test(img.src) &&
                onScreen(img.getBoundingClientRect())),
          )
          .map((img) => img.src)
      }),
    )
    .toEqual([])
}

/** The fallback state passes the usual audit: no overflow, touch targets, axe. */
async function audit(page: Page) {
  await expectNoBrokenImage(page)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(page.locator('#main-content'), 'button:visible, a:visible')
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('#main-content')
    .analyze()
  expect(axe.violations).toEqual([])
}

const box = async (tile: Locator) => {
  const { width, height } = (await tile.boundingBox())!
  return { width: Math.round(width), height: Math.round(height) }
}

async function shoot(page: Page, name: string, project: string) {
  await capture(page, `docs/evidence/RYT-200/${name}-${project}.png`)
}

// RYT-269: the emblem fills the plate; losing it leaves the plate as it was, with the initials.
test('RYT-200 party plates wear the class initials when the emblem cannot load', async ({
  page,
}, info) => {
  await identityFixture(page, { party: true, sheet: 'complete' })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const asked = await reachable(page)
  await page.goto(`./campaign/${campaignId}/party`)
  const face = page.locator('.portrait-plate').first()
  const emblem = face.locator('img.portrait-plate-emblem')
  await expect(emblem).toHaveAttribute('src', /media\.rytta\.app\/paintings\/classes\/bard/)
  await expect.poll(() => emblem.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(8)
  expect(asked.length).toBeGreaterThan(0)
  const painted = await box(face)
  // On a plate this small it is drawn closer, inside the same clip.
  const drawn = await box(emblem)
  expect(
    Math.min(drawn.width - painted.width, drawn.height - painted.height),
  ).toBeGreaterThanOrEqual(0)

  const refused = await unreachable(page)
  await page.reload()
  await expect(face.locator('span.portrait-plate-monogram')).toHaveText('A')
  await expect(face.locator('img')).toHaveCount(0)
  expect(refused.some((url) => url.includes('/paintings/classes/'))).toBe(true)
  await audit(page)
  expect(await box(face)).toEqual(painted)
  await shoot(page, 'party-unreachable', info.project.name)
})

test('RYT-200 bestiary tokens show the creature glyph when the painting cannot load', async ({
  page,
}, info) => {
  test.setTimeout(60_000)
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await combatServer().install(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await reachable(page)
  const open = async () => {
    await page.goto(`./campaign/${campaignId}/members?panel=bestiary`)
    await expect(page.getByText('330 criaturas', { exact: true })).toBeVisible({ timeout: 15_000 })
  }
  await open()
  // RYT-205: a list row shows the painting in a square with the side's ring.
  const face = page.locator('.bst-row-art').first()
  await expect(face.locator('img')).toHaveAttribute('src', /media\.rytta\.app\/paintings\/bestiary/)
  const painted = await box(face)

  const refused = await unreachable(page)
  await open()
  await expect(face.locator('svg.bst-card-glyph')).toBeVisible()
  await expect(face.locator('img')).toHaveCount(0)
  expect(refused.some((url) => url.includes('/paintings/bestiary/'))).toBe(true)
  await audit(page)
  expect(await box(face)).toEqual(painted)
  await shoot(page, 'bestiary-unreachable', info.project.name)
})

test('RYT-200 shop shelves show the category painting when the item painting cannot load', async ({
  page,
}, info) => {
  const fixture = await identityFixture(page, {
    player: true,
    inventory: true,
    modules: ['party', 'inventory', 'shops'],
  })
  for (const definition of fixture.inventory.definitions) {
    if (definition.name === 'Poción de curación') definition.basic_key = 'potionOfHealing'
    if (definition.name === 'Espada larga') definition.basic_key = 'longsword'
  }
  await shopsFixture(page, fixture, { shopImage: true })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await reachable(page)
  await page.goto(`./campaign/${campaignId}/shops?shop=${shopIds.market}`)
  const tile = page.locator('.listing-card', { hasText: 'Poción de curación' }).locator('.thing')
  await expect(tile.locator('img')).toHaveAttribute(
    'src',
    /media\.rytta\.app\/paintings\/items\/basic\/thumbs\/potionOfHealing/,
  )
  const painted = await box(tile)

  const refused = await unreachable(page)
  await page.reload()
  const category = tile.locator('img[src*="art/items/thumbs/consumable"]')
  await expect(category).toBeVisible()
  expect(refused.some((url) => url.includes('potionOfHealing'))).toBe(true)
  // The market's own banner (a private file) gives way to its type's painting.
  await expect(page.locator('.shop-banner-open.is-painted img')).toHaveAttribute(
    'src',
    /art\/shops\/generalStore/,
  )
  await audit(page)
  expect(await box(tile)).toEqual(painted)
  await shoot(page, 'shop-unreachable', info.project.name)
})

test('RYT-200 library entries fall back to the category painting or the empty frame', async ({
  page,
}, info) => {
  test.setTimeout(60_000)
  await identityFixture(page)
  await libraryServer({ srd: true }).install(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await reachable(page)
  const items = async () => {
    await page.goto(`./library/${srdLibraryPackId}/item`)
    await page.getByRole('searchbox').fill('espada larga')
  }
  await items()
  const sword = page.getByRole('link', { name: /^Espada larga/ }).locator('.lib-row-thumb')
  await expect(sword.locator('img')).toHaveAttribute('src', /media\.rytta\.app.*longsword/)
  const swordBox = await box(sword)
  await page.goto(`./library/${srdLibraryPackId}/class`)
  const fighter = page.getByRole('link', { name: /^Guerrero/ }).locator('.lib-row-thumb')
  await expect(fighter.locator('img')).toHaveAttribute('src', /media\.rytta\.app.*fighter/)
  const fighterBox = await box(fighter)

  await unreachable(page)
  await items()
  await expect(sword.locator('img')).toHaveAttribute('src', /art\/items\/thumbs\/weapon/)
  await audit(page)
  expect(await box(sword)).toEqual(swordBox)
  await shoot(page, 'library-items-unreachable', info.project.name)
  // The entry's own form shows the same chain at full size.
  await page.getByRole('link', { name: /^Espada larga/ }).click()
  const picture = page.getByRole('region', { name: 'Imagen' })
  await expect(picture.locator('img')).toHaveAttribute('src', /art\/items\/thumbs\/weapon/)
  await expectNoBrokenImage(page)

  await page.goto(`./library/${srdLibraryPackId}/class`)
  await expect(fighter.locator('svg')).toBeVisible()
  await expect(fighter.locator('img')).toHaveCount(0)
  await expectNoBrokenImage(page)
  expect(await box(fighter)).toEqual(fighterBox)
  await shoot(page, 'library-classes-unreachable', info.project.name)
})

test('RYT-200 a fight keeps the creature token when its painting cannot load', async ({
  page,
}, info) => {
  test.setTimeout(60_000)
  const server = combatServer()
  await identityFixture(page, { party: true, sheet: 'complete', modules: ['party', 'combat'] })
  await server.install(page)
  server.seedActive()
  const encounter = server.encounters[0]!
  Object.assign(
    encounter.combatants.find((c) => c.name === 'Goblin 1')!,
    {
      name: 'Oso lechuza',
      srd_id: 'owlbear',
    },
  )
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await reachable(page)
  const openDetail = async () => {
    await page.goto(`./campaign/${campaignId}/combat/${encounter.id}?view=console`)
    await page
      .locator('.combat-rail:visible .combat-row', { hasText: 'Oso lechuza' })
      .first()
      .getByRole('button')
      .first()
      .click()
    await page.getByRole('button', { name: 'Detalle de Oso lechuza', exact: true }).click()
    return page.locator('.combat-detail:visible')
  }
  let detail = await openDetail()
  await expect(
    detail.getByRole('button', { name: 'Ver la imagen de Oso lechuza' }).locator('img'),
  ).toHaveAttribute('src', /media\.rytta\.app\/paintings\/bestiary\/art\/owlbear/)

  const refused = await unreachable(page)
  detail = await openDetail()
  // No plate left to open: the detail keeps the creature's token, as without any image.
  await expect(detail.locator('.combat-token')).toBeVisible()
  await expect(detail.locator('.bst-plate')).toHaveCount(0)
  await expect(detail.getByRole('button', { name: 'Ver la imagen de Oso lechuza' })).toHaveCount(0)
  expect(refused.some((url) => url.includes('owlbear'))).toBe(true)
  await audit(page)
  await shoot(page, 'combat-unreachable', info.project.name)
})
