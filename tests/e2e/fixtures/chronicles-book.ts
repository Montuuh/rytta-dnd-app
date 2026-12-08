import type { Page } from '@playwright/test'
import { dmId, playerId } from './identity.ts'
import { andyId, celiaId, towerId } from './chronicles.ts'

// RYT-216 and RYT-217 SDK contract fixture: the book as its RPCs return it. The pen, versions, ordering and
// authorization rules are verified in tests/database/chronicles-book.test.ts; this fixture keeps
// just enough of them for the screens.
type Json = Record<string, unknown>
type Author = { id: string; name: string | null } | null
type Doc = { type: 'doc'; content: Json[] }
type Chapter = {
  id: string
  position: number
  episode: number | null
  title: string
  summary: string
  cover_id: string | null
  body: Doc
  revision: number
  writer: Author
  writer_since: string | null
  writer_seen_at: string | null
  request: { by: Author; at: string } | null
  authors: Author[]
  created_at: string
  updated_at: string
  updated_by: Author
}
type Part = { id: string; title: string; position: number; revision: number; updated_at: string }
type Version = {
  id: number
  action: 'write' | 'restore'
  restored_from: number | null
  title: string
  episode: number | null
  summary: string
  body: Doc
  author: Author
  created_at: string
  updated_at: string
}

export const dm: Author = { id: dmId, name: 'montufo' }
export const player: Author = { id: playerId, name: 'pina' }
export const vera: Author = { id: '10000000-0000-4000-8000-0000000000f1', name: 'Dani' }
export const firstChapterId = '75000000-0000-4000-8000-000000000001'
export const secondChapterId = '75000000-0000-4000-8000-000000000002'
export const thirdChapterId = '75000000-0000-4000-8000-000000000003'
export const partId = '76000000-0000-4000-8000-000000000001'
// RYT-217: the map fixture's open plot and Andy's milestone at episode 9.
export const gullPlotId = '79000000-0000-4000-8000-000000000001'
export const andyMilestoneId = '71000000-0000-4000-8000-000000000009'
export const noteIds = {
  shared: '7a000000-0000-4000-8000-000000000001',
  secret: '7a000000-0000-4000-8000-000000000002',
  orphan: '7a000000-0000-4000-8000-000000000003',
  page: '7a000000-0000-4000-8000-000000000004',
}
type Note = {
  id: string
  chapter_id: string
  block_id: string
  place_index: number
  place: 'margin' | 'page'
  colour: 'yellow' | 'pink' | 'blue' | 'green'
  body: string
  dm_only: boolean
  revision: number
  created_by: Author
  updated_by: Author
  created_at: string
  updated_at: string
}
const at = '2026-11-28T23:30:00Z'

const p = (id: string, ...content: Json[]): Json => ({ type: 'paragraph', attrs: { id }, content })
const text = (value: string, marks?: string[]): Json =>
  marks
    ? { type: 'text', text: value, marks: marks.map((type) => ({ type })) }
    : { type: 'text', text: value }
const mention = (id: string): Json => ({ type: 'mention', attrs: { id } })

const towerBody = (blocks = false): Doc => ({
  type: 'doc',
  content: [
    p(
      'tower001',
      text('La torre de Varn amaneció envuelta en una niebla que olía a sal. '),
      mention(andyId),
      text(' subió el primero, con la espada desnuda y el mapa de '),
      mention(celiaId),
      text(' doblado en el cinto.'),
    ),
    ...(blocks
      ? [
          {
            type: 'dialogue',
            attrs: { id: 'tower101', person: celiaId },
            content: [text('Firmad, y la torre será vuestra.')],
          },
          {
            type: 'letter',
            attrs: { id: 'tower102', heading: 'Carta sellada con cera negra', signature: 'C.' },
            content: [p('tower103', text('Lo que más queréis ya es mío.'))],
          },
          { type: 'prophecy', attrs: { id: 'tower104', plot: gullPlotId, card: 'La Torre' } },
          {
            type: 'roll',
            attrs: {
              id: 'tower105',
              die: 20,
              result: 20,
              natural: 20,
              check: 'Atletismo',
              person: andyId,
            },
            content: [text('Si fallaba, caía al mar.')],
          },
          { type: 'milestone', attrs: { id: 'tower106', fact: andyMilestoneId } },
        ]
      : []),
    {
      type: 'picture',
      attrs: { id: 'tower002', layout: 'beside', pictures: [towerId], caption: null, side: null },
    },
    p(
      'tower003',
      text('Arriba no había nadie. Solo un trono vacío, '),
      text('todavía caliente', ['italic']),
      text(
        ', y una carta sellada con cera negra que nadie se atrevió a abrir hasta que el sol estuvo alto y las gaviotas volvieron al puerto.',
      ),
    ),
    { type: 'asterism', attrs: { id: 'tower004' } },
    {
      type: 'blockquote',
      attrs: { id: 'tower005' },
      content: [p('tower006', text('«El contrato se paga con lo que más se quiere.»'))],
    },
    p('tower007', text('Esa noche nadie durmió en la posada.')),
    ...(blocks ? [{ type: 'chapterThreads', attrs: { id: 'tower108' } }] : []),
  ],
})

