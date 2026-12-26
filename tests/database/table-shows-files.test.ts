import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  bucket,
  newFile,
  note,
  openShows,
  picture,
  priv,
  schemas,
  type File,
  type Schema,
  type ShowsDb,
  type Table,
} from './table-shows-fixture.ts'

// RYT-266: the files of what the DM shows. R2 is not here: what the media Worker asks is.
let db: ShowsDb
beforeAll(async () => {
  db = await openShows()
}, 300_000)
afterAll(() => db.db.close())

const both = (file: File) => [file.full_path, file.thumb_path]
const may = async (who: string, names: string[], action = 'read') => {
  await db.asUser(who)
  return db.authorize(names, action)
}
const yes = [true, true]
const no = [false, false]
const quota = (s: Schema, name: string, max: number) =>
  db.system(`update ${priv(s)}.quota_limits set max_count = $2 where quota = $1`, [name, max])

describe.each(schemas)('%s: who reads, writes and deletes', (s) => {
  let t: Table
  let other: Table
  beforeAll(async () => {
    t = await db.table(s)
    other = await db.table(s)
  }, 60_000)

  it('nobody reads one that has not been shown, and only the DM writes and deletes it', async () => {
    const file = await db.upload(s, t.c, t.dm)
    const fresh = newFile(s, t.c)
    for (const who of [t.dm, t.bruna, t.outsider, other.dm]) {
      const dm = who === t.dm
      expect(await may(who, both(file))).toEqual(no)
      expect(await may(who, both(fresh), 'write')).toEqual([dm, dm])
      expect(await may(who, both(file), 'delete')).toEqual([dm, dm])
      if (!dm) expect(await db.record(fresh.full_path)).toBe(false)
      if (!dm) expect(await db.forget(both(file))).toEqual([])
    }
    await db.asRole('anon')
    await expect(db.authorize(both(file))).rejects.toThrow(/permission denied|Forbidden/)
    await db.asUser(t.dm)
    expect((await db.forget(both(file))).sort()).toEqual(both(file).sort())
  })

  it('while it is shown: whoever has it, and the DM; not whoever was not chosen, knowing the path', async () => {
    const file = await db.upload(s, t.c, t.dm)
    const id = await db.show(s, t, picture(file), [t.bruna], false)
    expect(await may(t.bruna, both(file))).toEqual(yes)
    expect(await may(t.dm, both(file))).toEqual(yes)
    for (const who of [t.ilse, t.outsider, other.dm, other.bruna]) {
      expect(await may(who, both(file))).toEqual(no)
      // The same no as for one that does not exist.
      expect(await may(who, both(newFile(s, t.c)))).toEqual(no)
    }
    // Named by a show, nobody replaces or deletes it: not even who brought it.
    for (const who of [t.dm, t.bruna]) {
      expect(await may(who, both(file), 'write')).toEqual(no)
      expect(await may(who, both(file), 'delete')).toEqual(no)
      expect(await db.forget(both(file))).toEqual([])
      expect(await db.record(file.full_path)).toBe(false)
    }
    await db.absent(s, t, t.characters.Bruna!, true)
    expect(await may(t.bruna, both(file))).toEqual(no)
    await db.absent(s, t, t.characters.Bruna!, false)
    expect(await may(t.bruna, both(file))).toEqual(yes)
    await db.asUser(t.dm)
    await db.rpc.stop(s, t.c, id)
    expect(await may(t.bruna, both(file))).toEqual(no)
    expect(await may(t.dm, both(file))).toEqual(yes)
  })

  it('what is kept: with the chronicle on, also when it is over, replaced or they are absent', async () => {
    const file = await db.upload(s, t.c, t.dm)
    const id = await db.show(s, t, picture(file), [t.bruna, t.ilse])
    await db.show(s, t, note(), [t.bruna, t.ilse])
    await db.absent(s, t, t.characters.Ilse!, true)
    for (const who of [t.bruna, t.ilse]) expect(await may(who, both(file))).toEqual(yes)
    expect(await may(t.sael, both(file))).toEqual(no)
    await db.modules(s, t.c, t.dm, ['party'])
    expect(await may(t.bruna, both(file))).toEqual(no)
    // Live, it reaches also who has no chronicle.
    const now = await db.upload(s, t.c, t.dm)
    await db.show(s, t, picture(now))
    expect(await may(t.bruna, both(now))).toEqual(yes)
    await db.modules(s, t.c, t.dm, db.everyModule)
    expect(await may(t.bruna, both(file))).toEqual(yes)
    await db.absent(s, t, t.characters.Ilse!, false)
    await db.role(s, t.c, t.dm, t.ilse, null)
    expect(await may(t.ilse, both(file))).toEqual(no)
    await db.asUser(t.dm)
    await db.rpc.remove(s, t.c, id)
    for (const who of [t.bruna, t.dm]) expect(await may(who, both(file))).toEqual(no)
  })

  it('one for everybody is still read by whoever got something of their own, for their table screen', async () => {
    const t = await db.table(s)
    const file = await db.upload(s, t.c, t.dm)
    const all = await db.show(s, t, picture(file), null, false)
    await db.show(s, t, note(), [t.ilse])
    expect(await may(t.ilse, both(file))).toEqual(yes)
    await db.absent(s, t, t.characters.Ilse!, true)
    expect(await may(t.ilse, both(file))).toEqual(no)
    await db.absent(s, t, t.characters.Ilse!, false)
    expect(await may(t.outsider, both(file))).toEqual(no)
    await db.asUser(t.dm)
    await db.rpc.stop(s, t.c, all)
    expect(await may(t.ilse, both(file))).toEqual(no)
  })

  it('one file of two shows is read by whoever has either', async () => {
    const file = await db.upload(s, t.c, t.dm)
    const first = await db.show(s, t, picture(file), [t.bruna], false)
    await db.show(s, t, { again: first }, [t.sael], false)
    expect(await may(t.bruna, both(file))).toEqual(yes)
    expect(await may(t.sael, both(file))).toEqual(yes)
    await db.asUser(t.dm)
    await db.rpc.remove(s, t.c, first)
    expect(await may(t.bruna, both(file))).toEqual(no)
    expect(await may(t.sael, both(file))).toEqual(yes)
  })

  it('an administrator with access is a DM; an AI app is nobody', async () => {
    const file = await db.upload(s, t.c, t.dm)
    await db.show(s, t, picture(file))
    const admin = await db.user('admin')
    await db.system(`insert into ${priv(s)}.super_admins(user_id) values ($1)`, [admin])
    expect(await may(admin, both(file))).toEqual(no)
    await db.db.query(`select ${s}.admin_enter_campaign($1)`, [t.c])
    expect(await may(admin, both(file))).toEqual(yes)
    expect(await may(admin, both(newFile(s, t.c)), 'write')).toEqual(yes)
    for (const who of [t.dm, t.bruna]) {
      await db.asUser(who, { client_id: randomUUID() })
      expect(await db.authorize(both(file))).toEqual(no)
      expect(await db.authorize(both(newFile(s, t.c)), 'write')).toEqual(no)
    }
  })

  it('only canonical paths, of the environment they name', async () => {
    const [a, b] = [randomUUID(), randomUUID()]
    await db.asUser(t.dm)
    for (const path of [
      `${s}/${t.c}/${a}/full.gif`,
      `${s}/${t.c}/${a}/ahogado.webp`,
      `${s}/${t.c}/${a}/full.webp.webp`,
      `${s}/${t.c.toUpperCase()}/${a}/full.webp`,
      `${s}/${t.c}/${a.toUpperCase()}/full.webp`,
      `${s}/${t.c}/${a}/${b}/full.webp`,
      `${s}/${t.c}/full.webp`,
      `${s}/${t.c}/../${a}/full.webp`,
      `${s === 'pre' ? 'public' : 'pre'}/${t.c}/${a}/full.webp`,
      `other/${t.c}/${a}/full.webp`,
    ])
      expect(await db.authorize([path], 'write'), path).toEqual([false])
    expect(await db.authorize([`${s}/${t.c}/${a}/full.webp`], 'write')).toEqual([true])
    expect(await db.authorize([`${s}/${t.c}/${a}/full.webp`], 'list')).toEqual([false])
  })
})

