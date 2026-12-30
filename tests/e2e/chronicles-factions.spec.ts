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
    /** The episode the crew is joined at. */
    crewFrom?: number
    /** Three loose ends: one of the party's, one of the world's, one with nobody. */
    plots?: boolean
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
    plots: options.plots
      ? (
          [
            ['Falta pagar la posada', [ids.vakkrak, ids.evran]],
            ['Quién manda en la corte', [ids.evran]],
            ['Quién escribió la carta', []],
          ] as const
        ).map(([body, who], i) => ({
          ...map.data.plots[0]!,
          id: `7f000000-0000-4000-8000-00000000000${i + 1}`,
          body,
          people: [...who],
          from_episode: 9,
        }))
      : [],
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
        from_episode: options.crewFrom ?? 1,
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
  const card = page
    .locator('.thr-zone-card, .thr-ring-card')
    .filter({ has: page.locator('.thr-zone-card-name', { hasText: 'El grupo' }) })
  await expect(card.or(banner(page))).toBeVisible()
  if (await card.isVisible()) await card.click()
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
  // H6 A: the party opens first; the faction reads its threads, and each member counts them.
  const first = page.locator('.thr-list-part').first()
  await expect(first.locator('.thr-list-fold')).toHaveAttribute('aria-expanded', 'true')
  const faction = first.locator('.thr-list-person').first()
  await expect(faction.getByRole('heading', { name: 'El grupo' })).toBeVisible()
  await expect(faction.locator('.thr-lead-row')).toHaveCount(3)
  const row = page
    .locator('.thr-list-person')
    .filter({ has: page.getByRole('heading', { name: 'Vakkrak' }) })
  await expect(row.getByRole('button', { name: 'y 3 por El grupo' })).toBeVisible()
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
  await page.getByRole('button', { name: 'Más herramientas' }).click()
  const more = page.getByRole('dialog', { name: 'Más herramientas' })
  await expect(more.getByRole('button', { name: /^Deshacer/ })).toBeVisible()
  await expect(more.getByRole('button', { name: 'Reordenar' })).toHaveCount(0)
  await expect(more.getByRole('checkbox')).toHaveCount(0)
  await page.keyboard.press('Escape')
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

// RYT-274, H1 A: one person in the middle, everyone tied to them around, by kind.
const around = (page: Page) =>
  page.getByRole('region', { name: /./ }).and(page.locator('.thr-around'))
const onBoard = (page: Page) =>
  page.evaluate(() => !!document.activeElement?.closest('.thr-frame, .thr-list, .thr-plots-groups'))
const tie = (page: Page, name: string) =>
  page.locator('.thr-tie').filter({ has: page.locator('.thr-tie-name', { hasText: name }) })

