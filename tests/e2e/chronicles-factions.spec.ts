import { test, expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, identityFixture } from './fixtures/identity.ts'
import { capture, expectTouchTargets } from './fixtures/audit.ts'
import { chronicleServer } from './fixtures/chronicles.ts'
import { kindIds, mapServer, ownerStory } from './fixtures/chronicles-map.ts'

// RYT-239: factions on the map of threads. The party is a faction whose zone carries its name: a
// banner on the zone's top edge where its threads end, members dimmed when they are not in it at
// the chosen episode, and folding into one node with merged threads, kept per reader.
const threads = `./campaign/${campaignId}/chronicles/threads`
const pid = (id: string) => `70000000-0000-4000-8000-${id.padStart(12, '0')}`
const partyId = '7a000000-0000-4000-8000-000000000001'
const at = '2026-12-17T21:00:00Z'
const stamp = { updated_at: at, updated_by: null, revision: 1 }
const ids = {
  evran: pid('52c0'),
  gobta: pid('5dc2'),
  conga: pid('178c'),
  vera: pid('715b'),
  lilia: pid('e593'),
  bio: pid('2163'),
  leo: pid('66a7'),
  rob: pid('bf91'),
  serrano: pid('b639'),
  vakkrak: pid('bde7'),
  mauro: pid('b1e3'),
}
// Who was in the party and when, as the production Astyr threads tell it.
const spans: [string, number, number | null][] = [
  [ids.leo, 1, 9],
  [ids.rob, 1, 9],
  [ids.mauro, 1, null],
  [ids.serrano, 1, null],
  [ids.vakkrak, 1, null],
  [ids.bio, 6, null],
  [ids.lilia, 9, null],
  [ids.vera, 9, null],
]

async function open(page: Page, options: { language?: string; theme?: string } = {}) {
  await page.addInitScript(
    ({ language, theme }) => {
      localStorage.setItem('rytta-language', language)
      localStorage.setItem('rytta-theme', theme)
    },
    { language: options.language ?? 'es', theme: options.theme ?? 'default' },
  )
  await identityFixture(page, { modules: ['party', 'chronicles'] })
  await chronicleServer({ dm: true, album: true }).install(page)
  const map = mapServer({ dm: true })
  const story = ownerStory(map.data.kinds.map((kind) => kind.id))
  const party = new Set(spans.map(([id]) => id))
  const anchors = new Set([ids.evran, ids.gobta, ids.conga])
  // The copies to every member are gone: one thread to the faction stands for them.
  const kept = story.threads.filter(
    (line) =>
      !(anchors.has(line.from_person) && party.has(line.to_person)) &&
      !(anchors.has(line.to_person) && party.has(line.from_person)),
  )
  const factionThread = (n: number, from: string, kind: string, motive: string, start: number) => ({
    ...kept[0]!,
    id: `7b000000-0000-4000-8000-00000000000${n}`,
    from_person: from,
    to_person: partyId,
    kind_id: kind,
    motive,
    from_episode: start,
  })
  Object.assign(map.data, {
    zones: story.zones,
    positions: story.positions,
    plots: [],
    stickies: [],
    threads: [
      ...kept,
      factionThread(1, ids.evran, kindIds.opinion, 'Nos paga', 5),
      factionThread(2, ids.gobta, kindIds.pact, 'Juró seguirnos hasta la muerte', 3),
      factionThread(3, ids.conga, kindIds.alliance, 'Socia en La Mano Hundida', 5),
      // Two members tied the same way to someone outside: folded, one line says ×2.
      {
        ...factionThread(4, ids.vakkrak, kindIds.plot, 'Sospecha de ella', 1),
        to_person: pid('75b2'),
      },
      { ...factionThread(5, ids.mauro, kindIds.plot, 'La vigila', 1), to_person: pid('75b2') },
    ],
  })
  const people = [
    ...story.people,
    {
      ...story.people[0]!,
      id: partyId,
      name: 'El grupo',
      kind: 'faction',
      faction: '',
      place: '',
      played_by: '',
      shape: 'hexagon',
    },
  ]
  const memberships = spans.map(([person, from, until], i) => ({
    id: `7c000000-0000-4000-8000-00000000000${i + 1}`,
    person_id: person,
    faction_id: partyId,
    from_episode: from,
    until_episode: until,
    main: true,
    dm_only: false,
    ...stamp,
  }))
  const episodes = Array.from({ length: 10 }, (_, i) => ({
    id: `7d000000-0000-4000-8000-0000000000${String(i + 10)}`,
    number: i + 1,
    title: `Episode ${i + 1}`,
    played_on: null,
    revision: 1,
  }))
  await page.route(/\/rest\/v1\/rpc\/get_chronicles$/, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ dm: true, revision: 1, episodes, people, memberships }),
    }),
  )
  await map.install(page)
  await page.goto(`${threads}?focus=all`)
  await expect(page.locator('.thr-board')).toBeVisible()
  // The whole story fits far away as zone cards: going into the party's shows its banner.
  const card = page
    .locator('.thr-zone-card, .thr-ring-card')
    .filter({ has: page.locator('.thr-zone-card-name', { hasText: 'El grupo' }) })
  await expect(banner(page).or(card)).toBeVisible()
  if (await card.isVisible()) await card.click()
  await expect(page.locator('.thr-frame')).not.toHaveAttribute('data-far')
  return map
}

const banner = (page: Page) => page.locator('.react-flow__node-faction[aria-label^="El grupo,"]')
const person = (page: Page, name: string) =>
  page.locator(
    `.react-flow__node-person[aria-label="${name}"], .react-flow__node-person[aria-label^="${name},"]`,
  )