describe.each(schemas)('%s: how much', (s) => {
  it('images only, up to 4 MB', async () => {
    const t = await db.table(s)
    await db.asUser(t.dm)
    const { full_path } = newFile(s, t.c)
    expect(await db.record(full_path, 4_194_305)).toBe(false)
    expect(await db.record(full_path, 0)).toBe(false)
    for (const type of ['image/gif', 'audio/mpeg', 'text/html'])
      expect(await db.record(full_path, 1000, type)).toBe(false)
    expect(await db.record(full_path, 4_194_304)).toBe(true)
    expect(await db.record(full_path, 1000)).toBe(false)
    for (const type of ['image/png', 'image/jpeg'])
      expect(await db.record(newFile(s, t.c).full_path, 1000, type)).toBe(true)
  })

  it('a limit of its own, which is not that of the other pictures, and the total of the owner', async () => {
    const t = await db.table(s)
    const album = () => `${s}/${t.c}/${randomUUID()}/full.webp`
    const write = async (of?: string) => {
      await db.asUser(t.dm)
      return (await db.authorize([album()], 'write', of))[0]
    }
    await db.asUser(t.dm)
    expect(await db.record(newFile(s, t.c).full_path, 2_000_000)).toBe(true)
    try {
      await quota(s, 'shown_mb_per_campaign', 1)
      expect(await write()).toBe(false)
      expect(await write('chronicle-pictures')).toBe(true)
      await quota(s, 'shown_mb_per_campaign', 512)
      // Full of the others, there is still room here.
      await quota(s, 'media_mb_per_campaign', 0)
      await quota(s, 'media_per_campaign', 0)
      expect(await write()).toBe(true)
      await quota(s, 'media_mb_per_owner', 1)
      expect([await write(), await write('chronicle-pictures')]).toEqual([false, false])
    } finally {
      await quota(s, 'shown_mb_per_campaign', 512)
      await db.system(
        `update ${priv(s)}.quota_limits q set max_count = 100000 where quota in
          ('media_mb_per_campaign', 'media_per_campaign', 'media_mb_per_owner')`,
      )
    }
    expect(await write()).toBe(true)
  })
})