for (const [language, theme] of [
  ['es', 'default'],
  ['en', 'parchment'],
] as const)
  test(`RYT-274 around one person stands everyone tied to them, with why (${language}, ${theme})`, async ({
    page,
  }, info) => {
    const es = language === 'es'
    await open(page, { language, theme, path: `${threads}?focus=${ids.vakkrak}` })
    await expect(around(page).getByRole('heading', { level: 2, name: 'Vakkrak' })).toBeVisible()
    // What comes through the faction is there too, and says so.
    for (const name of ['Evran', 'Gobta', 'Conga'])
      await expect(tie(page, name)).toContainText(es ? 'por El grupo' : 'by El grupo')
    await expect(tie(page, 'Evran')).toContainText('Nos paga')
    // Words are read at the page's own size, whatever the map's zoom was.
    const size = await tie(page, 'Evran')
      .locator('.thr-tie-name')
      .evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
    expect(size).toBeGreaterThanOrEqual(15)
    // On a wide page a line reaches each of them; down a phone each row carries its own.
    const wide = !info.project.name.endsWith('mobile')
    const rows = await page.locator('.thr-tie').count()
    await expect(page.locator('.thr-around-lines g')).toHaveCount(rows)
    if (wide) await expect(page.locator('.thr-around-lines')).toBeVisible()
    else await expect(tie(page, 'Evran').locator('.thr-tie-mark')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await expectTouchTargets(page, '.thr-around button:visible')
    const axe = await new AxeBuilder({ page })
      .include('#main-content')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
      .analyze()
    expect(axe.violations).toEqual([])
    await capture(page, info.outputPath(`around-${language}-${theme}.png`))
    // A tap puts someone else in the middle, and the keyboard goes with them.
    await tie(page, 'Evran').locator('.thr-tie-who').focus()
    await page.keyboard.press('Enter')
    const name = around(page).getByRole('heading', { level: 2, name: 'Evran' })
    await expect(name).toBeFocused()
    await expect(page).toHaveURL(new RegExp(`focus=${ids.evran}`))
    // The faction he pays, in the middle, lists its members.
    await tie(page, 'El grupo').locator('.thr-tie-who').click()
    await expect(
      around(page).getByRole('heading', { name: es ? 'Miembros' : 'Members' }),
    ).toBeVisible()
    await expect(tie(page, 'Vakkrak')).toBeVisible()
    await page.getByRole('button', { name: es ? 'Ver a todos' : 'Show everyone' }).click()
    await expect(page).not.toHaveURL(/focus=/)
    await expect(page.locator('.thr-frame')).toBeVisible()
    // The keyboard comes back with the map.
    await expect.poll(() => onBoard(page)).toBe(true)
  })

test('RYT-274 around one person, a thread opens beside them to be edited, and none covers a word', async ({
  page,
}, info) => {
  test.skip(!info.project.name.endsWith('tablet'), 'A wide page')
  await page.setViewportSize({ width: 1366, height: 768 })
  await open(page, { path: `${threads}?focus=${ids.vakkrak}` })
  await expect(page.locator('.thr-around-lines g').first()).toBeAttached()
  // Every line ends at its own person's mark.
  const gaps = await page.evaluate(() => {
    const root = document.querySelector('.thr-around-room')!.getBoundingClientRect()
    const marks = [...document.querySelectorAll('.thr-tie .chr-mono')].map((x) =>
      x.getBoundingClientRect(),
    )
    return [
      ...document.querySelectorAll<SVGPathElement>('.thr-around-lines g > path:first-child'),
    ].map((path) => {
      const end = path.getPointAtLength(path.getTotalLength())
      return Math.min(
        ...marks.map((m) =>
          Math.hypot(
            m.left + m.width / 2 - root.left - end.x,
            m.top + m.height / 2 - root.top - end.y,
          ),
        ),
      )
    })
  })
  for (const gap of gaps) expect(gap).toBeLessThan(45)
  const pencil = tie(page, 'Evran').getByRole('button', { name: /^Editar Evran/ })
  await pencil.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('.thr-side')).toBeFocused()
  await expect(page).toHaveURL(/open=thread/)
  await page.keyboard.press('Escape')
  await expect(pencil).toBeFocused()
})

