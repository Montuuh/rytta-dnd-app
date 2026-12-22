import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  all,
  openNotices,
  priv,
  schemas,
  type Next,
  type Notices,
  type Schema,
} from './notices-fixture.ts'

// RYT-264: what gives a notice, to whom, and that no observer can touch the operation it watches.
// Reminders are asked for at fixed moments, so no test depends on the hour it runs at.
let n: Notices
beforeAll(async () => {
  n = await openNotices()
  await n.open()
}, 300_000)
afterAll(() => n.db.close())

type Table = Awaited<ReturnType<Notices['table']>>
type Combatant = { id: string; name: string }
const call = <T = Record<string, unknown>>(s: Schema, fn: string, args: unknown[]) =>
  n.scalar<T>(`select ${s}.${fn}(${args.map((_, i) => `$${i + 1}`).join(',')}) result`, args)

/** A fight, not started, in the order given: a name of a character of the table, or a creature. */
async function prepare(
  s: Schema,
  t: Table,
  order: { name: string; character?: string; hidden?: boolean }[],
) {
  await n.asUser(t.dm)
  const e = (
    await call<{ encounter_id: string }>(s, 'create_encounter', [t.c, 'Emboscada', randomUUID()])
  ).encounter_id
  await call(s, 'add_combatants', [
    t.c,
    e,
    JSON.stringify(
      order.map((x) =>
        x.character
          ? { kind: 'character', character_id: x.character }
          : { kind: 'npc', name: x.name, max_hp: 7, armor_class: 12, hidden: x.hidden ?? false },
      ),
    ),
    randomUUID(),
  ])
  const list = (await n.system(
    `select id, name from ${s}.encounter_combatants where encounter_id = $1`,
    [e],
  )) as Combatant[]
  const by = Object.fromEntries(list.map((x) => [x.name, x.id])) as Record<string, string>
  await n.asUser(t.dm)
  for (const [i, x] of order.entries())
    await call(s, 'set_initiative', [t.c, by[x.name], 30 - i, 0, randomUUID()])
  return { e, by }
}
const start = async (s: Schema, t: Table, e: string) => {
  await n.asUser(t.dm)
  await call(s, 'set_encounter_status', [t.c, e, 'active', randomUUID()])
}
const active = (s: Schema, e: string) =>
  n.value<string | null>(`select active_combatant result from ${s}.encounters where id = $1`, [e])
const advance = async (s: Schema, t: Table, e: string, by: string, direction = 1) => {
  const now = await active(s, e)
  await n.asUser(by)
  return call(s, 'advance_turn', [t.c, e, direction, now, randomUUID()])
}
const mine = <T extends { user_id: string }>(list: T[], who: string) =>
  list.filter((x) => x.user_id === who)

