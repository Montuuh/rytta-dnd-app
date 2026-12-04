import type { Page } from '@playwright/test'
import { dmId, playerId } from './identity.ts'
import { andyId, celiaId, towerId } from './chronicles.ts'

// RYT-216 SDK contract fixture: the book as its RPCs return it. The pen, versions, ordering and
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
const at = '2026-11-28T23:30:00Z'

const p = (id: string, ...content: Json[]): Json => ({ type: 'paragraph', attrs: { id }, content })
const text = (value: string, marks?: string[]): Json =>
  marks
    ? { type: 'text', text: value, marks: marks.map((type) => ({ type })) }
    : { type: 'text', text: value }
const mention = (id: string): Json => ({ type: 'mention', attrs: { id } })

const towerBody = (): Doc => ({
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
  ],
})

export function bookServer(
  options: {
    dm?: boolean
    empty?: boolean
    writer?: Author
    /** The album fixture's pictures, so covers and figures resolve. */
    pictures?: () => Json[]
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
          body: towerBody(),
          revision: 3,
          authors: [player, dm],
          writer: options.writer ?? null,
          writer_since: options.writer ? new Date().toISOString() : null,
          writer_seen_at: options.writer ? new Date().toISOString() : null,
        }),
      ]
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
      body: { type: 'doc' as const, content: towerBody().content.slice(0, 3) },
    }
    older.body.content[2] = p('tower003', text('Arriba no había nadie. Solo un trono vacío.'))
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
    parts: () => parts,
    async install(page: Page) {
      await page.route(
        /\/rest\/v1\/rpc\/(get_chronicle_book|get_chronicle_chapter|create_chronicle_chapter|save_chronicle_chapter|set_chronicle_pen|save_chronicle_part|delete_chronicle_part|delete_chronicle_chapter|order_chronicle_book|list_chronicle_chapter_versions|get_chronicle_chapter_version|restore_chronicle_chapter_version)$/,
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
            return respond({
              ...chapterJson(c, pictures),
              now: now(),
              body: c.body,
              pictures: pictures.filter((x) => used.has(String(x.id))),
            })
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
            chapters = chapters.filter((x) => x.id !== body.target_chapter)
            orderRevision += 1
            return respond({ id: body.target_chapter, deleted: true })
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
