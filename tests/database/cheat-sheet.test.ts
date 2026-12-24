import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { CheatPin, CheatSheetRow } from '../../src/shared/api/cheat-functions.ts'
import {
  openNotices,
  priv,
  schemas,
  sqlOf,
  type Notices,
  type Row,
  type Schema,
} from './notices-fixture.ts'

// RYT-268: the DM's own leaf of the cheat sheet, "Lo tuyo". PGlite holds one connection: two devices here write
// one after the other, each with what it had read.
const files = ['20270304120000_cheat_sheet.sql', '20270304130000_cheat_sheet_account_data.sql']
let db: Notices
beforeAll(async () => {
  db = await openNotices()
}, 300_000)
afterAll(() => db.db.close())

const empty = { note: '', note_revision: 0, pins: [] }
const prone: CheatPin = { kind: 'rule', ref: 'condition.prone', name: 'Derribado' }
const wolf: CheatPin = { kind: 'creature', ref: 'srd:wolf', name: 'Lobo' }

const read = (s: Schema, c: string) =>
  db.scalar<CheatSheetRow | null>(`select ${s}.get_cheat_sheet($1) result`, [c])
const save = async (s: Schema, c: string, note: unknown, seen: unknown) =>
  (
    await db.scalar<{ note_revision: number }>(`select ${s}.save_cheat_note($1,$2,$3) result`, [
      c,
      note,
      seen,
    ])
  ).note_revision
const pin = async (s: Schema, c: string, p: Record<keyof CheatPin, unknown>, on: unknown = true) =>
  (
    await db.scalar<{ pins: CheatPin[] }>(`select ${s}.set_cheat_pin($1,$2,$3,$4,$5) result`, [
      c,
      p.kind,
      p.ref,
      p.name,
      on,
    ])
  ).pins
const rows = (s: Schema, c: string) =>
  db.value<number>(
    `select count(*)::int result from ${priv(s)}.cheat_sheets where campaign_id = $1`,
    [c],
  )

type Table = Awaited<ReturnType<Notices['table']>>

