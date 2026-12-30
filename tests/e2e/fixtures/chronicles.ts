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
  kind?: 'person' | 'faction'
  aliases: string[]
  role: string
  description: string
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

export const person = (id: string, name: string, over: Partial<Person> = {}): Person => ({
  id,
  name,
  aliases: [],
  role: '',
  description: '',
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
export const fact = (person_id: string, over: Partial<Fact>): Fact => ({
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
      description:
        'Cared for Elenor and shut her in a glass egg. Now she holds a kingdom and much power.',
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
  description: p.description,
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

// RYT-009: the album. Pictures, named albums and portraits as the album RPCs return them; the
// media Worker signs links to coloured SVGs shaped like each picture. Authorization, DM-only
// isolation, file access and the purge are verified in tests/database/chronicles-album.test.ts.
type Picture = {
  id: string
  episode: number | null
  caption: string
  alt: string
  albums: string[]
  people: string[]
  width: number
  height: number
  bytes: number
  full_path: string
  thumb_path: string
  dm_only: boolean
  removed_at: string | null
  revision: number
  created_at: string
  updated_at: string
  created_by: Author
  updated_by: Author
}
export const courtAlbumId = '72000000-0000-4000-8000-0000000000c1'
export const towerId = '73000000-0000-4000-8000-000000000001'
export const harbourId = '73000000-0000-4000-8000-000000000002'
export const mapId = '73000000-0000-4000-8000-000000000003'
export const dungeonId = '73000000-0000-4000-8000-000000000004'
export const andyPictureId = '73000000-0000-4000-8000-000000000005'
const campaign = '20000000-0000-4000-8000-000000000001'
export const picture = (id: string, over: Partial<Picture>): Picture => ({
  id,
  episode: 9,
  caption: '',
  alt: '',
  albums: [],
  people: [],
  width: 2560,
  height: 1707,
  bytes: 812_000,
  full_path: `pre/${campaign}/${id}/full.webp`,
  thumb_path: `pre/${campaign}/${id}/thumb.webp`,
  dm_only: false,
  removed_at: null,
  revision: 1,
  created_at: at,
  updated_at: at,
  created_by: pina,
  updated_by: pina,
  ...over,
})
function albumSample() {
  return {
    episodes: [
      {
        id: '74000000-0000-4000-8000-000000000008',
        number: 8,
        title: 'The Leviathan',
        played_on: '2026-11-14',
        revision: 1,
      },
      {
        id: '74000000-0000-4000-8000-000000000009',
        number: 9,
        title: 'The tower of Varn',
        played_on: '2026-11-28',
        revision: 1,
      },
    ],
    albums: [{ id: courtAlbumId, name: 'Varn’s court', revision: 1 }],
    pictures: [
      picture(towerId, {
        caption: 'The tower at dawn',
        people: [andyId],
        created_at: '2026-11-28T22:00:00Z',
      }),
      picture(harbourId, {
        caption: 'Grey harbour',
        width: 1707,
        height: 2560,
        albums: [courtAlbumId],
        created_at: '2026-11-28T21:30:00Z',
      }),
      picture(andyPictureId, {
        caption: 'Andy before the duel',
        width: 1600,
        height: 1600,
        people: [andyId],
        albums: ['portraits'],
        created_at: '2026-11-28T21:10:00Z',
      }),
      picture(mapId, {
        episode: 8,
        caption: 'Map of the sea',
        width: 2560,
        height: 1280,
        albums: ['maps'],
        created_by: dmAuthor,
      }),
      picture(dungeonId, {
        caption: 'Under the tower',
        albums: ['maps'],
        dm_only: true,
        created_by: dmAuthor,
        created_at: '2026-11-28T23:00:00Z',
      }),
    ],
  }
}
const palette = ['#5b3a29', '#2f4858', '#6b4f2a', '#3b5d3a', '#4a3b5d', '#7a3e2e']
const svgFor = (name: string, width: number, height: number) => {
  let hash = 0
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  const fill = palette[hash % palette.length]
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="${fill}"/><circle cx="${width * 0.7}" cy="${height * 0.35}" r="${Math.min(width, height) * 0.16}" fill="#e8c46a" opacity=".8"/><path d="M0 ${height * 0.8} L${width * 0.35} ${height * 0.5} L${width * 0.6} ${height * 0.72} L${width} ${height * 0.45} V${height} H0Z" fill="#160f09" opacity=".55"/></svg>`
}

type Episode = {
  id: string
  number: number
  title: string
  played_on: string | null
  revision: number
}
type Place = 'book' | 'threads' | 'album' | 'cast'
type ToldChapter = {
  id: string
  episode: number | null
  summary: string
  written: boolean
  author: Author
  created_at: string
}

export function chronicleServer(
  options: {
    dm?: boolean
    stale?: boolean
    album?: boolean
    /** RYT-274: the factions of a story and who is in them. */
    factions?: () => { people: Json[]; memberships: Json[] }
    uploadFails?: number
    /** RYT-258: another campaign instead of the sample; what is left out is empty. */
    campaign?: {
      people?: Person[]
      facts?: Fact[]
      pictures?: Picture[]
      episodes?: Episode[]
    }
    /**
     * RYT-258: `existing` had a chronicle before the cover, so every place shows; `grows` starts
     * with what it holds; `missing` is an answer from before the cover.
     */
    shelf?: 'existing' | 'grows' | 'missing'
    /** RYT-258: what the book and the map hold, for the shelf (fixtures/chronicles-cover.ts). */
    book?: () => ToldChapter[]
    threads?: () => number
  } = {},
) {
  const dm = options.dm ?? false
  const me = dm ? dmAuthor : pina
  const calls: { method: string; body: Json }[] = []
  let { people, facts } = options.campaign
    ? { people: options.campaign.people ?? [], facts: options.campaign.facts ?? [] }
    : sample()
  const sampleAlbum = albumSample()
  let pictures: Picture[] =
    options.campaign?.pictures ?? (options.album ? sampleAlbum.pictures : [])
  let albums = options.album ? sampleAlbum.albums : []
  let episodes: Episode[] =
    options.campaign?.episodes ?? (options.album ? sampleAlbum.episodes : [])
  const portraits = new Map<string, string>(options.album ? [[andyId, andyPictureId]] : [])
  const uploads: string[] = []
  let failUploads = options.uploadFails ?? 0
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
  const pictureJson = (pic: Picture) => ({
    ...pic,
    people: pic.people.filter((id) => {
      const who = people.find((p) => p.id === id)
      return who && visible(who)
    }),
  })
  const portraitJson = (p: Person) => {
    const pic = pictures.find((x) => x.id === portraits.get(p.id))
    return pic && (dm || !pic.dm_only)
      ? {
          id: pic.id,
          thumb_path: pic.thumb_path,
          full_path: pic.full_path,
          caption: pic.caption,
          removed: pic.removed_at !== null,
        }
      : null
  }
  const personJson = (p: Person) => ({
    ...p,
    portrait: portraitJson(p),
    note: dm ? p.note : null,
    facts: facts
      .filter((f) => f.person_id === p.id && (dm || !f.dm_only))
      .sort((a, b) => a.from_episode - b.from_episode),
  })
  const now = () => new Date().toISOString()

  // RYT-258: the places a campaign has grown, as private.chronicle_shelf answers them. A place that
  // Players have seen something in stays after its last element goes.
  const existing = (options.shelf ?? 'existing') === 'existing'
  const order: Place[] = ['book', 'threads', 'album', 'cast']
  const record = new Map<Place, 'opened' | 'used'>()
  const holds = (place: Place, asDm: boolean) =>
    place === 'book'
      ? (options.book?.() ?? []).some((c) => c.written)
      : place === 'threads'
        ? (options.threads?.() ?? 0) > 0
        : place === 'album'
          ? pictures.some((x) => asDm || !x.dm_only)
          : people.some((p) => asDm || !p.dm_only)
  const grow = () => {
    for (const place of order) if (holds(place, false)) record.set(place, 'used')
  }
  const shelfJson = () => {
    grow()
    if (existing) return { places: order, existing: true, steps: null }
    const told = (options.book?.() ?? []).filter((c) => c.written || c.summary !== '')
    const first = <T extends { created_at: string }>(list: T[]) =>
      [...list].sort((a, b) => a.created_at.localeCompare(b.created_at))[0]
    const teller = first(told)
    const met = people.find((p) => p.kind !== 'faction' && !p.dm_only)
    const photo = first(pictures.filter((x) => !x.dm_only))
    const gone = (place: Place) =>
      record.get(place) === 'used' && !holds(place, false) ? { by: null, at: null } : null
    const steps = {
      told: teller ? { by: teller.author, at: teller.created_at } : null,
      met: met ? { by: met.updated_by, at: met.updated_at } : gone('cast'),
      photo: photo ? { by: photo.created_by, at: photo.created_at } : gone('album'),
    }
    const over =
      new Set(told.map((c) => c.episode ?? c.id)).size >= 2 || Object.values(steps).every(Boolean)
    return {
      places: order.filter((place) => record.has(place) || holds(place, dm)),
      existing: false,
      steps: over ? null : steps,
    }
  }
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
    /** A fact written by another RPC, such as a live milestone note (RYT-218). */
    addFact(personId: string, over: Partial<Fact>) {
      const added = fact(personId, over)
      facts = [...facts, added]
      return added
    },
    removeFact(id: string) {
      facts = facts.filter((f) => f.id !== id)
    },
    pictures: () => pictures,
    episodes: () => episodes,
    /** RYT-258: a purged picture, or a person gone for good: their place stays. */
    drop(id: string) {
      grow()
      people = people.filter((p) => p.id !== id)
      pictures = pictures.filter((x) => x.id !== id)
    },
    /** RYT-258: a chapter names its episode: the row appears, or takes the chapter's title. */
    nameEpisode(number: number, title: string, playedOn: string | null) {
      const current = episodes.find((e) => e.number === number)
      episodes = [
        ...episodes.filter((e) => e !== current),
        current
          ? { ...current, title }
          : { id: crypto.randomUUID(), number, title, played_on: playedOn, revision: 1 },
      ].sort((a, b) => a.number - b.number)
    },
    uploads: () => uploads,
    async install(page: Page) {
      await page.route('https://rytta-test.supabase.co/storage/v1/object/**', async (route) => {
        const url = new URL(route.request().url())
        const path = decodeURIComponent(url.pathname)
        const json = (data: unknown, status = 200) =>
          route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
        if (path.includes('/object/sign/chronicle-pictures')) {
          const sign = (name: string) =>
            `/object/public-test/chronicle/${encodeURIComponent(name)}.svg?token=fixture`
          const paths = (route.request().postDataJSON() as { paths?: string[] } | null)?.paths
          return json(
            Array.isArray(paths)
              ? paths.map((name) => ({ path: name, signedURL: sign(name), error: null }))
              : { signedURL: sign(path.split('/object/sign/chronicle-pictures/')[1]!) },
          )
        }
        if (path.includes('/object/public-test/chronicle/')) {
          const name = decodeURIComponent(
            path.split('/object/public-test/chronicle/')[1]!.replace(/\.svg$/, ''),
          )
          const pic = pictures.find((x) => name.includes(x.id))
          const thumb = name.includes('/thumb.')
          const scale = thumb ? 480 / Math.max(pic?.width ?? 480, pic?.height ?? 480) : 0.25
          return route.fulfill({
            status: 200,
            contentType: 'image/svg+xml',
            body: svgFor(
              name.split('/').at(-2) ?? name,
              Math.round((pic?.width ?? 640) * scale),
              Math.round((pic?.height ?? 480) * scale),
            ),
          })
        }
        if (path.includes('/object/chronicle-pictures')) {
          if (route.request().method() === 'DELETE') return json([])
          if (failUploads > 0) {
            failUploads -= 1
            return json(
              { statusCode: '500', error: 'Upload failed', message: 'Upload failed' },
              500,
            )
          }
          const name = path.split('/object/chronicle-pictures/')[1]!
          uploads.push(name)
          return json({ Key: `chronicle-pictures/${name}` })
        }
        return route.fallback()
      })
      await page.route(
        /\/rest\/v1\/rpc\/(get_chronicle_album|add_chronicle_picture|save_chronicle_picture|remove_chronicle_picture|save_chronicle_album|delete_chronicle_album|set_chronicle_portrait)$/,
        async (route) => {
          const method = new URL(route.request().url()).pathname.split('/').at(-1)!
          const body = (route.request().postDataJSON() ?? {}) as Json
          calls.push({ method, body })
          const respond = (data: unknown, status = 200) =>
            route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
          if (method === 'get_chronicle_album')
            return respond({
              dm,
              revision: revisions.length,
              albums,
              pictures: pictures.filter((x) => dm || !x.dm_only).map(pictureJson),
            })
          if (method === 'add_chronicle_picture') {
            const payload = body.payload as Json
            const saved = picture(String(body.target_picture), {
              ...(payload as Partial<Picture>),
              created_at: now(),
              updated_at: now(),
              created_by: me,
              updated_by: me,
            })
            pictures = [...pictures.filter((x) => x.id !== saved.id), saved]
            return respond(pictureJson(saved))
          }
          if (method === 'save_chronicle_picture') {
            const current = pictures.find((x) => x.id === body.target_picture)!
            if (current.removed_at) return respond({ message: 'Removed' }, 400)
            const saved = {
              ...current,
              ...(body.payload as Partial<Picture>),
              revision: current.revision + 1,
              updated_at: now(),
              updated_by: me,
            }
            pictures = pictures.map((x) => (x.id === saved.id ? saved : x))
            return respond(pictureJson(saved))
          }
          if (method === 'remove_chronicle_picture') {
            const current = pictures.find((x) => x.id === body.target_picture)!
            const saved = {
              ...current,
              removed_at: body.removed ? now() : null,
              revision: current.revision + 1,
            }
            pictures = pictures.map((x) => (x.id === saved.id ? saved : x))
            return respond(pictureJson(saved))
          }
          if (method === 'save_chronicle_album') {
            const name = String(body.name).trim()
            if (
              albums.some(
                (a) => a.id !== body.target_album && a.name.toLowerCase() === name.toLowerCase(),
              )
            )
              return respond({ message: 'Album taken' }, 400)
            const current = albums.find((a) => a.id === body.target_album)
            const saved = {
              id: String(body.target_album),
              name,
              revision: (current?.revision ?? 0) + 1,
            }
            albums = [...albums.filter((a) => a.id !== saved.id), saved]
            return respond(saved)
          }
          if (method === 'delete_chronicle_album') {
            albums = albums.filter((a) => a.id !== body.target_album)
            pictures = pictures.map((x) => ({
              ...x,
              albums: x.albums.filter((a) => a !== body.target_album),
            }))
            return respond({ id: body.target_album, deleted: true })
          }
          // set_chronicle_portrait
          const who = people.find((p) => p.id === body.target_person)!
          if (body.target_picture) portraits.set(who.id, String(body.target_picture))
          else portraits.delete(who.id)
          const saved = { ...who, revision: who.revision + 1 }
          people = people.map((p) => (p.id === saved.id ? saved : p))
          return respond(personJson(saved))
        },
      )
      await page.route(
        /\/rest\/v1\/rpc\/(get_chronicles|open_chronicle_place|save_chronicle_episode|delete_chronicle_episode|rename_chronicle_group|save_chronicle_person|archive_chronicle_person|save_chronicle_note|save_chronicle_fact|delete_chronicle_fact|list_chronicle_person_history|restore_chronicle_revision)$/,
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
              episodes,
              people: [
                ...people.filter(visible).map(personJson),
                ...(options.factions?.().people ?? []),
              ],
              ...(options.factions ? { memberships: options.factions().memberships } : {}),
              ...(options.shelf === 'missing' ? {} : { shelf: shelfJson() }),
            })
          if (method === 'open_chronicle_place') {
            const place = body.place as Place
            if (!order.includes(place)) return respond({ message: 'Invalid request' }, 400)
            if (!record.has(place)) record.set(place, 'opened')
            return respond(shelfJson())
          }
          if (options.stale && method !== 'list_chronicle_person_history')
            return respond({ message: 'Stale revision' }, 400)
          if (method === 'save_chronicle_episode') {
            const id = String(body.target_episode)
            const current = episodes.find((e) => e.id === id)
            const saved = {
              ...(body.payload as { number: number; title: string; played_on: string | null }),
              id,
              revision: (current?.revision ?? 0) + 1,
            }
            episodes = current
              ? episodes.map((e) => (e.id === id ? saved : e))
              : [...episodes, saved]
            return respond(saved)
          }
          if (method === 'delete_chronicle_episode') {
            const current = episodes.find((e) => e.id === body.target_episode)!
            if (facts.some((f) => f.from_episode === current.number))
              return respond({ message: 'Episode in use' }, 400)
            episodes = episodes.filter((e) => e.id !== current.id)
            return respond({ id: current.id, deleted: true })
          }
          if (method === 'rename_chronicle_group') {
            const field = body.field as 'place' | 'faction'
            const only = body.only_people as string[] | null
            const moved = people.filter(
              (p) => p[field] === body.from_name && (!only || only.includes(p.id)),
            )
            for (const p of moved) savePerson(p.id, { [field]: String(body.to_name) })
            return respond({
              people: moved.map((p) => personJson(people.find((x) => x.id === p.id)!)),
            })
          }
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
