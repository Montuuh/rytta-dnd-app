import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  note,
  openShows,
  picture,
  schemas,
  what,
  type Row,
  type Schema,
  type ShowsDb,
  type Table,
} from './table-shows-fixture.ts'

// RYT-266: the two things that must never fail. Whoever was not chosen cannot tell that something was
// shown, and nothing a Player receives holds a name that the DM did not write for them.
let db: ShowsDb
beforeAll(async () => {
  db = await openShows()
}, 300_000)
afterAll(() => db.db.close())

/** Moments of the answer itself, which move alone. */
const clocks = new Set(['now', 'generated_at', 'exported_at', 'server_time', 'age'])
const still = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(still)
  if (value === null || typeof value !== 'object' || value instanceof Date) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, clocks.has(key) ? null : still(inner)]),
  )
}
const answer = async (sql: string, args: unknown[]) => {
  try {
    return still((await db.db.query(sql, args)).rows)
  } catch (error) {
    const { message, code } = error as { message: string; code?: string }
    return { message, code }
  }
}

type Reader = { name: string; types: string[] }
const readers = new Map<Schema, Reader[]>()
const tables = new Map<Schema, string[]>()
/** Every read a Player can call with a campaign or with nothing, and every table they can select. */
async function surface(s: Schema) {
  if (!readers.has(s)) {
    readers.set(
      s,
      await db.system<Reader>(
        `select p.proname name, coalesce(array(select format_type(x.t, null)
            from unnest(p.proargtypes::oid[]) with ordinality x(t, k) order by k), '{}') types
           from pg_proc p where p.pronamespace = to_regnamespace($1) and p.provolatile <> 'v'
            and p.prokind = 'f' and has_function_privilege('authenticated', p.oid, 'execute')
          order by 1, 2`,
        [s],
      ),
    )
    tables.set(
      s,
      (
        await db.system<{ name: string }>(
          `select c.relname name from pg_class c where c.relnamespace = to_regnamespace($1)
              and c.relkind = 'r' and has_table_privilege('authenticated', c.oid, 'select') order by 1`,
          [s],
        )
      ).map((x) => x.name),
    )
  }
  return { reads: readers.get(s)!, tables: tables.get(s)! }
}
/** Everything somebody can read about a campaign, by name. */
async function world(s: Schema, c: string, who: string) {
  const { reads, tables: names } = await surface(s)
  await db.asUser(who)
  const seen: Record<string, unknown> = {}
  for (const { name, types } of reads) {
    if (types[0] !== undefined && types[0] !== 'uuid') continue
    const args = types.map((type, k) => (k === 0 ? c : type === 'integer' ? 50 : null))
    const holes = types.map((type, k) => `$${k + 1}::${type}`).join(',')
    seen[`${name}(${types.join(',')})`] = await answer(`select ${s}.${name}(${holes}) x`, args)
  }
  for (const name of names)
    seen[name] = await answer(
      `select to_jsonb(t) x from ${s}.${name} t order by to_jsonb(t)::text`,
      [],
    )
  return seen
}

