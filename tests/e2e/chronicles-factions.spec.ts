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
const crewId = '7a000000-0000-4000-8000-000000000002'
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

async function open(
  page: Page,
  options: {
    language?: string
    theme?: string
    copies?: boolean
    crew?: boolean
    path?: string
  } = {},
) {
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
  // RYT-240: before converting, one copy to every member, as production stores them today.
  const anchorThreads = options.copies
    ? [
        ...(
          [
            [ids.evran, kindIds.opinion, 'Nos paga', 5],
            [ids.gobta, kindIds.pact, 'Juró seguirnos hasta la muerte', 3],
            [ids.conga, kindIds.alliance, 'Socia en La Mano Hundida', 5],
          ] as const
        ).flatMap(([from, kind, motive, start], a) =>
          spans
            .filter(([member]) => !(from === ids.conga && member === ids.serrano))
            .map(([member, joined, left], m) => ({
              ...factionThread(1, from, kind, motive, Math.max(start, joined)),
              id: `7e000000-0000-4000-8000-0000000000${a}${m}`,
              to_person: member,
              until_episode: left,
            })),
        ),
        {
          ...factionThread(1, ids.conga, kindIds.alliance, 'llevan juntos La Mano Hundida', 5),
          id: '7e000000-0000-4000-8000-000000000099',
          to_person: ids.serrano,
        },
      ]
    : [
        factionThread(1, ids.evran, kindIds.opinion, 'Nos paga', 5),
        factionThread(2, ids.gobta, kindIds.pact, 'Juró seguirnos hasta la muerte', 3),
        factionThread(3, ids.conga, kindIds.alliance, 'Socia en La Mano Hundida', 5),
      ]
  Object.assign(map.data, {
    zones: story.zones,
    positions: story.positions,
    plots: [],
    stickies: [],
    threads: [
      ...kept,
      ...anchorThreads,
      // Two members tied the same way to someone outside: folded, one line says ×2.
      {
        ...factionThread(4, ids.vakkrak, kindIds.plot, 'Sospecha de ella', 1),
        to_person: pid('75b2'),
      },
      { ...factionThread(5, ids.mauro, kindIds.plot, 'La vigila', 1), to_person: pid('75b2') },
    ],
  })
  let people = [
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
  // Converted from the faction text, memberships start at each one's first episode, with no end.
  let memberships = spans.map(([person, from, until], i) => ({
    id: `7c000000-0000-4000-8000-00000000000${i + 1}`,
    person_id: person,
    faction_id: partyId,
    from_episode: from,
    until_episode: options.copies ? null : until,
    main: true,
    dm_only: false,
    ...stamp,
  }))
  // Two people of another zone in a faction that has no zone of its own.
  if (options.crew) {
    people.push({ ...people.at(-1)!, id: crewId, name: 'La corte' })
    memberships.push(
      ...[ids.evran, pid('75b2')].map((person_id, i) => ({
        ...memberships[0]!,
        id: `7c000000-0000-4000-8000-0000000000f${i}`,
        person_id,
        faction_id: crewId,
        from_episode: 1,
        until_episode: null,
      })),
    )
  }
  const episodes = Array.from({ length: 10 }, (_, i) => ({
    id: `7d000000-0000-4000-8000-0000000000${String(i + 10)}`,
    number: i + 1,
    title: `Episode ${i + 1}`,
    played_on: null,
    revision: 1,
  }))
  // Read at each call: a batch changes people and memberships.
  await page.route(/\/rest\/v1\/rpc\/get_chronicles$/, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ dm: true, revision: 1, episodes, people, memberships }),
    }),
  )
  // RYT-240: the batch writes through the same rules as one write at a time (tested in PGlite).
  const batches: Record<string, unknown>[][] = []
  await page.route(/\/rest\/v1\/rpc\/apply_chronicle_batch$/, async (route) => {
    const ops = (route.request().postDataJSON() as { operations: Record<string, unknown>[] })
      .operations
    batches.push(ops)
    const answers = ops.map((op) => {
      const id = String(op.id)
      const payload = (op.payload ?? {}) as Record<string, unknown>
      if (op.element === 'thread') {
        const current = map.data.threads.find((t) => t.id === id)
        if (op.action === 'delete') {
          map.data.threads = map.data.threads.filter((t) => t.id !== id)
          return { id, deleted: true }
        }
        const saved = {
          ...(current ?? kept[0]!),
          ...payload,
          id,
          picture: null,
          revision: (current?.revision ?? 0) + 1,
        }
        map.data.threads = [...map.data.threads.filter((t) => t.id !== id), saved]
        return saved
      }
      if (op.element === 'membership') {
        const current = memberships.find((m) => m.id === id)
        if (op.action === 'delete') {
          memberships = memberships.filter((m) => m.id !== id)
          return { id, deleted: true }
        }
        const saved = {
          ...(current ?? memberships[0]!),
          ...payload,
          id,
          revision: (current?.revision ?? 0) + 1,
        } as (typeof memberships)[number]
        memberships = [...memberships.filter((m) => m.id !== id), saved]
        return saved
      }
      const current = people.find((p) => p.id === id)
      const saved = {
        ...(current ?? people[0]!),
        ...payload,
        id,
        revision: (current?.revision ?? 0) + 1,
      } as (typeof people)[number]
      people = [...people.filter((p) => p.id !== id), saved]
      return saved
    })
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(answers),
    })
  })
  await map.install(page)
  await page.goto(options.path ?? `${threads}?focus=all`)
  if (options.path) return Object.assign(map, { batches })
  await expect(page.locator('.thr-board')).toBeVisible()
  // The whole story fits far away as zone cards: going into the party's shows its banner.
  const card = page
    .locator('.thr-zone-card, .thr-ring-card')
    .filter({ has: page.locator('.thr-zone-card-name', { hasText: 'El grupo' }) })
  await expect(banner(page).or(card)).toBeVisible()
  // The banner may show for a moment before the opening view steps back to the cards.
  await expect(async () => {
    if (await card.isVisible()) await card.click({ timeout: 2_000 })
    await expect(page.locator('.thr-frame')).not.toHaveAttribute('data-far', /.*/, {
      timeout: 2_000,
    })
  }).toPass()
  return Object.assign(map, { batches })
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
  await expect(person(page, 'Leovigildo')).toContainText('salió en el episodio 9')
  await expect(person(page, 'R0B3R')).toContainText('salió en el episodio 9')
  await expect(person(page, 'Lilia').locator('.thr-person-away')).toHaveCount(0)
  await capture(page, info.outputPath('factions-ep10-es.png'))
  // Episode 8: Lilia and Vera join in 9.
  await back(page).click()
  await back(page).click()
  await expect(page.locator('.chr-stepper-value')).toContainText('8')
  await expect(person(page, 'Lilia')).toContainText('entra en el episodio 9')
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
  // m8: no other label or line is over it: a tap there reaches the merged label or its own line,
  // raised with the open faction, and both open Rose.
  const mergedLabel = page.getByRole('button', { name: 'Abrir a Rose: 2 hilos de Plot' })
  // The map moves to the faction first: a tap is for what is there once it is still.
  await expect
    .poll(async () => {
      const hit = await mergedLabel.evaluate(async (label) => {
        const before = label.getBoundingClientRect()
        await new Promise((resolve) => setTimeout(resolve, 150))
        const box = label.getBoundingClientRect()
        if (box.x !== before.x || box.y !== before.y) return 'moving'
        const el = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        if (el?.closest('.thr-label[data-merged]')) return 'label'
        return el?.closest('.react-flow__edge')?.getAttribute('data-id') ?? 'other'
      })
      return hit === 'label' || (hit.startsWith('merged-') && hit.includes(pid('75b2')))
    })
    .toBe(true)
  await mergedLabel.click({ force: true })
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
      language === 'es' ? 'salió en el episodio 9' : 'left in episode 9',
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