test('RYT-274 the line of what the episode brought leaves only that in sight', async ({
  page,
}, info) => {
  await open(page)
  // Nothing begins at the last episode: no line. At the fifth, Evran and Conga reach the party.
  await expect(page.locator('.thr-news')).toHaveCount(0)
  for (let i = 0; i < 5; i++) await back(page).click()
  const news = page.getByRole('group', { name: 'Nuevo en el 5' })
  await expect(news).toBeVisible()
  const threadsKey = news.getByRole('button', { name: '2 hilos' })
  await threadsKey.click()
  await expect(threadsKey).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.thr-person[data-dimmed]').first()).toBeAttached()
  await capture(page, info.outputPath('news-es.png'))
  await threadsKey.click()
  await expect(page.locator('.thr-person[data-dimmed]')).toHaveCount(0)
  // Far away, only the lines and the counts of what it brought, on the zones that have it.
  await page.getByRole('button', { name: 'Encuadrar el mapa' }).click()
  await expect(page.locator('.thr-frame')).toHaveAttribute('data-far', /.*/)
  const lines = page.locator('.thr-bundle, .thr-ring-line')
  await expect(lines.first()).toBeAttached()
  const all = await lines.count()
  const counts = page.locator('.thr-zone-card-counts, .thr-ring-card .thr-zone-card-counts')
  await expect(counts.getByText(/personas?$/).first()).toBeVisible()
  await threadsKey.click()
  await expect(counts.getByText(/personas?$/)).toHaveCount(0)
  expect(await lines.count()).toBeLessThanOrEqual(all)
  await expect(
    page
      .locator('.thr-zone-card-counts')
      .getByText(/hilos?$/)
      .first(),
  ).toBeVisible()
  // A search asks for something else: the part is released, in the map as in the list.
  if (!info.project.name.endsWith('mobile')) {
    await page.getByRole('searchbox', { name: 'Buscar a alguien en el mapa' }).fill('vakkrak')
    await expect(threadsKey).toHaveAttribute('aria-pressed', 'false')
    await page.getByRole('searchbox', { name: 'Buscar a alguien en el mapa' }).fill('')
  } else await threadsKey.click()
  // Another episode starts with everything in sight.
  await threadsKey.click()
  await back(page).click()
  await expect(page.locator('.thr-person[data-dimmed]')).toHaveCount(0)
})

test('RYT-274 loose ends stand by whom they touch, are searched and settled with Undo', async ({
  page,
}, info) => {
  const map = await open(page, { plots: true })
  await page.getByRole('button', { name: 'Cabos sueltos (3)' }).click()
  const list = page.locator('.thr-plots-groups')
  await expect(list.getByRole('heading')).toHaveText(['Del grupo1', 'Del mundo1', 'Sin nadie1'])
  const mine = list.getByRole('listitem').filter({ hasText: 'Falta pagar la posada' })
  await expect(mine).toContainText('Vakkrak')
  await expectTouchTargets(page, '.thr-plots-groups button:visible')
  await capture(page, info.outputPath('loose-ends-es.png'))
  // The search reads the words and the names.
  const search = list.getByRole('searchbox', { name: 'Buscar en los cabos sueltos' })
  await search.fill('vakkrak')
  await expect(list.getByRole('listitem')).toHaveCount(1)
  await search.fill('')
  await mine.getByRole('button', { name: 'Resuelto' }).focus()
  await page.keyboard.press('Enter')
  await expect
    .poll(() => map.calls.find((c) => c.method === 'save_chronicle_plot')?.body)
    .toMatchObject({ payload: { closed_episode: 10 } })
  await expect(list.getByRole('heading', { name: /^Resueltos/ })).toBeVisible()
  // The keyboard goes to the next one still open.
  await expect(list.getByRole('button', { name: 'Resuelto' }).first()).toBeFocused()
  await page
    .locator('.mantine-Notifications-root')
    .getByRole('button', { name: 'Deshacer', exact: true })
    .click()
  await expect(list.getByRole('heading', { name: /^Resueltos/ })).toHaveCount(0)
  // The keyboard goes back to its row.
  await expect.poll(() => onBoard(page)).toBe(true)
})

test('RYT-274 the map comes back as it was left, from a person and from the list', async ({
  page,
}, info) => {
  await open(page)
  const view = () =>
    page
      .locator('.react-flow__viewport')
      .evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).toFloat32Array().join())
  await page.waitForTimeout(500)
  const was = await view()
  const same = () => expect.poll(view).toBe(was)
  await page.getByRole('button', { name: 'Centrarse en El grupo' }).click()
  await page.getByRole('button', { name: 'Ver a todos' }).click()
  await same()
  await page.getByRole('button', { name: 'Centrarse en El grupo' }).click()
  await expect(page.locator('.thr-around-name')).toBeFocused()
  await page.goBack()
  await same()
  await expect.poll(() => onBoard(page)).toBe(true)
  if (info.project.name.endsWith('mobile')) return
  await page.locator('.thr-toolbar').getByText('Lista', { exact: true }).click()
  await expect(page.locator('.thr-list')).toBeVisible()
  await page.locator('.thr-toolbar').getByText('Mapa', { exact: true }).click()
  await same()
})