describe.each(schemas)('your turn in %s', (s) => {
  it('tells the Player whose turn it is, by name, and nobody else', async () => {
    const t = await n.table(s)
    for (const who of [t.dm, t.bruna, t.sael, t.outsider]) await n.phone(s, who)
    const { e } = await prepare(s, t, [
      { name: 'Bruna', character: t.characters.Bruna },
      { name: 'Goblin' },
      { name: 'Sael', character: t.characters.Sael },
    ])
    expect(await n.notices(s, t.c)).toEqual([])
    const before = await n.calls()
    // The fight starts: the first in order gets theirs, and the function is woken once.
    await start(s, t, e)
    expect((await n.notices(s, t.c)).map((x) => [x.kind, x.user_id, x.wait])).toEqual([
      ['turn', t.bruna, 0],
    ])
    expect(await n.calls()).toBe(before + 1)
    const [first] = await n.sent(s, t.c)
    expect(first).toMatchObject({
      kind: 'turn',
      language: 'es',
      facts: { kind: 'turn', character: 'Bruna', module: 'combat' },
      campaign: { id: t.c, name: 'La Puerta de Sal', several: false },
    })
    expect(first!.ttl).toBeGreaterThan(280)
    expect(first!.ttl).toBeLessThanOrEqual(300)
    // The goblin: nothing. Then Sael.
    await advance(s, t, e, t.bruna)
    expect(await n.notices(s, t.c)).toHaveLength(1)
    await advance(s, t, e, t.dm)
    expect((await n.sent(s, t.c)).map((x) => x.facts)).toEqual([
      { kind: 'turn', character: 'Sael', module: 'combat' },
    ])
  })

  it('leaves no trace of a hidden creature, a hidden character, a lair or a character without Player', async () => {
    const t = await n.table(s)
    for (const who of [t.dm, t.bruna, t.sael]) await n.phone(s, who)
    await n.asUser(t.dm)
    const free = await call<string>(s, 'create_character', [t.c, 'Sin dueño'])
    const { e, by } = await prepare(s, t, [
      { name: 'Goblin' },
      { name: 'Sin dueño', character: free },
      { name: 'Ogro', hidden: true },
      { name: 'Bruna', character: t.characters.Bruna },
    ])
    await start(s, t, e)
    await advance(s, t, e, t.dm)
    const calls = await n.calls()
    // Written by hand: the functions already skip and refuse the hidden ones.
    const point = async (who: string) => {
      await n.asUser(t.dm)
      await n.db.exec('reset role')
      const warnings: unknown[] = []
      await n.db.query(
        `update ${s}.encounters set active_combatant = $2, round = round + 1 where id = $1`,
        [e, who],
        { onNotice: (m) => warnings.push(m) },
      )
      return warnings
    }
    expect(await point(by.Ogro!)).toEqual([])
    await n.system(`update ${s}.encounter_combatants set hidden = true where id = $1`, [by.Bruna])
    expect(await point(by.Bruna!)).toEqual([])
    await n.system(
      `update ${s}.encounter_combatants set hidden = false, defeated = true where id = $1`,
      [by.Bruna],
    )
    expect(await point(by.Bruna!)).toEqual([])
    expect(await n.notices(s, t.c)).toEqual([])
    expect(await n.calls()).toBe(calls)
    // One that is hidden after its turn began is not sent either.
    await n.system(`update ${s}.encounter_combatants set defeated = false where id = $1`, [
      by.Bruna,
    ])
    await point(by.Bruna!)
    expect(await n.notices(s, t.c)).toHaveLength(1)
    await n.system(`update ${s}.encounter_combatants set hidden = true where id = $1`, [by.Bruna])
    expect(await n.sent(s, t.c)).toEqual([])
    expect((await n.notices(s, t.c))[0]).toMatchObject({ state: 'dropped', reason: 'stale' })
  })

  it('tells nobody who passed the turn, and each character of one Player apart', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    const second = await n.own(s, t.c, t.bruna, 'Tomás')
    const { e } = await prepare(s, t, [
      { name: 'Bruna', character: t.characters.Bruna },
      { name: 'Tomás', character: second },
    ])
    await start(s, t, e)
    expect((await n.sent(s, t.c)).map((x) => x.facts)).toEqual([
      { kind: 'turn', character: 'Bruna', module: 'combat' },
    ])
    // She ends her first turn herself: she knows. The DM passing it is another thing.
    await n.system(`update ${s}.characters set is_active = true where id = $1`, [
      t.characters.Bruna,
    ])
    await advance(s, t, e, t.bruna)
    expect(await n.notices(s, t.c)).toHaveLength(1)
    await advance(s, t, e, t.dm)
    await advance(s, t, e, t.dm)
    expect((await n.sent(s, t.c)).map((x) => x.facts)).toEqual([
      { kind: 'turn', character: 'Tomás', module: 'combat' },
    ])
  })

  it('rings again each round in a fight of one', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    const { e } = await prepare(s, t, [{ name: 'Bruna', character: t.characters.Bruna }])
    await start(s, t, e)
    expect(await n.sent(s, t.c)).toHaveLength(1)
    await advance(s, t, e, t.dm)
    expect(await n.sent(s, t.c)).toHaveLength(1)
    expect(new Set((await n.notices(s, t.c)).map((x) => x.event_key)).size).toBe(2)
  })

  it('does not ring twice in a round after a step back, unless it never rang', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    await n.phone(s, t.sael)
    const { e, by } = await prepare(s, t, [
      { name: 'Goblin' },
      { name: 'Bruna', character: t.characters.Bruna },
      { name: 'Sael', character: t.characters.Sael },
    ])
    await start(s, t, e)
    // "Next, next": Bruna's was never sent, and what passed is not told.
    await advance(s, t, e, t.dm)
    await advance(s, t, e, t.dm)
    expect((await n.sent(s, t.c)).map((x) => x.facts)).toEqual([
      { kind: 'turn', character: 'Sael', module: 'combat' },
    ])
    expect(mine(await n.notices(s, t.c), t.bruna)).toEqual([
      expect.objectContaining({ state: 'dropped', reason: 'stale' }),
    ])
    // Back to Bruna: hers rings now. Forward to Sael: his already did.
    await advance(s, t, e, t.dm, -1)
    expect((await n.sent(s, t.c)).map((x) => x.facts)).toEqual([
      { kind: 'turn', character: 'Bruna', module: 'combat' },
    ])
    await advance(s, t, e, t.dm)
    expect(await n.sent(s, t.c)).toEqual([])
    // A jump of the DM to the same turn: neither.
    await n.asUser(t.dm)
    await call(s, 'set_active_turn', [t.c, e, by.Bruna, by.Sael, randomUUID()])
    expect(await n.sent(s, t.c)).toEqual([])
    expect(await n.notices(s, t.c)).toHaveLength(2)
  })

  it('drops the turn when the fight ends, and tells the one who gets it when somebody leaves', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    const { e, by } = await prepare(s, t, [
      { name: 'Goblin' },
      { name: 'Bruna', character: t.characters.Bruna },
    ])
    await start(s, t, e)
    await n.asUser(t.dm)
    await call(s, 'remove_combatant', [t.c, by.Goblin, randomUUID()])
    expect(await n.notices(s, t.c)).toEqual([
      expect.objectContaining({ kind: 'turn', state: 'pending' }),
    ])
    await n.asUser(t.dm)
    await call(s, 'set_encounter_status', [t.c, e, 'ended', randomUUID()])
    expect(await n.sent(s, t.c)).toEqual([])
    expect((await n.notices(s, t.c))[0]).toMatchObject({ reason: 'stale' })
  })

  it('opens the map when Combat is closed to Players, and stays quiet with both closed', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    const { e } = await prepare(s, t, [{ name: 'Bruna', character: t.characters.Bruna }])
    await n.modules(s, t.c, t.dm, ['party', 'tabletop'])
    await start(s, t, e)
    expect((await n.sent(s, t.c)).map((x) => x.facts)).toEqual([
      { kind: 'turn', character: 'Bruna', module: 'tabletop' },
    ])
    await n.modules(s, t.c, t.dm, ['party'])
    await advance(s, t, e, t.dm)
    expect(await n.notices(s, t.c)).toHaveLength(1)
  })

  it('writes nothing for a change that moves no turn', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    const { e } = await prepare(s, t, [{ name: 'Bruna', character: t.characters.Bruna }])
    await start(s, t, e)
    await n.sent(s, t.c)
    await n.asUser(t.dm)
    await n.db.exec('reset role')
    await n.db.query(
      `update ${s}.encounters set revision = revision + 1, status = status, round = round where id = $1`,
      [e],
    )
    expect(await n.notices(s, t.c)).toHaveLength(1)
  })
})