describe.each(schemas)('%s: whose it is', (s) => {
  let t: Table
  let other: Table
  beforeAll(async () => {
    t = await db.table(s)
    other = await db.table(s)
    await db.asUser(t.dm)
    await save(s, t.c, 'El farero se llama Odo', 0)
    await pin(s, t.c, prone)
  }, 60_000)

  const writes = (c: string) => [
    () => save(s, c, 'Otra cosa', 1),
    () => save(s, c, null, null),
    () => pin(s, c, wolf),
    () => pin(s, c, prone, false),
    () => pin(s, c, { kind: 'nada', ref: null, name: null }, null),
  ]
  const refused = async (c: string, message: RegExp = /^Forbidden$/) => {
    for (const call of [() => read(s, c), ...writes(c)])
      await expect(call()).rejects.toThrow(message)
  }
  const untouched = async () => {
    expect(await rows(s, t.c)).toBe(1)
    await db.asUser(t.dm)
    expect(await read(s, t.c)).toEqual({
      note: 'El farero se llama Odo',
      note_revision: 1,
      pins: [prone],
    })
  }

  it('anon runs nothing, and no role has a privilege on the table', async () => {
    await db.asRole('anon')
    await refused(t.c, /permission denied/)
    expect(
      await db.system(
        `select r.rolname from pg_roles r where r.rolname in ('anon', 'authenticated', 'service_role')
          and has_table_privilege(r.rolname, '${priv(s)}.cheat_sheets',
            'select, insert, update, delete, truncate, references, trigger')`,
      ),
    ).toEqual([])
    for (const who of [
      () => db.asUser(t.dm),
      () => db.asUser(t.bruna),
      () => db.asRole('anon'),
      () => db.asRole('service_role'),
    ])
      for (const sql of [
        `select * from ${priv(s)}.cheat_sheets`,
        `update ${priv(s)}.cheat_sheets set note = 'x'`,
        `delete from ${priv(s)}.cheat_sheets`,
        `insert into ${priv(s)}.cheat_sheets(campaign_id, user_id) values ('${t.c}', '${t.bruna}')`,
      ]) {
        await who()
        await expect(db.db.query(sql)).rejects.toThrow(/permission denied/)
      }
    expect(
      await db.system(
        `select c.relrowsecurity rls, (select count(*)::int from pg_policy p where p.polrelid = c.oid) policies
           from pg_class c where c.oid = '${priv(s)}.cheat_sheets'::regclass`,
      ),
    ).toEqual([{ rls: true, policies: 0 }])
    await untouched()
  })

  it('an outsider, a former DM, a Player and the DM of another campaign are refused alike', async () => {
    const gone = await db.user('gone')
    await db.join(s, t.c, t.dm, gone)
    await db.role(s, t.c, t.dm, gone, 'dm')
    await db.asUser(gone)
    expect(await read(s, t.c)).toEqual(empty)
    await db.role(s, t.c, t.dm, gone, null)
    for (const who of [t.outsider, gone, t.bruna, other.dm, other.bruna]) {
      await db.asUser(who)
      await refused(t.c)
      await refused(randomUUID())
    }
    await untouched()
  })

  it('a second DM has a sheet of their own, and it waits for them while they are not one', async () => {
    const u = await db.table(s)
    await db.role(s, u.c, u.dm, u.sael, 'dm')
    await db.asUser(u.dm)
    await save(s, u.c, 'De Koka', 0)
    await pin(s, u.c, prone)
    await db.asUser(u.sael)
    expect(await read(s, u.c)).toEqual(empty)
    // Their first save is not late because of the other's.
    expect(await save(s, u.c, 'De Sael', 0)).toBe(1)
    expect(await pin(s, u.c, prone, false)).toEqual([])
    expect(await pin(s, u.c, wolf)).toEqual([wolf])
    await db.asUser(u.dm)
    expect(await read(s, u.c)).toEqual({ note: 'De Koka', note_revision: 1, pins: [prone] })
    await db.role(s, u.c, u.dm, u.sael, 'player')
    await db.asUser(u.sael)
    await refused(u.c)
    await db.role(s, u.c, u.dm, u.sael, 'dm')
    await db.asUser(u.sael)
    expect(await read(s, u.c)).toEqual({ note: 'De Sael', note_revision: 1, pins: [wolf] })
  })

  it('admin access reads null and writes nothing, also for a Player of the campaign', async () => {
    const admin = await db.user('admin')
    for (const who of [admin, t.ilse]) {
      await db.system(`insert into ${priv(s)}.super_admins(user_id) values ($1)`, [who])
      await db.asUser(who)
      await refused(t.c)
    }
    await db.asUser(admin)
    await db.db.query(`select ${s}.admin_enter_campaign($1)`, [t.c])
    // A member cannot enter; an access left open from before they joined would look like this.
    await db.system(
      `insert into ${priv(s)}.admin_campaign_access(user_id, campaign_id, expires_at)
        values ($1, $2, now() + interval '1 hour')`,
      [t.ilse, t.c],
    )
    for (const who of [admin, t.ilse]) {
      await db.asUser(who)
      expect(await read(s, t.c)).toBeNull()
      for (const call of writes(t.c)) await expect(call()).rejects.toThrow(/^Forbidden$/)
      // Only of the campaign they entered.
      await refused(other.c)
    }
    await untouched()
    await db.system(`delete from ${priv(s)}.super_admins where user_id = any($1)`, [
      [admin, t.ilse],
    ])
    await db.asUser(admin)
    await refused(t.c)
  })

  it('a DM who is also an administrator keeps their own', async () => {
    const u = await db.table(s)
    await db.system(`insert into ${priv(s)}.super_admins(user_id) values ($1)`, [u.dm])
    await db.asUser(u.dm)
    expect(await save(s, u.c, 'Mia', 0)).toBe(1)
    expect(await read(s, u.c)).toMatchObject({ note: 'Mia' })
  })

  it('an AI app gets nothing, whoever connected it', async () => {
    for (const who of [t.dm, t.bruna]) {
      await db.asUser(who, { client_id: randomUUID() })
      await refused(t.c)
    }
    await untouched()
  })

  it('a write holds the campaign, then the membership, and asks again once it has them', async () => {
    const body = await db.value(
      `select pg_get_functiondef('${priv(s)}.cheat_gate(uuid)'::regprocedure) result`,
    )
    const parts = [
      `not ${priv(s)}.cheat_owner(target_campaign)`,
      `from ${s}.campaigns c where c.id = target_campaign for key share`,
      `and m.active and m.role = 'dm' for key share`,
      `if not found then raise exception 'Forbidden'`,
    ].map((part) => body.indexOf(part))
    expect(parts).not.toContain(-1)
    expect(parts).toEqual([...parts].sort((a, b) => a - b))
  })

  it('a sheet that vanishes under a write is an error to try again, never words lost in silence', async () => {
    const mine = (await db.table(s)).c
    // As the nightly run would leave it: the row was there for the insert and is gone for the lock.
    await db.system(`create function ${priv(s)}.nothing_stays() returns trigger language plpgsql as
      $$ begin return null; end $$`)
    await db.system(`create trigger nothing_stays before insert on ${priv(s)}.cheat_sheets
      for each row execute function ${priv(s)}.nothing_stays()`)
    try {
      const { user_id } = (
        await db.system(
          `select user_id from ${s}.campaign_members where campaign_id = $1 and role = 'dm'`,
          [mine],
        )
      )[0] as { user_id: string }
      await db.asUser(user_id)
      await expect(
        db.scalar(`select ${s}.save_cheat_note($1,'Mis palabras',0) result`, [mine]),
      ).rejects.toThrow('Stale revision')
      await db.asUser(user_id)
      await expect(
        db.scalar(
          `select ${s}.set_cheat_pin($1,'rule','condition.prone','Derribado',true) result`,
          [mine],
        ),
      ).rejects.toThrow('Stale revision')
    } finally {
      await db.system(`drop trigger nothing_stays on ${priv(s)}.cheat_sheets`)
      await db.system(`drop function ${priv(s)}.nothing_stays()`)
    }
  })

  it('every function is a definer with an empty search path, and only the three are open', async () => {
    expect(
      await db.system(
        `select p.pronamespace::regnamespace::text || '.' || p.proname as name, p.prosecdef definer,
            array_to_string(p.proconfig, ',') path, has_function_privilege('authenticated', p.oid, 'execute') open,
            has_function_privilege('anon', p.oid, 'execute') anon
           from pg_proc p where p.proname ~ '(^|_)cheat_'
             and p.pronamespace in ('${s}'::regnamespace, '${priv(s)}'::regnamespace) order by p.proname`,
      ),
    ).toEqual(
      [
        ['cheat_gate', false],
        ['cheat_owner', false],
        ['get_cheat_sheet', true],
        ['save_cheat_note', true],
        ['set_cheat_pin', true],
      ].map(([name, open]) => ({
        name: `${open ? s : priv(s)}.${String(name)}`,
        definer: true,
        path: 'search_path=""',
        open,
        anon: false,
      })),
    )
  })
})