test('RYT-274 names in the list never break inside a word at 150% text', async ({ page }) => {
  await open(page, { path: `${threads}?focus=all` })
  if ((page.viewportSize()?.width ?? 0) < 768) {
    await page.getByRole('button', { name: 'Más herramientas' }).click()
    await page.getByRole('dialog').getByText('Lista', { exact: true }).click()
    await page.keyboard.press('Escape')
  } else await page.locator('.thr-toolbar').getByText('Lista', { exact: true }).click()
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  for (const part of await page.locator('.thr-list-fold[aria-expanded="false"]').all())
    await part.click()
  const broken = await page.locator('.thr-list-open').evaluateAll((names) =>
    names.flatMap((name) => {
      const text = [...name.childNodes].find((node) => node.nodeType === 3)
      if (!text) return []
      return [...text.textContent!.matchAll(/[^\s-]+/g)].flatMap((word) => {
        const range = document.createRange()
        range.setStart(text, word.index)
        range.setEnd(text, word.index + word[0].length)
        return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size > 1
          ? [word[0]]
          : []
      })
    }),
  )
  expect(broken).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('RYT-274 a map placed by something else offers to rearrange by faction, with Undo', async ({
  page,
}) => {
  const map = await open(page, { crew: true })
  const notice = page.locator('.thr-convert-notice')
  await expect(notice).toHaveText(/Las facciones se cruzan en el mapa/)
  await notice.getByRole('button', { name: 'Reordenar' }).click()
  await expect
    .poll(() => map.calls.filter((c) => c.method === 'arrange_chronicle_map').length)
    .toBe(1)
  // Nobody stands in a frame that is not theirs any more.
  await expect(notice).toHaveCount(0)
  const sent = map.calls.find((c) => c.method === 'arrange_chronicle_map')!.body
  expect((sent.payload as Record<string, unknown>).zones).toBeUndefined()
  await page
    .locator('.mantine-Notifications-root')
    .getByRole('button', { name: 'Deshacer', exact: true })
    .click()
  await expect(notice).toBeVisible()
  // Put away, it stays away.
  await notice.getByRole('button', { name: 'Ahora no' }).click()
  await expect(notice).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.thr-frame')).toBeVisible()
  await expect(notice).toHaveCount(0)
})

test('RYT-274 each frame goes around its own people, and from afar whoever has none is one card', async ({
  page,
}, info) => {
  await open(page, { crew: true })
  await page.locator('.thr-convert-notice').getByRole('button', { name: 'Reordenar' }).click()
  await expect(page.locator('.thr-convert-notice')).toHaveCount(0)
  await page.locator('.mantine-Notifications-root').getByRole('button', { name: 'Cerrar' }).click()
  await page.getByRole('button', { name: 'Encuadrar el mapa' }).click()
  const card = (name: string) =>
    page
      .locator(
        info.project.name.endsWith('mobile')
          ? '.thr-ring-card'
          : '.react-flow__node-zone .thr-zone-card',
      )
      .filter({ has: page.locator('.thr-zone-card-name', { hasText: name }) })
  for (const name of ['El grupo', 'La corte', 'Sin facción']) await expect(card(name)).toBeVisible()
  await expect(card('La corte')).toContainText('2 personas')
  await capture(page, info.outputPath('factions-far-es.png'))
  // Going into one, its people stand inside its frame.
  await card('La corte').click()
  await expect(page.locator('.thr-frame')).not.toHaveAttribute('data-far', /.*/)
  await expect(person(page, 'Evran')).toBeVisible()
  const inside = await person(page, 'Evran').evaluate((node) => {
    const mark = node.querySelector('.thr-person-mark')!.getBoundingClientRect()
    return [...document.querySelectorAll('.react-flow__node-zone .thr-zone')].filter((frame) => {
      const box = frame.getBoundingClientRect()
      return (
        box.left < mark.left &&
        mark.right < box.right &&
        box.top < mark.top &&
        mark.bottom < box.bottom
      )
    }).length
  })
  expect(inside).toBe(1)
  // Nobody's card reads in the list, where it opens.
  await page.getByRole('button', { name: 'Encuadrar el mapa' }).click()
  await card('Sin facción').click()
  const part = page.getByRole('button', { name: /^Sin facción \d+ personas$/ })
  await expect(part).toHaveAttribute('aria-expanded', 'true')
  // In sight, with the keyboard on it.
  await expect(part).toBeFocused()
  await expect(part).toBeInViewport({ ratio: 1 })
})

test('RYT-274 with the notice of repeated threads put away, the offer to rearrange takes its place', async ({
  page,
}) => {
  await open(page, { crew: true, copies: true })
  const notice = page.locator('.thr-convert-notice')
  await expect(notice).toHaveCount(1)
  await expect(notice).toContainText('se repiten')
  await notice.getByRole('button', { name: 'Ahora no' }).click()
  await expect(notice).toContainText('Las facciones se cruzan en el mapa')
})

test('RYT-274 a faction picked with the keyboard takes its people along, in one step', async ({
  page,
}, info) => {
  test.skip(info.project.name.endsWith('mobile'), 'A keyboard')
  const map = await open(page)
  const flag = banner(page)
  await expect(flag).toBeVisible()
  // Arrows walk from node to node until the banner has the keyboard.
  await page.locator('.react-flow__node[tabindex="0"]').first().focus()
  const there = () => flag.evaluate((node) => node === document.activeElement)
  for (const key of ['ArrowUp', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowUp', 'ArrowDown'])
    for (let i = 0; i < 6 && !(await there()); i++) {
      await page.keyboard.press(key)
      await page.waitForTimeout(60)
    }
  expect(await there()).toBe(true)
  await page.keyboard.press('Space')
  await expect(flag).toHaveClass(/selected/)
  const start = (() => {
    const spot = map.data.positions.find((p) => p.person_id === ids.vakkrak)!
    return [Math.round(Number(spot.x)), Math.round(Number(spot.y))].join()
  })()
  const before = (await person(page, 'Vakkrak').boundingBox())!
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowDown')
  await expect
    .poll(async () => (await person(page, 'Vakkrak').boundingBox())!.y - before.y)
    .toBeGreaterThan(5)
  await expect
    .poll(() => map.calls.filter((c) => c.method === 'arrange_chronicle_map').length)
    .toBeGreaterThan(0)
  const sent = map.calls.find((c) => c.method === 'arrange_chronicle_map')!.body.payload as {
    people: { person_id: string }[]
  }
  expect(sent.people.map((p) => p.person_id)).toContain(ids.vakkrak)
  // Presses that follow each other are one move.
  const moves = () => map.calls.filter((c) => c.method === 'arrange_chronicle_map').length
  await page.waitForTimeout(700)
  expect(moves()).toBe(1)
  // A second move, and Undo takes back both, one after the other.
  const at = () => {
    const spot = map.data.positions.find((p) => p.person_id === ids.vakkrak)!
    return [Math.round(Number(spot.x)), Math.round(Number(spot.y))].join()
  }
  const once = at()
  await page.keyboard.press('Shift+ArrowRight')
  await expect.poll(moves).toBe(2)
  const twice = at()
  expect(twice).not.toBe(once)
  await page.keyboard.press('Control+z')
  await expect.poll(at).toBe(once)
  await page.waitForTimeout(300)
  await page.keyboard.press('Control+z')
  await expect.poll(at).toBe(start)
  await page.waitForTimeout(300)
  await page.keyboard.press('Control+Shift+z')
  await expect.poll(at).toBe(once)
  // Anything else pressed straight after an arrow saves the move first.
  const saved = moves()
  await flag.focus()
  await expect(flag).toHaveClass(/selected/)
  await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Escape')
  await expect.poll(moves).toBe(saved + 1)
  expect(at()).not.toBe(once)
})

test('RYT-274 rearranged at an early episode, the frames stay apart in the later ones', async ({
  page,
}) => {
  await open(page, { crew: true, crewFrom: 8 })
  for (let i = 0; i < 5; i++) await back(page).click()
  await page.getByRole('button', { name: 'Más herramientas' }).click()
  await page
    .getByRole('dialog', { name: 'Más herramientas' })
    .getByRole('button', { name: 'Reordenar', exact: true })
    .click()
  await expect(page.getByText('Mapa reordenado.')).toBeVisible()
  for (let i = 0; i < 5; i++) {
    await page.getByRole('button', { name: 'Episodio siguiente' }).click()
    await expect(page.locator('.thr-convert-notice')).toHaveCount(0)
  }
})

test('RYT-274 Add offers a faction where it offered a zone', async ({ page }) => {
  await open(page)
  await page.locator('.thr-add').click()
  await expect(page.getByRole('menuitem', { name: 'Zona' })).toHaveCount(0)
  await page.getByRole('menuitem', { name: 'Facción', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('radio', { name: 'Facción' })).toBeChecked()
  // It lands clear of every frame.
  const map = page.waitForRequest(/move_chronicle_people/)
  const frames = await page.locator('.react-flow__node-zone').evaluateAll((all) =>
    all.map((node) => {
      const at = new DOMMatrix(getComputedStyle(node).transform)
      const box = node as HTMLElement
      return { x: at.e, y: at.f, width: box.offsetWidth, height: box.offsetHeight }
    }),
  )
  expect(frames.length).toBeGreaterThan(0)
  await dialog.getByRole('textbox', { name: 'Nombre' }).fill('Los del faro')
  await dialog.getByRole('button', { name: /^Crear|^Añadir/ }).click()
  const sent = (await map).postDataJSON() as { payload: { x: number; y: number }[] }
  const at = sent.payload[0]!
  for (const box of frames)
    expect(
      at.x < box.x + box.width &&
        box.x < at.x + 264 &&
        at.y < box.y + box.height &&
        box.y < at.y + 150,
    ).toBe(false)
})

test('RYT-274 one tap from the map stands the party, or one’s own character', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: 'Centrarse en El grupo' }).click()
  await expect(around(page).getByRole('heading', { level: 2, name: 'El grupo' })).toBeVisible()
  await expect(page.locator('.thr-around-name')).toBeFocused()
  // Around them, the way to them has nothing to offer.
  await expect(page.getByRole('button', { name: 'Centrarse en El grupo' })).toHaveCount(0)
  // Back goes by the people visited, then to the map.
  await tie(page, 'Vakkrak').locator('.thr-tie-who').click()
  await expect(around(page).getByRole('heading', { level: 2, name: 'Vakkrak' })).toBeVisible()
  await page.goBack()
  await expect(around(page).getByRole('heading', { level: 2, name: 'El grupo' })).toBeVisible()
  await page.goBack()
  await expect(page.locator('.thr-frame')).toBeVisible()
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
  const row = page
    .locator('.thr-list-person')
    .filter({ has: page.getByRole('heading', { name: 'Vakkrak' }) })
  await row.getByRole('button', { name: 'y 3 por El grupo' }).click()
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
  await page.locator('.thr-around-name').getByRole('button', { name: 'Vakkrak' }).click()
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
