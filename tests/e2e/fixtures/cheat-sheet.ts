import type { Page } from '@playwright/test'
import type { CheatPin, CheatSheetRow } from '../../../src/shared/api/cheat-functions.ts'

/**
 * RYT-268: "Lo tuyo", the DM's own leaf of the cheat sheet, as the three functions of
 * cheat-functions.ts answer it. Empty until a spec writes something; `cheatServer(page)` hands over
 * the page's server, and one server may be given to several pages. Permissions, patterns, limits and
 * locks are verified in tests/database/cheat-sheet.test.ts.
 */
type Respond = (data: unknown, status?: number) => Promise<void>
const methods = ['get_cheat_sheet', 'save_cheat_note', 'set_cheat_pin'] as const
type Method = (typeof methods)[number]
export const cheatMethods: ReadonlySet<string> = new Set(methods)

const empty = (): CheatSheetRow => ({ note: '', note_revision: 0, pins: [] })
type Trouble = { times: number; how: 'refused' | 'cut' | 'answer lost'; message: string }

function createServer() {
  const sheets = new Map<string, CheatSheetRow>()
  const calls: { method: Method; body: Record<string, unknown> }[] = []
  const troubles = new Map<Method, Trouble>()
  let gate: Promise<void> | null = null
  const keyOf = (actor: string, campaign: unknown) => `${actor}:${String(campaign)}`
  const sheetOf = (actor: string, campaign: unknown) => {
    const key = keyOf(actor, campaign)
    const sheet = sheets.get(key) ?? empty()
    sheets.set(key, sheet)
    return sheet
  }
  const refused = (message: string) => ({
    status: message === 'Forbidden' ? 403 : 400,
    data: { code: message === 'Forbidden' ? '42501' : 'P0001', message, details: null, hint: null },
  })
  return {
    calls,
    of: (method: Method) => calls.filter((call) => call.method === method),
    /** The admin's reading: there is nothing of theirs here. */
    stranger: false,
    sheetOf,
    /** Another device writes the paper. */
    write(actor: string, campaign: string, note: string) {
      const sheet = sheetOf(actor, campaign)
      Object.assign(sheet, { note, note_revision: sheet.note_revision + 1 })
    },
    /** The nightly run takes the row away. */
    prune: (actor: string, campaign: string) => void sheets.delete(keyOf(actor, campaign)),
    /** The next answers of a function. `answer lost`: it was done, and nobody knew. */
    fail: (
      method: Method,
      how: Trouble['how'] = 'refused',
      { times = Infinity, message = 'Unavailable' } = {},
    ) => void troubles.set(method, { how, times, message }),
    mend: () => troubles.clear(),
    /** Holds every answer; the returned function lets them go. */
    hold() {
      let release = () => {}
      gate = new Promise<void>((resolve) => (release = resolve))
      return () => {
        gate = null
        release()
      }
    },
    async handle(
      method: Method,
      body: Record<string, unknown>,
      { actor, dm }: { actor: string; dm: boolean },
      stranger: boolean,
    ): Promise<{ status: number; data: unknown } | 'cut'> {
      calls.push({ method, body })
      if (gate) await gate
      const trouble = troubles.get(method)
      if (trouble) {
        trouble.times -= 1
        if (trouble.times <= 0) troubles.delete(method)
        if (trouble.how === 'cut') return 'cut'
        if (trouble.how === 'refused')
          return trouble.message === 'Unavailable'
            ? { status: 503, data: { message: 'Unavailable' } }
            : refused(trouble.message)
      }
      if (stranger)
        return method === 'get_cheat_sheet' ? { status: 200, data: null } : refused('Forbidden')
      if (!dm) return refused('Forbidden')
      const sheet = sheetOf(actor, body.target_campaign)
      const answer = (data: unknown) =>
        trouble?.how === 'answer lost' ? ('cut' as const) : { status: 200, data }
      if (method === 'get_cheat_sheet') return answer(structuredClone(sheet))
      if (method === 'save_cheat_note') {
        const note = String(body.note)
        if ([...note].length > 4000) return refused('Invalid request')
        if (sheet.note !== note) {
          if (sheet.note_revision !== body.seen_revision) return refused('Stale revision')
          Object.assign(sheet, { note, note_revision: sheet.note_revision + 1 })
        }
        return answer({ note_revision: sheet.note_revision })
      }
      const { kind, ref, name, pinned } = body as CheatPin & { pinned: boolean }
      const there = sheet.pins.some((pin) => pin.kind === kind && pin.ref === ref)
      if (!pinned) sheet.pins = sheet.pins.filter((pin) => pin.kind !== kind || pin.ref !== ref)
      else if (!there) {
        if (sheet.pins.length >= 40) return refused('Too many pins')
        sheet.pins = [...sheet.pins, { kind, ref, name }]
      }
      return answer({ pins: structuredClone(sheet.pins) })
    },
  }
}
export type CheatServer = ReturnType<typeof createServer>