describe.each(schemas)('%s: whoever was not chosen cannot tell', (s) => {
  let t: Table
  let session: string
  beforeAll(async () => {
    t = await db.table(s)
    session = await db.openLive(s, t)
    await db.asUser(t.dm)
    // An old story card on the table, which only a show for everybody may take away.
    const card = await db.scalar<{ id: string }>(
      `select ${s}.save_tabletop_card($1,null,$2,$3) result`,
      [t.c, JSON.stringify({ title: 'El faro', body: 'Sin luz' }), randomUUID()],
    )
    await db.scalar(`select ${s}.set_tabletop_live($1,$2,$3) result`, [
      t.c,
      JSON.stringify({ card_id: card.id }),
      randomUUID(),
    ])
  }, 60_000)

  it('reads the whole surface, the new functions included', async () => {
    const seen = await world(s, t.c, t.ilse)
    const names = Object.keys(seen)
    expect(names.length).toBeGreaterThan(60)
    for (const name of [
      'get_my_shows()',
      'get_table_show(uuid)',
      'get_dm_shows(uuid)',
      'list_shown(uuid,timestamp with time zone,integer)',
      'get_tabletop(uuid,uuid,boolean)',
      'export_my_data()',
      'get_chronicles(uuid)',
      'show_signals',
      'tabletop_live',
      'campaign_members',
    ])
      expect(names).toContain(name)
    // The reading is worth something: it does not change by itself, and does with what she may see.
    expect(await world(s, t.c, t.ilse)).toEqual(seen)
    expect(JSON.stringify(seen)).toContain('Sin luz')
  })

  it.each(['nothing', 'one for her and Bruna', 'one for everybody'])(
    'with %s on her phone, nothing of hers moves in the whole life of one for Bruna',
    async (held) => {
      await db.asUser(t.dm)
      await db.rpc.stop(s, t.c)
      if (held === 'one for her and Bruna') await db.show(s, t, note('Para dos'), [t.bruna, t.ilse])
      if (held === 'one for everybody') await db.show(s, t, note('Para todos'))
      const holding = held === 'nothing' ? 0 : 1
      expect(await db.sees(s, t.ilse)).toHaveLength(holding)
      const before = await world(s, t.c, t.ilse)
      const heard = await db.signals(s, t.c, t.ilse)
      const same = async (moment: string) => {
        expect(await world(s, t.c, t.ilse), moment).toEqual(before)
        expect(await db.signals(s, t.c, t.ilse), moment).toBe(heard)
      }

      const file = await db.upload(s, t.c, t.dm)
      await same('prepared')
      const secret = await db.show(s, t, picture(file, { label: 'Ahogado' }), [t.bruna])
      await same('shown')
      await db.asUser(t.ilse)
      expect(await db.authorize([file.full_path, file.thumb_path])).toEqual([false, false])
      // The same refusal as for one that does not exist, to the letter.
      const mark = `select ${s}.mark_show($1,$2)`
      expect(await answer(mark, [secret, false])).toEqual(await answer(mark, [randomUUID(), false]))
      expect(await answer(mark, [secret, null])).toEqual(await answer(mark, [randomUUID(), null]))
      expect(await answer(mark, [secret, false])).toMatchObject({ message: 'Forbidden' })
      await db.asUser(t.bruna)
      await db.rpc.mark(s, secret)
      await db.rpc.mark(s, secret, true)
      await same('opened and closed')
      await db.show(s, t, note('Otra'), [t.bruna])
      await same('replaced')
      await db.asUser(t.dm)
      const again = await db.show(s, t, { again: secret }, [t.bruna], false)
      await same('shown again')
      await db.asUser(t.dm)
      await db.rpc.stop(s, t.c, again)
      await same('stopped')
      await db.asUser(t.dm)
      await db.rpc.remove(s, t.c, secret)
      await same('removed')
      expect(await db.sees(s, t.ilse)).toHaveLength(holding)
    },
    60_000,
  )

  it('nor does whoever is absent, or outside, learn of one for everybody', async () => {
    await db.asUser(t.dm)
    await db.rpc.stop(s, t.c)
    await db.scalar(`select ${s}.set_tabletop_live($1,$2,$3) result`, [
      t.c,
      JSON.stringify({ card_id: null }),
      randomUUID(),
    ])
    await db.absent(s, t, t.characters.Sael!, true)
    const before = [await world(s, t.c, t.sael), await world(s, t.c, t.outsider)]
    const heard = await db.signals(s, t.c, t.sael)
    const shown = await db.show(s, t, note('Para quien esté'))
    expect(await db.sees(s, t.bruna)).toHaveLength(1)
    const after = [await world(s, t.c, t.sael), await world(s, t.c, t.outsider)]
    expect(after).toEqual(before)
    expect(await db.signals(s, t.c, t.sael)).toBe(heard)
    await db.asUser(t.dm)
    await db.rpc.stop(s, t.c, shown)
    expect(await db.signals(s, t.c, t.sael)).toBe(heard)
    await db.absent(s, t, t.characters.Sael!, false)
  })

  it('the Álbum of a chronicle that nobody has opened is there for whoever keeps something, and only for them', async () => {
    const fresh = await db.table(s)
    const before = await world(s, fresh.c, fresh.ilse)
    const id = await db.show(s, fresh, note(), [fresh.bruna])
    expect((await db.shelf(s, fresh.c, fresh.bruna)).places).toEqual(['album'])
    expect((await db.shelf(s, fresh.c, fresh.ilse)).places).toEqual([])
    expect(await world(s, fresh.c, fresh.ilse)).toEqual(before)
    await db.asUser(fresh.dm)
    await db.rpc.remove(s, fresh.c, id)
    expect(await world(s, fresh.c, fresh.ilse)).toEqual(before)
  })

  it('writes nothing where the whole table looks', async () => {
    const state = () =>
      db.system(
        `select (select jsonb_agg(to_jsonb(x)) from ${s}.tabletop_live x where campaign_id = $1) live,
            (select jsonb_agg(to_jsonb(x)) from ${s}.chronicle_signals x where campaign_id = $1) chronicle,
            (select count(*)::int from ${s}.news_signals x where campaign_id = $1) news,
            (select count(*)::int from ${s}.campaign_events x where campaign_id = $1) events,
            (select to_jsonb(x) from ${s}.campaigns x where id = $1) campaign,
            (select to_jsonb(x) from ${s}.chronicle_sessions x where id = $2) session`,
        [t.c, session],
      )
    const before = await state()
    const shown = await db.show(s, t, note(), [t.bruna])
    await db.asUser(t.dm)
    await db.rpc.stop(s, t.c, shown)
    expect(await state()).toEqual(before)
  })
})

