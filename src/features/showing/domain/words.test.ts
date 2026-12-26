import { describe, expect, it } from 'vitest'
import {
  bruna,
  campaignId,
  dmShows,
  ilse,
  liveRow,
  player,
  showId,
  table,
  tomas,
  otherCampaignId,
} from './shows.fixture'
import {
  facesAfter,
  newlyOpened,
  sendWords,
  stripView,
  takeAll,
  takeNone,
  takesItsPlace,
  touchFace,
  viewerLine,
  willSee,
  type Faces,
} from './words'

const unnamed = 'Jugador'

describe('the line of the viewer', () => {
  const show = { by: 'Olga', for_all: false, others: [] as string[], more: 0 }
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
  const words = (players: unknown[], ...chosen: string[]) => {
    const all = facesAfter(null, dmShows([], players).players)
    const left = all.players.filter((one) => willSee(all, one) && !chosen.includes(one.user_id))
    return sendWords(
      left.reduce((faces, { user_id }) => touchFace(faces, user_id), all),
      unnamed,
    )
  }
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
  const away = player(ilse, 'Ilse', { absent: true })
  const seen = (faces: Faces) =>
    faces.players.filter((one) => willSee(faces, one)).map(({ user_id }) => user_id)
  it('everybody at first, but who is absent', () =>
    expect(seen(facesAfter(null, players(a, away, c)))).toEqual([bruna, tomas]))
  it('somebody new comes chosen only if nobody had been left out', () => {
    const all = facesAfter(null, players(a, b))
    expect(seen(facesAfter(all, players(a, b, c)))).toEqual([bruna, ilse, tomas])
    const some = facesAfter(touchFace(all, bruna), players(a, b, c))
    expect(seen(some)).toEqual([ilse])
    // Taken in again, whoever came meanwhile still waits for the DM.
    expect(sendWords(touchFace(some, bruna), unnamed).people).toEqual([bruna, ilse])
  })
  it('one taken out who goes absent does not make it for everybody', () => {
    const out = touchFace(facesAfter(null, players(a, b, c)), ilse)
    const gone = facesAfter(out, players(a, away, c))
    expect(sendWords(gone, unnamed)).toMatchObject({ people: [bruna, tomas], key: 'sendSome' })
    const back = facesAfter(gone, players(a, b, c))
    expect(seen(back)).toEqual([bruna, tomas])
    expect(sendWords(touchFace(back, ilse), unnamed).people).toBeNull()
  })
  it('the only one, taken out and absent: it does not go to the table screen either', () => {
    const out = facesAfter(touchFace(facesAfter(null, players(b)), ilse), players(away))
    expect(sendWords(out, unnamed).people).toEqual([])
  })

  it('"Todos" and "Ninguno" are those in front: who is out and away stays out', () => {
    const none = takeNone(facesAfter(null, players(a, b, c)))
    expect(sendWords(none, unnamed).people).toEqual([])
    expect(sendWords(touchFace(none, ilse), unnamed)).toMatchObject({ people: [ilse] })
    expect(sendWords(takeAll(none), unnamed).people).toBeNull()
    const gone = facesAfter(none, players(a, away, c))
    expect(sendWords(takeAll(gone), unnamed).people).toEqual([bruna, tomas])
  })

  // Whatever happens to them meanwhile, only the DM's own touch brings back one they took out.
  it.each(Array.from({ length: 200 }, (_, seed) => seed + 1))('any sequence, %i', (seed) => {
    let state = seed
    const next = (most: number) => {
      state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
      return (state >> 8) % most
    }
    const ids = [bruna, ilse, tomas, showId, campaignId]
    const at = new Map<string, 'here' | 'absent' | 'gone'>(
      ids.map((id, i) => [id, i < 3 ? 'here' : 'gone']),
    )
    const read = () =>
      players(
        ...ids
          .filter((id) => at.get(id) !== 'gone')
          .map((id) => player(id, 'X', { absent: at.get(id) === 'absent' })),
      )
    const takenOut = new Set<string>()
    let faces = facesAfter(null, read())
    for (let step = 0; step < 30; step += 1) {
      const id = ids[next(ids.length)]!
      const one = faces.players.find(({ user_id, absent }) => user_id === id && !absent)
      if (next(8) === 0) {
        const all = next(2) === 0
        for (const { user_id, absent } of faces.players)
          if (!absent) {
            if (all) takenOut.delete(user_id)
            else takenOut.add(user_id)
          }
        faces = all ? takeAll(faces) : takeNone(faces)
      } else if (next(2) === 0 && one) {
        if (willSee(faces, one)) takenOut.add(id)
        else takenOut.delete(id)
        faces = touchFace(faces, id)
      } else {
        at.set(id, (['here', 'absent', 'gone'] as const)[next(3)]!)
        faces = facesAfter(faces, read())
      }
      const { people } = sendWords(faces, unnamed)
      if (takenOut.size > 0) expect(people).not.toBeNull()
      for (const out of takenOut) expect(people).not.toContain(out)
      // What goes is what the DM reads on the faces, and nobody who is not here.
      const present = faces.players.filter(({ absent }) => !absent).map(({ user_id }) => user_id)
      expect(people ?? present).toEqual(seen(faces))
    }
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

describe('shown again in the place of the former', () => {
  const kept = (...ids: string[]) => ({ keep: true, people: ids.map((user_id) => ({ user_id })) })
  it('when all who keep it have the new one', () => {
    expect(takesItsPlace(kept(bruna, ilse), kept(ilse, tomas, bruna))).toBe(true)
    expect(takesItsPlace({ ...kept(bruna), keep: false }, { ...kept(), keep: false })).toBe(true)
  })
  it('not when one of them had gone on to something else', () =>
    expect(takesItsPlace(kept(bruna, ilse), kept(bruna))).toBe(false))
})
