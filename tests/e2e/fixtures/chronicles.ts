import type { Page } from '@playwright/test'

// RYT-213 SDK contract fixture: an in-memory chronicle mirroring what the chronicle RPCs return to
// a DM (everything, with notes) and to a Player (no DM-only people or facts, no notes).
// Authorization, DM-only isolation and restore rules are verified in tests/database/chronicles.test.ts.
type Json = Record<string, unknown>
type Author = { id: string; name: string | null } | null
type Fact = {
  id: string
  person_id: string
  kind: 'status' | 'milestone'
  status: 'alive' | 'dead' | 'missing' | 'other' | null
  body: string
  certainty: 'confirmed' | 'suspected' | 'rumour'
  from_episode: number
  until_episode: number | null
  dm_only: boolean
  revision: number
  updated_at: string
  updated_by: Author
}
type Person = {
  id: string
  name: string
  aliases: string[]
  role: string
  faction: string
  place: string
  played_by: string
  shape: 'circle' | 'square' | 'diamond' | 'hexagon'
  size: number
  first_episode: number | null
  dm_only: boolean
  archived: boolean
  revision: number
  updated_at: string
  updated_by: Author
  note: string | null
}
type Revision = {
  id: number
  kind: 'person' | 'fact' | 'note'
  element_id: string
  action: string
  snapshot: Json
  author: Author
  at: string
  dm_only: boolean
}

const pina: Author = { id: '00000000-0000-4000-8000-0000000000a1', name: 'pina' }
const dmAuthor: Author = { id: '00000000-0000-4000-8000-0000000000a0', name: 'montufo' }
const at = '2026-11-28T21:00:00Z'
export const celiaId = '70000000-0000-4000-8000-000000000001'
export const elenorId = '70000000-0000-4000-8000-000000000002'
export const andyId = '70000000-0000-4000-8000-000000000003'
export const gobtaId = '70000000-0000-4000-8000-000000000006'
export const maraId = '70000000-0000-4000-8000-000000000007'

const person = (id: string, name: string, over: Partial<Person> = {}): Person => ({
  id,
  name,
  aliases: [],
  role: '',
  faction: '',
  place: '',
  played_by: '',
  shape: 'circle',
  size: 2,
  first_episode: null,
  dm_only: false,
  archived: false,
  revision: 1,
  updated_at: at,
  updated_by: dmAuthor,
  note: null,
  ...over,
})
let factSeq = 0
const fact = (person_id: string, over: Partial<Fact>): Fact => ({
  id: `71000000-0000-4000-8000-${String(++factSeq).padStart(12, '0')}`,
  person_id,
  kind: 'status',
  status: 'alive',
  body: '',
  certainty: 'confirmed',
  from_episode: 1,
  until_episode: null,
  dm_only: false,
  revision: 1,
  updated_at: at,
  updated_by: dmAuthor,
  ...over,
})

