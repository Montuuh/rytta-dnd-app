import type { Page } from '@playwright/test'
import { andyId, celiaId, towerId } from './chronicles.ts'
import { dm, player, type bookServer } from './chronicles-book.ts'

// RYT-218 SDK contract fixture: live notes as their RPCs return them. Idempotency, the session's
// episode, DM-only hiding and the one-draft close are verified in
// tests/database/chronicles-live.test.ts; this fixture keeps just enough of them for the screens.
type Json = Record<string, unknown>
type Author = { id: string; name: string | null } | null
type Note = {
  id: string
  session_id: string
  kind: 'text' | 'milestone' | 'picture'
  body: string
  person_id: string | null
  fact_id: string | null
  picture_id: string | null
  dm_only: boolean
  noted_at: string
  created_by: Author
  created_at: string
}
type Session = {
  id: string
  episode: number
  opened_at: string
  opened_by: Author
  closed_at: string | null
  closed_by: Author
  chapter_id: string | null
}

export const sessionId = '7b000000-0000-4000-8000-000000000001'
export const liveNoteIds = {
  arrival: '7c000000-0000-4000-8000-000000000001',
  picture: '7c000000-0000-4000-8000-000000000002',
  milestone: '7c000000-0000-4000-8000-000000000003',
  secret: '7c000000-0000-4000-8000-000000000004',
  ship: '7c000000-0000-4000-8000-000000000005',
}

const today = (hour: number, minute: number) => {
  const d = new Date()
  d.setHours(hour, minute, 0, 0)
  return d.toISOString()
}