export function bookServer(
  options: {
    dm?: boolean
    empty?: boolean
    writer?: Author
    /** The album fixture's pictures, so covers and figures resolve. */
    pictures?: () => Json[]
    /** RYT-217: the tower chapter with special blocks and notes. */
    blocks?: boolean
  } = {},
) {
  const isDm = options.dm ?? false
  const me = isDm ? dm : player
  const calls: { method: string; body: Json }[] = []
  let orderRevision = 1
  let parts: Part[] = options.empty
    ? []
    : [{ id: partId, title: 'La torre', position: 2, revision: 1, updated_at: at }]
  const chapter = (id: string, over: Partial<Chapter>): Chapter => ({
    id,
    position: 1,
    episode: null,
    title: '',
    summary: '',
    cover_id: null,
    body: { type: 'doc', content: [] },
    revision: 1,
    writer: null,
    writer_since: null,
    writer_seen_at: null,
    request: null,
    authors: [player],
    created_at: at,
    updated_at: at,
    updated_by: player,
    ...over,
  })
  let removed: { chapter: Chapter; at: string }[] = []
  let chapters: Chapter[] = options.empty
    ? []
    : [
        chapter(firstChapterId, {
          position: 1,
          episode: 7,
          title: 'El puerto gris',
          body: { type: 'doc', content: [p('port0001', text('Llegamos con la marea baja.'))] },
        }),
        chapter(secondChapterId, {
          position: 3,
          episode: 8,
          title: 'El Leviatán',
          summary: 'Cruzamos el mar y algo nos siguió.',
          body: { type: 'doc', content: [p('levi0001', text('El agua estaba negra.'))] },
        }),
        chapter(thirdChapterId, {
          position: 4,
          episode: 9,
          title: 'La torre de Varn',
          summary: 'Subimos a la torre y encontramos el trono vacío.',
          cover_id: towerId,
          body: towerBody(options.blocks),
          revision: 3,
          authors: [player, dm],
          writer: options.writer ?? null,
          writer_since: options.writer ? new Date().toISOString() : null,
          writer_seen_at: options.writer ? new Date().toISOString() : null,
        }),
      ]
  const note = (id: string, over: Partial<Note>): Note => ({
    id,
    chapter_id: thirdChapterId,
    block_id: 'tower001',
    place_index: 0,
    place: 'margin',
    colour: 'yellow',
    body: '',
    dm_only: false,
    revision: 1,
    created_by: player,
    updated_by: player,
    created_at: at,
    updated_at: at,
    ...over,
  })
  let notes: Note[] = options.blocks
    ? [
        note(noteIds.shared, { body: '¿Quién dobló el mapa? Celia nunca suelta nada.' }),
        note(noteIds.secret, {
          block_id: 'tower003',
          place_index: 7,
          colour: 'pink',
          body: 'El trono está caliente porque Celia acaba de irse.',
          dm_only: true,
          created_by: dm,
          updated_by: dm,
        }),
        note(noteIds.orphan, {
          block_id: 'gone0001',
          place_index: 9,
          colour: 'blue',
          body: 'Aquí iba lo de las gaviotas.',
          created_by: vera,
          updated_by: vera,
        }),
        note(noteIds.page, {
          block_id: 'tower007',
          place_index: 10,
          place: 'page',
          body: 'La posada es de la Mano: Gobta los vigila.',
          dm_only: true,
          created_by: dm,
          updated_by: dm,
        }),
      ]
    : []
  const versions = new Map<string, Version[]>()
  const version = (c: Chapter, action: Version['action'], from: number | null, author = me) => {
    const list = versions.get(c.id) ?? []
    const stamp = new Date().toISOString()
    list.unshift({
      id: (list[0]?.id ?? 0) + 1,
      action,
      restored_from: from,
      title: c.title,
      episode: c.episode,
      summary: c.summary,
      body: structuredClone(c.body),
      author,
      created_at: stamp,
      updated_at: stamp,
    })
    versions.set(c.id, list)
  }
  if (!options.empty) {
    const third = chapters.find((c) => c.id === thirdChapterId)!
    const older = {
      ...third,
      body: {
        type: 'doc' as const,
        content: towerBody(options.blocks).content.slice(0, options.blocks ? 8 : 3),
      },
    }
    older.body.content[options.blocks ? 7 : 2] = p(
      'tower003',
      text('Arriba no había nadie. Solo un trono vacío.'),
    )
    version(older, 'write', null, player)
    versions.get(thirdChapterId)![0]!.updated_at = '2026-11-28T22:10:00Z'
    version(third, 'write', null, dm)
    versions.get(thirdChapterId)![0]!.updated_at = '2026-11-28T23:30:00Z'
  }

  const pictureIds = (doc: Doc) =>
    doc.content.flatMap((block) =>
      block.type === 'picture' ? ((block.attrs as { pictures: string[] }).pictures ?? []) : [],
    )
  const chapterJson = (c: Chapter, pictures: Json[]) => {
    const { cover_id, body: _body, ...rest } = c
    return { ...rest, cover: (pictures.find((x) => x.id === cover_id) as Json | undefined) ?? null }
  }
  const book = (pictures: Json[]) => ({
    dm: isDm,
    now: new Date().toISOString(),
    order_revision: orderRevision,
    parts,
    chapters: chapters.map((c) => chapterJson(c, pictures)),
  })

  return {
    calls,
    chapters: () => chapters,
    /** RYT-218: a draft the session close made, with its author holding no pen. */
    addChapter(id: string, over: Partial<Chapter>) {
      const created = chapter(id, {
        position:
          Math.max(0, ...chapters.map((c) => c.position), ...parts.map((x) => x.position)) + 1,
        authors: [me],
        updated_by: me,
        ...over,
      })
      chapters = [...chapters, created]
      orderRevision += 1
      return chapterJson(created, options.pictures?.() ?? [])
    },
    parts: () => parts,
    notes: () => notes,
    async install(page: Page) {
      await page.route(
        /\/rest\/v1\/rpc\/(get_chronicle_book|get_chronicle_chapter|create_chronicle_chapter|save_chronicle_chapter|set_chronicle_pen|save_chronicle_part|delete_chronicle_part|delete_chronicle_chapter|list_chronicle_removed_chapters|restore_chronicle_chapter|order_chronicle_book|list_chronicle_chapter_versions|get_chronicle_chapter_version|restore_chronicle_chapter_version|save_chronicle_book_note|delete_chronicle_book_note)$/,
        async (route) => {
          const method = new URL(route.request().url()).pathname.split('/').at(-1)!
          const body = (route.request().postDataJSON() ?? {}) as Json
          calls.push({ method, body })
          const respond = (data: unknown, status = 200) =>
            route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
          const refuse = (message: string) => respond({ message }, 400)
          const pictures = (options.pictures?.() ?? []).filter((x) => isDm || !x.dm_only)
          const pick = (id: unknown) => chapters.find((c) => c.id === id)
          const now = () => new Date().toISOString()
          if (method === 'get_chronicle_book') return respond(book(pictures))
          if (method === 'get_chronicle_chapter') {
            const c = pick(body.target_chapter)
            if (!c) return refuse('Unavailable')
            const used = new Set([...pictureIds(c.body), c.cover_id])
            const mine = notes.filter((n) => n.chapter_id === c.id)
            return respond({
              ...chapterJson(c, pictures),
              now: now(),
              body: c.body,
              pictures: pictures.filter((x) => used.has(String(x.id))),
              // A Player receives no DM note at all, not even a gap.
              notes: mine.filter((n) => !n.dm_only),
              dm_notes: isDm ? mine.filter((n) => n.dm_only) : [],
            })
          }
          if (method === 'save_chronicle_book_note') {
            const payload = body.payload as Json
            if (payload.dm_only && !isDm) return refuse('Forbidden')
            const current = notes.find((n) => n.id === body.target_note)
            if (current && current.dm_only && !isDm) return refuse('Unavailable')
            if (current && current.revision !== body.expected_revision)
              return refuse('Stale revision')
            const c = pick(payload.chapter_id)
            if (
              !c?.body.content.some((b) => (b.attrs as Json | undefined)?.id === payload.block_id)
            )
              return refuse('Invalid')
            // Hiding a shared note gives it a new id, so a Player cannot tell it from a deleted one.
            const id =
              current && !current.dm_only && payload.dm_only
                ? crypto.randomUUID()
                : String(body.target_note)
            const saved: Note = {
              ...(current ?? note(id, { created_by: me, created_at: now() })),
              id,
              chapter_id: String(payload.chapter_id),
              block_id: String(payload.block_id),
              place_index: Number(payload.place_index),
              place: payload.place as Note['place'],
              colour: payload.colour as Note['colour'],
              body: String(payload.body),
              dm_only: Boolean(payload.dm_only),
              revision: (current?.revision ?? 0) + 1,
              updated_by: me,
              updated_at: now(),
            }
            notes = [...notes.filter((n) => n.id !== current?.id), saved]
            return respond(saved)
          }
          if (method === 'delete_chronicle_book_note') {
            const current = notes.find((n) => n.id === body.target_note)
            if (!current || (current.dm_only && !isDm)) return refuse('Unavailable')
            if (current.revision !== body.expected_revision) return refuse('Stale revision')
            notes = notes.filter((n) => n.id !== current.id)
            return respond(current)
          }
          if (method === 'create_chronicle_chapter') {
            const payload = body.payload as Json
            const created = chapter(String(body.target_chapter), {
              position:
                Math.max(0, ...chapters.map((c) => c.position), ...parts.map((x) => x.position)) +
                1,
              episode: (payload.episode as number | null) ?? null,
              title: String(payload.title ?? ''),
              authors: [me],
              writer: me,
              writer_since: now(),
              writer_seen_at: now(),
              updated_by: me,
            })
            chapters = [...chapters, created]
            return respond(chapterJson(created, pictures))
          }
          if (method === 'save_chronicle_chapter') {
            const c = pick(body.target_chapter)
            if (!c) return refuse('Unavailable')
            if (c.writer?.id !== me?.id) return refuse('Pen taken')
            if (c.revision !== body.expected_revision) return refuse('Stale revision')
            const payload = body.payload as Json
            const saved: Chapter = {
              ...c,
              episode: (payload.episode as number | null) ?? null,
              title: String(payload.title ?? ''),
              summary: String(payload.summary ?? ''),
              cover_id: (payload.cover_id as string | null) ?? null,
              body: payload.body as Doc,
              revision: c.revision + 1,
              writer_seen_at: now(),
              updated_at: now(),
              updated_by: me,
              authors: c.authors.some((a) => a?.id === me?.id) ? c.authors : [...c.authors, me],
            }
            chapters = chapters.map((x) => (x.id === c.id ? saved : x))
            version(saved, 'write', null)
            return respond(chapterJson(saved, pictures))
          }
          if (method === 'set_chronicle_pen') {
            const c = pick(body.target_chapter)!
            let next = c
            if (body.action === 'take') {
              if (c.writer && c.writer.id !== me?.id && !isDm) return refuse('Pen taken')
              next = { ...c, writer: me, writer_since: now(), writer_seen_at: now(), request: null }
            } else if (body.action === 'request') next = { ...c, request: { by: me, at: now() } }
            else if (body.action === 'release')
              next = { ...c, writer: null, writer_since: null, writer_seen_at: null, request: null }
            else next = { ...c, request: null, writer_seen_at: now() }
            chapters = chapters.map((x) => (x.id === c.id ? next : x))
            return respond({ ...chapterJson(next, pictures), now: now() })
          }
          if (method === 'save_chronicle_part') {
            const payload = body.payload as Json
            const current = parts.find((x) => x.id === body.target_part)
            let saved: Part
            if (current)
              saved = { ...current, title: String(payload.title), revision: current.revision + 1 }
            else {
              const before = [...chapters, ...parts].find((x) => x.id === payload.before)
              const position = before ? before.position : 1_000
              for (const x of [...chapters, ...parts]) if (x.position >= position) x.position += 1
              saved = {
                id: String(body.target_part),
                title: String(payload.title),
                position,
                revision: 1,
                updated_at: now(),
              }
            }
            parts = [...parts.filter((x) => x.id !== saved.id), saved]
            orderRevision += 1
            return respond(saved)
          }
          if (method === 'delete_chronicle_part') {
            parts = parts.filter((x) => x.id !== body.target_part)
            orderRevision += 1
            return respond({ id: body.target_part, deleted: true })
          }
          if (method === 'delete_chronicle_chapter') {
            if (!isDm) return refuse('Forbidden')
            const gone = pick(body.target_chapter)
            if (gone) removed = [{ chapter: gone, at: now() }, ...removed]
            chapters = chapters.filter((x) => x.id !== body.target_chapter)
            orderRevision += 1
            return respond({ id: body.target_chapter, deleted: true })
          }
          // L2 A: a deleted chapter waits 30 days in «Quitados».
          if (method === 'list_chronicle_removed_chapters') {
            if (!isDm) return refuse('Forbidden')
            return respond(
              removed.map(({ chapter, at }) => ({
                id: chapter.id,
                title: chapter.title,
                episode: chapter.episode,
                deleted_at: at,
                deleted_by: null,
              })),
            )
          }
          if (method === 'restore_chronicle_chapter') {
            if (!isDm) return refuse('Forbidden')
            const back = removed.find((x) => x.chapter.id === body.target_chapter)
            if (!back) return refuse('Unavailable')
            removed = removed.filter((x) => x !== back)
            chapters = [...chapters, back.chapter]
            orderRevision += 1
            return respond(chapterJson(back.chapter, pictures))
          }
          if (method === 'order_chronicle_book') {
            if (body.expected_order !== orderRevision) return refuse('Stale revision')
            const ids = body.entries as string[]
            const at = new Map(ids.map((id, i) => [id, i + 1]))
            chapters = chapters.map((c) => ({ ...c, position: at.get(c.id) ?? c.position }))
            parts = parts.map((x) => ({ ...x, position: at.get(x.id) ?? x.position }))
            orderRevision += 1
            return respond(book(pictures))
          }
          if (method === 'list_chronicle_chapter_versions')
            return respond(
              (versions.get(String(body.target_chapter)) ?? []).map(
                ({ body: _b, episode: _e, summary: _s, ...rest }) => rest,
              ),
            )
          const list = versions.get(String(body.target_chapter)) ?? []
          const found = list.find((v) => v.id === body.target_version)
          if (!found) return refuse('Unavailable')
          if (method === 'get_chronicle_chapter_version') {
            const used = new Set(pictureIds(found.body))
            return respond({ ...found, pictures: pictures.filter((x) => used.has(String(x.id))) })
          }
          // restore_chronicle_chapter_version
          const c = pick(body.target_chapter)!
          if (c.writer && c.writer.id !== me?.id) return refuse('Pen taken')
          if (c.revision !== body.expected_revision) return refuse('Stale revision')
          const restored: Chapter = {
            ...c,
            title: found.title,
            summary: found.summary,
            episode: found.episode,
            body: structuredClone(found.body),
            revision: c.revision + 1,
            updated_at: now(),
            updated_by: me,
          }
          chapters = chapters.map((x) => (x.id === c.id ? restored : x))
          version(restored, 'restore', found.id)
          return respond(chapterJson(restored, pictures))
        },
      )
    },
  }
}
