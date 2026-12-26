import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ShowKind } from '../../src/shared/api/show-functions.ts'
import {
  dmShowsSchema,
  myShowsSchema,
  shownPageSchema,
  tableShowSchema,
} from '../../src/features/showing/domain/shows.ts'
import {
  files,
  newFile,
  note,
  openShows,
  picture,
  priv,
  schemas,
  sqlOf,
  what,
  type Row,
  type Schema,
  type ShowsDb,
  type Table,
} from './table-shows-fixture.ts'

// RYT-266: what the DM shows. That whoever was not chosen cannot tell, and the names, are in
// table-shows-secrecy.test.ts.
let db: ShowsDb
beforeAll(async () => {
  db = await openShows()
}, 300_000)
afterAll(() => db.db.close())

const bodies = async (s: Schema, who: string) =>
  (await db.sees(s, who)).map((x) => (x.content as { body: string }).body)
const dmSees = async (s: Schema, t: Table) => {
  await db.asUser(t.dm)
  return db.rpc.dm(s, t.c)
}
const people = async (s: Schema, show: string) =>
  db.system<{ user_id: string; opened: boolean; closed: boolean; gone: boolean }>(
    `select user_id, opened_at is not null opened, closed_at is not null closed, over_at is not null gone
       from ${priv(s)}.table_show_people where show_id = $1 order by user_id`,
    [show],
  )
const ended = (s: Schema, show: string) =>
  db.value<boolean>(
    `select ended_at is not null result from ${priv(s)}.table_shows where id = $1`,
    [show],
  )
const everything = (c: string, id: string): [string, unknown[]][] => [
  ['show_to_table($1,$2,$3,$4,$5)', [c, JSON.stringify(note()), null, true, randomUUID()]],
  ['stop_showing($1,$2)', [c, null]],
  ['remove_shown($1,$2)', [c, id]],
  ['get_dm_shows($1)', [c]],
  ['mark_show($1,$2)', [id, false]],
  ['get_table_show($1)', [c]],
  ['list_shown($1,$2,$3)', [c, null, 60]],
]

describe.each(schemas)('%s: who may', (s) => {
  let t: Table
  let other: Table
  let shown: string
  beforeAll(async () => {
    t = await db.table(s)
    other = await db.table(s)
    shown = await db.show(s, t, note('Para Bruna'), [t.bruna])
  }, 60_000)
  const refused = async (
    calls: [string, unknown[]][],
    pattern: RegExp | string = /^Forbidden$/,
  ) => {
    for (const [call, args] of calls)
      await expect(db.db.query(`select ${s}.${call}`, args), call).rejects.toThrow(pattern)
  }

  it('anon runs nothing and nobody touches the tables', async () => {
    await db.asRole('anon')
    await refused([...everything(t.c, shown), ['get_my_shows()', []]], /permission denied/)
    const priced = `select r.rolname, x.name from (values ('${priv(s)}.table_shows'), ('${priv(s)}.table_show_people')) x(name)
      cross join pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role')
        and has_table_privilege(r.rolname, x.name, 'select, insert, update, delete, truncate, references, trigger')`
    expect(await db.system(priced)).toEqual([])
    for (const who of [t.bruna, t.dm]) {
      await db.asUser(who)
      for (const table of ['table_shows', 'table_show_people'])
        await expect(db.db.query(`select * from ${priv(s)}.${table}`)).rejects.toThrow(
          /permission denied/,
        )
      for (const write of [
        `update ${s}.show_signals set revision = 9`,
        `delete from ${s}.show_signals`,
        `insert into ${s}.show_signals(user_id, campaign_id) values ('${who}', '${t.c}')`,
      ])
        await expect(db.db.query(write)).rejects.toThrow(/permission denied/)
    }
  })

  it('an outsider, a removed member and the DM of another campaign get the same nothing', async () => {
    const gone = await db.user('gone')
    await db.join(s, t.c, t.dm, gone)
    await db.show(s, t, note('Para quien se va'), [gone])
    await db.role(s, t.c, t.dm, gone, null)
    for (const who of [t.outsider, gone, other.dm, other.bruna]) {
      await db.asUser(who)
      await refused(everything(t.c, shown))
      // To the letter as a campaign that does not exist.
      await refused(everything(randomUUID(), randomUUID()))
      expect(await db.rpc.mine(s)).toEqual([])
    }
  })

  it('a Player only has their own', async () => {
    for (const who of [t.bruna, t.ilse]) {
      await db.asUser(who)
      await refused(everything(t.c, shown).slice(0, 4))
    }
    expect(await bodies(s, t.bruna)).toEqual(['Para Bruna'])
    await db.rpc.mark(s, shown)
    expect(await db.rpc.table(s, t.c)).toBeNull()
    expect((await db.rpc.shown(s, t.c)).items.map((x) => x.id)).toEqual([shown])
    expect(await bodies(s, t.ilse)).toEqual([])
    expect(await db.rpc.table(s, t.c)).toBeNull()
    expect(await db.rpc.shown(s, t.c)).toEqual({ items: [], next_before: null })
    await refused([['mark_show($1,$2)', [shown, false]]])
  })

  it('the DM has the tools and is never shown anything; one for some is not on their table screen', async () => {
    expect((await dmSees(s, t)).live.map((x) => x.id)).toEqual([shown])
    expect(await db.rpc.mine(s)).toEqual([])
    expect(await db.rpc.table(s, t.c)).toBeNull()
    await refused([['mark_show($1,$2)', [shown, false]]])
    // Nor does the DM of one campaign reach what is in another: it answers as one that is not there.
    const theirs = await db.show(s, other, note('De la otra'))
    await db.asUser(t.dm)
    await refused([['get_dm_shows($1)', [other.c]]])
    await db.rpc.stop(s, t.c, theirs)
    await db.rpc.remove(s, t.c, theirs)
    await db.rpc.remove(s, t.c, randomUUID())
    await expect(db.rpc.show(s, t.c, { again: theirs })).rejects.toThrow(/^Unavailable$/)
    expect(await bodies(s, other.bruna)).toEqual(['De la otra'])
  })

  it('an administrator is nobody without access and a DM with it', async () => {
    const admin = await db.user('admin')
    await db.system(`insert into ${priv(s)}.super_admins(user_id) values ($1)`, [admin])
    await db.asUser(admin)
    await refused(everything(t.c, shown))
    await db.db.query(`select ${s}.admin_enter_campaign($1)`, [t.c])
    const mine = await db.rpc.show(s, t.c, note('Del equipo'))
    expect(mine.live[0]).toMatchObject({ for_all: true, content: { body: 'Del equipo' } })
    expect(mine.players.map((x) => x.user_id)).not.toContain(admin)
    expect(await db.rpc.table(s, t.c)).toMatchObject({ id: mine.live[0]!.id })
    expect((await db.rpc.shown(s, t.c)).items.length).toBeGreaterThan(1)
    expect(await db.rpc.mine(s)).toEqual([])
    expect((await db.db.query(`select 1 from ${s}.show_signals`)).rows).toHaveLength(1)
    await db.rpc.stop(s, t.c)
  })

  it('an AI app gets nothing, whoever connected it', async () => {
    shown = await db.show(s, t, note('Para todos'))
    for (const who of [t.dm, t.bruna]) {
      await db.asUser(who)
      expect((await db.db.query(`select 1 from ${s}.show_signals`)).rows.length).toBeGreaterThan(0)
      await db.asUser(who, { client_id: randomUUID() })
      await refused([...everything(t.c, shown), ['get_my_shows()', []]])
      expect((await db.db.query(`select 1 from ${s}.show_signals`)).rows).toEqual([])
    }
  })

  it('a signal is read by its own person only', async () => {
    for (const who of [t.dm, t.bruna, t.ilse, t.outsider]) {
      await db.asUser(who)
      const seen = (await db.db.query<{ user_id: string }>(`select user_id from ${s}.show_signals`))
        .rows
      expect(new Set(seen.map((x) => x.user_id))).toEqual(new Set(who === t.outsider ? [] : [who]))
    }
  })

  it('every function is a definer with an empty search path, and only the eight are open', async () => {
    const rows = await db.system<{
      name: string
      definer: boolean
      path: string
      open: boolean
      anon: boolean
    }>(
      `select p.proname name, p.prosecdef definer, array_to_string(p.proconfig, ',') path,
          has_function_privilege('authenticated', p.oid, 'execute') open,
          has_function_privilege('anon', p.oid, 'execute') anon
         from pg_proc p where p.pronamespace in (to_regnamespace($1), to_regnamespace($2))
          and (p.proname like '%show%' or p.proname like '%shown%' or p.proname = 'fire_tabletop_event')
          and p.proname not in ('card_shown', 'mark_news_card_shown') order by 1`,
      [s, priv(s)],
    )
    expect(rows.filter((x) => x.open).map((x) => x.name)).toEqual([
      'fire_tabletop_event',
      'get_dm_shows',
      'get_my_shows',
      'get_table_show',
      'list_shown',
      'mark_show',
      'remove_shown',
      'show_to_table',
      'stop_showing',
    ])
    expect(rows.length).toBeGreaterThan(24)
    for (const row of rows) {
      expect(row.anon, row.name).toBe(false)
      expect(row.path, row.name).toContain('search_path=""')
      if (!['show_live', 'show_base'].includes(row.name)) expect(row.definer, row.name).toBe(true)
    }
  })
})