describe.each(schemas)('something you were given in %s', (s) => {
  const item = async (t: Table, name: string) => {
    await n.asUser(t.dm)
    return (
      await n.scalar<{ id: string }>(
        `select ${s}.save_item_definition($1,null,null,$2,$3) result`,
        [
          t.c,
          JSON.stringify({ name, category: 'consumable', value_gp: 10, weight_tenths: 1 }),
          randomUUID(),
        ],
      )
    ).id
  }

  it('one hand-out of three objects to two characters of one Player is one notice', async () => {
    const t = await n.table(s)
    for (const who of [t.dm, t.bruna, t.sael]) await n.phone(s, who)
    const second = await n.own(s, t.c, t.bruna, 'Tomás')
    const things = [await item(t, 'Poción'), await item(t, 'Cuerda'), await item(t, 'Antorcha')]
    const before = await n.calls()
    await n.asUser(t.dm)
    await n.db.query('begin')
    try {
      await n.db.query(`select ${s}.distribute_loot($1,$2,null,$3,$4)`, [
        t.c,
        JSON.stringify(
          things.slice(0, 2).map((definition_id) => ({
            character_id: t.characters.Bruna,
            definition_id,
            quantity: 1,
            revision: 0,
          })),
        ),
        randomUUID(),
        JSON.stringify({
          lines: [{ character_id: t.characters.Bruna, amount: 5 }],
          reason: 'Botín',
        }),
      ])
      await n.db.query(`select ${s}.grant_item($1,$2,$3,1,$4)`, [
        t.c,
        second,
        things[2],
        randomUUID(),
      ])
      await n.db.query('commit')
    } catch (error) {
      await n.db.query('rollback')
      throw error
    }
    expect(
      await n.value(
        `select count(*)::int result from ${priv(s)}.player_news where campaign_id = $1`,
        [t.c],
      ),
    ).toBe(2)
    expect((await n.notices(s, t.c)).map((x) => [x.kind, x.user_id])).toEqual([['gift', t.bruna]])
    expect(await n.calls()).toBe(before + 1)
    const [row] = await n.sent(s, t.c)
    expect(row!.facts).toMatchObject({ kind: 'gift' })
    expect([t.characters.Bruna, second]).toContain(
      (row!.facts as { character_id: string }).character_id,
    )
    // Neither the table nor what travels says what it was.
    const stored = await n.system(
      `select facts from ${priv(s)}.push_outbox where campaign_id = $1`,
      [t.c],
    )
    expect(JSON.stringify([stored, row!.facts])).not.toMatch(/Poción|Cuerda|Botín|amount|delta/)
  })

  it('gold alone is a gift, a charge is not, and an undo before it leaves takes it back', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    const group = await n.gold(s, t.c, t.dm, [[t.characters.Bruna!, 50]])
    expect((await n.sent(s, t.c)).map((x) => x.facts)).toEqual([
      { kind: 'gift', character_id: t.characters.Bruna },
    ])
    // The same request again, a charge: nothing new.
    await n.gold(s, t.c, t.dm, [[t.characters.Bruna!, 50]], group)
    await n.asUser(t.dm)
    await n.db.query(`select ${s}.charge_gold($1,$2,$3)`, [
      t.c,
      JSON.stringify({
        lines: [{ character_id: t.characters.Bruna, amount: 5 }],
        reason: 'Fianza',
      }),
      randomUUID(),
    ])
    expect(await n.notices(s, t.c)).toHaveLength(1)
    const wrong = await n.gold(s, t.c, t.dm, [[t.characters.Bruna!, 7]])
    await n.asUser(t.dm)
    await n.db.query(`select ${s}.undo_gold($1,$2,$3)`, [t.c, wrong, randomUUID()])
    expect(await n.sent(s, t.c)).toEqual([])
    expect((await n.notices(s, t.c)).at(-1)).toMatchObject({ kind: 'gift', reason: 'stale' })
  })

  it('news of another kind, and a closed inventory, send nothing', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    await n.asUser(t.dm)
    await n.db.exec('reset role')
    for (const [kind, payload] of [
      ['order_decided', { status: 'completed' }],
      ['trade_ended', { status: 'completed' }],
      ['proposal_decided', { status: 'accepted' }],
      ['kit_undone', {}],
      ['item_removed', {}],
      ['gold_changed', { delta: -3 }],
    ])
      await n.db.query(
        `insert into ${priv(s)}.player_news(campaign_id, user_id, character_id, kind, module, payload)
           values ($1,$2,$3,$4,${priv(s)}.news_module($4),$5)`,
        [t.c, t.bruna, t.characters.Bruna, kind, JSON.stringify(payload)],
      )
    expect(await n.notices(s, t.c)).toEqual([])
    await n.modules(s, t.c, t.dm, ['party', 'combat'])
    await n.gold(s, t.c, t.dm, [[t.characters.Bruna!, 9]])
    expect(await n.notices(s, t.c)).toEqual([])
    // Closed between the gift and its leaving.
    await n.modules(s, t.c, t.dm, ['party', 'inventory'])
    await n.gold(s, t.c, t.dm, [[t.characters.Bruna!, 9]])
    await n.modules(s, t.c, t.dm, ['party'])
    expect(await n.sent(s, t.c)).toEqual([])
    expect(await n.notices(s, t.c)).toEqual([expect.objectContaining({ reason: 'stale' })])
  })
})

// The next session ---------------------------------------------------------------------------------

const zone = 'Europe/Madrid'
const base = Date.now()
const day = (offset: number) => new Date(base + offset * 86_400_000).toISOString().slice(0, 10)
type Draft = { day: string; time: string; place: string; note: string }
const draft = (over: Partial<Draft> = {}): Draft => ({
  day: day(16),
  time: '19:00',
  place: 'Casa de Koka',
  note: '',
  ...over,
})
async function setDate(s: Schema, t: Table, d: Draft, seen: Next | null, by = t.dm) {
  await n.asUser(by)
  return (
    await call<{ next: Next }>(s, 'set_next_session', [
      t.c,
      d.day,
      d.time,
      zone,
      d.place,
      d.note,
      seen?.id ?? null,
      seen?.revision ?? null,
      randomUUID(),
    ])
  ).next
}
const removeDate = async (s: Schema, t: Table, next: Next) => {
  await n.asUser(t.dm)
  await call(s, 'remove_next_session', [t.c, next.id, next.revision, randomUUID()])
}
const answer = async (s: Schema, t: Table, who: string, next: Next, going: boolean) => {
  await n.asUser(who)
  await call(s, 'answer_next_session', [t.c, next.id, next.day_revision, going, '', randomUUID()])
}
const changes = (rows: { kind: string; facts: unknown }[]) =>
  rows.filter((r) => r.kind === 'next').map((r) => (r.facts as { change: string }).change)