const cast = `./campaign/${campaignId}/chronicles/cast`

test("RYT-240 Vakkrak's card lists what reaches him by El grupo, which opens the faction", async ({
  page,
}, info) => {
  test.skip(info.project.name.endsWith('mobile'), 'The phone list is covered below')
  await open(page)
  await person(page, 'Vakkrak').click()
  const card = page.getByRole('article', { name: 'Vakkrak' })
  const by = card.getByRole('button', { name: 'por El grupo' })
  await expect(by).toHaveCount(3)
  for (const motive of ['Nos paga', 'Juró seguirnos hasta la muerte', 'Socia en La Mano Hundida'])
    await expect(card.locator('.thr-lead-inherited', { hasText: motive })).toBeVisible()
  await expect(card.getByText('Facciones')).toBeVisible()
  await capture(page, info.outputPath('inherited-card-es.png'))
  await by.first().click()
  const faction = page.getByRole('article', { name: 'El grupo' })
  await expect(faction.locator('.chr-member')).toHaveCount(8)
  await expect(faction.getByText('6 en el episodio 10')).toBeVisible()
  await expect(faction.locator('.chr-member', { hasText: 'Leovigildo' })).toContainText(
    'episodios 1 a 8',
  )
  await expect(faction.locator('.chr-member', { hasText: 'Bío' })).toContainText(
    'desde el episodio 6',
  )
  await capture(page, info.outputPath('faction-members-es.png'))
})

