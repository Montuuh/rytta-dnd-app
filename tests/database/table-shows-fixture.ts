import { randomUUID } from 'node:crypto'
import type {
  DmShowsAnswer,
  MyShowRow,
  MyShowsAnswer,
  ShownPageAnswer,
  ShowKind,
  ShowWhat,
  TableShowRow,
} from '../../src/shared/api/show-functions.ts'
import { openNotices, priv, sqlOf, type Row, type Schema } from './notices-fixture.ts'

// RYT-266: what the suites of what the DM shows share. The database is the one of the notice suites, where
// PRE was copied before these files, so both schemas receive their DDL.
export const files = {
  shows: '20270303120000_table_shows.sql',
  storage: '20270303130000_table_shows_files.sql',
  notices: '20270303140000_table_shows_notices.sql',
  account: '20270303150000_table_shows_account_data.sql',
  shelf: '20270303160000_table_shows_shelf.sql',
}
export const schemas = ['public', 'pre'] as const
export { priv, sqlOf, type Row, type Schema }

export const bucket = 'shown-pictures'
export const what = (kind: ShowKind, content: Record<string, string>, over: Row = {}) =>
  ({
    kind,
    content,
    label: '',
    full_path: null,
    thumb_path: null,
    width: null,
    height: null,
    ...over,
  }) as ShowWhat
export const note = (body = 'Venid al faro') => what('note', { body })
export type File = { full_path: string; thumb_path: string; width: number; height: number }
export const picture = (file: Row, over: Row = {}, content: Record<string, string> = {}) =>
  what('picture', content, { ...file, ...over })
export const newFile = (s: Schema, c: string): File => {
  const place = `${s}/${c}/${randomUUID()}`
  return {
    full_path: `${place}/full.webp`,
    thumb_path: `${place}/thumb.webp`,
    width: 1024,
    height: 768,
  }
}