describe.each(schemas)('a new date and its changes in %s', (s) => {
  it('tells every member but who set it, 90 seconds later and without the place', async () => {
    const t = await n.table(s)
    const other = await n.user('segundo-dm')
    await n.join(s, t.c, t.dm, other)
    await n.role(s, t.c, t.dm, other, 'dm')
    for (const who of [t.dm, other, t.bruna, t.sael, t.outsider]) await n.phone(s, who)
    const calls = await n.calls()
    const next = await setDate(s, t, draft(), null)
    const rows = await n.notices(s, t.c)
    expect(rows.map((x) => x.user_id).sort()).toEqual([other, t.bruna, t.sael].sort())
    expect(new Set(rows.map((x) => x.wait))).toEqual(new Set([90]))
    expect(await n.calls()).toBe(calls)
    expect(await n.claim(s)).toEqual([])
    const told = await n.sent(s, t.c)
    expect(told.map((x) => x.facts)).toHaveLength(3)
    for (const row of told)
      expect(row.facts).toEqual({
        kind: 'next',
        change: 'new',
        starts_at: next.starts_at,
        time_zone: zone,
        dm: row.facts.kind === 'next' && row.facts.dm,
      })
    expect(told.filter((x) => x.facts.kind === 'next' && x.facts.dm)).toHaveLength(1)
    const everything = JSON.stringify([
      told,
      await n.system(`select * from ${priv(s)}.push_outbox where campaign_id = $1`, [t.c]),
    ])
    expect(everything).not.toMatch(/Casa de Koka/)
  })

  it('a typo corrected within the 90 seconds is one notice, with what is true at the end', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    let next = await setDate(s, t, draft({ time: '09:00' }), null)
    next = await setDate(s, t, draft({ time: '19:00' }), next)
    next = await setDate(s, t, draft({ day: day(17), place: 'El local' }), next)
    const told = await n.sent(s, t.c)
    expect(told).toHaveLength(1)
    expect(told[0]!.facts).toMatchObject({ change: 'new', starts_at: next.starts_at })
    expect(await n.notices(s, t.c)).toHaveLength(1)
  })

  it('keeps the strongest of several changes: day, then hour, then place; a note is none', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    let next = await setDate(s, t, draft(), null)
    await n.sent(s, t.c)
    next = await setDate(s, t, draft({ note: 'Traed dados' }), next)
    expect(await n.notices(s, t.c)).toHaveLength(1)
    next = await setDate(s, t, draft({ note: 'Traed dados', place: 'El local' }), next)
    expect(changes(await n.sent(s, t.c))).toEqual(['place'])
    next = await setDate(s, t, draft({ place: 'La plaza' }), next)
    next = await setDate(s, t, draft({ place: 'La plaza', time: '20:00' }), next)
    next = await setDate(s, t, draft({ place: 'La plaza', time: '21:00' }), next)
    expect(changes(await n.sent(s, t.c))).toEqual(['hour'])
    next = await setDate(s, t, draft({ place: 'La plaza', time: '20:00' }), next)
    next = await setDate(s, t, draft({ place: 'La plaza', time: '20:00', day: day(18) }), next)
    next = await setDate(s, t, draft({ place: 'La plaza', time: '22:00', day: day(18) }), next)
    const told = await n.sent(s, t.c)
    expect(changes(told)).toEqual(['day'])
    expect(told[0]!.facts).toMatchObject({ starts_at: next.starts_at })
  })

  it('an hour that goes back to what it was says nothing, or only that the place changed', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    let next = await setDate(s, t, draft(), null)
    await n.sent(s, t.c)
    next = await setDate(s, t, draft({ time: '20:00' }), next)
    next = await setDate(s, t, draft(), next)
    expect(await n.sent(s, t.c)).toEqual([])
    next = await setDate(s, t, draft({ time: '20:00' }), next)
    await setDate(s, t, draft({ place: 'El local' }), next)
    expect(changes(await n.sent(s, t.c))).toEqual(['place'])
  })

  it('removing a date nobody was told of says nothing; any other removal is told', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    await removeDate(s, t, await setDate(s, t, draft(), null))
    expect(await n.sent(s, t.c)).toEqual([])
    const next = await setDate(s, t, draft(), null)
    await n.sent(s, t.c)
    await removeDate(s, t, next)
    expect((await n.sent(s, t.c)).map((x) => x.facts)).toEqual([
      { kind: 'next', change: 'removed', starts_at: next.starts_at, time_zone: zone, dm: false },
    ])
    // Removed and set again at once: only the new one is told.
    const again = await setDate(s, t, draft({ day: day(20) }), null)
    await n.sent(s, t.c)
    await removeDate(s, t, again)
    await setDate(s, t, draft({ day: day(21) }), null)
    expect(changes(await n.sent(s, t.c))).toEqual(['new'])
  })

  it('whoever said no hears of another day, not of the hour, the place or the end', async () => {
    const t = await n.table(s)
    for (const who of [t.bruna, t.sael]) await n.phone(s, who)
    let next = await setDate(s, t, draft(), null)
    await n.sent(s, t.c)
    await answer(s, t, t.bruna, next, true)
    await answer(s, t, t.sael, next, false)
    const who = async () =>
      (await n.notices(s, t.c)).filter((x) => x.state === 'pending').map((x) => x.user_id)
    next = await setDate(s, t, draft({ time: '20:00' }), next)
    expect(await who()).toEqual([t.bruna])
    // And one who says no while it waits does not get it either.
    await answer(s, t, t.bruna, next, false)
    expect(await n.sent(s, t.c)).toEqual([])
    await answer(s, t, t.bruna, next, true)
    next = await setDate(s, t, draft({ time: '20:00', place: 'El local' }), next)
    expect(await who()).toEqual([t.bruna])
    await n.sent(s, t.c)
    next = await setDate(s, t, draft({ day: day(19) }), next)
    expect((await who()).sort()).toEqual([t.bruna, t.sael].sort())
    await n.sent(s, t.c)
    await answer(s, t, t.sael, next, false)
    await removeDate(s, t, next)
    expect(await who()).toEqual([t.bruna])
  })

  it('is worth sending for three days, and never after the start', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    const life = async () =>
      (
        await n.system<{ hours: number; late: boolean }>(
          `select extract(epoch from o.expires_at - now())::float8 / 3600 hours, o.expires_at > x.starts_at late
             from ${priv(s)}.push_outbox o join ${priv(s)}.next_sessions x on x.id = o.subject_id
            where o.campaign_id = $1 and o.state = 'pending'`,
          [t.c],
        )
      )[0]!
    let next = await setDate(s, t, draft({ day: day(28) }), null)
    expect((await life()).hours).toBeGreaterThan(71.9)
    expect((await life()).hours).toBeLessThanOrEqual(72)
    // Corrected while it waits: counted from the correction, and the start when it comes first.
    next = await setDate(s, t, draft({ day: day(27) }), next)
    expect((await life()).hours).toBeLessThanOrEqual(72)
    next = await setDate(s, t, draft({ day: day(2) }), next)
    expect(await life()).toMatchObject({ late: false })
    expect((await life()).hours).toBeLessThan(68)
    const [row] = await n.sent(s, t.c)
    expect(row!.ttl).toBeLessThanOrEqual((Date.parse(next.starts_at) - Date.now()) / 1000 + 5)
  })

  it('what the DM hears about the answers is worth three days too', async () => {
    const t = await n.table(s)
    await n.phone(s, t.dm)
    const next = await setDate(s, t, draft({ day: day(28) }), null)
    for (const who of [t.bruna, t.sael, t.ilse]) await answer(s, t, who, next, true)
    await n.sent(s, t.c)
    await answer(s, t, t.sael, next, false)
    const rows = await n.system<{ kind: string; hours: number }>(
      `select o.kind, extract(epoch from o.expires_at - o.created_at)::float8 / 3600 hours
         from ${priv(s)}.push_outbox o where o.campaign_id = $1 order by o.kind`,
      [t.c],
    )
    expect(rows.map((row) => row.kind)).toEqual(['all_answered', 'dropped_out'])
    for (const row of rows) expect(row.hours).toBeLessThanOrEqual(72)
  })

  it('whoever has already answered the new day has seen it', async () => {
    const t = await n.table(s)
    for (const who of [t.bruna, t.sael]) await n.phone(s, who)
    const next = await setDate(s, t, draft(), null)
    await answer(s, t, t.bruna, next, true)
    expect((await n.sent(s, t.c)).map((x) => x.kind)).toEqual(['next'])
    expect(mine(await n.notices(s, t.c), t.bruna)).toEqual([
      expect.objectContaining({ state: 'dropped', reason: 'seen' }),
    ])
  })

  it('starting the game, ending it and a date already past say nothing', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    const next = await setDate(s, t, draft(), null)
    await n.sent(s, t.c)
    const store = async (assignment: string) => {
      await n.asUser(t.dm)
      await n.db.exec('reset role')
      await n.db.query(`update ${priv(s)}.next_sessions set ${assignment} where id = $1`, [next.id])
    }
    await store('started_at = now()')
    await store('ended_at = now()')
    await removeDate(s, t, next)
    expect(await n.notices(s, t.c)).toHaveLength(1)
  })
})