test('RYT-240 the phone list counts and lists the threads by El grupo', async ({ page }, info) => {
  test.skip(!info.project.name.endsWith('mobile'), 'The tablet card is covered above')
  await open(page)
  await page.getByRole('button', { name: 'Más herramientas' }).click()
  await page.locator('.mantine-SegmentedControl-label', { hasText: 'Lista' }).click()
  await page.keyboard.press('Escape')
  const row = page.locator('.thr-list-person', { hasText: 'Vakkrak' })
  await row.locator('.thr-list-fold').click()
  await expect(row.getByRole('button', { name: 'por El grupo' })).toHaveCount(3)
  await capture(page, info.outputPath('inherited-list-es.png'))
})

test('RYT-240 the assistant turns the three bundles into faction threads, undone in one step', async ({
  page,
}, info) => {
  const map = await open(page, { copies: true })
  const before = map.data.threads.length
  await expect(page.locator('.thr-convert-notice')).toContainText(
    '23 hilos se repiten para cada miembro de una facción.',
  )
  await capture(page, info.outputPath('convert-notice-es.png'))
  await page.locator('.thr-convert-notice').getByRole('button', { name: 'Revisar' }).click()
  const dialog = page.getByRole('dialog', { name: 'Hilos repetidos' })
  await expect(dialog.locator('.thr-convert-list').first().locator('li')).toHaveCount(3)
  await expect(dialog.getByText('8 hilos → 1')).toHaveCount(2)
  await expect(dialog.getByText('7 hilos → 1')).toBeVisible()
  await expect(dialog.getByText('Serrano McQuinn conserva el suyo')).toBeVisible()
  const members = dialog.locator('.thr-convert-members')
  await expect(members).toContainText('Bío entra en el episodio 6')
  await expect(members).toContainText('Lilia y Vera Sinhierro entran en el episodio 9')
  await expect(members).toContainText('Leovigildo y R0B3R salen en el episodio 9')
  const convert = dialog.getByRole('button', {
    name: `Convertir · ${before} → ${before - 20} hilos`,
  })
  await expect(convert).toBeVisible()
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('[role="dialog"]')
    .analyze()
  expect(axe.violations).toEqual([])
  await expectTouchTargets(dialog, 'button:visible, .mantine-Checkbox-body')
  await capture(page, info.outputPath('convert-dialog-es.png'))
  // Leaving one bundle out changes the count.
  await dialog.getByRole('checkbox', { name: /Gobta/ }).uncheck()
  await expect(
    dialog.getByRole('button', { name: `Convertir · ${before} → ${before - 13} hilos` }),
  ).toBeVisible()
  await dialog.getByRole('checkbox', { name: /Gobta/ }).check()
  await convert.click()
  await expect(dialog).toBeHidden()
  await expect.poll(() => map.data.threads.length).toBe(before - 20)
  const ops = map.batches[0]!
  expect(ops.filter((op) => op.action === 'delete')).toHaveLength(23)
  expect(ops.filter((op) => op.element === 'membership')).toHaveLength(2)
  await expect(page.locator('.thr-convert-notice')).toBeHidden()
  // Undo puts back the 23 copies and the memberships as they were.
  const notice = page.locator('.mantine-Notification-root', { hasText: 'Hilos:' })
  await expect(notice).toContainText(`Hilos: ${before} → ${before - 20}.`)
  await notice.getByRole('button', { name: 'Deshacer' }).click()
  await expect.poll(() => map.data.threads.length).toBe(before)
  expect(
    map.batches[1]!.filter((op) => op.element === 'thread' && op.action === 'save'),
  ).toHaveLength(23)
})

