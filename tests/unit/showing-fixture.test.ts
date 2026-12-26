import { describe, expect, it } from 'vitest'
import {
  dmShowsSchema,
  myShowsSchema,
  shownPageSchema,
  tableShowSchema,
} from '../../src/features/showing/domain/shows.ts'
import { showServer, type ShowingWorld, type ShowMethod } from '../e2e/fixtures/showing.ts'

// RYT-266: the browser specs trust this fixture, so what it answers is read here as the app reads it.
const id = (tail: number) => `0f5e3f0e-4a57-4b0a-9a4e-${String(tail).padStart(12, '0')}`
const [dm, bruna, ilse, tomas] = [id(1), id(2), id(3), id(4)] as const
const campaignId = id(9)
const character = (tail: number, user_id: string, name: string, absent = false) => ({
  id: id(tail),
  user_id,
  name,
  is_active: !absent,
  absent,
})
const world = (actor: string, change: Partial<ShowingWorld> = {}): ShowingWorld => ({
  actor,
  campaignId,
  campaign: 'La Puerta de Sal',
  members: [
    { user_id: dm, role: 'dm' },
    ...[bruna, ilse, tomas].map((user_id) => ({ user_id, role: 'player' })),
  ],
  characters: [
    character(12, bruna, 'Bruna'),
    character(13, ilse, 'Ilse'),
    character(14, tomas, 'Tomás', true),
  ],
  chronicles: true,
  ...change,
})

function table() {
  const server = showServer()
  const ask = (actor: string, method: ShowMethod, body = {}, change = {}) =>
    server.handle(method, body, world(actor, change))
  return {
    server,
    ask,
    mine: (actor: string) => myShowsSchema.parse(ask(actor, 'get_my_shows').data),
    dm: () => dmShowsSchema.parse(ask(dm, 'get_dm_shows').data),
    screen: (actor = dm) => tableShowSchema.parse(ask(actor, 'get_table_show').data),
    wall: (actor: string) => shownPageSchema.parse(ask(actor, 'list_shown').data).items,
    show: (people: string[] | null, requestId = crypto.randomUUID(), body = 'Corred.') =>
      ask(dm, 'show_to_table', {
        what: {
          kind: 'note',
          content: { body },
          label: '',
          full_path: null,
          thumb_path: null,
          width: null,
          height: null,
        },
        people,
        keep: true,
        request_id: requestId,
      }),
  }
}

describe('the showing fixture', () => {
  it('shows nothing until it is asked to', () => {
    const t = table()
    expect(t.mine(bruna)).toEqual([])
    expect(t.dm().live).toEqual([])
    expect(t.dm().players.map(({ absent }) => absent)).toEqual([false, false, true])
    expect(t.screen()).toBeNull()
    expect(t.wall(dm)).toEqual([])
  })
  it('every kind reads', () => {
    const t = table()
    for (const kind of ['picture', 'letter', 'note', 'poster', 'card'] as const) {
      t.server.put({ kind })
      expect(t.mine(ilse).map(({ content }) => content.kind)).toEqual([kind])
      expect(t.screen()?.content.kind).toBe(kind)
    }
    expect(t.wall(ilse)).toHaveLength(5)
  })
  it('for one: nobody else can tell, the table screen neither', () => {
    const t = table()
    t.server.put({ label: 'Ahogado' })
    expect(t.show([ilse]).status).toBeUndefined()
    expect(t.mine(ilse)).toMatchObject([{ for_all: false, others: [], by: 'Olga' }])
    expect(t.mine(bruna)).toMatchObject([{ for_all: true }])
    expect(JSON.stringify(t.ask(bruna, 'get_my_shows'))).not.toContain('Ahogado')
    expect(t.screen()?.content).toMatchObject({ kind: 'note' })
    expect(t.dm().live.map(({ people }) => people.map(({ user_id }) => user_id))).toEqual([
      [ilse],
      [bruna],
    ])
    expect(t.wall(tomas).every(({ for_all }) => for_all)).toBe(true)
  })
  it('stops, marks and removes, and who is absent has nothing in front', () => {
    const t = table()
    const note = t.server.put({ opened: [bruna] })
    expect(t.mine(tomas)).toEqual([])
    expect(t.ask(ilse, 'mark_show', { target_show: note, closed: true }).data).toBeNull()
    expect(t.mine(ilse)).toMatchObject([{ opened: true, closed: true }])
    expect(t.dm().live[0]!.people.map(({ state }) => state)).toEqual(['open', 'open'])
    expect(t.ask(tomas, 'mark_show', { target_show: note, closed: false }).status).toBe(403)
    t.server.stop()
    expect(t.mine(ilse)).toEqual([])
    expect(t.wall(ilse)).toHaveLength(1)
    t.ask(dm, 'remove_shown', { target_show: note })
    expect(t.wall(ilse)).toEqual([])
  })
  it('one request is one show; refusals have the server’s words', () => {
    const t = table()
    const request = crypto.randomUUID()
    t.show(null, request)
    t.show(null, request)
    expect(t.wall(dm)).toHaveLength(1)
    const said = (reply: { data: unknown }) => (reply.data as { message: string }).message
    expect(said(t.show(null, request, 'Otra cosa'))).toBe('Request mismatch')
    expect(said(t.show([tomas]))).toBe('People changed')
    expect(said(t.show([]))).toBe('People changed')
    expect(said(t.ask(ilse, 'get_dm_shows'))).toBe('Forbidden')
    expect(said(t.ask(ilse, 'list_shown', {}, { chronicles: false }))).toBe('Forbidden')
    expect(said(t.ask(dm, 'show_to_table', { what: { again: id(99) }, people: null }))).toBe(
      'Unavailable',
    )
  })
  it('fails when told, also after having done it', () => {
    const t = table()
    t.server.fail('show_to_table', { lost: true })
    const request = crypto.randomUUID()
    expect(t.show(null, request).status).toBe(503)
    expect(t.show(null, request).status).toBeUndefined()
    expect(t.wall(dm)).toHaveLength(1)
  })
  it('another campaign’s, and one of before', () => {
    const t = table()
    t.server.put({ campaign: { id: id(8), name: 'El Faro' } })
    t.server.put({ minutesAgo: 241 })
    expect(t.mine(bruna)).toMatchObject([{ campaign: 'El Faro', campaign_id: id(8) }])
    expect(t.dm().live).toEqual([])
  })
})