describe.each(schemas)('the reminders in %s', (s) => {
  /** Stores a date as if it had been set at a moment, and what each has answered by then. */
  const dated = async (
    t: Table,
    over: {
      starts: string
      set?: string
      zone?: string
      yes?: string[]
      no?: string[]
      answered?: string
    },
  ) => {
    await n.system(`delete from ${priv(s)}.next_sessions where campaign_id = $1`, [t.c])
    const id = await n.value(
      `insert into ${priv(s)}.next_sessions(campaign_id, starts_at, time_zone, day_set_at)
         values ($1,$2,$3,$4) returning id result`,
      [t.c, over.starts, over.zone ?? zone, over.set ?? '2099-01-01T12:00:00Z'],
    )
    for (const [list, going] of [
      [over.yes, true],
      [over.no, false],
    ] as const)
      for (const who of list ?? [])
        await n.system(
          `insert into ${priv(s)}.next_session_answers(session_id, campaign_id, day_revision, user_id, going, updated_at)
             values ($1,$2,1,$3,$4,$5)`,
          [id, t.c, who, going, over.answered ?? '2099-01-01T12:00:00Z'],
        )
    return id
  }
  const at = async (t: Table, moment: string) => {
    await n.system(`delete from ${priv(s)}.push_outbox where campaign_id = $1`, [t.c])
    await n.system(`select ${priv(s)}.push_reminders($1::timestamptz)`, [moment])
    return (await n.notices(s, t.c)).map((x) => [x.kind, x.user_id])
  }
  // A Thursday: 2099-01-08 at 19:00 in Madrid, one hour ahead of UTC.
  const starts = '2099-01-08T18:00:00Z'

  it('the eve at 18:00 to who comes, and only then', async () => {
    const t = await n.table(s)
    for (const who of [t.dm, t.bruna, t.sael, t.ilse]) await n.phone(s, who)
    const id = await dated(t, { starts, yes: [t.bruna], no: [t.sael] })
    expect(await at(t, '2099-01-07T16:59:59Z')).toEqual([])
    expect(await at(t, '2099-01-07T17:00:00Z')).toEqual([['remind_going', t.bruna]])
    expect((await n.notices(s, t.c))[0]).toMatchObject({
      event_key: `eve:${id}:1`,
      facts: { day: 1 },
    })
    expect(await at(t, '2099-01-07T19:59:59Z')).toEqual([['remind_going', t.bruna]])
    expect(await at(t, '2099-01-07T20:01:00Z')).toEqual([])
  })

  it('two days before at 18:00 to who has not answered; it lasts until the eve', async () => {
    const t = await n.table(s)
    for (const who of [t.dm, t.bruna, t.sael, t.ilse]) await n.phone(s, who)
    await n.system(
      `update ${s}.campaign_members set joined_at = '2098-01-01' where campaign_id = $1`,
      [t.c],
    )
    await dated(t, { starts, yes: [t.bruna], no: [t.sael] })
    expect(await at(t, '2099-01-06T16:59:00Z')).toEqual([])
    expect(await at(t, '2099-01-06T17:00:00Z')).toEqual([['remind_unanswered', t.ilse]])
    expect(new Date((await n.notices(s, t.c))[0]!.expires).toISOString()).toBe(
      '2099-01-07T17:00:00.000Z',
    )
    expect(await at(t, '2099-01-06T20:01:00Z')).toEqual([])
    // Somebody who came in after that moment has the date in front of them.
    await n.system(
      `update ${s}.campaign_members set joined_at = '2099-01-06T17:30:00Z' where campaign_id = $1 and user_id = $2`,
      [t.c, t.ilse],
    )
    expect(await at(t, '2099-01-06T18:00:00Z')).toEqual([])
  })

  it('is 18:00 on the wall across the change of hour, and in the zone of the table', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    // Madrid goes to summer time on Sunday 2099-03-29: the eve is still on winter time.
    await dated(t, { starts: '2099-03-29T17:00:00Z', yes: [t.bruna] })
    expect(await at(t, '2099-03-28T16:59:00Z')).toEqual([])
    expect(await at(t, '2099-03-28T17:00:00Z')).toHaveLength(1)
    await dated(t, { starts: '2099-03-30T17:00:00Z', yes: [t.bruna] })
    expect(await at(t, '2099-03-29T15:59:00Z')).toEqual([])
    expect(await at(t, '2099-03-29T16:00:00Z')).toHaveLength(1)
    await dated(t, { starts: '2099-01-09T00:00:00Z', zone: 'America/Bogota', yes: [t.bruna] })
    expect(await at(t, '2099-01-07T22:59:00Z')).toEqual([])
    expect(await at(t, '2099-01-07T23:00:00Z')).toHaveLength(1)
  })

  it('does not come right after the date itself', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    // Set at 13:00 of the eve, and at 12:00.
    await dated(t, { starts, yes: [t.bruna], set: '2099-01-07T12:00:00Z' })
    expect(await at(t, '2099-01-07T17:00:00Z')).toEqual([])
    await dated(t, { starts, yes: [t.bruna], set: '2099-01-07T11:00:00Z' })
    expect(await at(t, '2099-01-07T17:00:00Z')).toHaveLength(1)
    // A yes given at 18:20 needs no reminder at 18:21.
    await dated(t, { starts, yes: [t.bruna], answered: '2099-01-07T17:20:00Z' })
    expect(await at(t, '2099-01-07T17:21:00Z')).toEqual([])
  })

  it('once per day: a changed hour does not repeat it, a moved day starts again', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    const id = await dated(t, { starts, yes: [t.bruna] })
    const remind = (moment: string) =>
      n.system(`select ${priv(s)}.push_reminders($1::timestamptz)`, [moment])
    const keys = async () => (await n.notices(s, t.c)).map((x) => x.event_key)
    await remind('2099-01-07T17:00:00Z')
    await n.system(
      `update ${priv(s)}.push_outbox set state = 'sent', settled_at = now() where campaign_id = $1`,
      [t.c],
    )
    await remind('2099-01-07T17:01:00Z')
    await n.system(
      `update ${priv(s)}.next_sessions set starts_at = '2099-01-08T19:00:00Z' where id = $1`,
      [id],
    )
    await remind('2099-01-07T17:02:00Z')
    expect(await keys()).toEqual([`eve:${id}:1`])
    await n.system(`delete from ${priv(s)}.next_session_answers where session_id = $1`, [id])
    await n.system(
      `update ${priv(s)}.next_sessions set starts_at = '2099-01-15T18:00:00Z', day_revision = 2 where id = $1`,
      [id],
    )
    await n.system(
      `insert into ${priv(s)}.next_session_answers(session_id, campaign_id, day_revision, user_id, going, updated_at)
         values ($1,$2,2,$3,true,'2099-01-08')`,
      [id, t.c, t.bruna],
    )
    await remind('2099-01-14T17:00:00Z')
    expect((await keys()).sort()).toEqual([`eve:${id}:1`, `eve:${id}:2`])
  })

  it('a zone the server lost costs that table alone, and a game being played has none', async () => {
    const lost = await n.table(s)
    const fine = await n.table(s)
    const playing = await n.table(s)
    for (const t of [lost, fine, playing]) await n.phone(s, t.bruna)
    await dated(lost, { starts, yes: [lost.bruna] })
    await dated(fine, { starts, yes: [fine.bruna] })
    await dated(playing, { starts, yes: [playing.bruna] })
    await n.system(
      `update ${priv(s)}.next_sessions set time_zone = 'Atlantis/Gone' where campaign_id = $1`,
      [lost.c],
    )
    await n.system(`select ${priv(s)}.push_reminders('2099-01-07T17:00:00Z')`)
    expect(await n.notices(s, lost.c)).toEqual([])
    expect(await n.notices(s, fine.c)).toHaveLength(1)
    // Held by a silence until the day itself, when the table is already playing: not sent.
    const today = await n.value(
      `insert into ${s}.chronicle_sessions(id, campaign_id, episode) values (gen_random_uuid(), $1, 1) returning id result`,
      [playing.c],
    )
    expect(today).toBeTruthy()
    const read = (moment: string) =>
      n.value<boolean>(
        `select ${priv(s)}.push_playing(x, $2::timestamptz) result from ${priv(s)}.next_sessions x where campaign_id = $1`,
        [playing.c, moment],
      )
    expect(await read('2099-01-08T08:00:00Z')).toBe(true)
    expect(await read('2099-01-07T17:00:00Z')).toBe(false)
  })

  it('reads the answer again when it leaves', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    const next = await setDate(s, t, draft(), null)
    await answer(s, t, t.bruna, next, true)
    await n.system(`delete from ${priv(s)}.push_outbox where campaign_id = $1`, [t.c])
    const queue = (kind: string) =>
      n.system(
        `select ${priv(s)}.push_queue($1,$2,$3,$3 || ':k',$4,'{"day": 1}',now(),now() + interval '1 day')`,
        [t.bruna, t.c, kind, next.id],
      )
    await queue('remind_unanswered')
    expect(await n.sent(s, t.c)).toEqual([])
    await queue('remind_going')
    expect((await n.sent(s, t.c)).map((x) => x.facts)).toEqual([
      { kind: 'remind_going', starts_at: next.starts_at, time_zone: zone },
    ])
    await n.system(`delete from ${priv(s)}.push_outbox where campaign_id = $1`, [t.c])
    await queue('remind_going')
    await answer(s, t, t.bruna, next, false)
    expect(await n.sent(s, t.c)).toEqual([])
  })
})