// The toolbar floats over the map on wide screens and takes no row there: with the notice shown the
// map was left without height, and the toolbar covered the notice.
for (const [width, height] of [
  [1366, 768],
  [1366, 600],
  [1024, 768],
  [820, 1180],
  [390, 844],
] as const) {
  test(`RYT-240 the notice of repeated threads leaves the map its height at ${width} by ${height}`, async ({
    page,
  }, info) => {
    await page.setViewportSize({ width, height })
    await open(page, { copies: true })
    const notice = page.locator('.thr-convert-notice')
    const box = async (selector: string) => (await page.locator(selector).boundingBox())!
    await expect(notice).toBeVisible()
    await capture(page, info.outputPath(`notice-${width}x${height}.png`))
    const told = await box('.thr-convert-notice')
    const bar = await box('.thr-toolbar')
    const map = await box('.thr-frame')
    expect(map.height).toBeGreaterThanOrEqual(360)
    expect(map.y).toBeGreaterThanOrEqual(told.y + told.height)
    expect(bar.y).toBeGreaterThanOrEqual(told.y + told.height)
    // The toolbar is over the map or in a row of its own, never across the map's edge.
    expect(bar.y >= map.y || bar.y + bar.height <= map.y).toBe(true)
    // Once put away, the map moves up by the row the notice leaves.
    await notice.getByRole('button', { name: 'Ahora no' }).click()
    await expect(notice).toBeHidden()
    await expect
      .poll(async () => (await box('.thr-frame')).y)
      .toBeLessThanOrEqual(map.y - told.height)
    expect((await box('.thr-frame')).height).toBeGreaterThanOrEqual(360)
  })
}

test('RYT-240 putting the notice away keeps the keyboard on the tools, and the list shows it in the same place', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, { copies: true })
  const notice = page.locator('.thr-convert-notice')
  const inMap = (await notice.boundingBox())!
  const view = page.locator('.thr-toolbar .mantine-SegmentedControl-root')
  const pressed = (await view.boundingBox())!
  await page.locator('.thr-toolbar').getByText('Lista', { exact: true }).click()
  await expect(page.locator('.thr-list-layout')).toBeVisible()
  const inList = (await notice.boundingBox())!
  expect(Math.abs(inList.y - inMap.y)).toBeLessThanOrEqual(1)
  // The switch stays under the finger, give or take the map's own margin.
  expect(Math.abs((await view.boundingBox())!.x - pressed.x)).toBeLessThanOrEqual(12)
  // Layers and Rearrange change nothing in a list.
  await expect(page.getByRole('button', { name: 'Reordenar' })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Capas' })).toBeHidden()
  await notice.getByRole('button', { name: 'Ahora no' }).focus()
  await page.keyboard.press('Enter')
  await expect(notice).toBeHidden()
  await expect(page.locator('.thr-toolbar button:not(:disabled)').first()).toBeFocused()
})

