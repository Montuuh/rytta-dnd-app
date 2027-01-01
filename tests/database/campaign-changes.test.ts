import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  json,
  openStash,
  priv,
  schemas,
  type Row,
  type Schema,
  type StashDb,
} from './stash-fixture.ts'

// RYT-300: each part of a campaign says that it changed, once in each operation, and only to its members.
let db: StashDb
beforeAll(async () => {
  db = await openStash()
}, 240000)
afterAll(() => db.db.close())

type Stamps = Record<string, { stamp: string; age: number }>
const stamps = (s: Schema, c: string) =>
  db.scalar<Stamps>(`select ${s}.get_campaign_stamps($1) result`, [c])
const written = async (s: Schema, c: string) =>
  (
    await db.system<{ part: string }>(
      `select part from ${s}.campaign_changes where campaign_id = $1 order by part`,
      [c],
    )
  ).map(({ part }) => part)
const forget = (s: Schema, c: string) =>
  db.system(`delete from ${s}.campaign_changes where campaign_id = $1`, [c])

describe.each(schemas)('%s campaign changes', (s) => {
  /** What one operation says, from nothing. */
  async function said(c: string, change: () => Promise<unknown>) {
    await forget(s, c)
    await change()
    return written(s, c)
  }
  const update = (table: string, set: string, character: string) => () =>
    db.system(
      `update ${s}.${table} set ${set} where ${table === 'characters' ? 'id' : 'character_id'} = $1`,
      [character],
    )

  it('says the part that changed, and nothing when nothing did', async () => {
    const t = await db.table(s)
    const { Bruna } = t.characters as { Bruna: string }
    expect(await said(t.c, update('characters', `name = 'Bruna II'`, Bruna))).toEqual(['people'])
    expect(await said(t.c, update('characters', 'name = name', Bruna))).toEqual([])
    expect(await said(t.c, update('character_sheets', 'armor_class = 15', Bruna))).toEqual([
      'sheets',
    ])
    expect(await said(t.c, update('character_vitals', 'temp_hp = temp_hp + 3', Bruna))).toEqual([
      'vitals',
    ])
    expect(await said(t.c, update('character_resources', 'exhaustion = 1', Bruna))).toEqual([
      'purses',
    ])
    expect(
      await said(t.c, () =>
        db.system(`update ${s}.campaigns set party_level = 4 where id = $1`, [t.c]),
      ),
    ).toEqual(['sheets'])
    expect(
      await said(t.c, () =>
        db.system(`update ${s}.campaigns set name = 'Otra' where id = $1`, [t.c]),
      ),
    ).toEqual([])
  })

  it('says a whole loot once for each part', async () => {
    const t = await db.table(s)
    const { Bruna, Sael } = t.characters as { Bruna: string; Sael: string }
    await db.asUser(t.dm)
    let potion = ''
    let rope = ''
    expect(
      await said(t.c, async () => {
        await db.asUser(t.dm)
        potion = await db.define(s, t.c, { name: 'Potion', value_gp: 50 })
      }),
    ).toEqual(['items'])
    await db.asUser(t.dm)
    rope = await db.define(s, t.c, { name: 'Rope', value_gp: 1 })
    const parts = await said(t.c, async () => {
      await db.asUser(t.dm)
      await db.rpc.loot(s, t.c, [
        { character_id: Bruna, definition_id: potion, quantity: 2, revision: 0 },
        { character_id: Bruna, definition_id: rope, quantity: 1, revision: 0 },
        { character_id: Sael, definition_id: potion, quantity: 1, revision: 0 },
      ])
    })
    expect(parts).toEqual(['things'])
    expect(await said(t.c, () => db.award(s, t, Bruna, 30))).toEqual(['purses'])
  })

  it('says a fight only when it can lock a sheet, never that one is being prepared', async () => {
    const t = await db.table(s)
    const { Bruna, Sael } = t.characters as { Bruna: string; Sael: string }
    const encounter = randomUUID()
    const fight = (sql: string, args: unknown[] = []) =>
      said(t.c, () => db.system(sql.replaceAll('$s', s), args))
    const enters = (character: string | null, hidden = false) =>
      fight(
        `insert into $s.encounter_combatants(campaign_id, encounter_id, kind, character_id, side, name, hidden,
             max_hp, current_hp)
           values ($1, $2, $3, $4, $5, 'Somebody', $6, 7, 7)`,
        [
          t.c,
          encounter,
          character ? 'character' : 'npc',
          character,
          character ? 'party' : 'enemy',
          hidden,
        ],
      )
    const becomes = (status: string) =>
      fight(`update $s.encounters set status = $2 where id = $1`, [encounter, status])

    // The draft, with somebody of the party and an ambush in it.
    expect(
      await fight(`insert into $s.encounters(id, campaign_id, name) values ($1, $2, 'Cueva')`, [
        encounter,
        t.c,
      ]),
    ).toEqual([])
    expect(await enters(Bruna)).toEqual([])
    expect(await enters(null, true)).toEqual([])
    // It starts, and from then on only who of the party is in it.
    expect(await becomes('initiative')).toEqual(['fights'])
    expect(await enters(Sael)).toEqual(['fights'])
    expect(await enters(null)).toEqual([])
    expect(await enters(null, true)).toEqual([])
    expect(
      await fight(`update $s.encounter_combatants set hidden = false where encounter_id = $1`, [
        encounter,
      ]),
    ).toEqual([])
    expect(
      await fight(`delete from $s.encounter_combatants where encounter_id = $1 and kind = 'npc'`, [
        encounter,
      ]),
    ).toEqual([])
    expect(await fight(`update $s.encounters set round = 2 where id = $1`, [encounter])).toEqual([])
    expect(
      await fight(`delete from $s.encounter_combatants where character_id = $1`, [Sael]),
    ).toEqual(['fights'])
    expect(await becomes('active')).toEqual(['fights'])
    expect(await becomes('ended')).toEqual(['fights'])
    expect(
      await fight(`delete from $s.encounter_combatants where character_id = $1`, [Bruna]),
    ).toEqual([])
  })

  it('gives each part another stamp after any change, whatever the order they arrive in', async () => {
    const t = await db.table(s)
    const { Bruna } = t.characters as { Bruna: string }
    await forget(s, t.c)
    await db.asUser(t.bruna)
    expect(await stamps(s, t.c)).toEqual({})
    await update('character_vitals', 'temp_hp = 5', Bruna)()
    await db.asUser(t.bruna)
    const first = await stamps(s, t.c)
    expect(Object.keys(first)).toEqual(['vitals'])
    expect(first.vitals!.age).toBeGreaterThanOrEqual(0)
    expect(first.vitals!.age).toBeLessThan(60)
    // One that began before and is committed after: its time is not the last.
    await db.system(
      `insert into ${s}.campaign_changes(campaign_id, part, created_at) values ($1, 'vitals', now() - interval '1 minute')`,
      [t.c],
    )
    await db.asUser(t.bruna)
    const second = await stamps(s, t.c)
    expect(second.vitals!.stamp).not.toBe(first.vitals!.stamp)
    await update('characters', `name = 'B'`, Bruna)()
    await db.asUser(t.dm)
    const third = await stamps(s, t.c)
    expect(third.vitals!.stamp).toBe(second.vitals!.stamp)
    expect(Object.keys(third).sort()).toEqual(['people', 'vitals'])
  })

  it('tells the members of the campaign and nobody else', async () => {
    const t = await db.table(s)
    const other = await db.table(s)
    const removed = await db.user('removed')
    await db.join(s, t.c, t.dm, removed)
    await db.role(s, t.c, t.dm, removed, null)
    const admin = await db.user('admin')
    await db.system(`insert into ${priv(s)}.super_admins(user_id) values ($1)`, [admin])
    const rows = async () =>
      (await db.db.query<Row>(`select * from ${s}.campaign_changes where campaign_id = $1`, [t.c]))
        .rows
    for (const who of [t.dm, t.bruna]) {
      await db.asUser(who)
      expect(Object.keys(await stamps(s, t.c))).toContain('people')
      const [row] = await rows()
      // Neither what, nor who, nor whose.
      expect(Object.keys(row!).sort()).toEqual(['campaign_id', 'created_at', 'id', 'part'])
    }
    for (const who of [t.outsider, removed, other.dm, other.bruna, admin]) {
      await db.asUser(who)
      await expect(stamps(s, t.c)).rejects.toThrow('Forbidden')
      await expect(stamps(s, randomUUID())).rejects.toThrow('Forbidden')
      expect(await rows()).toEqual([])
    }
    // The AI app of a member: it has nothing to keep up to date.
    for (const who of [t.dm, t.bruna]) {
      await db.asUser(who, { client_id: randomUUID() })
      await expect(stamps(s, t.c)).rejects.toThrow('Forbidden')
      expect(await rows()).toEqual([])
    }
    await db.asRole('anon')
    await expect(stamps(s, t.c)).rejects.toThrow('permission denied')
    await expect(rows()).rejects.toThrow('permission denied')
  })

  it('gives the rows of the last minute: a live channel needs no more', async () => {
    const t = await db.table(s)
    await forget(s, t.c)
    await db.system(
      `insert into ${s}.campaign_changes(campaign_id, part, created_at)
         values ($1, 'vitals', now() - interval '2 minutes'), ($1, 'purses', now())`,
      [t.c],
    )
    await db.asUser(t.bruna)
    const seen = await db.db.query<{ part: string }>(
      `select part from ${s}.campaign_changes where campaign_id = $1`,
      [t.c],
    )
    expect(seen.rows).toEqual([{ part: 'purses' }])
    expect(Object.keys(await stamps(s, t.c)).sort()).toEqual(['purses', 'vitals'])
  })

  it('is written by nobody', async () => {
    const t = await db.table(s)
    for (const who of [t.dm, t.bruna]) {
      await db.asUser(who)
      for (const sql of [
        `insert into ${s}.campaign_changes(campaign_id, part) values ('${t.c}', 'people')`,
        `update ${s}.campaign_changes set part = 'items'`,
        `delete from ${s}.campaign_changes`,
        `truncate ${s}.campaign_changes`,
        `select ${priv(s)}.campaign_changed()`,
      ])
        await expect(db.db.query(sql)).rejects.toThrow('permission denied')
    }
  })

  it('keeps a day, and the stamps move when the old ones go', async () => {
    const t = await db.table(s)
    await forget(s, t.c)
    await db.system(
      `insert into ${s}.campaign_changes(campaign_id, part, created_at)
         values ($1, 'items', now() - interval '25 hours'), ($1, 'items', now() - interval '23 hours')`,
      [t.c],
    )
    await db.asUser(t.dm)
    const before = await stamps(s, t.c)
    const report = await db.value<Record<string, number>>(
      `select ${priv(s)}.prune_stale_rows() result`,
    )
    expect(report.campaign_changes).toBeGreaterThanOrEqual(1)
    expect(await written(s, t.c)).toEqual(['items'])
    await db.asUser(t.dm)
    expect((await stamps(s, t.c)).items!.stamp).not.toBe(before.items!.stamp)
  })

  it('does not stop a campaign from being deleted', async () => {
    const dm = await db.user('olga')
    await db.asUser(dm)
    const c = await db.scalar(`select ${s}.create_campaign('Vacía') result`)
    await db.define(s, c, { name: 'Potion' })
    await db.system(`delete from ${s}.campaigns where id = $1`, [c])
    await db.asUser(dm)
    await expect(stamps(s, c)).rejects.toThrow('Forbidden')
  })
})

it('follows the signal in both environments, each with its own rows', async () => {
  expect(
    await db.system(
      `select schemaname from pg_publication_tables
        where pubname = 'supabase_realtime' and tablename = 'campaign_changes' order by 1`,
    ),
  ).toEqual([{ schemaname: 'pre' }, { schemaname: 'public' }])
  const t = await db.table('pre')
  expect(await written('pre', t.c)).toContain('people')
  expect(await written('public', t.c)).toEqual([])
  expect(json(await written('pre', t.c))).not.toBe('[]')
})