describe.each(schemas)('%s: one thing for each person', (s) => {
  it('two shows to the same person leave the later one, and nothing of the first', async () => {
    const t = await db.table(s)
    const first = await db.show(s, t, note('Uno'), [t.bruna])
    await db.show(s, t, note('Dos'), [t.bruna])
    expect(await bodies(s, t.bruna)).toEqual(['Dos'])
    expect(await ended(s, first)).toBe(true)
    expect((await dmSees(s, t)).live).toHaveLength(1)
  })

  it('one for everybody goes on for the rest when somebody gets another', async () => {
    const t = await db.table(s)
    const all = await db.show(s, t, note('Para todos'))
    const own = await db.show(s, t, note('Para Ilse'), [t.ilse])
    expect(await bodies(s, t.ilse)).toEqual(['Para Ilse'])
    // A table screen with her account does not go blank: the whole table would see that she got something.
    expect(await db.rpc.table(s, t.c)).toMatchObject({ id: all })
    expect(await bodies(s, t.bruna)).toEqual(['Para todos'])
    expect(await db.rpc.table(s, t.c)).toMatchObject({ id: all })
    const { live } = await dmSees(s, t)
    expect(live.map((x) => [x.id, x.people.map((p) => p.user_id)])).toEqual([
      [own, [t.ilse]],
      [all, [t.bruna, t.sael]],
    ])
    // Stopping hers does not bring the other one back.
    await db.rpc.stop(s, t.c, own)
    expect(await bodies(s, t.ilse)).toEqual([])
    // Nobody is left with it, and the table screen still holds it until the next one for everybody.
    await db.show(s, t, note('A cada uno'), [t.bruna, t.ilse, t.sael])
    expect(await ended(s, all)).toBe(false)
    await db.asUser(t.dm)
    expect(await db.rpc.table(s, t.c)).toMatchObject({ id: all })
    expect((await db.rpc.dm(s, t.c)).live.at(-1)).toMatchObject({ id: all, people: [] })
    const next = await db.show(s, t, note('Otra vez todos'))
    expect((await dmSees(s, t)).live.map((x) => x.id)).toEqual([next])
    expect(await ended(s, all)).toBe(true)
  })

  it('things for different people live at once, and an absent one loses hers to one for everybody', async () => {
    const t = await db.table(s)
    await db.show(s, t, note('Para Bruna'), [t.bruna])
    await db.show(s, t, note('Para Ilse'), [t.ilse])
    expect([await bodies(s, t.bruna), await bodies(s, t.ilse)]).toEqual([
      ['Para Bruna'],
      ['Para Ilse'],
    ])
    await db.absent(s, t, t.characters.Ilse!, true)
    expect(await bodies(s, t.ilse)).toEqual([])
    // It waits for her: the DM still has it in the strip.
    expect((await dmSees(s, t)).live).toHaveLength(2)
    await db.show(s, t, note('Para todos'))
    await db.absent(s, t, t.characters.Ilse!, false)
    expect(await bodies(s, t.ilse)).toEqual(['Para todos'])
  })

  it('somebody who came later and gets one of their own does not go back to the other', async () => {
    const t = await db.table(s)
    const all = await db.show(s, t, note('Para todos'))
    const tomas = await db.user('tomas')
    await db.join(s, t.c, t.dm, tomas)
    expect(await bodies(s, tomas)).toEqual(['Para todos'])
    expect((await dmSees(s, t)).live[0]!.people).toContainEqual({
      user_id: tomas,
      state: 'waiting',
    })
    const own = await db.show(s, t, note('Para Tomas'), [tomas])
    expect(await bodies(s, tomas)).toEqual(['Para Tomas'])
    await db.asUser(t.dm)
    await db.rpc.stop(s, t.c, own)
    expect(await bodies(s, tomas)).toEqual([])
    expect((await dmSees(s, t)).live[0]!.people.map((x) => x.user_id)).not.toContain(tomas)
    expect(await ended(s, all)).toBe(false)
  })

  it('the index refuses a second open row, whoever writes it', async () => {
    const t = await db.table(s)
    await db.show(s, t, note(), [t.bruna])
    await expect(
      db.system(
        `with made as (insert into ${priv(s)}.table_shows(campaign_id, kind, content, for_all, keep)
            values ($1, 'note', '{}', false, true) returning id)
          insert into ${priv(s)}.table_show_people(show_id, campaign_id, user_id) select id, $1, $2 from made`,
        [t.c, t.bruna],
      ),
    ).rejects.toThrow(/duplicate key/)
  })

  it('one that ran out leaves its row behind and does not stand in the way', async () => {
    const t = await db.table(s)
    const old = await db.show(s, t, note('Vieja'), [t.bruna])
    await db.age(s, old, '5 hours')
    expect(await bodies(s, t.bruna)).toEqual([])
    await db.show(s, t, note('Nueva'), [t.bruna])
    expect(await bodies(s, t.bruna)).toEqual(['Nueva'])
    expect(await people(s, old)).toMatchObject([{ gone: true }])
  })

  it('the order is the one they were made in, also within the same instant', async () => {
    const t = await db.table(s)
    const first = await db.show(s, t, note('Uno'), [t.bruna])
    // As if the clock had gone back.
    await db.system(
      `update ${priv(s)}.table_shows set created_at = now() + interval '1 minute' where id = $1`,
      [first],
    )
    const second = await db.show(s, t, note('Dos'), [t.ilse])
    expect((await dmSees(s, t)).live.map((x) => x.id)).toEqual([second, first])
  })
})