test('RYT-239 far away no banner covers the zone cards, and the search shows which zone holds them', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, { crew: true, path: `${threads}?focus=all` })
  const cards = page.locator('.thr-zone-card')
  await expect(cards.first()).toBeVisible()
  await expect(page.locator('.react-flow__node-faction:visible')).toHaveCount(0)
  // The threads of the party count between zones, though they end at its banner.
  await page.getByRole('searchbox').fill('evran')
  await expect(page.locator('.thr-zone:not([data-dimmed]) .thr-zone-card')).toHaveCount(1)
  await capture(page, info.outputPath('far-search.png'))
  // Up close the faction without a zone has its banner.
  await page.getByRole('searchbox').press('Enter')
  await expect(page.locator('.react-flow__node-faction[aria-label^="La corte,"]')).toBeVisible()
})

test('RYT-239 on the phone the ring shows the zone the search finds, clear of the search box', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await page.locator('.thr-frame').getByRole('button', { name: 'Encuadrar' }).click()
  await expect(page.locator('.thr-ring-card').first()).toBeVisible()
  await page
    .locator('.thr-toolbar')
    .getByRole('button', { name: /Buscar/ })
    .click()
  await page.locator('.thr-phone-search input').fill('evran')
  const found = page.locator('.thr-ring-card:not([data-dimmed])')
  await expect(found).toHaveCount(1)
  await expect
    .poll(async () => {
      const box = (await page.locator('.thr-phone-search').boundingBox())!
      return (await found.boundingBox())!.y - (box.y + box.height)
    })
    .toBeGreaterThanOrEqual(0)
})

test('RYT-240 on a tablet a name typed in the search reads beside its count, in the map and the list', async ({
  page,
}) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  await open(page, { path: `${threads}?focus=all` })
  const field = page.locator('.thr-toolbar .thr-search input')
  const room = () =>
    field.evaluate((input: HTMLInputElement) => {
      const style = getComputedStyle(input)
      const ink = document.createElement('canvas').getContext('2d')!
      ink.font = style.font
      return (
        input.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight) -
        ink.measureText(input.value).width
      )
    })
  await field.fill('vakkrak')
  await expect(page.locator('.thr-search-count')).toBeVisible()
  expect(await room()).toBeGreaterThanOrEqual(0)
  await page.locator('.thr-toolbar').getByText('Lista', { exact: true }).click()
  await expect(page.locator('.thr-list-layout')).toBeVisible()
  expect(await room()).toBeGreaterThanOrEqual(0)
})

test('RYT-240 around one person, what reaches them through their faction is there too', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, { path: `${threads}?focus=${ids.vakkrak}` })
  for (const name of ['Evran', 'Gobta', 'Conga']) await expect(person(page, name)).toBeVisible()
  // Nobody stands behind the line that says whose threads these are.
  await expect
    .poll(async () => {
      const line = (await page.locator('.thr-banner').boundingBox())!
      const marks = await page
        .locator('.thr-person-mark')
        .evaluateAll((all) => all.map((x) => x.getBoundingClientRect().toJSON() as DOMRect))
      return marks.filter(
        (m) =>
          m.left < line.x + line.width &&
          m.right > line.x &&
          m.top < line.y + line.height &&
          m.bottom > line.y,
      ).length
    })
    .toBe(0)
})