function sample() {
  factSeq = 0
  const people = [
    person(celiaId, 'Celia', {
      aliases: ['Isolde'],
      role: 'Witch, the great enemy',
      faction: 'Court of Eryndor',
      place: 'Eryndor',
      shape: 'diamond',
      note: 'Celia is Isolde.',
    }),
    person(elenorId, 'Elenor', {
      role: 'Princess of Eryndor',
      faction: 'Court of Eryndor',
      place: 'Eryndor',
    }),
    person(andyId, 'Andy', { role: 'Prince of Orvannis', faction: 'Orvannis', place: 'Orvannis' }),
    person('70000000-0000-4000-8000-000000000004', 'R0B3R', {
      role: 'Automaton',
      faction: 'The party',
      place: 'The sea',
      played_by: 'Raúl',
      shape: 'square',
    }),
    person('70000000-0000-4000-8000-000000000005', 'Vera Sinhierro', {
      role: 'Rogue',
      faction: 'The party',
      place: 'The sea',
      played_by: 'Dani',
    }),
    person(gobtaId, 'Gobta', {
      role: 'Goblin of the blue clan',
      faction: 'The Hand',
      place: 'The port',
      dm_only: true,
    }),
    person(maraId, 'Mara', { role: 'Kept a diary', place: 'Eryndor', archived: true }),
  ]
  const facts = [
    fact(celiaId, { status: 'alive' }),
    fact(celiaId, { kind: 'milestone', status: null, body: 'Makes us sign the contract' }),
    fact(celiaId, {
      kind: 'milestone',
      status: null,
      body: 'Stabbed the Leviathan',
      certainty: 'suspected',
      from_episode: 8,
      updated_by: pina,
    }),
    fact(elenorId, { status: 'alive', until_episode: 3 }),
    fact(elenorId, {
      status: 'other',
      body: 'In a crystal egg',
      from_episode: 3,
      until_episode: 8,
    }),
    fact(elenorId, { status: 'alive', from_episode: 8 }),
    fact(andyId, { status: 'alive', until_episode: 9 }),
    fact(andyId, { status: 'dead', from_episode: 9 }),
    fact(andyId, { kind: 'milestone', status: null, body: 'Goes after Celia', from_episode: 9 }),
    fact(andyId, {
      kind: 'milestone',
      status: null,
      body: 'Was cursed by the nobles',
      from_episode: 5,
      dm_only: true,
    }),
    fact('70000000-0000-4000-8000-000000000004', { status: 'missing', from_episode: 9 }),
    fact(gobtaId, { status: 'alive', from_episode: 5, dm_only: true }),
    fact(maraId, { status: 'missing', from_episode: 2 }),
  ]
  return { people, facts }
}

const personSnapshot = (p: Person) => ({
  name: p.name,
  aliases: p.aliases,
  role: p.role,
  faction: p.faction,
  place: p.place,
  played_by: p.played_by,
  shape: p.shape,
  size: p.size,
  first_episode: p.first_episode,
  dm_only: p.dm_only,
  archived: p.archived,
})
const factSnapshot = (f: Fact) => ({
  person_id: f.person_id,
  kind: f.kind,
  status: f.status,
  body: f.body,
  certainty: f.certainty,
  from_episode: f.from_episode,
  until_episode: f.until_episode,
  dm_only: f.dm_only,
})

