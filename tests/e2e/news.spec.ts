import { test, expect, type Page, type TestInfo } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'
import { campaignId, characterId, dmId, identityFixture, playerId } from './fixtures/identity.ts'
import { expectTouchTargets } from './fixtures/audit.ts'
import { goldServer } from './fixtures/gold.ts'
import { newsServer, type NewsServer } from './fixtures/news.ts'
import { realtimeFixture } from './fixtures/realtime.ts'

// RYT-254: what reached a Player at the table. The bell counts, the tray (a bottom sheet on
// phones, a side panel on tablets) groups by day or session and marks what it showed, arrivals
// fold into one notice with "Ver", loot that came while the app was closed shows a card once, and
// a row leads to the thing. Every frame records the bell's count and the focused element.
const evidence = 'docs/evidence/ui-review/ryt-254'
const minutes = (n: number) => n * 60_000

type Frame = {
  at: number
  count: number | null
  focus: string
  pressed: boolean
  /** Rows on screen in the tray, and how many carry the "new" mark. */
  rows: number
  newRows: number
}
declare global {
  interface Window {
    newsFrames: Frame[]
    newsArrivals: number[]
    newsSpoken: string[]
  }
}

/** Records, every animation frame, the bell's count and what holds focus. */
async function recordFrames(page: Page) {
  await page.addInitScript(() => {
    window.newsFrames = []
    window.newsArrivals = []
    // Every text the polite region takes, to prove a repeat is spoken again.
    window.newsSpoken = []
    // Each region on its own: another one that is empty is not this one being emptied.
    const last = new WeakMap<Element, string>()
    new MutationObserver(() => {
      for (const region of document.querySelectorAll('[aria-live="polite"]')) {
        const text = region.textContent ?? ''
        if (text.startsWith('Novedades:') && last.get(region) !== text) window.newsSpoken.push(text)
        last.set(region, text)
      }
    }).observe(document, { subtree: true, childList: true, characterData: true })
    let pressed = false
    const press = () => (pressed = true)
    document.addEventListener('keydown', press, true)
    document.addEventListener('pointerdown', press, true)
    const tick = () => {
      const bell = document.querySelector('[data-news-bell]')
      const active = document.activeElement
      window.newsFrames.push({
        at: performance.now(),
        count: bell ? Number(bell.getAttribute('data-count')) : null,
        focus:
          !active || active === document.body
            ? 'body'
            : `${active.tagName.toLowerCase()}.${active.className}`.slice(0, 80),
        pressed,
        rows: document.querySelectorAll('.nw-tray [data-news-row]').length,
        newRows: document.querySelectorAll('.nw-tray [data-news-row][data-new]').length,
      })
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
}
/** Something reaches the Player now, noted in the page's clock for the frame checks. */
async function arrive(page: Page, add: () => void) {
  await page.evaluate(() => window.newsArrivals.push(performance.now()))
  add()
}
/** Once the count was cleared it never goes up again without a new arrival; focus never falls
 * to the page after the Player pressed something. */
async function expectSteadyFrames(page: Page, { focus = true } = {}) {
  const { frames, arrivals } = await page.evaluate(() => ({
    frames: window.newsFrames,
    arrivals: window.newsArrivals,
  }))
  let cleared: number | null = null
  for (const frame of frames) {
    if (frame.count === null) continue
    if (
      frame.count === 0 &&
      cleared === null &&
      frames.some((f) => (f.count ?? 0) > 0 && f.at < frame.at)
    )
      cleared = frame.at
    if (cleared !== null && frame.count > 0) {
      const came = arrivals.some((at) => at > cleared!)
      expect(came, `the count went back to ${frame.count} with nothing new`).toBe(true)
      if (came) cleared = null
    }
  }
  if (focus)
    expect(
      frames.filter((frame) => frame.pressed && frame.focus === 'body').length,
      'focus fell to the page after a press',
    ).toBe(0)
}

/** While the tray shows rows, the bell counts exactly the rows it marks as new, every frame. */
async function expectBellMatchesRows(page: Page) {
  const frames = await page.evaluate(() => window.newsFrames)
  const open = frames.filter((frame) => frame.rows > 0 && frame.count !== null)
  expect(open.length).toBeGreaterThan(0)
  expect(open.filter((frame) => frame.count !== frame.newRows)).toEqual([])
}

/** Every button label in `scope` reads whole: nothing cut sideways or below. */
async function expectWholeLabels(page: Page, scope: string) {
  const cut = await page
    .locator(`${scope} button, ${scope} a.mantine-Button-root`)
    .evaluateAll((controls) =>
      controls
        .filter((control) => (control as HTMLElement).offsetParent !== null)
        .map((control) => {
          const label = control.querySelector<HTMLElement>('.mantine-Button-label') ?? control
          return {
            text: (control.textContent ?? '').trim(),
            cut:
              label.scrollWidth > label.clientWidth + 1 ||
              label.scrollHeight > label.clientHeight + 1,
          }
        })
        .filter((entry) => entry.text && entry.cut),
    )
  expect(cut).toEqual([])
}

async function audit(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze())
      .violations,
  ).toEqual([])
  await expectTouchTargets(page, '[role="dialog"] a:visible, [role="dialog"] button:visible')
}
async function shot(page: Page, info: TestInfo, name: string) {
  if (process.env.RYT_EVIDENCE) {
    await page.waitForTimeout(600)
    await page.screenshot({ path: `${evidence}/${name}-${info.project.name}.png` })
  }
}

/** The Player in the fixture campaign, with a news server and live signals. */
async function asPlayer(
  page: Page,
  setup: (news: NewsServer) => void = () => {},
  {
    theme,
    language,
    modules,
    path = 'party',
  }: { theme?: string; language?: string; modules?: string[]; path?: string } = {},
) {
  await recordFrames(page)
  if (theme || language)
    await page.addInitScript(
      ([theme, language]) => {
        if (theme) localStorage.setItem('rytta-theme', theme)
        if (language) localStorage.setItem('rytta-language', language)
      },
      [theme, language],
    )
  await identityFixture(page, { player: true, inventory: true, ...(modules ? { modules } : {}) })
  const realtime = await realtimeFixture(page)
  const news = newsServer({
    campaignId,
    playerId,
    dmId,
    characterId,
    characterName: 'Arin',
    actorName: 'Olga',
  })
  news.install(page, realtime)
  setup(news)
  // Counts read while the page's channel is up: it joins, then reads again.
  let read = 0
  page.on('requestfinished', (request) => {
    if (!request.url().includes('/rpc/news_summary')) return
    if (realtime.joins.some((topic) => topic.includes(':signals:'))) read += 1
  })
  summaries.set(page, () => read)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(path === '' ? './' : `./campaign/${campaignId}/${path}`)
  if (path !== '') await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  return { news, realtime }
}
/** The page hears arrivals and has read its first count: what arrives from here on is news of this
 * visit. Anything earlier is part of the first count and shows no notice. */
async function listening(page: Page) {
  await expect.poll(() => summaries.get(page)?.()).toBeGreaterThan(0)
}
const summaries = new WeakMap<Page, () => number>()
const bell = (page: Page) => page.locator('[data-news-bell]')
const tray = (page: Page) => page.getByRole('dialog', { name: 'Novedades' })
const shownCard = { card_shown_at: '2026-12-01T00:00:00Z' }
const session = (hoursAgo: number) => ({
  id: 'd0000000-0000-4000-8000-000000000001',
  episode: 3,
  opened_at: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
})

test('RYT-254 the bell opens the tray, grouped by day and session; opening marks it seen and Escape gives focus back', async ({
  page,
}, info) => {
  const { news } = await asPlayer(page, (news) => {
    news.arrive('level_available', { ago: minutes(60 * 30), session: session(31) }, true)
    news.arrive('gold_changed', { ago: minutes(3) }, true)
    news.arrive('item_received', { ago: minutes(2), ...shownCard }, true)
    news.arrive('quest_revealed', { ago: minutes(1) }, true)
  })
  await expect(bell(page)).toHaveAccessibleName('Novedades, 4 sin ver')
  const before = (await bell(page).boundingBox())!
  await bell(page).focus()
  await page.keyboard.press('Enter')
  await expect(tray(page)).toBeVisible()
  await expect(bell(page)).toHaveAttribute('aria-expanded', 'true')
  // Opening the tray does not move the header.
  expect((await bell(page).boundingBox())!.x).toBe(before.x)
  const sheet = tray(page)
  await expect(sheet.getByRole('heading', { level: 3, name: 'Hoy' })).toBeVisible()
  await expect(sheet.getByRole('heading', { level: 3, name: /^Sesión del / })).toBeVisible()
  await expect(sheet.getByRole('link', { name: /\+50 po · Recompensa del alcalde/ })).toContainText(
    'De Olga · ahora tienes 182 po',
  )
  await expect(sheet.getByRole('link', { name: /Olga te ha dado Espada larga \+1/ })).toBeVisible()
  await expect(sheet.getByRole('link', { name: /Nueva misión: El pozo seco/ })).toBeVisible()
  await expect(sheet.getByRole('link', { name: /El grupo sube a nivel 4/ })).toBeVisible()
  // While open, the rows it shows as new and the bell agree; closing marks them seen.
  await expect(sheet.locator('[data-new]')).toHaveCount(4)
  await expect(bell(page)).toHaveAccessibleName('Novedades, 4 sin ver')
  expect(news.count('mark_news_seen')).toBe(0)
  // Phone: a sheet from the bottom; tablet: a panel on the right.
  const box = (await page.locator('.nw-tray').boundingBox())!
  const viewport = page.viewportSize()!
  if (viewport.width < 768) expect(Math.round(box.y + box.height)).toBe(viewport.height)
  else
    // Mantine keeps the scrollbar's gutter while the page scroll is locked.
    expect(Math.round(box.x + box.width)).toBeGreaterThanOrEqual(viewport.width - 20)
  await audit(page)
  await shot(page, info, 'tray')
  await page.keyboard.press('Escape')
  await expect(tray(page)).toBeHidden()
  await expect(bell(page)).toBeFocused()
  await expect(bell(page)).toHaveAttribute('aria-expanded', 'false')
  // One mark, up to the newest row it showed.
  await expect.poll(() => news.count('mark_news_seen')).toBe(1)
  const sent = news.calls.find((call) => call.method === 'mark_news_seen')!.body
  expect(sent.shown_until).toBe(news.rows.find((row) => row.kind === 'quest_revealed')!.updated_at)
  await expect(bell(page)).toHaveAccessibleName('Novedades')
  await expectBellMatchesRows(page)
  await expectSteadyFrames(page)
})

test('RYT-254 arrivals during the session fold into one notice; "Ver" opens the tray', async ({
  page,
}, info) => {
  const { news } = await asPlayer(page)
  await listening(page)
  await expect(bell(page)).toHaveAccessibleName('Novedades')
  await bell(page).focus()
  await arrive(page, () => news.arrive('item_received', shownCard))
  const notice = page.locator('.nw-notice')
  await expect(notice).toContainText('Olga te ha dado Espada larga +1')
  await expect(
    page.locator('[aria-live="polite"]').filter({ hasText: 'Novedades:' }),
  ).toContainText('Olga te ha dado Espada larga +1')
  await expect(bell(page)).toHaveAccessibleName('Novedades, 1 sin ver')
  await arrive(page, () => {
    news.arrive('gold_changed')
    news.arrive('quest_revealed')
  })
  await expect(notice).toHaveCount(1)
  await expect(notice).toContainText('3 novedades')
  await expect(notice).toContainText('Espada larga +1 y 2 novedades más')
  await expect(bell(page)).toHaveAccessibleName('Novedades, 3 sin ver')
  // A trade invitation already has its own notice: the news one does not repeat it.
  await arrive(page, () => news.arrive('trade_invited'))
  await expect(bell(page)).toHaveAccessibleName('Novedades, 4 sin ver')
  await expect(notice).toContainText('3 novedades')
  await shot(page, info, 'notice')
  await notice.getByRole('button', { name: 'Ver' }).click()
  await expect(tray(page)).toBeVisible()
  await expect(notice).toHaveCount(0)
  await expect(bell(page)).toHaveAccessibleName('Novedades, 4 sin ver')
  await page.keyboard.press('Escape')
  await expect(tray(page)).toBeHidden()
  await expect(bell(page)).toHaveAccessibleName('Novedades')
  // The notice's button is gone: focus lands on the bell.
  await expect(bell(page)).toBeFocused()
  // The same arrival again, once that notice is gone, is announced again.
  await arrive(page, () => news.arrive('item_received', shownCard))
  await expect(notice).toContainText('Olga te ha dado Espada larga +1')
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.newsSpoken.filter((text) => text.includes('Olga te ha dado Espada larga +1')),
      ),
    )
    .toHaveLength(2)
  await expectSteadyFrames(page)
})