test('RYT-240 Reparto lists factions apart and groups people by faction at the episode', async ({
  page,
}, info) => {
  await open(page, { path: cast })
  await expect(page.getByRole('heading', { name: /Facciones/ })).toBeVisible()
  await page.locator('.mantine-SegmentedControl-label', { hasText: 'Facción' }).click()
  const group = page.getByRole('heading', { name: /El grupo/ })
  await expect(group).toContainText('6')
  await group.getByRole('button', { name: 'El grupo' }).click()
  const faction = page.getByRole('article', { name: 'El grupo' }).or(page.locator('.chr-card'))
  await expect(faction.locator('.chr-member').first()).toBeVisible()
  await expect(faction.getByRole('button', { name: 'Añadir miembro' })).toBeVisible()
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('#main-content')
    .analyze()
  expect(axe.violations).toEqual([])
  await capture(page, info.outputPath('cast-factions-es.png'))
})

test('RYT-240 the assistant and the members read well in English on parchment', async ({
  page,
}, info) => {
  await open(page, { language: 'en', theme: 'parchment', copies: true })
  await page.locator('.thr-convert-notice').getByRole('button', { name: 'Review' }).click()
  const dialog = page.getByRole('dialog', { name: 'Repeated threads' })
  await expect(dialog.getByText('Serrano McQuinn keeps their own')).toBeVisible()
  await expect(dialog.locator('.thr-convert-members')).toContainText(
    'Leovigildo and R0B3R leave in episode 9',
  )
  const axe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('[role="dialog"]')
    .analyze()
  expect(axe.violations).toEqual([])
  await capture(page, info.outputPath('convert-dialog-en-parchment.png'))
  await dialog.getByRole('button', { name: 'Not now' }).click()
  await page.goto(`./campaign/${campaignId}/chronicles/cast?person=${partyId}`)
  const members = page.locator('.chr-members')
  await expect(members.locator('.chr-member')).toHaveCount(8)
  // Not converted yet: the memberships from the faction text have no end.
  await expect(members).toContainText('8 in episode 10')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await expectTouchTargets(members, 'button:visible')
  const cardAxe = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .include('#main-content')
    .analyze()
  expect(cardAxe.violations).toEqual([])
  await capture(page, info.outputPath('faction-members-en-parchment.png'))
})

test('RYT-240 group entries read at 150% text and turn into factions with Undo in place', async ({
  page,
}, info) => {
  await open(page, { copies: true })
  await page.locator('.thr-convert-notice').getByRole('button', { name: 'Revisar' }).click()
  const dialog = page.getByRole('dialog', { name: 'Hilos repetidos' })
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  // Each name keeps a readable width: never a column of single letters beside its button.
  const narrowest = await dialog
    .locator('.thr-convert-group-name')
    .evaluateAll((names) => Math.min(...names.map((n) => n.getBoundingClientRect().width)))
  expect(narrowest).toBeGreaterThan(120)
  await dialog.locator('.thr-convert-group').last().scrollIntoViewIfNeeded()
  await capture(page, info.outputPath('convert-groups-150.png'))
  await page.evaluate(() => (document.documentElement.style.fontSize = ''))
  await dialog.getByRole('button', { name: 'Convertir Los cuervos en facción' }).click()
  const undo = dialog.getByRole('button', { name: 'Deshacer: Los cuervos como facción' })
  await expect(undo).toBeFocused()
  await expect(dialog.getByText('Los cuervos es ahora una facción.')).toBeVisible()
  // A second one: the keyboard goes to its own Undo, and each row keeps its place.
  await dialog.getByRole('button', { name: 'Convertir Las sirenas en facción' }).click()
  const second = dialog.getByRole('button', { name: 'Deshacer: Las sirenas como facción' })
  await expect(second).toBeFocused()
  const order = await dialog.locator('.thr-convert-group .thr-convert-group-name').allInnerTexts()
  expect(order.findIndex((text) => text.startsWith('Las sirenas'))).toBeLessThan(
    order.findIndex((text) => text.startsWith('Los cuervos')),
  )
  await undo.click()
  await expect(
    dialog.getByRole('button', { name: 'Convertir Los cuervos en facción' }),
  ).toBeFocused()
  await expect(second).toBeVisible()
})