describe.each(schemas)('what the DM hears of the answers in %s', (s) => {
  const answered = async () => {
    const t = await n.table(s)
    for (const who of [t.dm, t.bruna]) await n.phone(s, who)
    const next = await setDate(s, t, draft(), null)
    await n.sent(s, t.c)
    return { t, next }
  }
  const forDm = async (t: Table) => mine(await n.notices(s, t.c), t.dm)

  it('one when everybody has answered, with the counts of a minute later', async () => {
    const { t, next } = await answered()
    await answer(s, t, t.bruna, next, true)
    await answer(s, t, t.sael, next, true)
    expect(await forDm(t)).toEqual([])
    await answer(s, t, t.ilse, next, true)
    expect(await forDm(t)).toEqual([
      expect.objectContaining({ kind: 'all_answered', wait: 60, event_key: `all:${next.id}:1` }),
    ])
    // A change of mind while it waits is in the count, and is no second notice.
    await answer(s, t, t.sael, next, false)
    expect(await forDm(t)).toHaveLength(1)
    expect((await n.sent(s, t.c)).map((x) => x.facts)).toEqual([
      { kind: 'all_answered', going: 2, total: 3, starts_at: next.starts_at, time_zone: zone },
    ])
    // However much the answers flip, or somebody joins later, once per day.
    await answer(s, t, t.sael, next, true)
    const late = await n.user('late')
    await n.join(s, t.c, t.dm, late)
    await answer(s, t, late, next, true)
    expect(await forDm(t)).toHaveLength(1)
    // Players never hear of the answers of others.
    expect(mine(await n.notices(s, t.c), t.bruna).map((x) => x.kind)).toEqual(['next'])
  })

  it('one more for each person who drops out after that, unless they come back at once', async () => {
    const { t, next } = await answered()
    for (const who of [t.bruna, t.sael, t.ilse]) await answer(s, t, who, next, true)
    await n.sent(s, t.c)
    await answer(s, t, t.sael, next, false)
    expect((await forDm(t)).at(-1)).toMatchObject({ kind: 'dropped_out', wait: 120 })
    // The name is read when it leaves; the row keeps only who.
    expect((await forDm(t)).at(-1)!.facts).toEqual({ day: 1, who: t.sael })
    expect((await n.sent(s, t.c)).map((x) => x.facts)).toEqual([
      { kind: 'dropped_out', name: 'Sael', left: ['Bruna', 'Ilse'], more: 0 },
    ])
    // Again and again: told once for that day.
    await answer(s, t, t.sael, next, true)
    await answer(s, t, t.sael, next, false)
    expect(await n.sent(s, t.c)).toEqual([])
    await answer(s, t, t.ilse, next, false)
    await answer(s, t, t.ilse, next, true)
    expect(await n.sent(s, t.c)).toEqual([])
    await answer(s, t, t.ilse, next, false)
    expect((await n.sent(s, t.c)).map((x) => x.facts)).toEqual([
      { kind: 'dropped_out', name: 'Ilse', left: ['Bruna'], more: 0 },
    ])
  })

  it('a drop before everybody answered, a player who leaves and a moved day are not a drop', async () => {
    const { t, next } = await answered()
    await answer(s, t, t.bruna, next, true)
    await answer(s, t, t.bruna, next, false)
    expect(await forDm(t)).toEqual([])
    for (const who of [t.bruna, t.sael, t.ilse]) await answer(s, t, who, next, true)
    await n.sent(s, t.c)
    await n.role(s, t.c, t.dm, t.sael, null)
    const moved = await setDate(s, t, draft({ day: day(18) }), next)
    expect(await forDm(t)).toHaveLength(1)
    // Another day: everybody answers again, and it is told again.
    for (const who of [t.bruna, t.ilse]) await answer(s, t, who, moved, true)
    expect((await n.sent(s, t.c)).filter((x) => x.kind === 'all_answered')).toHaveLength(1)
  })

  it('names at most five of those left, counts the rest and never shows an email', async () => {
    const { t, next } = await answered()
    const more: string[] = []
    for (const label of ['ana', 'beto', 'ciro', 'dora']) {
      const who = await n.user(label)
      await n.join(s, t.c, t.dm, who)
      if (label !== 'dora') await n.own(s, t.c, who, label.toUpperCase())
      more.push(who)
    }
    for (const who of [t.bruna, t.sael, t.ilse, ...more]) await answer(s, t, who, next, true)
    await n.sent(s, t.c)
    await answer(s, t, t.sael, next, false)
    const [row] = await n.sent(s, t.c)
    expect(row!.facts).toEqual({
      kind: 'dropped_out',
      name: 'Sael',
      left: ['ANA', 'BETO', 'Bruna', 'CIRO', 'Ilse'],
      more: 1,
    })
    expect(JSON.stringify(row!.facts)).not.toContain('@')
    // Somebody without a character or a username has no name to give.
    await answer(s, t, more[3]!, next, false)
    expect((await n.sent(s, t.c))[0]!.facts).toMatchObject({ name: '', more: 0 })
  })

  it('is no news once the table is playing', async () => {
    const { t, next } = await answered()
    for (const who of [t.bruna, t.sael]) await answer(s, t, who, next, true)
    await n.system(
      `insert into ${s}.chronicle_sessions(id, campaign_id, episode) values (gen_random_uuid(), $1, 1)`,
      [t.c],
    )
    // Later today in a zone where it is about midday, so the day never ends in the middle of the test.
    const offset = 12 - new Date().getUTCHours()
    const noon = offset === 0 ? 'Etc/GMT' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`
    await n.system(
      `update ${priv(s)}.next_sessions set starts_at = now() + interval '3 hours', time_zone = $2, started_at = null
        where id = $1`,
      [next.id, noon],
    )
    await answer(s, t, t.ilse, next, true)
    expect(await forDm(t)).toEqual([])
  })
})

describe.each(schemas)('someone asks to join in %s', (s) => {
  const code = async (t: Table) => {
    await n.asUser(t.dm)
    return n.scalar(`select code result from ${s}.ensure_campaign_join_code($1)`, [t.c])
  }
  const ask = async (who: string, value: string) => {
    await n.asUser(who)
    return (await call<{ request_id: string }>(s, 'request_campaign_join', [value])).request_id
  }
  const withdraw = async (who: string, request: string) => {
    await n.asUser(who)
    await call(s, 'withdraw_campaign_join', [request])
  }

  it('tells the DMs alone, without a name, and once while it waits', async () => {
    const t = await n.table(s)
    for (const who of [t.dm, t.bruna, t.outsider]) await n.phone(s, who)
    const value = await code(t)
    const asked = await ask(t.outsider, value)
    expect((await n.notices(s, t.c)).map((x) => [x.kind, x.user_id, x.wait, x.facts])).toEqual([
      ['join', t.dm, 0, {}],
    ])
    await ask(await n.user('second'), value)
    const told = await n.sent(s, t.c)
    expect(told.map((x) => x.facts)).toEqual([{ kind: 'join' }])
    // Asking, withdrawing and asking again does not ring twice.
    await withdraw(t.outsider, asked)
    await ask(t.outsider, value)
    expect(await n.sent(s, t.c)).toEqual([])
    // Another person rings, ten minutes after the last one at the earliest.
    await ask(await n.user('third'), value)
    const last = (await n.notices(s, t.c)).at(-1)!
    expect(last.state).toBe('pending')
    expect(last.wait).toBeGreaterThan(540)
    expect(last.wait).toBeLessThanOrEqual(600)
  })

  it('says nothing when all were decided or withdrawn meanwhile, and rings if they ask again', async () => {
    const t = await n.table(s)
    await n.phone(s, t.dm)
    const value = await code(t)
    const asked = await ask(t.outsider, value)
    await withdraw(t.outsider, asked)
    expect(await n.sent(s, t.c)).toEqual([])
    expect(await n.notices(s, t.c)).toEqual([expect.objectContaining({ reason: 'stale' })])
    await ask(t.outsider, value)
    expect(await n.sent(s, t.c)).toHaveLength(1)
  })

  it('a DM made Player before it leaves does not get it', async () => {
    const t = await n.table(s)
    const other = await n.user('segundo-dm')
    await n.join(s, t.c, t.dm, other)
    await n.role(s, t.c, t.dm, other, 'dm')
    await n.phone(s, other)
    await ask(t.outsider, await code(t))
    expect(await n.notices(s, t.c)).toHaveLength(1)
    await n.role(s, t.c, t.dm, other, 'player')
    expect(await n.sent(s, t.c)).toEqual([])
  })
})

describe.each(schemas)('who never gets a notice in %s', (s) => {
  it('an outsider, a removed member, the DM of another table, an admin inside, and a Player what is for the DM', async () => {
    const t = await n.table(s)
    const other = await n.table(s)
    const admin = await n.user('admin')
    await n.system(`insert into ${priv(s)}.super_admins (user_id) values ($1)`, [admin])
    await n.asUser(admin)
    await n.db.query(`select ${s}.admin_enter_campaign($1)`, [t.c])
    await n.role(s, t.c, t.dm, t.ilse, null)
    const never = [t.outsider, t.ilse, other.dm, admin]
    for (const who of [...never, t.dm, t.bruna, t.sael]) await n.phone(s, who, all)

    const { e } = await prepare(s, t, [
      { name: 'Ilse', character: t.characters.Ilse },
      { name: 'Bruna', character: t.characters.Bruna },
    ])
    await start(s, t, e)
    await advance(s, t, e, t.dm)
    await n.gold(s, t.c, t.dm, [
      [t.characters.Ilse!, 5],
      [t.characters.Bruna!, 5],
    ])
    let next = await setDate(s, t, draft(), null)
    next = await setDate(s, t, draft({ time: '20:00' }), next)
    for (const who of [t.bruna, t.sael]) await answer(s, t, who, next, true)
    await n.sent(s, t.c)
    await answer(s, t, t.sael, next, false)
    await n.asUser(t.dm)
    const code = await n.scalar(`select code result from ${s}.ensure_campaign_join_code($1)`, [t.c])
    await n.asUser(await n.user('new'))
    await call(s, 'request_campaign_join', [code])
    await n.sent(s, t.c)

    const rows = await n.notices(s, t.c)
    for (const who of never) expect(mine(rows, who)).toEqual([])
    expect(new Set(mine(rows, t.dm).map((x) => x.kind))).toEqual(
      new Set(['all_answered', 'dropped_out', 'join']),
    )
    for (const who of [t.bruna, t.sael])
      for (const row of rows.filter((x) => x.user_id === who))
        expect(['turn', 'gift', 'next']).toContain(row.kind)
  })

  it('a member removed between the event and its leaving', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    await n.gold(s, t.c, t.dm, [[t.characters.Bruna!, 5]])
    await n.role(s, t.c, t.dm, t.bruna, null)
    expect(await n.sent(s, t.c)).toEqual([])
    expect(await n.notices(s, t.c)).toEqual([expect.objectContaining({ reason: 'not_member' })])
  })

  it('the queue itself refuses whoever is not an active member, whoever calls it', async () => {
    const t = await n.table(s)
    await n.role(s, t.c, t.dm, t.ilse, null)
    for (const who of [t.outsider, t.ilse, t.bruna]) await n.phone(s, who)
    const queue = (who: string, campaign: string) =>
      n.value<number>(
        `select ${priv(s)}.push_queue($1,$2,'gift','k',null,'{}',now(),now() + interval '1 hour') result`,
        [who, campaign],
      )
    expect(await queue(t.outsider, t.c)).toBe(0)
    expect(await queue(t.ilse, t.c)).toBe(0)
    expect(await queue(t.bruna, randomUUID())).toBe(0)
    expect(await n.notices(s, t.c)).toEqual([])
    expect(await queue(t.bruna, t.c)).toBe(1)
  })

  it('nobody without a device: the whole table writes no row', async () => {
    const t = await n.table(s)
    const calls = await n.calls()
    const { e } = await prepare(s, t, [{ name: 'Bruna', character: t.characters.Bruna }])
    await start(s, t, e)
    await n.gold(s, t.c, t.dm, [[t.characters.Bruna!, 5]])
    await setDate(s, t, draft(), null)
    expect(await n.notices(s, t.c)).toEqual([])
    expect(await n.calls()).toBe(calls)
  })

  it('nor costs more than looking for a device: the queue and the settings are not even read', async () => {
    const t = await n.table(s)
    await n.system(`delete from ${priv(s)}.push_devices`)
    const { e, by } = await prepare(s, t, [
      { name: 'Goblin' },
      { name: 'Bruna', character: t.characters.Bruna },
    ])
    await start(s, t, e)
    await n.asUser(t.dm)
    const code = await n.scalar(`select code result from ${s}.ensure_campaign_join_code($1)`, [t.c])
    const seen: { message?: string }[] = []
    const run = (who: string, sql: string, args: unknown[]) =>
      n
        .asUser(who)
        .then(() => n.db.query<{ result: unknown }>(sql, args, { onNotice: (m) => seen.push(m) }))
    // A read of either would leave the warning of an observer that failed.
    for (const name of ['push_outbox', 'push_settings'])
      await n.system(`alter table ${priv(s)}.${name} rename to ${name}_gone`)
    try {
      await run(t.dm, `select ${s}.advance_turn($1,$2,1,$3,$4) result`, [
        t.c,
        e,
        by.Goblin,
        randomUUID(),
      ])
      await run(t.dm, `select ${s}.award_gold($1,$2,$3) result`, [
        t.c,
        JSON.stringify({
          split: 'each',
          lines: [{ character_id: t.characters.Bruna, amount: 5 }],
          reason: 'Recompensa',
        }),
        randomUUID(),
      ])
      const made = await run(
        t.dm,
        `select ${s}.set_next_session($1,$2,'19:00',$3,'','',null,null,$4) result`,
        [t.c, day(16), zone, randomUUID()],
      )
      const next = (made.rows[0]!.result as { next: Next }).next
      for (const who of [t.bruna, t.sael, t.ilse])
        await run(who, `select ${s}.answer_next_session($1,$2,1,true,'',$3) result`, [
          t.c,
          next.id,
          randomUUID(),
        ])
      await run(t.outsider, `select ${s}.request_campaign_join($1) result`, [code])
    } finally {
      for (const name of ['push_outbox', 'push_settings'])
        await n.system(`alter table ${priv(s)}.${name}_gone rename to ${name}`)
    }
    expect(seen).toEqual([])
  })
})

describe.each(schemas)('an observer that fails in %s', (s) => {
  it.each(['push_devices', 'push_outbox', 'push_settings'])(
    'with %s gone, everything it watches still happens',
    async (gone) => {
      const t = await n.table(s)
      for (const who of [t.dm, t.bruna, t.sael]) await n.phone(s, who)
      const { e, by } = await prepare(s, t, [
        { name: 'Goblin' },
        { name: 'Bruna', character: t.characters.Bruna },
      ])
      await start(s, t, e)
      await n.asUser(t.dm)
      const code = await n.scalar(`select code result from ${s}.ensure_campaign_join_code($1)`, [
        t.c,
      ])
      await n.system(`alter table ${priv(s)}.${gone} rename to ${gone}_gone`)
      try {
        // The turn, with the warning that says which observer and nothing about anybody.
        await n.asUser(t.dm)
        const warnings: { message?: string }[] = []
        await n.db.query(
          `select ${s}.advance_turn($1,$2,1,$3,$4)`,
          [t.c, e, by.Goblin, randomUUID()],
          { onNotice: (m) => warnings.push(m) },
        )
        expect(await active(s, e)).toBe(by.Bruna)
        expect(warnings.map((w) => w.message)).toEqual([
          'notice observer push_from_turn skipped: 42P01',
        ])
        // The loot, and its news.
        await n.gold(s, t.c, t.dm, [[t.characters.Bruna!, 11]])
        expect(
          await n.value(
            `select gold::float8 result from ${s}.character_resources where character_id = $1`,
            [t.characters.Bruna],
          ),
        ).toBe(11)
        expect(
          await n.value(
            `select count(*)::int result from ${priv(s)}.player_news where campaign_id = $1`,
            [t.c],
          ),
        ).toBe(1)
        // The date: set, corrected, answered by all, dropped, removed.
        let next = await setDate(s, t, draft(), null)
        next = await setDate(s, t, draft({ day: day(17) }), next)
        for (const who of [t.bruna, t.sael, t.ilse]) await answer(s, t, who, next, true)
        await answer(s, t, t.sael, next, false)
        expect(
          await n.system(
            `select going, count(*)::int many from ${priv(s)}.next_session_answers where campaign_id = $1 group by 1 order by 1`,
            [t.c],
          ),
        ).toEqual([
          { going: false, many: 1 },
          { going: true, many: 2 },
        ])
        await removeDate(s, t, next)
        expect(
          await n.system(`select 1 from ${priv(s)}.next_sessions where campaign_id = $1`, [t.c]),
        ).toEqual([])
        // The request to join.
        await n.asUser(t.outsider)
        expect(await call(s, 'request_campaign_join', [code])).toMatchObject({ status: 'pending' })
      } finally {
        await n.db.exec('rollback').catch(() => undefined)
        await n.system(`alter table ${priv(s)}.${gone}_gone rename to ${gone}`)
      }
      expect(await n.notices(s, t.c)).toEqual([])
    },
  )

  it('a wake that fails leaves the notice in the queue for the next minute', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    await n.system('alter table net.calls rename to calls_gone')
    try {
      await n.gold(s, t.c, t.dm, [[t.characters.Bruna!, 5]])
    } finally {
      await n.system('alter table net.calls_gone rename to calls')
    }
    expect(await n.notices(s, t.c)).toEqual([
      expect.objectContaining({ kind: 'gift', state: 'pending' }),
    ])
    const before = await n.calls()
    await n.system(`select ${priv(s)}.push_tick()`)
    expect(await n.calls()).toBe(before + 1)
  })

  it('an operation rolled back queues nothing and wakes nobody', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    const { e } = await prepare(s, t, [{ name: 'Bruna', character: t.characters.Bruna }])
    const before = await n.calls()
    await n.asUser(t.dm)
    await n.db.query('begin')
    await call(s, 'set_encounter_status', [t.c, e, 'active', randomUUID()])
    await n.db.query('rollback')
    expect(await n.notices(s, t.c)).toEqual([])
    expect(await n.calls()).toBe(before)
  })

  it('goes with its campaign, whose deletion tells nobody', async () => {
    const t = await n.table(s)
    await n.phone(s, t.bruna)
    await setDate(s, t, draft(), null)
    await n.asUser(t.dm)
    await n.db.exec('reset role')
    await n.db.query(`delete from ${s}.character_events where campaign_id = $1`, [t.c])
    const warnings: unknown[] = []
    await n.db.query(`delete from ${s}.campaigns where id = $1`, [t.c], {
      onNotice: (m) => warnings.push(m),
    })
    expect(warnings).toEqual([])
    expect(await n.notices(s, t.c)).toEqual([])
  })
})