for (const theme of ['default', 'parchment'])
  test(`RYT-254 loot that came while the app was closed shows its card once (${theme})`, async ({
    page,
  }, info) => {
    const { news } = await asPlayer(
      page,
      (news) => {
        news.arrive(
          'item_received',
          {
            ago: minutes(5),
            payload: {
              items: [
                {
                  event_id: 'e0000000-0000-4000-8000-000000000001',
                  item_id: 'e0000000-0000-4000-8000-000000000002',
                  definition_id: 'e0000000-0000-4000-8000-000000000003',
                  name: 'Espada larga +1',
                  quantity: 1,
                },
                {
                  event_id: 'e0000000-0000-4000-8000-000000000004',
                  item_id: 'e0000000-0000-4000-8000-000000000005',
                  definition_id: 'e0000000-0000-4000-8000-000000000006',
                  name: 'Poción de curación',
                  quantity: 2,
                },
              ],
              more: 1,
              gold: { delta: 50, reason: 'Botín del ogro' },
            },
          },
          true,
        )
      },
      { theme },
    )
    // Named by who gives it and what it is.
    const card = page.getByRole('dialog', { name: 'Olga te da Espada larga +1' })
    await expect(card).toBeVisible()
    await expect(card).toContainText('Olga te da')
    await expect(card).toContainText('+50 po · Botín del ogro')
    await expect(card).toContainText('y 2 cosas más')
    await expect(card.getByRole('button', { name: 'Guardar en la mochila' })).toBeFocused()
    await audit(page)
    await shot(page, info, `loot-card-${theme}`)
    // The scrim shows the page behind: only the card itself is drawn as a card.
    expect(
      await page.evaluate(() => {
        const inner = document.querySelector('.mantine-Modal-inner')!
        const style = getComputedStyle(inner)
        return {
          cards: document.querySelectorAll('.nw-loot').length,
          background: style.backgroundColor,
          border: style.borderTopWidth,
        }
      }),
    ).toEqual({ cards: 1, background: 'rgba(0, 0, 0, 0)', border: '0px' })
    await page.keyboard.press('Enter')
    await expect(card).toBeHidden()
    // It opened by itself: focus goes to the bell, never to the page.
    await expect(bell(page)).toBeFocused()
    await expectSteadyFrames(page)
    await expect.poll(() => news.count('mark_news_card_shown')).toBe(1)
    expect(
      news.calls.find((call) => call.method === 'mark_news_card_shown')!.body.news_ids,
    ).toEqual([news.rows[0]!.id])
    await page.reload()
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(bell(page)).toHaveAccessibleName('Novedades')
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

test('RYT-254 touching a row opens the item in the inventory and closes the tray', async ({
  page,
}) => {
  const { news } = await asPlayer(page)
  // The fixture's sword: the first unequipped stack of one in Arin's satchel.
  const stacks = await page.evaluate(async (character) => {
    const response = await fetch(
      `https://rytta-test.supabase.co/rest/v1/inventory_items?character_id=eq.${character}`,
    )
    return (await response.json()) as {
      id: string
      quantity: number
      equipped_slot: string | null
    }[]
  }, characterId)
  const sword = stacks.find((stack) => stack.quantity === 1 && !stack.equipped_slot)!
  await arrive(page, () =>
    news.arrive('item_received', {
      ...shownCard,
      payload: {
        items: [
          {
            event_id: 'e0000000-0000-4000-8000-000000000011',
            item_id: sword.id,
            definition_id: 'e0000000-0000-4000-8000-000000000013',
            name: 'Espada larga',
            quantity: 1,
          },
        ],
      },
    }),
  )
  await expect(bell(page)).toHaveAccessibleName('Novedades, 1 sin ver')
  await bell(page).click()
  await tray(page)
    .getByRole('link', { name: /Olga te ha dado Espada larga/ })
    .click()
  await expect(tray(page)).toBeHidden()
  await expect(page).toHaveURL(new RegExp(`/inventory\\?character=${characterId}&item=${sword.id}`))
  await expect(page.getByRole('dialog', { name: /Espada larga/ })).toBeVisible()
  // Focus went to the main region before the tray left: never the page in between.
  await expectSteadyFrames(page)
})

test('RYT-254 slow answers and warm caches: one mark, no stale count, a usable tray', async ({
  page,
}, info) => {
  const { news } = await asPlayer(page, (news) => {
    news.arrive('gold_changed', { ago: minutes(2) }, true)
    news.arrive('quest_revealed', { ago: minutes(1) }, true)
  })
  await expect(bell(page)).toHaveAccessibleName('Novedades, 2 sin ver')
  news.delay(2000, 'list_my_news')
  news.delay(2000, 'mark_news_seen')
  await bell(page).click()
  await expect(tray(page).getByRole('status', { name: 'Cargando…' })).toBeVisible()
  await shot(page, info, 'tray-loading')
  // Closed before its read came back: that opening marks nothing.
  await page.keyboard.press('Escape')
  await bell(page).click()
  await expect(tray(page).getByRole('link', { name: /Nueva misión/ })).toBeVisible()
  await expect(bell(page)).toHaveAccessibleName('Novedades, 2 sin ver')
  expect(news.count('mark_news_seen')).toBe(0)
  await page.keyboard.press('Escape')
  await expect(bell(page)).toBeFocused()
  // The mark answers 2 s later; the count clears at once and stays cleared.
  await expect(bell(page)).toHaveAccessibleName('Novedades')
  await page.waitForTimeout(2500)
  expect(news.count('mark_news_seen')).toBe(1)
  news.delay(0)
  // Leave for another module and come back: the cleared count stays cleared.
  await page.getByRole('link', { name: 'Inventario' }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Inventario' })).toBeVisible()
  await page.getByRole('link', { name: 'Grupo' }).first().click()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(bell(page)).toHaveAccessibleName('Novedades')
  // Reopening reads again: nothing is new any more.
  await bell(page).click()
  await expect(tray(page).getByRole('link', { name: /Nueva misión/ })).toBeVisible()
  await expect(tray(page).locator('[data-new]')).toHaveCount(0)
  expect(news.count('mark_news_seen')).toBe(1)
  await page.keyboard.press('Escape')
  await expectSteadyFrames(page, { focus: false })
})

test('RYT-254 the tray is empty at first, reads at 150% text and in the light theme', async ({
  page,
}, info) => {
  // Written before the release moment: the server's gate keeps it out of the tray.
  await asPlayer(
    page,
    (news) => {
      news.arrive('gold_changed', { ago: minutes(5) }, true)
      news.release()
    },
    { theme: 'parchment' },
  )
  await expect(bell(page)).toHaveAccessibleName('Novedades')
  await page.addStyleTag({ content: 'html { font-size: 150% }' })
  await bell(page).click()
  await expect(tray(page).getByText('Nada nuevo')).toBeVisible()
  await audit(page)
  await shot(page, info, 'tray-empty-parchment')
  await page.keyboard.press('Escape')
  await expect(bell(page)).toBeFocused()
})

test('RYT-254 at 150% text in English the rows keep their two lines', async ({ page }, info) => {
  await asPlayer(
    page,
    (news) => {
      news.arrive('gold_changed', { ago: minutes(2) }, true)
      news.arrive(
        'proposal_decided',
        { ago: minutes(1), payload: { dm_note: 'Once per session' } },
        true,
      )
    },
    { language: 'en' },
  )
  await page.addStyleTag({ content: 'html { font-size: 150% }' })
  await bell(page).click()
  const sheet = page.getByRole('dialog', { name: 'News' })
  await expect(sheet.getByRole('link', { name: /\+50 gp · Recompensa del alcalde/ })).toContainText(
    'From Olga · you now have 182 gp',
  )
  await expect(sheet.getByRole('link', { name: /Your proposal «Amuleto»/ })).toContainText(
    'Accepted · «Once per session»',
  )
  // Nothing is clipped: the balance and the DM's note read whole, and at this size the time
  // sits under the title instead of squeezing it.
  const rows = await sheet.locator('.nw-row').evaluateAll((rows) =>
    rows.map((row) => {
      const detail = row.querySelector<HTMLElement>('.nw-detail')!
      const title = row.querySelector<HTMLElement>('.nw-title')!.getBoundingClientRect()
      const time = row.querySelector<HTMLElement>('.nw-time')!.getBoundingClientRect()
      return {
        clipped:
          detail.scrollHeight > detail.clientHeight + 1 ||
          detail.scrollWidth > detail.clientWidth + 1,
        timeBelow: time.top >= title.bottom - 1,
      }
    }),
  )
  expect(rows.map((row) => row.clipped)).toEqual([false, false])
  // The phone sheet is narrow at this size; the tablet panel keeps the time beside the title.
  if (page.viewportSize()!.width < 768) expect(rows.every((row) => row.timeBelow)).toBe(true)
  await audit(page)
  await shot(page, info, 'tray-en-150')
})

for (const theme of ['default', 'parchment'])
  test(`RYT-254 the tray with rows, the notice and the bar's dots (${theme})`, async ({
    page,
  }, info) => {
    const { news } = await asPlayer(
      page,
      (news) => {
        news.arrive('chronicle_revealed', { ago: minutes(4) }, true)
        news.arrive(
          'proposal_decided',
          { ago: minutes(3), payload: { dm_note: 'Una vez por sesión' } },
          true,
        )
        news.arrive('gold_changed', { ago: minutes(2) }, true)
        news.arrive('item_received', { ago: minutes(1), ...shownCard }, true)
      },
      { theme, modules: ['party', 'inventory', 'shops', 'quests', 'chronicles', 'glossary'] },
    )
    // Inventory and Chronicles carry a dot; on a phone Chronicles sits behind "Más".
    await expect(page.getByRole('link', { name: /Inventario · novedades/ }).first()).toBeVisible()
    const phone = page.viewportSize()!.width < 768
    if (phone)
      await expect(page.getByRole('button', { name: /novedades en Crónicas/ })).toBeVisible()
    else
      await expect(page.getByRole('link', { name: /Crónicas · novedades/ }).first()).toBeVisible()
    await shot(page, info, `dots-${theme}`)
    await arrive(page, () => {
      news.arrive('item_received', shownCard)
      news.arrive('quest_revealed')
    })
    await expect(page.locator('.nw-notice')).toContainText('Espada larga +1 y 1 novedad más')
    await shot(page, info, `notice-${theme}`)
    await bell(page).click()
    await expect(tray(page).getByRole('link', { name: /Tu propuesta «Amuleto»/ })).toBeVisible()
    await audit(page)
    await shot(page, info, `tray-${theme}`)
    await page.keyboard.press('Escape')
    // Visiting Inventory clears its dot; the bell stays cleared.
    await page
      .getByRole('link', { name: /^Inventario/ })
      .first()
      .click()
    await expect(page.getByRole('heading', { level: 1, name: 'Inventario' })).toBeVisible()
    await expect(page.getByRole('link', { name: /Inventario · novedades/ })).toHaveCount(0)
    expect(
      news.calls
        .filter((c) => c.method === 'mark_news_module_seen')
        .map((c) => c.body.target_module),
    ).toEqual(['inventory'])
    await expectSteadyFrames(page, { focus: false })
  })

for (const theme of ['default', 'parchment'])
  test(`RYT-254 the hub marks the campaign with news, from one read (${theme})`, async ({
    page,
  }, info) => {
    const counted: unknown[] = []
    page.on('request', (request) => {
      if (request.url().endsWith('/rpc/news_summary')) counted.push(request.postDataJSON())
    })
    await asPlayer(
      page,
      (news) => {
        news.arrive('gold_changed', { ago: minutes(2) }, true)
        news.arrive('item_received', { ago: minutes(1), ...shownCard }, true)
        news.arrive('quest_revealed', { ago: minutes(1) }, true)
      },
      { path: '', theme },
    )
    const mark = page.locator('[data-news-hub]')
    await expect(mark).toHaveText('3 novedades')
    await mark.scrollIntoViewIfNeeded()
    await expect(bell(page)).toHaveCount(0)
    expect(counted).toEqual([{ target_campaign: null }])
    await audit(page)
    await shot(page, info, `hub-mark-${theme}`)
  })

for (const theme of ['default', 'parchment'])
  test(`RYT-254 a DM gold form says who will read the reason (${theme})`, async ({
    page,
  }, info) => {
    await page.addInitScript((theme) => localStorage.setItem('rytta-theme', theme), theme)
    await identityFixture(page, { modules: ['party'], party: true })
    await goldServer().install(page)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto(`./campaign/${campaignId}?do=give`)
    // RYT-273: giving gold is the cart's, open on the gold.
    const dialog = page.locator('[role="dialog"].cart-drawer')
    await dialog.getByRole('textbox', { name: 'Total a repartir (po)' }).fill('90')
    const reason = dialog.getByRole('textbox', { name: /^Por qué/ })
    await expect(reason).toHaveAccessibleDescription(/Lo verán los jugadores/)
    await dialog.getByRole('checkbox', { name: /Tomás/ }).uncheck()
    await dialog.getByRole('checkbox', { name: /Bera/ }).uncheck()
    await expect(reason).toHaveAccessibleDescription(/Lo verá Arin/)
    // The DM has no bell: the news are the Players'.
    await expect(bell(page)).toHaveCount(0)
    await reason.scrollIntoViewIfNeeded()
    await shot(page, info, `dm-gold-reason-${theme}`)
  })

test('RYT-254 Escape closes the loot card and focus goes to the bell', async ({ page }) => {
  await asPlayer(page, (news) => news.arrive('item_received', { ago: minutes(5) }, true))
  const card = page.getByRole('dialog', { name: /Olga te da/ })
  await expect(card).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(card).toBeHidden()
  await expect(bell(page)).toBeFocused()
  await expectSteadyFrames(page)
})

test('RYT-254 what arrives while the tray is open shows as new and the bell counts the same rows', async ({
  page,
}) => {
  const { news } = await asPlayer(page, (news) => {
    news.arrive('gold_changed', { ago: minutes(2) }, true)
    news.arrive('quest_revealed', { ago: minutes(1) }, true)
  })
  await bell(page).click()
  await expect(tray(page).locator('[data-new]')).toHaveCount(2)
  await expect(bell(page)).toHaveAccessibleName('Novedades, 2 sin ver')
  await arrive(page, () => news.arrive('shop_opened'))
  await expect(tray(page).locator('[data-new]')).toHaveCount(3)
  await expect(bell(page)).toHaveAccessibleName('Novedades, 3 sin ver')
  // Shown, so marked when it closes: one mark covers what arrived too.
  await page.keyboard.press('Escape')
  await expect.poll(() => news.count('mark_news_seen')).toBe(1)
  await expect(bell(page)).toHaveAccessibleName('Novedades')
  await expectBellMatchesRows(page)
  await expectSteadyFrames(page)
})

test('RYT-254 "Ver más" keeps focus while it loads and lands on the first new row', async ({
  page,
}) => {
  const { news } = await asPlayer(page, (news) => {
    for (let n = 0; n < 57; n += 1) news.arrive('gold_changed', { ago: minutes(200 - n) }, true)
  })
  await bell(page).click()
  const more = tray(page).getByRole('button', { name: 'Ver más' })
  await expect(more).toBeVisible()
  news.delay(1500, 'list_my_news')
  await more.focus()
  await page.keyboard.press('Enter')
  await expect(more).toHaveAttribute('aria-busy', 'true')
  await expect(more).toBeFocused()
  // The first row of the new page takes focus; its unseen rows are new too.
  await expect(tray(page).locator('[data-news-row] a').nth(50)).toBeFocused()
  await expect(tray(page).locator('[data-news-row][data-new]')).toHaveCount(57)
  await expect(bell(page)).toHaveAccessibleName('Novedades, 57 sin ver')
  await expectBellMatchesRows(page)
  await expectSteadyFrames(page)
})

test('RYT-254 at 150% text the notice keeps a long name readable and "Ver" inside it', async ({
  page,
}, info) => {
  const { news } = await asPlayer(page)
  await listening(page)
  await page.addStyleTag({ content: 'html { font-size: 150% }' })
  await bell(page).focus()
  const name = 'Espada larga de las profundidades del faro apagado, forjada +1'
  expect(name.length).toBeGreaterThanOrEqual(60)
  await arrive(page, () =>
    news.arrive('item_received', {
      ...shownCard,
      payload: {
        items: [
          {
            event_id: 'e0000000-0000-4000-8000-000000000031',
            item_id: 'e0000000-0000-4000-8000-000000000032',
            definition_id: 'e0000000-0000-4000-8000-000000000033',
            name,
            quantity: 1,
          },
        ],
      },
    }),
  )
  const notice = page.locator('.nw-notice')
  const view = notice.getByRole('button', { name: 'Ver' })
  await expect(view).toBeVisible()
  await page.waitForTimeout(400)
  const placed = await view.evaluate((button) => {
    const box = button.getBoundingClientRect()
    const frame = button.closest('.nw-notice')!.getBoundingClientRect()
    const title = button.closest('.nw-notice')!.querySelector('.mantine-Notification-title')!
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    return {
      inside: box.top >= frame.top && box.bottom <= frame.bottom + 0.5,
      pressable: !!hit && button.contains(hit),
      titleShown: title.getBoundingClientRect().top >= frame.top - 0.5,
    }
  })
  expect(placed).toEqual({ inside: true, pressable: true, titleShown: true })
  // On a phone the notice sits under the header: the bell stays in sight.
  if (page.viewportSize()!.width < 768) {
    const bellBox = (await bell(page).boundingBox())!
    const noticeBox = (await notice.boundingBox())!
    expect(noticeBox.y).toBeGreaterThanOrEqual(bellBox.y + bellBox.height)
  }
  await shot(page, info, 'notice-150-long')
  await view.click()
  await expect(tray(page)).toBeVisible()
})

test('RYT-254 the table display of a fight shows neither the bell nor the bar dots', async ({
  page,
}) => {
  await asPlayer(page, (news) => news.arrive('quest_revealed', { ago: minutes(1) }, true), {
    modules: ['party', 'quests'],
  })
  await expect(page.getByRole('link', { name: /Misiones · novedades/ }).first()).toBeVisible()
  await page.goto(`./campaign/${campaignId}/combat/e0000000-0000-4000-8000-000000000041/table`)
  await page.waitForTimeout(800)
  await expect(bell(page)).toHaveCount(0)
  await expect(page.getByRole('link', { name: /· novedades/ })).toHaveCount(0)
})

for (const language of ['es', 'en'])
  test(`RYT-254 at 150% text every label of the loot card, the tray and the notice reads whole (${language})`, async ({
    page,
  }, info) => {
    const es = language === 'es'
    const { news } = await asPlayer(
      page,
      (news) => {
        news.arrive('item_received', { ago: minutes(5) }, true)
        for (let n = 0; n < 55; n += 1) news.arrive('gold_changed', { ago: minutes(300 - n) }, true)
      },
      { language },
    )
    await page.addStyleTag({ content: 'html { font-size: 150% }' })
    const card = page.getByRole('dialog', { name: es ? /Olga te da/ : /Olga gives you/ })
    await expect(card).toBeVisible()
    await expectWholeLabels(page, '.nw-loot')
    await expect(card.getByRole('link', { name: es ? 'Ver' : 'View' })).toBeVisible()
    await shot(page, info, `loot-card-150-${language}`)
    await page.keyboard.press('Escape')
    await bell(page).click()
    await expect(page.locator('.nw-more')).toBeVisible()
    await expectWholeLabels(page, '.nw-tray')
    await page.keyboard.press('Escape')
    await arrive(page, () => news.arrive('quest_revealed'))
    await expect(page.locator('.nw-notice')).toBeVisible()
    await expectWholeLabels(page, '.nw-notice')
  })

test('RYT-254 while the notice shows, the bell is free and opens the tray', async ({ page }) => {
  const { news } = await asPlayer(page)
  await listening(page)
  await arrive(page, () => news.arrive('quest_revealed'))
  const notice = page.locator('.nw-notice')
  await expect(notice).toBeVisible()
  await page.waitForTimeout(400)
  const bellBox = (await bell(page).boundingBox())!
  const noticeBox = (await notice.boundingBox())!
  // No overlap with the bell's box, and the bell is what a tap at its centre hits.
  expect(noticeBox.y).toBeGreaterThanOrEqual(bellBox.y + bellBox.height)
  // RYT-256: nor over the tab bar, which stands under the bell on a tablet.
  const headerBox = (await page.locator('.app-header').boundingBox())!
  expect(noticeBox.y).toBeGreaterThanOrEqual(headerBox.y + headerBox.height)
  const hit = await bell(page).evaluate((button) => {
    const box = button.getBoundingClientRect()
    const at = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    return !!at && button.contains(at)
  })
  expect(hit).toBe(true)
  await bell(page).tap()
  await expect(tray(page)).toBeVisible()
})

test('RYT-254 a reload with the tray open does not count again what was on screen', async ({
  page,
}) => {
  const { news } = await asPlayer(page, (news) => {
    news.arrive('gold_changed', { ago: minutes(2) }, true)
    news.arrive('quest_revealed', { ago: minutes(1) }, true)
  })
  await bell(page).click()
  await expect(tray(page).locator('[data-new]')).toHaveCount(2)
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(bell(page)).toHaveAccessibleName('Novedades')
  expect(news.count('mark_news_seen')).toBeGreaterThanOrEqual(1)
  await bell(page).click()
  await expect(tray(page).getByRole('link', { name: /Nueva misión/ })).toBeVisible()
  await expect(tray(page).locator('[data-new]')).toHaveCount(0)
})
