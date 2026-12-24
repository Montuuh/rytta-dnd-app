import { describe, expect, it } from 'vitest'
import {
  bruna,
  dmShows,
  ilse,
  liveRow,
  player,
  showId,
  table,
  tomas,
  otherCampaignId,
} from './shows.fixture'
import { chosenAfter, newlyOpened, sendWords, sharedLabel, stripView, viewerLine } from './words'

const unnamed = 'Jugador'

describe('the line of the viewer', () => {
  const show = { by: 'Koka', for_all: false, others: [] as string[], more: 0 }
  it('for all, for one, for some and without a username', () => {
    expect(viewerLine({ ...show, for_all: true }).key).toBe('shows')
    expect(viewerLine(show).key).toBe('onlyYou')
    expect(viewerLine({ ...show, others: ['Bruna'] })).toEqual({
      key: 'onlyYouAnd',
      others: ['Bruna'],
      more: 0,
    })
    expect(viewerLine({ ...show, by: null }).key).toBe('onlyYouDm')
    expect(viewerLine({ ...show, by: null, for_all: true }).key).toBe('showsDm')
    expect(viewerLine({ ...show, by: null, more: 2 }).key).toBe('onlyYouAndDm')
  })
})

describe('the action of "Mostrar a"', () => {
  const words = (players: unknown[], ...chosen: string[]) =>
    sendWords(dmShows([], players).players, new Set(chosen), unnamed)
  it('three of three: everybody', () =>
    expect(words(table, bruna, ilse, tomas)).toEqual({
      people: null,
      key: 'sendAll',
      names: ['Bruna', 'Ilse', 'Tomás'],
    }))
  it('two of three, one of three', () => {
    expect(words(table, tomas, bruna)).toEqual({
      people: [bruna, tomas],
      key: 'sendSome',
      names: ['Bruna', 'Tomás'],
    })
    expect(words(table, ilse)).toEqual({ people: [ilse], key: 'sendOnly', names: ['Ilse'] })
  })
  it('the only Player there is: by name, and for everybody', () => {
    expect(words([table[1]], ilse)).toEqual({ people: null, key: 'sendOne', names: ['Ilse'] })
    const away = player(bruna, 'Bruna', { absent: true })
    expect(words([away, table[1]], bruna, ilse)).toEqual({
      people: null,
      key: 'sendOne',
      names: ['Ilse'],
    })
  })
  it('nobody chosen sends to nobody; nobody to choose shows it on the table', () => {
    expect(words(table)).toEqual({ people: [], key: 'show', names: [] })
    expect(words([])).toEqual({ people: null, key: 'show', names: [] })
    expect(words([player(bruna, 'Bruna', { absent: true })], bruna).people).toBeNull()
  })
  it('without a character: the username, else a word', () =>
    expect(
      words([player(bruna, null, { name: 'bruna_r' }), player(ilse, null), table[2]], bruna, ilse)
        .names,
    ).toEqual(['bruna_r', 'Jugador']))
})

describe('the faces when the list is read again', () => {
  const players = (...list: unknown[]) => dmShows([], list).players
  const [a, b, c] = table
  it('everybody at first, but who is absent', () =>
    expect([...chosenAfter(null, players(a, player(ilse, 'Ilse', { absent: true }), c))]).toEqual([
      bruna,
      tomas,
    ]))
  it('somebody new comes chosen only if nobody had been left out', () => {
    const before = players(a, b)
    const all = { players: before, chosen: new Set([bruna, ilse]) }
    expect([...chosenAfter(all, players(a, b, c))]).toEqual([bruna, ilse, tomas])
    const some = { players: before, chosen: new Set([ilse]) }
    expect([...chosenAfter(some, players(a, b, c))]).toEqual([ilse])
  })
  it('who leaves is no longer chosen, and who comes back counts as new', () => {
    const away = player(ilse, 'Ilse', { absent: true })
    const all = { players: players(a, b), chosen: new Set([bruna, ilse]) }
    expect([...chosenAfter(all, players(a, away))]).toEqual([bruna])
    const without = { players: players(a, away), chosen: new Set([bruna]) }
    expect([...chosenAfter(without, players(a, b))]).toEqual([bruna, ilse])
  })
})

describe('the strip', () => {
  it('nothing, one and several, newest first', () => {
    expect(stripView(dmShows([]))).toEqual({ kind: 'none' })
    const one = stripView(dmShows([liveRow()]))
    expect(one).toMatchObject({
      kind: 'one',
      item: { kind: 'picture', label: 'Ahogado', some: false, tableOnly: false },
    })
    const later = liveRow({ id: otherCampaignId, shown_at: '2026-12-23T20:41:00+00:00' })
    const several = stripView(dmShows([liveRow(), later]))
    expect(several.kind === 'several' && several.items.map(({ show }) => show.id)).toEqual([
      otherCampaignId,
      showId,
    ])
  })
  it('names it by the DM’s name, else its title, else its kind alone', () => {
    const label = (change: object) => {
      const view = stripView(dmShows([liveRow(change)]))
      return view.kind === 'one' ? view.item.label : undefined
    }
    expect(label({ label: '', content: { title: 'El faro' } })).toBe('El faro')
    expect(label({ label: '', kind: 'note', content: { body: 'x' }, picture: null })).toBeNull()
  })
  it('on a screen the table may look at, only by the title its Players read', () => {
    const shared = (change: object) => {
      const view = stripView(dmShows([liveRow(change)]))
      return view.kind === 'one' ? sharedLabel(view.item) : undefined
    }
    expect(shared({ label: 'Ahogado', content: { title: '', alt: '' } })).toBeNull()
    expect(shared({ label: 'Ahogado', content: { title: 'Sale del agua', alt: '' } })).toBe(
      'Sale del agua',
    )
  })
  it('says who has it, who knows, and when only the table screen does', () => {
    const some = stripView(
      dmShows([liveRow({ for_all: false, people: [{ user_id: ilse, state: 'open' }] })]),
    )
    expect(some.kind === 'one' && some.item).toMatchObject({ some: true, tableOnly: false })
    expect(some.kind === 'one' && some.item.people).toEqual([
      { player: dmShows([]).players[1], open: true },
    ])
    const alone = stripView(dmShows([liveRow({ people: [] })], []))
    expect(alone.kind === 'one' && alone.item.tableOnly).toBe(true)
  })
  it('says once who opened it, together', () => {
    const now = (...open: string[]) =>
      dmShows([
        liveRow({
          people: [bruna, ilse, tomas].map((user_id) => ({
            user_id,
            state: open.includes(user_id) ? 'open' : 'waiting',
          })),
        }),
      ])
    const names = (list: ReturnType<typeof newlyOpened>) => list.map((p) => p.character?.name)
    expect(newlyOpened(null, now(bruna))).toEqual([])
    expect(names(newlyOpened(now(), now(tomas, bruna)))).toEqual(['Bruna', 'Tomás'])
    expect(newlyOpened(now(bruna), now(bruna))).toEqual([])
  })
})