describe.each(schemas)('%s: requests', (s) => {
  it('a repeated one changes nothing and answers what is live now', async () => {
    const t = await db.table(s)
    const key = randomUUID()
    await db.asUser(t.dm)
    const secret = 'La llave esta bajo el altar'
    const send = () => db.rpc.show(s, t.c, note(secret), [t.bruna, t.ilse], true, key)
    const first = await send()
    const heard = await db.signals(s, t.c, t.bruna)
    await db.asUser(t.dm)
    expect({ ...(await send()), now: null }).toEqual({ ...first, now: null })
    // The faces in another order are the same people.
    await db.rpc.show(s, t.c, note(secret), [t.ilse, t.bruna], true, key)
    expect(await db.signals(s, t.c, t.bruna)).toBe(heard)
    await db.asUser(t.dm)
    await db.rpc.stop(s, t.c)
    expect((await send()).live).toEqual([])
    // Anything else under the same id.
    for (const [thing, to, keep] of [
      [note('Otra cosa'), [t.bruna, t.ilse], true],
      [note(secret), [t.bruna], true],
      [note(secret), null, true],
      [note(secret), [], true],
      [note(secret), [t.bruna, t.ilse], false],
    ] as const)
      await expect(db.rpc.show(s, t.c, thing, to && [...to], keep, key)).rejects.toThrow(
        'Request mismatch',
      )
    await db.role(s, t.c, t.dm, t.sael, 'dm')
    await db.asUser(t.sael)
    await expect(send()).rejects.toThrow('Request mismatch')
    await db.asUser(t.dm)
    await expect(db.rpc.show(s, t.c, note(), null, true, null)).rejects.toThrow('Invalid request')
    // No text stays in the request, nor a name.
    const [kept] = await db.system<{ all: string; result: Row }>(
      `select r::text as all, r.result from ${priv(s)}.campaign_requests r where r.request_id = $1`,
      [key],
    )
    expect(kept!.all).not.toContain('altar')
    expect(kept!.result).toEqual({ id: first.live[0]!.id })
  })

  it('at most twenty a minute and a thousand in all, and a refusal ends nothing', async () => {
    const t = await db.table(s)
    const live = await db.show(s, t, note('Sigue'))
    const fill = (n: number, past: string) =>
      db.system(
        `insert into ${priv(s)}.table_shows(campaign_id, kind, content, for_all, keep, created_at, ended_at)
          select $1, 'note', '{}', true, true, now() - $3::interval - k * interval '1 ms', now() from generate_series(1, $2) k`,
        [t.c, n, past],
      )
    await fill(18, '10 seconds')
    await db.asUser(t.dm)
    await db.rpc.show(s, t.c, note('La vigésima'), [t.bruna])
    await expect(db.rpc.show(s, t.c, note('Una más'), [t.bruna])).rejects.toThrow(
      'Too many requests',
    )
    expect(await bodies(s, t.bruna)).toEqual(['La vigésima'])
    expect(await ended(s, live)).toBe(false)
    await db.system(
      `update ${priv(s)}.table_shows set created_at = created_at - interval '1 hour' where campaign_id = $1`,
      [t.c],
    )
    await fill(979, '2 days')
    await db.show(s, t, note('La milésima'), [t.bruna])
    await expect(db.rpc.show(s, t.c, note('Una más'), [t.bruna])).rejects.toThrow('Quota exceeded')
    expect(await bodies(s, t.bruna)).toEqual(['La milésima'])
  })
})

describe.each(schemas)('%s: how it ends', (s) => {
  it('when the DM stops it: one, all, and again without harm', async () => {
    const t = await db.table(s)
    const own = await db.show(s, t, note('Para Bruna'), [t.bruna])
    const other = await db.show(s, t, note('Para Ilse'), [t.ilse])
    const heard = await db.signals(s, t.c, t.bruna)
    await db.asUser(t.dm)
    await db.rpc.stop(s, t.c, own)
    expect(await db.signals(s, t.c, t.bruna)).toBe(heard + 1)
    expect([await bodies(s, t.bruna), await bodies(s, t.ilse)]).toEqual([[], ['Para Ilse']])
    await db.asUser(t.dm)
    await db.rpc.stop(s, t.c, own)
    expect(await db.signals(s, t.c, t.bruna)).toBe(heard + 1)
    await db.asUser(t.dm)
    await db.rpc.stop(s, t.c)
    expect(await ended(s, other)).toBe(true)
    expect((await dmSees(s, t)).live).toEqual([])
    await db.rpc.stop(s, t.c)
  })

  it('when either of two DMs stops it, and both hear of it', async () => {
    const t = await db.table(s)
    await db.role(s, t.c, t.dm, t.sael, 'dm')
    const id = await db.show(s, t, note())
    const heard = [await db.signals(s, t.c, t.dm), await db.signals(s, t.c, t.sael)]
    expect(heard).toEqual([1, 1])
    await db.asUser(t.sael)
    expect((await db.rpc.dm(s, t.c)).live[0]!.id).toBe(id)
    expect((await db.rpc.dm(s, t.c)).players.map((x) => x.user_id)).not.toContain(t.sael)
    await db.rpc.stop(s, t.c, id)
    expect([await db.signals(s, t.c, t.dm), await db.signals(s, t.c, t.sael)]).toEqual([2, 2])
  })

  it.each(['close_chronicle_session', 'finish_game'])('when the game does: %s', async (how) => {
    const t = await db.table(s)
    const session = await db.openLive(s, t)
    await db.absent(s, t, t.characters.Sael!, true)
    const all = await db.show(s, t, note('Para todos'))
    const own = await db.show(s, t, note('Para Ilse'), [t.ilse])
    const heard = await db.signals(s, t.c, t.bruna)
    const unheard = await db.signals(s, t.c, t.sael)
    if (how === 'finish_game') {
      await db.asUser(t.dm)
      await db.db.query(`select ${s}.finish_game($1)`, [t.c])
    } else await db.closeLive(s, t, session, 'El faro sin luz')
    expect([await ended(s, all), await ended(s, own)]).toEqual([true, true])
    expect(await db.signals(s, t.c, t.bruna)).toBe(heard + 1)
    // Sael came back with the end of the game, and must not learn that something was shown without him.
    await db.asUser(t.dm)
    expect((await db.rpc.dm(s, t.c)).players.map((x) => x.absent)).toEqual([false, false, false])
    expect(await db.signals(s, t.c, t.sael)).toBe(unheard)
    for (const who of [t.bruna, t.ilse, t.sael]) expect(await db.sees(s, who)).toEqual([])
    expect((await dmSees(s, t)).live).toEqual([])
  })

  it('by itself after four hours, not a minute before', async () => {
    const t = await db.table(s)
    const id = await db.show(s, t, note())
    await db.age(s, id, '3 hours 59 minutes')
    expect(await db.sees(s, t.bruna)).toHaveLength(1)
    await db.rpc.mark(s, id)
    await db.age(s, id, '2 minutes')
    expect(await db.sees(s, t.bruna)).toEqual([])
    await expect(db.rpc.mark(s, id, true)).rejects.toThrow('Forbidden')
    await db.asUser(t.dm)
    expect([(await db.rpc.dm(s, t.c)).live, await db.rpc.table(s, t.c)]).toEqual([[], null])
    // Stopping it late does not say that it lasted more.
    await db.rpc.stop(s, t.c, id)
    expect(
      await db.value(
        `select ended_at - created_at = interval '4 hours' result from ${priv(s)}.table_shows where id = $1`,
        [id],
      ),
    ).toBe(true)
  })

  it('for whoever leaves or becomes a DM, and with them one that nobody else had', async () => {
    const t = await db.table(s)
    const own = await db.show(s, t, note('Para Bruna'), [t.bruna])
    const pair = await db.show(s, t, note('Para dos'), [t.ilse, t.sael])
    const heard = await db.signals(s, t.c, t.dm)
    await db.role(s, t.c, t.dm, t.bruna, null)
    expect(await db.sees(s, t.bruna)).toEqual([])
    expect(await ended(s, own)).toBe(true)
    expect(await db.signals(s, t.c, t.dm)).toBe(heard + 1)
    await db.role(s, t.c, t.dm, t.sael, 'dm')
    expect(await db.sees(s, t.sael)).toEqual([])
    expect(await bodies(s, t.ilse)).toEqual(['Para dos'])
    expect((await dmSees(s, t)).live).toMatchObject([{ id: pair, people: [{ user_id: t.ilse }] }])
  })

  it('absent: gone, and back while it is still shown', async () => {
    const t = await db.table(s)
    const id = await db.show(s, t, note('Para todos'))
    await db.absent(s, t, t.characters.Bruna!, true)
    expect(await db.sees(s, t.bruna)).toEqual([])
    expect(await db.rpc.table(s, t.c)).toBeNull()
    await expect(db.rpc.mark(s, id)).rejects.toThrow('Forbidden')
    // What she was shown before is still hers.
    expect((await db.rpc.shown(s, t.c)).items).toHaveLength(1)
    await db.absent(s, t, t.characters.Bruna!, false)
    expect(await bodies(s, t.bruna)).toEqual(['Para todos'])
  })

  it('never fails the close of the session nor a change of member', async () => {
    const t = await db.table(s)
    const session = await db.openLive(s, t)
    await db.show(s, t, note())
    await db.system(
      `alter table ${s}.show_signals add constraint broken check (revision < 0) not valid`,
    )
    try {
      await db.closeLive(s, t, session)
      await db.role(s, t.c, t.dm, t.bruna, null)
    } finally {
      await db.system(`alter table ${s}.show_signals drop constraint broken`)
    }
    expect(
      await db.value(
        `select closed_at is not null result from ${s}.chronicle_sessions where id = $1`,
        [session],
      ),
    ).toBe(true)
    expect(await db.sees(s, t.bruna)).toEqual([])
  })
})