const back = (page: Page) => page.getByRole('button', { name: 'Episodio anterior' })

test('RYT-239 the party is a banner on its zone, and each episode shows who is in it', async ({
  page,
}, info) => {
  test.skip(info.project.name.endsWith('mobile'), 'The phone opens on one person')
  await open(page)
  await expect(banner(page)).toBeVisible()
  await expect(banner(page)).toContainText('6 miembros')
  // Episode 10: Leovigildo and R0B3R left in 9; Lilia and Vera are in.
  await expect(person(page, 'Leovigildo')).toContainText('salió en el ep. 9')
  await expect(person(page, 'R0B3R')).toContainText('salió en el ep. 9')
  await expect(person(page, 'Lilia').locator('.thr-person-away')).toHaveCount(0)
  await capture(page, info.outputPath('factions-ep10-es.png'))
  // Episode 8: Lilia and Vera join in 9.
  await back(page).click()
  await back(page).click()
  await expect(page.locator('.chr-stepper-value')).toContainText('8')
  await expect(person(page, 'Lilia')).toContainText('entra en el ep. 9')
  await expect(person(page, 'Leovigildo').locator('.thr-person-away')).toHaveCount(0)

  // The banner opens the faction, and its threads take their colour and words.
  await banner(page).click()
  await expect(page.locator('.thr-label', { hasText: 'Nos paga' })).toBeVisible()
  await expect(page.locator('.thr-label', { hasText: 'Juró seguirnos' })).toBeVisible()
  await capture(page, info.outputPath('factions-open-es.png'))
})

test('RYT-239 folding the party leaves one node, merges its threads and is kept on reload', async ({
  page,
}, info) => {
  test.skip(info.project.name.endsWith('mobile'), 'The phone opens on one person')
  await open(page)
  await page.getByRole('button', { name: 'Plegar El grupo' }).click()
  await expect(banner(page).locator('.thr-faction')).toHaveAttribute('data-folded', 'true')
  await expect(banner(page).locator('.thr-faction-face')).toHaveCount(4)
  await expect(banner(page)).toContainText('+2')
  await expect(person(page, 'Vakkrak')).toBeHidden()
  // The members' two threads to Rose are one line marked ×2; it opens Rose, who lists both.
  await expect(page.locator('.thr-merged', { hasText: '×2' })).toBeVisible()
  // Leovigildo left in 9: at episode 10 he is not folded into the party.
  await expect(person(page, 'Leovigildo')).toBeVisible()
  await capture(page, info.outputPath('factions-folded-es.png'))
  await page.reload()
  await page
    .locator('.thr-zone-card, .thr-ring-card')
    .filter({ has: page.locator('.thr-zone-card-name', { hasText: 'El grupo' }) })
    .click()
  await expect(banner(page).locator('.thr-faction')).toHaveAttribute('data-folded', 'true')
  await expect(page.getByRole('button', { name: 'Plegar El grupo' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: 'Plegar El grupo' }).click()
  await expect(person(page, 'Vakkrak')).toBeVisible()
  // Enter on the fold button folds; it never opens the faction's card as well.
  await page.getByRole('button', { name: 'Plegar El grupo' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Plegar El grupo' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByRole('article', { name: 'El grupo' })).toHaveCount(0)
  // Opening the folded faction lights its members' threads; the merged one opens Rose.
  await banner(page).click()
  // Opening the faction brings it into view beside its card, with its merged line.
  await expect(banner(page)).toBeInViewport()
  // A tap there lands on the merged line itself (raised with the selected faction), which opens
  // Rose as its label does.
  await page.getByRole('button', { name: 'Abrir a Rose: 2 hilos de Plot' }).click({ force: true })
  await expect(page.getByRole('article', { name: 'Rose' })).toBeVisible()
})

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'parchment'],
] as const)
  test(`RYT-239 factions read well and are reachable (${language}, ${theme})`, async ({
    page,
  }, info) => {
    await open(page, { language, theme })
    await expect(banner(page)).toBeVisible()
    await expect(person(page, 'Leovigildo')).toContainText(
      language === 'es' ? 'salió en el ep. 9' : 'left in ep. 9',
    )
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expectTouchTargets(
      page.locator('#main-content'),
      'button:visible:not(.thr-label):not(.mantine-Pill-remove), a:visible',
    )
    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .include('#main-content')
      .analyze()
    expect(axe.violations).toEqual([])
    await capture(page, info.outputPath(`factions-${language}-${theme}.png`))
  })

test('RYT-239 a thread starts from the faction with Connect with…', async ({ page }, info) => {
  test.skip(info.project.name.endsWith('mobile'), 'The phone panel is covered by the map specs')
  const map = await open(page)
  await banner(page).click()
  const panel = page.getByRole('article', { name: 'El grupo' })
  await panel.getByRole('button', { name: 'Unir con…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Unir a El grupo con…' })
  await dialog.getByRole('combobox', { name: 'Persona' }).click()
  await page.getByRole('option', { name: 'Rose' }).click()
  await dialog.getByRole('radio', { name: 'Alliance' }).click()
  await dialog.getByRole('button', { name: 'Trazar el hilo' }).click()
  await expect
    .poll(() => map.calls.find((c) => c.method === 'save_chronicle_thread')?.body)
    .toMatchObject({
      expected_revision: null,
      payload: { from_person: partyId, to_person: pid('75b2'), kind_id: kindIds.alliance },
    })
})