test('RYT-240 the member dialog gives the keyboard back and Escape keeps the card', async ({
  page,
}) => {
  await open(page, { path: `./campaign/${campaignId}/chronicles/cast?person=${partyId}` })
  const add = page.locator('.chr-members').getByRole('button', { name: 'Añadir miembro' })
  await add.click()
  const dialog = page.getByRole('dialog', { name: 'Miembro de El grupo' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  if (await dialog.isVisible()) await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(add).toBeFocused()
  await expect(page.locator('.chr-members')).toBeVisible()
  // Edit from a row's menu: closing it puts the keyboard back on that menu.
  const menu = page.getByRole('button', { name: 'Opciones de Vakkrak' })
  await menu.click()
  await page.getByRole('menuitem', { name: 'Editar' }).click()
  await expect(page.getByRole('dialog', { name: 'Miembro de El grupo' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Miembro de El grupo' })).toBeHidden()
  await expect(menu).toBeFocused()
  await expect(page.locator('.chr-members')).toBeVisible()
})

test('RYT-240 on the phone map, Escape in the member dialog keeps the faction sheet', async ({
  page,
}, info) => {
  test.skip(!info.project.name.endsWith('mobile'), 'The phone sheet')
  await open(page)
  await page.getByRole('button', { name: 'Más herramientas' }).click()
  await page.locator('.mantine-SegmentedControl-label', { hasText: 'Lista' }).click()
  await page.keyboard.press('Escape')
  const row = page.locator('.thr-list-person', { hasText: 'Vakkrak' })
  await row.locator('.thr-list-fold').click()
  await row.getByRole('button', { name: 'por El grupo' }).first().click()
  const card = page.getByRole('article', { name: 'El grupo' })
  await expect(card).toBeVisible()
  const add = card.getByRole('button', { name: 'Añadir miembro' })
  await add.click()
  const dialog = page.getByRole('dialog', { name: 'Miembro de El grupo' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  if (await dialog.isVisible()) await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(card).toBeVisible()
  await expect(add).toBeFocused()
  // Edit: the first field is the episode, and one Escape closes the dialog only.
  const menu = card.getByRole('button', { name: 'Opciones de Vakkrak' })
  await menu.click()
  await page.getByRole('menuitem', { name: 'Editar' }).click()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('textbox', { name: 'Desde el episodio' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(card).toBeVisible()
  await expect(menu).toBeFocused()
})

test('RYT-240 on the phone map view, Escape in the member dialog keeps the faction sheet', async ({
  page,
}, info) => {
  test.skip(!info.project.name.endsWith('mobile'), 'The phone sheet')
  await open(page, { path: `${threads}?focus=${ids.vakkrak}` })
  await person(page, 'Vakkrak').click()
  const vakkrak = page.getByRole('article', { name: 'Vakkrak' })
  await expect(vakkrak).toBeVisible()
  await vakkrak.getByRole('button', { name: 'por El grupo' }).first().click()
  const card = page.getByRole('article', { name: 'El grupo' })
  await expect(card).toBeVisible()
  const menu = card.getByRole('button', { name: 'Opciones de Vakkrak' })
  await menu.click()
  await page.getByRole('menuitem', { name: 'Editar' }).click()
  const dialog = page.getByRole('dialog', { name: 'Miembro de El grupo' })
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(card).toBeVisible()
  await expect(menu).toBeFocused()
  // Back with the dialog open closes the dialog only: the opening replaced the URL, and the
  // sheet keeps its place in the history.
  await menu.click()
  await page.getByRole('menuitem', { name: 'Editar' }).click()
  await expect(dialog).toBeVisible()
  await page.goBack()
  await expect(dialog).toBeHidden()
  await expect(card).toBeVisible()
  await page.goBack()
  await expect(card).toBeHidden()
})