describe.each(schemas)('%s: to whom', (s) => {
  it('a list must be of people who are there', async () => {
    const t = await db.table(s)
    const other = await db.table(s)
    const live = await db.show(s, t, note('Sigue'))
    await db.absent(s, t, t.characters.Sael!, true)
    await db.asUser(t.dm)
    for (const to of [
      [],
      [t.sael],
      [t.bruna, t.sael],
      [t.dm],
      [t.outsider],
      [other.bruna],
      [t.bruna, randomUUID()],
    ])
      await expect(db.rpc.show(s, t.c, note(), to)).rejects.toThrow(/^People changed$/)
    await expect(
      db.db.query(`select ${s}.show_to_table($1,$2,array[null]::uuid[],true,$3)`, [
        t.c,
        JSON.stringify(note()),
        randomUUID(),
      ]),
    ).rejects.toThrow('People changed')
    expect(await ended(s, live)).toBe(false)
    await db.asUser(t.dm)
    // The same person twice is one person.
    const twice = await db.rpc.show(s, t.c, note(), [t.bruna, t.bruna])
    expect(twice.live[0]!.people).toEqual([{ user_id: t.bruna, state: 'waiting' }])
  })

  it('everybody, without anybody: a table without accounts has a screen', async () => {
    const dm = await db.user('olga')
    await db.asUser(dm)
    const c = await db.scalar(`select ${s}.create_campaign('Sin nadie') result`)
    const shown = await db.rpc.show(s, c, note('Para la pantalla'))
    expect(shown).toMatchObject({ live: [{ for_all: true, people: [] }], players: [] })
    expect(await db.rpc.table(s, c)).toMatchObject({ content: { body: 'Para la pantalla' } })
    await expect(db.rpc.show(s, c, note(), [])).rejects.toThrow('People changed')
  })

  it('the faces: names, characters and who has not come, never an email', async () => {
    const t = await db.table(s)
    await db.named(s, t.ilse, `ilse_${s}`)
    const lonely = await db.user('lonely')
    await db.join(s, t.c, t.dm, lonely)
    await db.absent(s, t, t.characters.Sael!, true)
    const { players, now } = await dmSees(s, t)
    expect(new Date(now).getTime()).toBeGreaterThan(0)
    expect(players).toEqual([
      {
        user_id: t.bruna,
        name: null,
        absent: false,
        character: { id: t.characters.Bruna, name: 'Bruna', class_key: null },
      },
      {
        user_id: t.sael,
        name: null,
        absent: true,
        character: { id: t.characters.Sael, name: 'Sael', class_key: null },
      },
      {
        user_id: t.ilse,
        name: `ilse_${s}`,
        absent: false,
        character: { id: t.characters.Ilse, name: 'Ilse', class_key: null },
      },
      { user_id: lonely, name: null, absent: false, character: null },
    ])
    expect(JSON.stringify(players)).not.toContain('@')
    // Who else has it: up to three names, and the rest is a number, also who has none.
    await db.absent(s, t, t.characters.Sael!, false)
    const more = await db.user('nameless')
    await db.join(s, t.c, t.dm, more)
    await db.show(s, t, note(), [t.bruna, t.sael, t.ilse, lonely, more])
    expect((await db.sees(s, t.bruna))[0]).toMatchObject({ others: ['Ilse', 'Sael'], more: 2 })
    expect((await db.sees(s, lonely))[0]).toMatchObject({
      others: ['Bruna', 'Ilse', 'Sael'],
      more: 1,
    })
  })

  it('in two campaigns at once: one of each, newest first', async () => {
    const t = await db.table(s)
    const other = await db.table(s)
    await db.join(s, other.c, other.dm, t.bruna)
    await db.show(s, t, note('En la primera'))
    await db.show(s, other, note('En la segunda'))
    const mine = await db.sees(s, t.bruna)
    expect(mine.map((x) => x.campaign_id)).toEqual([other.c, t.c])
    expect(mine[0]).toMatchObject({ campaign: 'La Puerta de Sal', opened: false, closed: false })
    expect(Date.parse(mine[0]!.until) - Date.parse(mine[0]!.shown_at)).toBe(4 * 3600 * 1000)
  })
})