describe('the hourly purge', () => {
  const day = (names: string[], hours: number) =>
    db.system(
      `update media.objects set created_at = now() - make_interval(hours => $2) where name = any($1)`,
      [names, hours],
    )
  it.each(schemas)(
    '%s: what no show names a day after it was copied, and nothing else',
    async (s) => {
      const t = await db.table(s)
      const [used, spare, fresh, removed] = [
        await db.upload(s, t.c, t.dm),
        await db.upload(s, t.c, t.dm),
        await db.upload(s, t.c, t.dm),
        await db.upload(s, t.c, t.dm),
      ]
      await db.show(s, t, picture(used), null, false)
      const gone = await db.show(s, t, picture(removed))
      await db.asUser(t.dm)
      await db.rpc.stop(s, t.c)
      await db.rpc.remove(s, t.c, gone)
      for (const file of [used, spare, removed]) await day(both(file), 25)
      await day(both(fresh), 23)
      const swept = await db.expired()
      expect(new Set(swept.map((x) => x.name))).toEqual(new Set([...both(spare), ...both(removed)]))
      expect(new Set(swept.map((x) => x.bucket))).toEqual(new Set([bucket]))
      expect(await db.expired()).toEqual([])
      expect(await may(t.dm, both(used))).toEqual(yes)
      // A campaign that goes leaves its files to the purge.
      await db.system(`delete from ${s}.character_events where campaign_id = $1`, [t.c])
      await db.system(`delete from ${s}.campaigns where id = $1`, [t.c])
      expect(new Set((await db.expired()).map((x) => x.name))).toEqual(new Set(both(used)))
    },
  )

  it('a PRE show never takes a production file away, nor the reverse', async () => {
    const t = await db.table('public')
    const file = await db.upload('public', t.c, t.dm)
    await day(both(file), 48)
    // As a copy of production in PRE would: it names the file and does not keep it.
    const p = await db.table('pre')
    await db.system(
      `insert into pre_private.table_shows(campaign_id, kind, content, full_path, width, height, for_all, keep)
        values ($1, 'picture', '{}', $2, 10, 10, true, true)`,
      [p.c, file.full_path],
    )
    expect(new Set((await db.expired()).map((x) => x.name))).toEqual(new Set(both(file)))
  })

  it('hands out a hundred at most, and only to the Worker', async () => {
    const t = await db.table('public')
    await db.system(
      `insert into media.objects(bucket_id, name, created_at, stored_at)
        select 'shown-pictures', 'public/' || $1 || '/' || gen_random_uuid() || '/full.webp',
          now() - interval '2 days', now() from generate_series(1, 130)`,
      [t.c],
    )
    expect(await db.expired()).toHaveLength(100)
    expect(await db.expired()).toHaveLength(30)
    await db.asRole('anon')
    await expect(db.db.query('select public.media_expired(100)')).rejects.toThrow('Forbidden')
    await db.asUser(t.dm)
    await expect(db.db.query('select public.media_expired(100)')).rejects.toThrow(
      /permission denied/,
    )
  })
})