const servers = new WeakMap<Page, CheatServer>()
/** The page's server; given another page's, both are two devices of the same table. */
export function cheatServer(page: Page, shared?: CheatServer): CheatServer {
  const server = shared ?? servers.get(page) ?? createServer()
  servers.set(page, server)
  return server
}

/** Called by the identity fixture. */
export async function cheatRpc(
  page: Page,
  method: string,
  body: Record<string, unknown>,
  who: { actor: string; dm: boolean },
  respond: Respond,
  cut: () => Promise<void>,
) {
  const server = cheatServer(page)
  const answer = await server.handle(method as Method, body, who, server.stranger)
  return answer === 'cut' ? cut() : respond(answer.data, answer.status)
}

/**
 * RYT-268: the party of the ruler, as `get_party_overview` and the direct read of the sheets answer
 * it to a DM. Scores and competences are the sheet's: the passive values are worked out by the app.
 */
export type RulerPerson = {
  name: string
  wis?: number
  int?: number
  skills?: Partial<Record<'perception' | 'insight' | 'investigation', 'proficient' | 'expertise'>>
  level?: number
  /** The ability they cast with. */
  casts?: 'int' | 'wis' | 'cha'
  armor?: number
  classKey?: string
  draft?: boolean
  /** A character of the DM's, without a Player. */
  unowned?: boolean
  portrait?: string
}
const rulerId = (at: number) => `40000000-0000-4000-8000-0000000e0${100 + at}`
const isRulerRead = (url: URL) =>
  url.pathname.endsWith('/rest/v1/character_sheets') &&
  Boolean(url.searchParams.get('select')?.includes('baseAbilities'))

/** Call it after the identity fixture. `people` is read at every answer. */
export async function rulerParty(page: Page, people: RulerPerson[]) {
  const reads = { overview: 0, sheets: 0 }
  /** What the next reads of the sheets answer. */
  const trouble = { failing: false, gate: null as Promise<void> | null }
  const headers = { 'access-control-allow-origin': '*' }
  await page.route('**/rest/v1/rpc/get_party_overview', (route) => {
    if (route.request().method() === 'OPTIONS') return route.fallback()
    reads.overview += 1
    return route.fulfill({
      headers,
      json: people.map((one, at) => ({
        id: rulerId(at),
        name: one.name,
        is_own: false,
        is_assigned: !one.unowned,
        shares_live: true,
        sheet_status: one.draft ? 'draft' : 'complete',
        class_key: one.classKey ?? null,
        class_label: null,
        level: one.level ?? 1,
        current_hp: 9,
        max_hp: 9,
        temp_hp: 0,
        armor_class: one.armor ?? 14,
        exhaustion: 0,
        conditions: [],
        concentration: null,
      })),
    })
  })
  await page.route(isRulerRead, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fallback()
    reads.sheets += 1
    if (trouble.gate) await trouble.gate
    if (trouble.failing)
      return route.fulfill({ status: 400, headers, json: { message: 'Unavailable' } })
    return route.fulfill({
      headers,
      json: people.map((one, at) => ({
        character_id: rulerId(at),
        status: one.draft ? 'draft' : 'complete',
        level: one.level ?? 1,
        portrait_path: one.portrait ?? null,
        base: { str: 10, dex: 10, con: 10, int: one.int ?? 10, wis: one.wis ?? 10, cha: 10 },
        bonuses: { str: 0, dex: 0, con: 0, int: 0, wis: 0, cha: 0 },
        skills: one.skills ?? {},
        caster: one.casts ? 'full' : 'none',
        ability: one.casts ?? null,
      })),
    })
  })
  return { reads, trouble }
}