describe.each(schemas)('%s: opening and closing', (s) => {
  it('the first of each counts, and only the DMs hear of it', async () => {
    const t = await db.table(s)
    const id = await db.show(s, t, note(), [t.bruna, t.ilse])
    const heard = async () =>
      Promise.resolve([
        await db.signals(s, t.c, t.dm),
        await db.signals(s, t.c, t.ilse),
        await db.signals(s, t.c, t.sael),
      ])
    const before = await heard()
    await db.asUser(t.bruna)
    await db.rpc.mark(s, id)
    expect(await heard()).toEqual([before[0]! + 1, before[1], before[2]])
    const stamps = () =>
      db.system(
        `select opened_at, closed_at from ${priv(s)}.table_show_people where show_id = $1 and user_id = $2`,
        [id, t.bruna],
      )
    const [opened] = await stamps()
    await db.asUser(t.bruna)
    await db.rpc.mark(s, id)
    expect(await stamps()).toEqual([opened])
    expect(await heard()).toEqual([before[0]! + 1, before[1], before[2]])
    expect((await dmSees(s, t)).live[0]!.people).toEqual([
      { user_id: t.bruna, state: 'open' },
      { user_id: t.ilse, state: 'waiting' },
    ])
    await db.asUser(t.bruna)
    await db.rpc.mark(s, id, true)
    const [closed] = await stamps()
    expect(closed).toMatchObject({ opened_at: opened!.opened_at })
    expect((await db.sees(s, t.bruna))[0]).toMatchObject({ opened: true, closed: true })
    await db.rpc.mark(s, id, true)
    await db.rpc.mark(s, id)
    expect(await stamps()).toEqual([closed])
    // Closed before it was said to be open: it was open.
    await db.asUser(t.ilse)
    await db.rpc.mark(s, id, true)
    expect((await db.sees(s, t.ilse))[0]).toMatchObject({ opened: true, closed: true })
    await expect(db.db.query(`select ${s}.mark_show($1, null)`, [id])).rejects.toThrow(
      'Invalid request',
    )
  })

  it('one that is over cannot be opened, nor one that never was', async () => {
    const t = await db.table(s)
    const id = await db.show(s, t, note(), [t.bruna])
    await db.show(s, t, note('Otra'), [t.bruna])
    await db.asUser(t.bruna)
    for (const gone of [id, randomUUID(), null])
      await expect(db.db.query(`select ${s}.mark_show($1,false)`, [gone])).rejects.toThrow(
        /^Forbidden$/,
      )
    expect(await people(s, id)).toMatchObject([{ opened: false, gone: true }])
  })

  it('whoever comes while it is shown has it, and their row when they open it', async () => {
    const t = await db.table(s)
    const id = await db.show(s, t, note('Para todos'))
    const tomas = await db.user('tomas')
    await db.join(s, t.c, t.dm, tomas)
    expect(await people(s, id)).toHaveLength(3)
    expect(await db.sees(s, tomas)).toMatchObject([{ id, opened: false }])
    await db.rpc.mark(s, id)
    expect((await people(s, id)).find((x) => x.user_id === tomas)).toMatchObject({
      opened: true,
      gone: false,
    })
    expect(await db.sees(s, tomas)).toMatchObject([{ opened: true }])
  })
})

// PGlite holds one connection: two calls that cross are played by leaving what the other one would leave.
describe.each(schemas)('%s: an opening that crosses an end', (s) => {
  it('an open row left on one that ended does not stop the next, for everybody or for some', async () => {
    const t = await db.table(s)
    for (const next of [null, [t.bruna]]) {
      const old = await db.show(s, t, note('Vieja'))
      await db.asUser(t.dm)
      await db.rpc.stop(s, t.c, old)
      await db.system(
        `update ${priv(s)}.table_show_people set over_at = null where show_id = $1 and user_id = $2`,
        [old, t.bruna],
      )
      await db.show(s, t, note('Nueva'), next)
      expect(await bodies(s, t.bruna)).toEqual(['Nueva'])
      expect((await people(s, old)).filter((x) => !x.gone)).toEqual([])
    }
  })

  it('stopping everything closes it too', async () => {
    const t = await db.table(s)
    const old = await db.show(s, t, note('Vieja'), [t.bruna])
    await db.asUser(t.dm)
    await db.rpc.stop(s, t.c, old)
    await db.system(`update ${priv(s)}.table_show_people set over_at = null where show_id = $1`, [
      old,
    ])
    await db.show(s, t, note('Para Ilse'), [t.ilse])
    await db.asUser(t.dm)
    await db.rpc.stop(s, t.c)
    expect(await people(s, old)).toMatchObject([{ gone: true }])
  })

  it('somebody who came later and opens it at that moment still gets the one for them', async () => {
    const t = await db.table(s)
    const all = await db.show(s, t, note('Para todos'))
    const tomas = await db.user('tomas')
    await db.join(s, t.c, t.dm, tomas)
    // His row appears between the two steps of the next show.
    await db.system(`create function ${s}.crossing() returns trigger language plpgsql security definer as $$
      begin
        insert into ${priv(s)}.table_show_people(show_id, campaign_id, user_id)
          values ('${all}', '${t.c}', '${tomas}') on conflict do nothing;
        return null;
      end $$`)
    await db.system(`create trigger crossing after update on ${priv(s)}.table_show_people
      for each statement execute function ${s}.crossing()`)
    try {
      await db.show(s, t, note('Para dos'), [t.bruna, tomas])
    } finally {
      await db.system(`drop function ${s}.crossing() cascade`)
    }
    expect(await bodies(s, tomas)).toEqual(['Para dos'])
    expect((await people(s, all)).find((x) => x.user_id === tomas)).toMatchObject({ gone: true })
  })

  it('opening holds the show, so an end waits for it', async () => {
    const t = await db.table(s)
    const id = await db.show(s, t, note(), [t.bruna])
    const holder = () =>
      db.value<string>(`select xmax::text result from ${priv(s)}.table_shows where id = $1`, [id])
    const before = await holder()
    await db.asUser(t.bruna)
    await db.rpc.mark(s, id)
    expect(await holder()).not.toBe(before)
  })
})