export async function openShows() {
  const n = await openNotices()
  const { db, asUser, scalar, system, value } = n
  const workerKey = randomUUID() + randomUUID()
  await system(
    "insert into media.worker_keys(hash) values (encode(sha256(convert_to($1, 'UTF8')), 'hex'))",
    [workerKey],
  )
  const headers = (value: Row) =>
    db.query("select set_config('request.headers', $1, false)", [JSON.stringify(value)])
  /** As the media Worker calls it for whoever is acting. */
  async function worker<T>(sql: string, args: unknown[]) {
    await headers({ 'x-media-worker': workerKey })
    try {
      return await scalar<T>(sql, args)
    } finally {
      await headers({})
    }
  }
  const authorize = (names: string[], action = 'read', of = bucket) =>
    scalar<boolean[]>('select public.media_authorize($1,$2,$3) result', [of, names, action])
  const record = (name: string, size = 300_000, type = 'image/webp', of = bucket) =>
    worker<boolean>('select public.media_record($1,$2,$3,$4) result', [of, name, size, type])
  const forget = (names: string[]) =>
    worker<string[]>('select public.media_forget($1,$2) result', [bucket, names])
  const expired = async () => {
    await n.asRole('anon')
    return worker<{ bucket: string; name: string }[]>('select public.media_expired(100) result', [])
  }
  /** The two files of a picture, as the Worker leaves them once copied. */
  async function upload(s: Schema, c: string, who: string) {
    const file = newFile(s, c)
    await asUser(who)
    for (const name of [file.full_path, file.thumb_path])
      if (!(await record(name))) throw new Error('not recorded')
    await system('update media.objects set stored_at = now() where name = any($1)', [
      [file.full_path, file.thumb_path],
    ])
    await asUser(who)
    return file
  }

  const rpc = {
    show: (
      s: Schema,
      c: string,
      thing: unknown,
      people: string[] | null = null,
      keep: boolean | null = true,
      key: string | null = randomUUID(),
    ) =>
      scalar<DmShowsAnswer>(`select ${s}.show_to_table($1,$2,$3,$4,$5) result`, [
        c,
        JSON.stringify(thing),
        people,
        keep,
        key,
      ]),
    stop: (s: Schema, c: string, show: string | null = null) =>
      db.query(`select ${s}.stop_showing($1,$2)`, [c, show]),
    remove: (s: Schema, c: string, show: string) =>
      db.query(`select ${s}.remove_shown($1,$2)`, [c, show]),
    dm: (s: Schema, c: string) => scalar<DmShowsAnswer>(`select ${s}.get_dm_shows($1) result`, [c]),
    mine: async (s: Schema) =>
      (await scalar<MyShowsAnswer>(`select ${s}.get_my_shows() result`)).shows,
    mark: (s: Schema, show: string, closed = false) =>
      db.query(`select ${s}.mark_show($1,$2)`, [show, closed]),
    table: (s: Schema, c: string) =>
      scalar<TableShowRow | null>(`select ${s}.get_table_show($1) result`, [c]),
    shown: (s: Schema, c: string, before: string | null = null, rows = 60) =>
      scalar<ShownPageAnswer>(`select ${s}.list_shown($1,$2,$3) result`, [c, before, rows]),
  }
  /** The DM shows it; answers its id. */
  const show = async (
    s: Schema,
    t: { c: string; dm: string },
    thing: unknown,
    people: string[] | null = null,
    keep = true,
  ) => {
    await asUser(t.dm)
    return (await rpc.show(s, t.c, thing, people, keep)).live[0]!.id
  }
  const sees = async (s: Schema, who: string): Promise<MyShowRow[]> => {
    await asUser(who)
    return rpc.mine(s)
  }
  const named = async (s: Schema, who: string, username: string) => {
    await asUser(who)
    await scalar(`select ${s}.set_my_username($1) result`, [username])
  }
  const absent = async (
    s: Schema,
    t: { c: string; dm: string },
    character: string,
    away: boolean,
  ) => {
    await asUser(t.dm)
    await scalar(`select ${s}.set_character_absent($1,$2,$3) result`, [t.c, character, away])
  }
  /** As if it had been shown that long ago. */
  const age = (s: Schema, show: string, interval: string) =>
    system(
      `update ${priv(s)}.table_shows set created_at = created_at - $2::interval,
          ended_at = ended_at - $2::interval where id = $1`,
      [show, interval],
    )
  /** The places of Crónicas that somebody finds, with its first steps. */
  const shelf = async (s: Schema, c: string, who: string) => {
    await asUser(who)
    return (
      await scalar<{ shelf: { existing: boolean; steps: unknown; places: string[] } }>(
        `select ${s}.get_chronicles($1) result`,
        [c],
      )
    ).shelf
  }
  /** How many signals somebody has had in a campaign. */
  const signals = (s: Schema, c: string, who: string) =>
    value<number>(
      `select coalesce(sum(revision), 0)::int result from ${s}.show_signals
        where campaign_id = $1 and user_id = $2`,
      [c, who],
    )
  const openLive = async (s: Schema, t: { c: string; dm: string }) => {
    await asUser(t.dm)
    return (
      await scalar<{ session: { id: string } }>(
        `select ${s}.open_chronicle_session($1,$2) result`,
        [t.c, randomUUID()],
      )
    ).session.id
  }
  const closeLive = async (
    s: Schema,
    t: { c: string; dm: string },
    session: string,
    title = '',
  ) => {
    await asUser(t.dm)
    await db.query(`select ${s}.close_chronicle_session($1,$2,$3,$4)`, [
      t.c,
      session,
      randomUUID(),
      JSON.stringify({ episode: 9, title, skip: [] }),
    ])
  }
  const everyModule = ['party', 'inventory', 'combat', 'tabletop', 'chronicles', 'shops', 'quests']
  /** Koka's table, with usernames and every module on for Players. */
  async function table(s: Schema) {
    const t = await n.table(s)
    await n.modules(s, t.c, t.dm, everyModule)
    return t
  }
  return {
    ...n,
    workerKey,
    headers,
    worker,
    authorize,
    record,
    forget,
    expired,
    upload,
    rpc,
    show,
    sees,
    named,
    absent,
    age,
    shelf,
    signals,
    openLive,
    closeLive,
    everyModule,
    table,
  }
}
export type ShowsDb = Awaited<ReturnType<typeof openShows>>
export type Table = Awaited<ReturnType<ShowsDb['table']>>