describe.each(schemas)('%s: the paper', (s) => {
  let c: string
  beforeAll(async () => {
    const t = await db.table(s)
    c = t.c
    await db.asUser(t.dm)
  }, 60_000)

  it('is saved over what was read, and a late save loses nothing', async () => {
    expect(await read(s, c)).toEqual(empty)
    expect(await save(s, c, 'Uno', 0)).toBe(1)
    // The other device had read revision 0.
    await expect(save(s, c, 'Dos', 0)).rejects.toThrow(/^Stale revision$/)
    await expect(save(s, c, 'Dos', 7)).rejects.toThrow(/^Stale revision$/)
    expect(await read(s, c)).toMatchObject({ note: 'Uno', note_revision: 1 })
    expect(await save(s, c, 'Uno\nDos', 1)).toBe(2)
    // The same words again, as when the answer was lost.
    expect(await save(s, c, 'Uno\nDos', 1)).toBe(2)
    expect(await save(s, c, '', 2)).toBe(3)
    expect(await read(s, c)).toMatchObject({ note: '', note_revision: 3 })
  })

  it('holds four thousand characters, counted as people do, and prints none in an error', async () => {
    const seen = (await read(s, c))!.note_revision
    expect(await save(s, c, '🗝'.repeat(4000), seen)).toBe(seen + 1)
    for (const [note, revision] of [
      ['x'.repeat(4001), seen + 1],
      [null, seen + 1],
      ['Bien', null],
    ])
      await expect(save(s, c, note, revision)).rejects.toThrow(/^Invalid request$/)
    expect((await read(s, c))!.note).toBe('🗝'.repeat(4000))
  })
})