describe.each(schemas)('%s: what may be said', (s) => {
  const limits: Record<ShowKind, Record<string, number>> = {
    picture: { title: 280, alt: 500 },
    letter: { greeting: 120, body: 4000, signature: 60 },
    note: { body: 1200 },
    poster: { title: 40, who: 60, body: 600, reward: 40, reward_for: 80, signature: 60 },
    card: { title: 80, body: 4000 },
  }
  const needed: Record<ShowKind, string | null> = {
    picture: null,
    letter: 'body',
    note: 'body',
    poster: 'title',
    card: 'title',
  }
  let t: Table
  let file: Row
  beforeAll(async () => {
    t = await db.table(s)
    file = await db.upload(s, t.c, t.dm)
    await db.system(
      `update ${priv(s)}.quota_limits set max_count = 1000 where quota = 'shows_per_minute'`,
    )
  }, 60_000)
  afterAll(() =>
    db.system(`update ${priv(s)}.quota_limits set max_count = 20 where quota = 'shows_per_minute'`),
  )
  const refused = async (thing: unknown, message = 'Invalid request') => {
    await db.asUser(t.dm)
    await expect(db.rpc.show(s, t.c, thing), JSON.stringify(thing).slice(0, 200)).rejects.toThrow(
      new RegExp(`^${message}$`),
    )
  }

  it.each(Object.keys(limits) as ShowKind[])(
    '%s: each text up to its limit, and no other key',
    async (kind) => {
      const place = kind === 'picture' ? file : {}
      // An accent and an emoji are one character each, as the web counts them.
      const full = Object.fromEntries(
        Object.entries(limits[kind]).map(([key, max]) => [key, 'ñ'.repeat(max - 1) + '🕯']),
      )
      await db.asUser(t.dm)
      const shown = await db.rpc.show(
        s,
        t.c,
        what(kind, full, { ...place, label: 'x'.repeat(120) }),
      )
      expect(shown.live[0]).toMatchObject({ kind, content: full, label: 'x'.repeat(120) })
      for (const key of Object.keys(limits[kind])) {
        await refused(what(kind, { ...full, [key]: `${full[key]}a` }, place))
        await refused({ ...what(kind, full, place), content: { ...full, [key]: 5 } })
        await refused({ ...what(kind, full, place), content: { ...full, [key]: ['a'] } })
      }
      await refused(what(kind, { ...full, secret: 'x' }, place))
      await refused(what(kind, full, { ...place, label: 'x'.repeat(121) }))
      const need = needed[kind]
      if (need)
        for (const empty of ['', '   ', '\n\n'])
          await refused(what(kind, { ...full, [need]: empty }, place))
      // What is not said is empty, never absent.
      const least = await db
        .asUser(t.dm)
        .then(() => db.rpc.show(s, t.c, what(kind, need ? { [need]: ' Algo ' } : {}, place)))
      expect(least.live[0]!.content).toEqual(
        Object.fromEntries(
          Object.keys(limits[kind]).map((key) => [key, key === need ? 'Algo' : '']),
        ),
      )
    },
  )

  it('nothing that is not one of the five, nor one badly made', async () => {
    for (const thing of [
      null,
      [],
      'note',
      {},
      { kind: 'note' },
      { kind: 'note', content: [] },
      { kind: 'video', content: { body: 'x' } },
      { ...note(), extra: 1 },
      { ...note(), again: randomUUID() },
      { again: 5 },
      { again: 'x' },
      { again: null },
      { again: randomUUID(), kind: 'note' },
      what('picture', { title: 'Sin imagen' }),
      { ...note(), ...file },
      { ...what('letter', { body: 'x' }), ...file },
      { ...note(), width: 10 },
      { ...note(), thumb_path: file.thumb_path },
      { ...what('card', { title: 'x' }), ...file, width: null },
      { ...what('card', { title: 'x' }), ...file, width: '1024' },
      { ...what('card', { title: 'x' }), ...file, height: 0 },
      { ...what('card', { title: 'x' }), ...file, height: 20001 },
      { ...what('card', { title: 'x' }), ...file, height: 1.5 },
      picture({ ...file, full_path: file.thumb_path }),
      picture({ ...file, full_path: `${s}/${t.c}/ahogado.webp` }),
      picture({ ...file, thumb_path: newFile(s, t.c).thumb_path }),
      // Control characters weigh six bytes each once stored: over the row's limit, and no text in the log.
      what('letter', { body: String.fromCharCode(1).repeat(4000) }),
    ])
      await refused(thing)
    await db.asUser(t.dm)
    await expect(db.rpc.show(s, t.c, note(), null, null)).rejects.toThrow('Invalid request')
  })

  it('a poster and a card with and without a picture', async () => {
    for (const thing of [
      what('poster', { title: 'Se busca' }),
      what('card', { title: 'El faro' }),
    ]) {
      await db.asUser(t.dm)
      expect((await db.rpc.show(s, t.c, thing)).live[0]!.picture).toBeNull()
      expect((await db.rpc.show(s, t.c, { ...thing, ...file })).live[0]!.picture).toEqual(file)
    }
  })

  it('only a file of this campaign and environment, in place, that the caller has just brought', async () => {
    const other = await db.table(s)
    const theirs = await db.upload(s, other.c, other.dm)
    await db.role(s, t.c, t.dm, t.sael, 'dm')
    const colleague = await db.upload(s, t.c, t.sael)
    const missing = newFile(s, t.c)
    const elsewhere = newFile(s === 'pre' ? 'public' : 'pre', t.c)
    await db.asUser(t.dm)
    const pending = newFile(s, t.c)
    expect(await db.record(pending.full_path)).toBe(true)
    expect(await db.record(pending.thumb_path)).toBe(true)
    const old = await db.upload(s, t.c, t.dm)
    await db.system(
      `update media.objects set created_at = now() - interval '21 hours' where name = $1`,
      [old.full_path],
    )
    for (const bad of [theirs, colleague, missing, elsewhere, pending, old])
      await refused(picture(bad), 'Unavailable')
    const halfway = await db.upload(s, t.c, t.dm)
    await db.system('delete from media.objects where name = $1', [halfway.thumb_path])
    await refused(picture(halfway), 'Unavailable')
    await db.asUser(t.dm)
    expect(
      (await db.rpc.show(s, t.c, picture(halfway, { thumb_path: null }))).live[0]!.picture,
    ).toMatchObject({
      thumb_path: null,
    })
  })

  it('"again" is what was shown, words and file, and only of this campaign', async () => {
    const id = await db.show(
      s,
      t,
      picture(file, { label: 'El faro' }, { title: 'El faro' }),
      [t.bruna],
      false,
    )
    await db.asUser(t.dm)
    await db.rpc.stop(s, t.c)
    // The original of the file may be old by now.
    await db.system(
      `update media.objects set created_at = now() - interval '3 days' where name = $1`,
      [file.full_path],
    )
    await db.asUser(t.dm)
    const again = (await db.rpc.show(s, t.c, { again: id }, [t.ilse], true)).live[0]!
    expect(again).toMatchObject({
      label: 'El faro',
      content: { title: 'El faro', alt: '' },
      picture: file,
      keep: true,
      for_all: false,
    })
    expect(again.id).not.toBe(id)
    const other = await db.table(s)
    await db.asUser(other.dm)
    await expect(db.rpc.show(s, other.c, { again: id })).rejects.toThrow('Unavailable')
    await db.asUser(t.dm)
    await db.rpc.remove(s, t.c, id)
    await expect(db.rpc.show(s, t.c, { again: id })).rejects.toThrow('Unavailable')
  })
})