export function liveServer(
  options: {
    dm?: boolean
    /** An open session with notes by the table. */
    open?: boolean
    book?: ReturnType<typeof bookServer>
    /** The album fixture's pictures, for picture notes. */
    pictures?: () => Json[]
    /** The cast fixture, which holds the facts a milestone note writes. */
    cast?: {
      addFact(personId: string, over: Json): unknown
      removeFact(id: string): void
    }
    /** RYT-258: this many closes are done by the server and never heard by the page. */
    lostCloses?: number
  } = {},
) {
  const isDm = options.dm ?? false
  const me = isDm ? dm : player
  const calls: { method: string; body: Json }[] = []
  const nextEpisode = () =>
    options.book ? Math.max(0, ...options.book.chapters().map((c) => c.episode ?? 0)) + 1 : 10
  let lost = options.lostCloses ?? 0
  let sessions = options.open ? 1 : 0
  let session: Session | null = options.open
    ? {
        id: sessionId,
        episode: nextEpisode(),
        opened_at: today(21, 4),
        opened_by: dm,
        closed_at: null,
        closed_by: null,
        chapter_id: null,
      }
    : null
  const note = (id: string, over: Partial<Note>): Note => ({
    id,
    session_id: sessionId,
    kind: 'text',
    body: '',
    person_id: null,
    fact_id: null,
    picture_id: null,
    dm_only: false,
    noted_at: today(21, 10),
    created_by: player,
    created_at: today(21, 10),
    ...over,
  })
  let notes: Note[] = options.open
    ? [
        note(liveNoteIds.arrival, {
          body: `@{${celiaId}} nos esperaba en el muelle, como si supiera que llegábamos.`,
          noted_at: today(21, 12),
        }),
        note(liveNoteIds.picture, {
          kind: 'picture',
          body: 'La torre desde el muelle',
          picture_id: towerId,
          noted_at: today(21, 30),
        }),
        note(liveNoteIds.milestone, {
          kind: 'milestone',
          body: 'Jura vengar a Elenor',
          person_id: andyId,
          fact_id: '7d000000-0000-4000-8000-000000000001',
          created_by: dm,
          noted_at: today(21, 47),
        }),
        note(liveNoteIds.secret, {
          body: `@{${celiaId}} mintió sobre el barco; lo sabrán en el episodio 11.`,
          dm_only: true,
          created_by: dm,
          noted_at: today(22, 5),
        }),
        note(liveNoteIds.ship, {
          body: 'El barco del contrabandista ya no está en el puerto.',
          noted_at: today(22, 20),
        }),
      ]
    : []
  const closed: { chapter: string; notes: Note[]; session: Session }[] = []
  const milestoneFact = (n: Note) =>
    n.kind === 'milestone' && n.person_id && n.fact_id
      ? options.cast?.addFact(n.person_id, {
          id: n.fact_id,
          kind: 'milestone',
          status: null,
          body: n.body,
          from_episode: session?.episode ?? nextEpisode(),
          dm_only: n.dm_only,
        })
      : null
  notes.forEach(milestoneFact)

  const pictureOf = (id: string | null) =>
    id ? ((options.pictures?.() ?? []).find((x) => x.id === id) ?? null) : null
  const noteJson = (n: Note) => {
    const { picture_id, ...rest } = n
    return { ...rest, picture: pictureOf(picture_id) }
  }
  const visible = (list: Note[]) =>
    list.filter((n) => isDm || !n.dm_only).sort((a, b) => a.noted_at.localeCompare(b.noted_at))

  return {
    calls,
    notes: () => notes,
    session: () => session,
    async install(page: Page) {
      await page.route(
        /\/rest\/v1\/rpc\/(get_chronicle_live|get_chronicle_session_notes|add_chronicle_live_note|delete_chronicle_live_note|close_chronicle_session)$/,
        async (route) => {
          const method = new URL(route.request().url()).pathname.split('/').at(-1)!
          const body = (route.request().postDataJSON() ?? {}) as Json
          calls.push({ method, body })
          const respond = (data: unknown, status = 200) =>
            route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) })
          const refuse = (message: string) => respond({ message }, 400)
          const now = new Date().toISOString()
          if (method === 'get_chronicle_live')
            return respond({
              now,
              dm: isDm,
              next_episode: nextEpisode(),
              session,
              notes: session ? visible(notes).map(noteJson) : [],
            })
          if (method === 'get_chronicle_session_notes') {
            const done = closed.find((c) => c.chapter === body.target_chapter)
            if (!done) return respond({ session: null, notes: [] })
            return respond({ session: done.session, notes: visible(done.notes).map(noteJson) })
          }
          if (method === 'add_chronicle_live_note') {
            const payload = body.payload as Json
            if (payload.dm_only && !isDm) return refuse('Forbidden')
            const existing = notes.find((n) => n.id === body.target_note)
            if (existing) return respond({ note: noteJson(existing), session })
            if (!session)
              session = {
                // Another session after the first one closed.
                id: sessions++ ? crypto.randomUUID() : sessionId,
                episode: nextEpisode(),
                opened_at: String(payload.noted_at),
                opened_by: me,
                closed_at: null,
                closed_by: null,
                chapter_id: null,
              }
            const added = note(String(body.target_note), {
              session_id: session.id,
              kind: payload.kind as Note['kind'],
              body: String(payload.body),
              person_id: (payload.person_id as string | null) ?? null,
              fact_id: (payload.fact_id as string | null) ?? null,
              picture_id: (payload.picture_id as string | null) ?? null,
              dm_only: Boolean(payload.dm_only),
              noted_at: String(payload.noted_at),
              created_by: me,
              created_at: now,
            })
            notes = [...notes, added]
            milestoneFact(added)
            return respond({ note: noteJson(added), session })
          }
          if (method === 'delete_chronicle_live_note') {
            const current = notes.find((n) => n.id === body.target_note)
            if (!current) return respond({ id: body.target_note, deleted: true })
            if (current.dm_only && !isDm) return refuse('Unavailable')
            if (!isDm && current.created_by?.id !== me?.id) return refuse('Forbidden')
            notes = notes.filter((n) => n.id !== current.id)
            if (current.fact_id) options.cast?.removeFact(current.fact_id)
            return respond({ id: current.id, deleted: true })
          }
          // close_chronicle_session
          if (!isDm) return refuse('Forbidden')
          const before = closed.find((c) => c.session.id === body.target_session)
          if (before)
            return respond({
              session: before.session,
              chapter: options.book?.read(before.chapter) ?? null,
            })
          if (!session) return refuse('Unavailable')
          const payload = body.payload as Json
          // RYT-258: the episode's only chapter is filled while it has no body, no session made it
          // and nobody else is writing it; a title or summary the DM did not see is never replaced.
          const same = (options.book?.chapters() ?? []).filter(
            (c) => c.episode === Number(payload.episode),
          )
          const told = same.length === 1 ? same[0]! : null
          const summary = String(payload.summary ?? '')
          const title = String(payload.title ?? '')
          const brings = payload.summary != null
          const seen = (payload.summary_revision as number | null | undefined) ?? null
          const writing =
            told?.writer &&
            told.writer.id !== me?.id &&
            Date.now() - Date.parse(told.writer_seen_at ?? '') < 120_000
          const fold =
            told !== null &&
            told.body.content.length === 0 &&
            !writing &&
            !closed.some((c) => c.chapter === told.id)
          if (
            told &&
            ((seen !== null && told.revision !== seen) ||
              (fold &&
                seen === null &&
                brings &&
                ((told.summary && summary && summary !== told.summary) ||
                  (told.title && title && title !== told.title))))
          )
            return refuse('Stale revision')
          const skip = new Set((payload.skip as string[] | null) ?? [])
          const kept = notes.filter((n) => !skip.has(n.id))
          const content = kept
            .filter((n) => !n.dm_only)
            .map((n) => {
              const id = `n${n.id.replace(/-/g, '')}`
              if (n.kind === 'picture')
                return {
                  type: 'picture',
                  attrs: { id, layout: 'full', pictures: [n.picture_id], caption: n.body || null },
                }
              if (n.kind === 'milestone')
                return { type: 'milestone', attrs: { id, fact: n.fact_id } }
              const parts = n.body.split(/@\{([0-9a-f-]{36})\}/)
              return {
                type: 'paragraph',
                attrs: { id },
                content: parts.flatMap((part, i): Json[] =>
                  i % 2
                    ? [{ type: 'mention', attrs: { id: part } }]
                    : part
                      ? [{ type: 'text', text: part }]
                      : [],
                ),
              }
            })
          const target = fold ? told.id : String(body.target_chapter)
          const shares = summary !== '' && payload.share !== false
          if (fold)
            options.book!.saveAs(me, target, {
              title: told.title !== '' && (title === '' || !brings) ? told.title : title,
              summary: summary === '' ? told.summary : summary,
              body: content.length ? { type: 'doc', content } : told.body,
              shared_at: shares ? now : null,
              writer: null,
            })
          else
            options.book?.addChapter(target, {
              episode: Number(payload.episode),
              title,
              summary,
              body: { type: 'doc', content },
              revision: 1,
              created_at: now,
              shared_at: shares ? now : null,
            })
          session = {
            ...session,
            episode: Number(payload.episode),
            closed_at: now,
            closed_by: me,
            chapter_id: target,
          }
          closed.push({ chapter: target, notes: kept, session })
          const result = { session, chapter: options.book?.read(target) ?? null }
          session = null
          notes = []
          if (lost > 0) {
            lost -= 1
            return route.abort()
          }
          return respond(result)
        },
      )
    },
  }
}