describe.each(schemas)('%s: pins', (s) => {
  let t: Table
  let c: string
  beforeAll(async () => {
    t = await db.table(s)
    c = t.c
  }, 60_000)

  it('of two devices none is lost, and the paper and the pins do not get in each other’s way', async () => {
    await db.asUser(t.dm)
    const before = await read(s, c)
    expect(before).toEqual(empty)
    // Both had read the empty sheet.
    await pin(s, c, prone)
    expect(await pin(s, c, wolf)).toEqual([prone, wolf])
    expect(await save(s, c, 'Con dos cosas', before!.note_revision)).toBe(1)
    expect(await pin(s, c, prone, false)).toEqual([wolf])
    expect(await read(s, c)).toEqual({ note: 'Con dos cosas', note_revision: 1, pins: [wolf] })
  })

  it('pinning or unpinning twice changes nothing', async () => {
    await db.asUser(t.dm)
    await pin(s, c, prone)
    const stamp = `select updated_at::text result from ${priv(s)}.cheat_sheets where campaign_id = $1`
    const before = await db.value(stamp, [c])
    await db.asUser(t.dm)
    expect(await pin(s, c, { ...prone, name: 'Tumbado' })).toEqual([wolf, prone])
    expect(await pin(s, c, { ...prone, ref: 'condition.blinded' }, false)).toEqual([wolf, prone])
    // The same reference under another kind is another thing.
    expect(await pin(s, c, { ...wolf, kind: 'rule', ref: 'srd.wolf' }, false)).toEqual([
      wolf,
      prone,
    ])
    expect(await db.value(stamp, [c])).toBe(before)
  })

  it('unpinning needs no name and leaves no empty row behind', async () => {
    const u = await db.table(s)
    await db.asUser(u.dm)
    expect(await pin(s, u.c, { ...prone, name: null }, false)).toEqual([])
    expect(await rows(s, u.c)).toBe(0)
  })

  it('takes the references the app has and refuses the rest', async () => {
    const u = await db.table(s)
    await db.asUser(u.dm)
    const id = randomUUID()
    const good: [string, string][] = [
      ['rule', 'spell.fireball'],
      ['rule', 'spell.abcd1234--salt-wind'],
      ['rule', `homebrew.${id}`],
      ['creature', 'srd:abcd1234--yeti'],
      ['creature', `hb:${id}`],
      ['item', id],
    ]
    for (const [kind, ref] of good) await pin(s, u.c, { kind, ref, name: 'x'.repeat(120) })
    expect((await read(s, u.c))!.pins.map((p) => [p.kind, p.ref])).toEqual(good)
    const bad: [unknown, unknown, unknown, unknown?][] = [
      ['spell', 'spell.fireball', 'Bola de fuego'],
      [null, 'spell.fireball', 'Bola de fuego'],
      ['rule', null, 'Nada'],
      ['rule', 'fireball', 'Nada'],
      ['rule', 'spell.fireball\n', 'Nada'],
      ['rule', `spell.${'x'.repeat(101)}`, 'Nada'],
      ['rule', 'srd:wolf', 'Nada'],
      ['creature', 'wolf', 'Nada'],
      ['creature', 'hb:wolf', 'Nada'],
      ['creature', id, 'Nada'],
      ['item', 'srd:wolf', 'Nada'],
      ['item', `${id}0`, 'Nada'],
      ['rule', 'spell.light', null],
      ['rule', 'spell.light', ' '],
      ['rule', 'spell.light', 'x'.repeat(121)],
      ['rule', 'spell.light', 'Dos\nlineas'],
      ['rule', 'spell.light', 'Luz', null],
    ]
    for (const [kind, ref, name, on = true] of bad)
      await expect(
        pin(s, u.c, { kind, ref, name }, on),
        JSON.stringify([kind, ref, name]),
      ).rejects.toThrow(/^Invalid request$/)
    expect((await read(s, u.c))!.pins).toHaveLength(good.length)
  })

  it('stops at forty, where one that is there can still be sent again or taken off', async () => {
    const u = await db.table(s)
    await db.asUser(u.dm)
    const nth = (n: number): CheatPin => ({ kind: 'rule', ref: `rule.n-${n}`, name: `Regla ${n}` })
    for (let n = 1; n <= 40; n++) await pin(s, u.c, nth(n))
    await expect(pin(s, u.c, nth(41))).rejects.toThrow(/^Too many pins$/)
    expect(await pin(s, u.c, nth(40))).toHaveLength(40)
    await pin(s, u.c, nth(1), false)
    const pins = await pin(s, u.c, nth(41))
    expect(pins.map((p) => p.ref)).toEqual(Array.from({ length: 40 }, (_, i) => nth(i + 2).ref))
  })
})