export function chronicleServer(options: { dm?: boolean; stale?: boolean } = {}) {
  const dm = options.dm ?? false
  const me = dm ? dmAuthor : pina
  const calls: { method: string; body: Json }[] = []
  let { people, facts } = sample()
  const revisions: Revision[] = []
  const log = (
    kind: Revision['kind'],
    element_id: string,
    action: string,
    snapshot: Json,
    secret: boolean,
    author: Author = me,
  ) =>
    revisions.push({
      id: revisions.length + 1,
      kind,
      element_id,
      action,
      snapshot,
      author,
      at: new Date(Date.parse(at) + revisions.length * 60_000).toISOString(),
      dm_only: secret,
    })
  for (const p of people) log('person', p.id, 'create', personSnapshot(p), p.dm_only, dmAuthor)
  for (const f of facts) log('fact', f.id, 'create', factSnapshot(f), f.dm_only, f.updated_by)

  const visible = (p: Person) => dm || !p.dm_only
  const personJson = (p: Person) => ({
    ...p,
    note: dm ? p.note : null,
    facts: facts
      .filter((f) => f.person_id === p.id && (dm || !f.dm_only))
      .sort((a, b) => a.from_episode - b.from_episode),
  })
  const now = () => new Date().toISOString()
  const savePerson = (id: string, payload: Json) => {
    const current = people.find((p) => p.id === id)
    const saved: Person = {
      ...(current ?? person(id, '')),
      ...(payload as Partial<Person>),
      archived: current?.archived ?? false,
      revision: (current?.revision ?? 0) + 1,
      updated_at: now(),
      updated_by: me,
      note: current?.note ?? null,
    }
    people = [...people.filter((p) => p.id !== id), saved]
    log('person', id, current ? 'update' : 'create', personSnapshot(saved), saved.dm_only)
    return saved
  }
  const saveFact = (id: string, payload: Json) => {
    const current = facts.find((f) => f.id === id)
    const saved: Fact = {
      ...(payload as Omit<Fact, 'id' | 'revision' | 'updated_at' | 'updated_by'>),
      id,
      revision: (current?.revision ?? 0) + 1,
      updated_at: now(),
      updated_by: me,
    }
    facts = [...facts.filter((f) => f.id !== id), saved]
    log('fact', id, current ? 'update' : 'create', factSnapshot(saved), saved.dm_only)
    return saved
  }

  return {
    calls,
    people: () => people,
    facts: () => facts,
    async install(page: Page) {
      await page.route(
        /\/rest\/v1\/rpc\/(get_chronicles|save_chronicle_person|archive_chronicle_person|save_chronicle_note|save_chronicle_fact|delete_chronicle_fact|list_chronicle_person_history|restore_chronicle_revision)$/,
        async (route) => {
          const method = new URL(route.request().url()).pathname.split('/').at(-1)!
          let body: Json = {}
          try {
            body = route.request().postDataJSON() ?? {}
          } catch {
            /* GET */
          }
          calls.push({ method, body })
          const respond = (data: unknown, status = 200) =>
            route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
          if (method === 'get_chronicles')
            return respond({
              dm,
              revision: revisions.length,
              episodes: [],
              people: people.filter(visible).map(personJson),
            })
          if (options.stale && method !== 'list_chronicle_person_history')
            return respond({ message: 'Stale revision' }, 400)
          if (method === 'save_chronicle_person')
            return respond(personJson(savePerson(String(body.target_person), body.payload as Json)))
          if (method === 'archive_chronicle_person') {
            const current = people.find((p) => p.id === body.target_person)!
            const saved = {
              ...current,
              archived: Boolean(body.archived),
              revision: current.revision + 1,
            }
            people = people.map((p) => (p.id === saved.id ? saved : p))
            log(
              'person',
              saved.id,
              saved.archived ? 'archive' : 'unarchive',
              personSnapshot(saved),
              saved.dm_only,
            )
            return respond(personJson(saved))
          }
          if (method === 'save_chronicle_note') {
            const text = String(body.body).trim()
            people = people.map((p) =>
              p.id === body.target_person ? { ...p, note: text || null } : p,
            )
            log(
              'note',
              String(body.target_person),
              text ? 'update' : 'delete',
              { person_id: body.target_person, body: text },
              true,
            )
            return respond(personJson(people.find((p) => p.id === body.target_person)!))
          }
          if (method === 'save_chronicle_fact')
            return respond(saveFact(String(body.target_fact), body.payload as Json))
          if (method === 'delete_chronicle_fact') {
            const current = facts.find((f) => f.id === body.target_fact)!
            facts = facts.filter((f) => f.id !== current.id)
            log('fact', current.id, 'delete', factSnapshot(current), current.dm_only)
            return respond({ id: current.id, deleted: true })
          }
          if (method === 'list_chronicle_person_history') {
            const id = String(body.target_person)
            return respond(
              revisions
                .filter(
                  (r) =>
                    (dm || !r.dm_only) &&
                    (r.element_id === id || (r.kind === 'fact' && r.snapshot.person_id === id)),
                )
                .reverse()
                .map((r) => ({
                  id: r.id,
                  kind: r.kind,
                  element_id: r.element_id,
                  action: r.action,
                  snapshot: r.snapshot,
                  author: r.author,
                  at: r.at,
                  dm_only: r.dm_only,
                })),
            )
          }
          // restore_chronicle_revision
          const entry = revisions.find((r) => r.id === body.target_revision)!
          if (entry.kind === 'person') {
            const { archived, ...draft } = entry.snapshot
            savePerson(entry.element_id, draft)
            people = people.map((p) =>
              p.id === entry.element_id ? { ...p, archived: Boolean(archived) } : p,
            )
          } else if (entry.kind === 'fact') saveFact(entry.element_id, entry.snapshot)
          revisions[revisions.length - 1]!.action = 'restore'
          return respond({})
        },
      )
    },
  }
}