describe.each(schemas)('%s: no name the DM did not write for them', (s) => {
  const secret = /ahogado/i
  const shape = new RegExp(`^${s}/[0-9a-f-]{36}/[0-9a-f-]{36}/(full|thumb)[.]webp$`)
  it('neither the label, nor an account, nor who has opened it', async () => {
    const t = await db.table(s)
    await db.named(s, t.dm, `olga_${s}`)
    const file = await db.upload(s, t.c, t.dm)
    const hidden = { label: 'Ahogado' }
    const things = [
      picture(file, hidden),
      what('card', { title: 'El faro', body: 'Sin luz' }, { ...hidden, ...file }),
      what('poster', { title: 'Se busca' }, hidden),
      what('letter', { body: 'Venid' }, hidden),
      what('note', { body: 'Venid' }, hidden),
    ]
    for (const thing of things)
      for (const people of [null, [t.bruna, t.ilse]]) {
        const id = await db.show(s, t, thing, people)
        await db.asUser(t.ilse)
        await db.rpc.mark(s, id)
        await db.asUser(t.bruna)
        const [mine] = await db.rpc.mine(s)
        const answers = [mine, await db.rpc.table(s, t.c), await db.rpc.shown(s, t.c)]
        const text = JSON.stringify(answers)
        expect(text).not.toMatch(secret)
        for (const account of [t.dm, t.bruna, t.ilse, t.sael]) expect(text).not.toContain(account)
        for (const word of ['label', 'shown_by', 'user_id', 'people', 'opened_at'])
          expect(text).not.toContain(`"${word}"`)
        expect(mine).toMatchObject({
          by: `olga_${s}`,
          for_all: people === null,
          others: people ? ['Ilse'] : [],
          more: 0,
          opened: false,
        })
        if (mine!.picture)
          for (const path of [mine!.picture.full_path, mine!.picture.thumb_path])
            expect(path).toMatch(shape)
        // Nor anywhere else that Bruna can read.
        expect(JSON.stringify(await world(s, t.c, t.bruna))).not.toMatch(secret)
        // The DM does have it.
        await db.asUser(t.dm)
        expect((await db.rpc.dm(s, t.c)).live[0]!.label).toBe('Ahogado')
        expect((await db.rpc.table(s, t.c)) ?? {}).not.toHaveProperty('label')
      }
  }, 60_000)

  it('the DM is a username or nothing: never an email, nor an administrator', async () => {
    const t = await db.table(s)
    await db.show(s, t, note())
    expect((await db.sees(s, t.bruna))[0]!.by).toBeNull()
    const admin = await db.user('admin')
    await db.named(s, admin, `rytta_${s}`)
    await db.system(
      `insert into ${s === 'pre' ? 'pre_private' : 'private'}.super_admins(user_id) values ($1)`,
      [admin],
    )
    await db.asUser(admin)
    await db.db.query(`select ${s}.admin_enter_campaign($1)`, [t.c])
    await db.rpc.show(s, t.c, note('Del equipo'))
    const [mine] = await db.sees(s, t.bruna)
    expect(mine).toMatchObject({ by: null, content: { body: 'Del equipo' } })
  })
})

it('no tool of the assistants names what is shown', () => {
  const names = ['show_to_table', 'stop_showing', 'remove_shown', 'get_dm_shows', 'get_my_shows']
  const more = ['mark_show', 'get_table_show', 'list_shown', 'table_shows', 'show_signals']
  for (const folder of ['_shared/mcp', '_shared/ai'])
    for (const file of readdirSync(`supabase/functions/${folder}`, { recursive: true }))
      if (String(file).endsWith('.ts')) {
        const text = readFileSync(`supabase/functions/${folder}/${String(file)}`, 'utf8')
        for (const name of [...names, ...more]) expect(text).not.toContain(name)
      }
})
export type { Row }