describe.each(schemas)('%s: what stays', (s) => {
  it('the web reads every answer as it comes', async () => {
    const t = await db.table(s)
    const file = await db.upload(s, t.c, t.dm)
    await db.show(s, t, note(), [t.bruna, t.ilse])
    await db.show(s, t, picture(file, { label: 'El faro' }))
    await db.asUser(t.dm)
    const dm = await db.rpc.dm(s, t.c)
    expect(dmShowsSchema.parse(dm).live).toHaveLength(1)
    expect(dmShowsSchema.parse(dm).players).toHaveLength(3)
    expect(shownPageSchema.parse(await db.rpc.shown(s, t.c)).items).toHaveLength(2)
    expect(tableShowSchema.parse(await db.rpc.table(s, t.c))).toMatchObject({ picture: file })
    await db.asUser(t.bruna)
    const mine = await db.scalar(`select ${s}.get_my_shows() result`)
    expect(myShowsSchema.parse(mine)).toMatchObject([{ content: { kind: 'picture' } }])
    expect(shownPageSchema.parse(await db.rpc.shown(s, t.c)).items).toHaveLength(2)
  })

  it('the DM has everything with whom; each Player, their own that is kept and while the chronicle is on', async () => {
    const t = await db.table(s)
    const session = await db.openLive(s, t)
    const kept = await db.show(s, t, note('Se queda'), [t.bruna, t.ilse])
    const loose = await db.show(s, t, note('No se queda'), [t.bruna], false)
    const all = await db.show(s, t, note('Para todos'))
    await db.asUser(t.dm)
    const page = await db.rpc.shown(s, t.c)
    expect(page.next_before).toBeNull()
    expect(
      page.items.map((x) => [x.id, x.keep, x.for_all, x.label, x.people!.map((p) => p.name)]),
    ).toEqual([
      [all, true, true, '', ['Bruna', 'Sael', 'Ilse']],
      [loose, false, false, '', ['Bruna']],
      [kept, true, false, '', ['Bruna', 'Ilse']],
    ])
    expect(page.items.map((x) => x.episode)).toEqual([null, null, null])
    const ids = async (who: string) => {
      await db.asUser(who)
      return (await db.rpc.shown(s, t.c)).items.map((x) => x.id)
    }
    expect([await ids(t.bruna), await ids(t.ilse), await ids(t.sael)]).toEqual([
      [all, kept],
      [all, kept],
      [all],
    ])
    // Once the session is a chapter, its episode.
    await db.closeLive(s, t, session, 'El faro sin luz')
    for (const who of [t.dm, t.bruna]) {
      await db.asUser(who)
      expect((await db.rpc.shown(s, t.c)).items[0]!.episode).toEqual({
        number: 9,
        title: 'El faro sin luz',
      })
    }
    await db.modules(s, t.c, t.dm, ['party'])
    await db.asUser(t.bruna)
    await expect(db.rpc.shown(s, t.c)).rejects.toThrow(/^Forbidden$/)
    await db.modules(s, t.c, t.dm, db.everyModule)
    expect(await ids(t.bruna)).toEqual([all, kept])
    // The DM takes it away from everybody.
    const heard = await db.signals(s, t.c, t.ilse)
    await db.asUser(t.dm)
    await db.rpc.remove(s, t.c, kept)
    await db.rpc.remove(s, t.c, kept)
    expect(await db.signals(s, t.c, t.ilse)).toBe(heard + 1)
    expect([await ids(t.bruna), await ids(t.ilse), await ids(t.dm)]).toEqual([
      [all],
      [all],
      [all, loose],
    ])
    // One that is live closes too.
    const live = await db.show(s, t, note('Viva'))
    await db.asUser(t.dm)
    await db.rpc.remove(s, t.c, live)
    expect(await db.sees(s, t.bruna)).toEqual([])
  })

  it('the Álbum is a place of the chronicle for whoever has something in it, and nobody writes it down', async () => {
    const t = await db.table(s)
    const places = async (who: string) => (await db.shelf(s, t.c, who)).places
    const first = await db.shelf(s, t.c, t.bruna)
    const firstDm = await db.shelf(s, t.c, t.dm)
    expect([first.places, firstDm.places]).toEqual([[], []])
    const loose = await db.show(s, t, note('No se queda'), [t.bruna], false)
    expect(await places(t.bruna)).toEqual([])
    // The DM has a list of everything, kept or not.
    expect(await places(t.dm)).toEqual(['album'])
    const kept = await db.show(s, t, note('Se queda'), [t.bruna])
    await db.asUser(t.dm)
    await db.rpc.stop(s, t.c)
    // Only the place: neither the steps nor whether there was a chronicle.
    expect(await db.shelf(s, t.c, t.bruna)).toEqual({ ...first, places: ['album'] })
    expect(await db.shelf(s, t.c, t.dm)).toEqual({ ...firstDm, places: ['album'] })
    expect(await places(t.ilse)).toEqual([])
    expect(
      await db.system(`select place from ${priv(s)}.chronicle_places where campaign_id = $1`, [
        t.c,
      ]),
    ).toEqual([])
    // An AI app reads the chronicle of its member without it.
    await db.asUser(t.bruna, { client_id: randomUUID() })
    expect(
      await db.scalar(`select ${s}.get_chronicles($1) -> 'shelf' -> 'places' result`, [t.c]),
    ).toEqual([])
    // What they keep in another campaign says nothing here.
    const other = await db.table(s)
    await db.join(s, other.c, other.dm, t.bruna)
    expect(await places(t.bruna)).toEqual(['album'])
    expect((await db.shelf(s, other.c, t.bruna)).places).toEqual([])
    // With the chronicle off there is no shelf to read.
    await db.modules(s, t.c, t.dm, ['party'])
    await expect(places(t.bruna)).rejects.toThrow('Forbidden')
    expect(await places(t.dm)).toEqual(['album'])
    await db.modules(s, t.c, t.dm, db.everyModule)
    expect(await places(t.bruna)).toEqual(['album'])
    await db.asUser(t.dm)
    await db.rpc.remove(s, t.c, kept)
    expect(await places(t.bruna)).toEqual([])
    expect(await places(t.dm)).toEqual(['album'])
    await db.rpc.remove(s, t.c, loose)
    expect(await places(t.dm)).toEqual([])
  })

  it('by pages', async () => {
    const t = await db.table(s)
    for (const body of ['1', '2', '3']) await db.show(s, t, note(body), [t.bruna])
    for (const who of [t.dm, t.bruna]) {
      await db.asUser(who)
      const first = await db.rpc.shown(s, t.c, null, 2)
      expect(first.items.map((x) => x.content)).toEqual([{ body: '3' }, { body: '2' }])
      const second = await db.rpc.shown(s, t.c, first.next_before, 2)
      expect(second.items.map((x) => x.content)).toEqual([{ body: '1' }])
      expect(second.next_before).toBeNull()
      expect((await db.rpc.shown(s, t.c, null, 0)).items).toHaveLength(1)
      expect((await db.rpc.shown(s, t.c, null, 9999)).items).toHaveLength(3)
    }
  })

  it('a campaign that is deleted takes everything', async () => {
    const t = await db.table(s)
    await db.show(s, t, note())
    await db.system(`delete from ${s}.campaigns where id = $1`, [t.c]).catch(async () => {
      // Rows of other modules that do not cascade.
      await db.system(`delete from ${s}.character_events where campaign_id = $1`, [t.c])
      await db.system(`delete from ${s}.campaigns where id = $1`, [t.c])
    })
    for (const table of [
      `${priv(s)}.table_shows`,
      `${priv(s)}.table_show_people`,
      `${s}.show_signals`,
    ])
      expect(
        await db.value(`select count(*)::int result from ${table} where campaign_id = $1`, [t.c]),
      ).toBe(0)
  })
})