describe('both files', () => {
  it('hold no escape that the transport would change, and weigh what one call can carry', () => {
    for (const file of files) {
      const sql = sqlOf(file)
      expect(sql).not.toMatch(/\\u/i)
      expect(sql).not.toContain('\r')
      expect(Buffer.byteLength(sql)).toBeLessThan(45_000)
    }
  })

  it('run twice and change nothing', async () => {
    const t = await db.table('public')
    await db.asUser(t.dm)
    await save('public', t.c, 'Se queda', 0)
    const state = () =>
      db.system<Row>(
        `select (select md5(string_agg(pg_get_functiondef(p.oid) || coalesce(p.proacl::text, ''), ''
              order by p.oid::regprocedure::text)) from pg_proc p
              where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace, 'pre'::regnamespace,
                'pre_private'::regnamespace)) functions,
            (select string_agg(coalesce(c.relacl::text, ''), ' ' order by c.oid) from pg_class c
              where c.relname = 'cheat_sheets') grants,
            (select string_agg(indexdef, ' ' order by indexdef) from pg_indexes where tablename = 'cheat_sheets') indexes,
            (select count(*)::int from pg_constraint c join pg_class r on r.oid = c.conrelid
              where r.relname = 'cheat_sheets') checks,
            (select count(*)::int from pre_admin.etl_schema_only where source_table = 'cheat_sheets') etl,
            (select md5(string_agg(x::text, '' order by x.campaign_id, x.user_id)) from private.cheat_sheets x) sheets`,
      )
    const before = await state()
    expect(before[0]).toMatchObject({ etl: 1 })
    for (const file of files) {
      await db.asSystem()
      await db.db.exec(sqlOf(file))
    }
    expect(await state()).toEqual(before)
  })

  it('stop on an incomplete PRE and change nothing', async () => {
    await db.asSystem()
    await db.db.exec('begin')
    try {
      await db.db.exec('drop function pre_private.admin_access_campaign_ids() cascade')
      await expect(db.db.exec(sqlOf(files[0]!))).rejects.toThrow(/Incomplete PRE prerequisites/)
    } finally {
      await db.db.exec('rollback')
    }
  })

  it('production and PRE do not touch each other', async () => {
    const t = await db.table('public')
    await db.asUser(t.dm)
    await save('public', t.c, 'Produccion', 0)
    await expect(read('pre', t.c)).rejects.toThrow(/^Forbidden$/)
    await expect(save('pre', t.c, 'Prueba', 1)).rejects.toThrow(/^Forbidden$/)
    expect(await rows('pre', t.c)).toBe(0)
  })
})