describe.each(schemas)('%s: the story cards of the map', (s) => {
  let t: Table
  let card: string
  let event: string
  const live = (patch: Row) =>
    db.scalar(`select ${s}.set_tabletop_live($1,$2,$3) result`, [
      t.c,
      JSON.stringify(patch),
      randomUUID(),
    ])
  const state = async () =>
    (
      await db.system<{ card_id: string | null; ambience: string | null; revision: number }>(
        `select card_id, ambience, revision::int revision from ${s}.tabletop_live where campaign_id = $1`,
        [t.c],
      )
    )[0]!
  const drawn = async (who: string) => {
    await db.asUser(who)
    return (
      await db.scalar<{ card: Row | null }>(`select ${s}.get_tabletop($1,null,false) result`, [t.c])
    ).card
  }
  beforeAll(async () => {
    t = await db.table(s)
    await db.asUser(t.dm)
    card = (
      await db.scalar<{ id: string }>(`select ${s}.save_tabletop_card($1,null,$2,$3) result`, [
        t.c,
        JSON.stringify({ title: 'El faro', body: 'Sin luz' }),
        randomUUID(),
      ])
    ).id
    const scene = await db.scalar<{ id: string }>(
      `select ${s}.save_tabletop_scene($1,null,$2,null,$3) result`,
      [t.c, JSON.stringify({ name: 'Cripta', cols: 20, rows: 15 }), randomUUID()],
    )
    event = randomUUID()
    await db.scalar(`select ${s}.put_tabletop_items($1,$2,$3,$4) result`, [
      t.c,
      scene.id,
      JSON.stringify([
        {
          id: event,
          kind: 'event',
          x: 2,
          y: 2,
          w: 1,
          h: 1,
          secret: { actions: { card_id: card, ambience: 'cave' } },
        },
      ]),
      randomUUID(),
    ])
  }, 60_000)
  const fire = (named: string, args: unknown[] = []) =>
    db.scalar<Row>(
      `select ${s}.fire_tabletop_event(target_campaign => $1, target_item => $2, reset => false, request_id => $3${named}) result`,
      [t.c, event, randomUUID(), ...args],
    )

  it('an event with the four arguments of today puts its card; with false, only the rest', async () => {
    await db.asUser(t.dm)
    expect(await fire('')).toMatchObject({ fired: true })
    expect(await state()).toMatchObject({ card_id: card, ambience: 'cave' })
    expect(await drawn(t.bruna)).toMatchObject({ title: 'El faro' })
    await db.asUser(t.dm)
    await live({ card_id: null, ambience: null })
    expect(await fire(', with_card => $4', [false])).toMatchObject({ fired: true })
    expect(await state()).toMatchObject({ card_id: null, ambience: 'cave' })
    for (const yes of [true, null]) {
      await db.asUser(t.dm)
      await live({ card_id: null })
      await fire(', with_card => $4', [yes])
      expect((await state()).card_id).toBe(card)
    }
    await db.asUser(t.bruna)
    await expect(fire(', with_card => $4', [false])).rejects.toThrow('Forbidden')
    expect(
      await db.system(
        `select oidvectortypes(proargtypes) args from pg_proc
          where proname = 'fire_tabletop_event' and pronamespace = to_regnamespace($1)`,
        [s],
      ),
    ).toEqual([{ args: 'uuid, uuid, boolean, uuid, boolean' }])
  })

  it('a card left on the table goes with one for everybody and not with one for some', async () => {
    await db.asUser(t.dm)
    await live({ card_id: card })
    const before = await state()
    await db.show(s, t, note('Para Bruna'), [t.bruna])
    expect(await state()).toEqual(before)
    const all = await db.show(s, t, what('card', { title: 'El faro', body: 'Sin luz' }))
    expect(await state()).toEqual({ ...before, card_id: null, revision: before.revision + 1 })
    expect(await drawn(t.ilse)).toBeNull()
    // Without a card there is nothing to raise.
    await db.show(s, t, note('Otra para todos'))
    expect((await state()).revision).toBe(before.revision + 1)
    // Deleting the card does not take away what was shown.
    await db.asUser(t.dm)
    await db.scalar(`select ${s}.delete_tabletop_card($1,$2,$3) result`, [t.c, card, randomUUID()])
    expect((await db.rpc.shown(s, t.c)).items.map((x) => x.id)).toContain(all)
  })
})

describe('the files', () => {
  const file = sqlOf(files.shows)
  it('are LF, without escapes and short enough to travel', () => {
    for (const name of Object.values(files)) {
      const text = sqlOf(name)
      expect(text).not.toContain('\r')
      expect(text).not.toMatch(/\\u/)
      expect(Buffer.byteLength(text)).toBeLessThan(45_000)
    }
  })

  it('run twice without harm, in both schemas', async () => {
    const t = await db.table('public')
    await db.show('public', t, note())
    const state = () =>
      db.system(
        `select (select md5(string_agg(pg_get_functiondef(p.oid), '' order by p.oid::regprocedure::text)) from pg_proc p
              where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace, 'pre'::regnamespace,
                'pre_private'::regnamespace, 'media'::regnamespace)) functions,
            (select md5(string_agg(p.oid::regprocedure::text || coalesce(p.proacl::text, ''), '' order by p.oid::regprocedure::text))
              from pg_proc p where p.pronamespace in ('public'::regnamespace, 'pre'::regnamespace)) grants,
            (select count(*)::int from pg_trigger where tgname ~ '^(table_show|live_session_ends|push_from)') triggers,
            (select count(*)::int from pg_policies where tablename = 'show_signals') policies,
            (select count(*)::int from pg_publication_tables where tablename = 'show_signals') published,
            (select md5(string_agg(indexdef, '' order by indexdef)) from pg_indexes where tablename like 'table_show%') indexes,
            (select md5(string_agg(pg_get_constraintdef(c.oid), '' order by c.conrelid::regclass::text, c.conname))
              from pg_constraint c where c.conrelid in ('media.objects'::regclass, 'private.push_outbox'::regclass,
                'pre_private.push_outbox'::regclass)) checks,
            (select md5(string_agg(x::text, '' order by x.id)) from private.table_shows x) shows,
            (select md5(string_agg(x::text, '' order by x.id)) from public.show_signals x) signals`,
      )
    const before = await state()
    expect(before[0]).toMatchObject({ policies: 4, published: 2, triggers: 18 })
    for (const name of Object.values(files)) {
      await db.asSystem()
      await db.db.exec(sqlOf(name))
    }
    expect(await state()).toEqual(before)
  })

  it('stop on a changed function or an incomplete PRE, and change nothing', async () => {
    const failing = async (sql: string, message: RegExp) => {
      await db.asSystem()
      await db.db.exec('begin')
      try {
        await db.db.exec(sql)
        await expect(db.db.exec(file)).rejects.toThrow(message)
      } finally {
        await db.db.exec('rollback')
      }
    }
    await failing(
      'drop function pre_private.content_digest(jsonb) cascade',
      /Incomplete PRE prerequisites/,
    )
    await failing(
      `create or replace function public.finish_game(target_campaign uuid) returns void language sql
        security definer set search_path = '' as 'select null::void'`,
      /public.finish_game changed/,
    )
  })

  it('production and PRE do not touch each other', async () => {
    const t = await db.table('public')
    const p = await db.table('pre')
    await db.show('public', t, note('Produccion'))
    expect(await db.sees('pre', t.bruna)).toEqual([])
    await db.asUser(t.dm)
    await expect(db.rpc.show('pre', t.c, note())).rejects.toThrow('Forbidden')
    await expect(db.rpc.dm('pre', t.c)).rejects.toThrow('Forbidden')
    await db.show('pre', p, note('Prueba'))
    expect(await db.sees('public', p.bruna)).toEqual([])
    expect(await db.signals('public', p.c, p.bruna)).toBe(0)
  })
})
