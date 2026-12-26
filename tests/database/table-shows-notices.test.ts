import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { note, openShows, priv, schemas, type Schema, type ShowsDb } from './table-shows-fixture.ts'

// RYT-266: the notice "Olga te enseña algo". auth.sessions, net and vault are the stand-ins of RYT-264.
let db: ShowsDb
beforeAll(async () => {
  db = await openShows()
  await db.open()
}, 300_000)
afterAll(() => db.db.close())

const shown = async (s: Schema, c: string) =>
  (await db.notices(s, c)).filter((x) => x.kind === 'shown')
const ring = async (s: Schema, who: string, switches: Record<string, boolean> = { show: true }) => {
  await db.asUser(who)
  return (await db.register(s, db.subscription(s), switches)).id
}

describe.each(schemas)('%s', (s) => {
  it('one for each show and device, which says who and nothing else', async () => {
    const t = await db.table(s)
    await db.named(s, t.dm, `olga_push_${s}`)
    await ring(s, t.bruna)
    await ring(s, t.bruna)
    await ring(s, t.dm)
    const id = await db.show(s, t, note('La llave está bajo el altar'), [t.bruna])
    const queued = await shown(s, t.c)
    expect(queued).toMatchObject([
      { user_id: t.bruna, event_key: `show:${id}`, facts: {}, wait: 0 },
      { user_id: t.bruna, event_key: `show:${id}`, facts: {}, wait: 0 },
    ])
    const expires = (Date.parse(queued[0]!.expires) - Date.now()) / 60_000
    expect(expires).toBeGreaterThan(55)
    expect(expires).toBeLessThanOrEqual(60)
    const sent = await db.sent(s, t.c)
    expect(sent.map((x) => [x.kind, x.facts])).toEqual([
      ['shown', { kind: 'shown', by: `olga_push_${s}` }],
      ['shown', { kind: 'shown', by: `olga_push_${s}` }],
    ])
    expect(JSON.stringify(sent)).not.toContain('altar')
    expect(await db.sent(s, t.c)).toEqual([])
    // Another one rings again; without a username, nobody is named.
    await db.system(`delete from ${s}.profiles where user_id = $1`, [t.dm])
    await db.show(s, t, note('Otra'), [t.bruna])
    expect((await db.sent(s, t.c)).map((x) => x.facts)).toEqual([
      { kind: 'shown', by: null },
      { kind: 'shown', by: null },
    ])
  })

  it('whoever was not chosen, or is absent, has no row and wakes nobody', async () => {
    const t = await db.table(s)
    for (const who of [t.ilse, t.sael, t.outsider]) await ring(s, who)
    await db.absent(s, t, t.characters.Sael!, true)
    const calls = await db.calls()
    await db.show(s, t, note(), [t.bruna])
    expect([await shown(s, t.c), await db.calls()]).toEqual([[], calls])
    await db.show(s, t, note('Para todos'))
    expect((await shown(s, t.c)).map((x) => x.user_id)).toEqual([t.ilse])
    // Not whoever comes later and opens it, nor the row that says that hers is over.
    const tomas = await db.user('tomas')
    await db.join(s, t.c, t.dm, tomas)
    await ring(s, tomas)
    const { id } = (await db.sees(s, tomas))[0]!
    await db.rpc.mark(s, id)
    const late = await db.user('late')
    await db.join(s, t.c, t.dm, late)
    await ring(s, late)
    const own = await db.show(s, t, note('Para Late'), [late])
    expect((await shown(s, t.c)).map((x) => [x.user_id, x.event_key])).toEqual([
      [t.ilse, `show:${id}`],
      [late, `show:${own}`],
    ])
  })

  it('does not leave when it was opened, stopped, replaced or they are no longer there', async () => {
    const t = await db.table(s)
    for (const who of [t.bruna, t.ilse, t.sael]) await ring(s, who)
    const first = await db.show(s, t, note('Uno'))
    await db.asUser(t.bruna)
    await db.rpc.mark(s, first)
    await db.show(s, t, note('Para Ilse'), [t.ilse])
    await db.absent(s, t, t.characters.Sael!, true)
    expect((await db.sent(s, t.c)).map((x) => x.kind)).toEqual(['shown'])
    const rows = (await shown(s, t.c)).map((x) => [
      x.user_id,
      x.event_key === `show:${first}`,
      x.state,
      x.reason,
    ])
    expect(rows).toHaveLength(4)
    for (const row of [
      [t.bruna, true, 'dropped', 'seen'],
      [t.ilse, true, 'dropped', 'stale'],
      [t.sael, true, 'dropped', 'stale'],
      [t.ilse, false, 'sent', null],
    ])
      expect(rows).toContainEqual(row)
    for (const end of ['stop', 'remove'] as const) {
      const id = await db.show(s, t, note(end), [t.bruna])
      await db.asUser(t.dm)
      await db.rpc[end](s, t.c, id)
      expect(await db.sent(s, t.c)).toEqual([])
    }
  })

  it('a silence drops it, and being in Rytta counts as seen', async () => {
    const t = await db.table(s)
    const device = await ring(s, t.bruna)
    await db.scalar(`select ${s}.mute_push_device($1,true) result`, [device])
    await db.show(s, t, note('En silencio'), [t.bruna])
    expect(await shown(s, t.c)).toEqual([])
    await db.asUser(t.bruna)
    await db.scalar(`select ${s}.mute_push_device($1,false) result`, [device])
    await db.show(s, t, note('Antes del silencio'), [t.bruna])
    await db.asUser(t.bruna)
    await db.scalar(`select ${s}.mute_push_device($1,true) result`, [device])
    expect(await db.sent(s, t.c)).toEqual([])
    expect((await shown(s, t.c))[0]).toMatchObject({ state: 'dropped', reason: 'muted' })
    await db.asUser(t.bruna)
    await db.scalar(`select ${s}.mute_push_device($1,false) result`, [device])
    await db.show(s, t, note('Con Rytta delante'), [t.bruna])
    await db.asUser(t.bruna)
    await db.db.query(`select ${s}.push_presence($1,true)`, [device])
    expect(await db.sent(s, t.c)).toEqual([])
    expect((await shown(s, t.c)).at(-1)).toMatchObject({ state: 'dropped', reason: 'seen' })
  })

  it('has a switch of its own: off unless asked for, and it does not follow the next session', async () => {
    const t = await db.table(s)
    await db.asUser(t.bruna)
    const sub = db.subscription(s)
    // The web of today does not know the switch.
    const old = await db.register(s, sub, { turn: true, next: true })
    const off = { turn: true, gift: false, next: true, join: false, show: false }
    expect(old.switches).toEqual(off)
    await db.show(s, t, note(), [t.bruna])
    expect(await shown(s, t.c)).toEqual([])
    await db.asUser(t.bruna)
    const set = (changes: unknown) =>
      db.scalar<{ switches: unknown }>(`select ${s}.set_push_device($1,$2) result`, [
        old.id,
        JSON.stringify(changes),
      ])
    expect((await set({ show: true, next: false })).switches).toEqual({
      ...off,
      show: true,
      next: false,
    })
    // A change of another one leaves it as it is.
    expect((await set({ gift: true })).switches).toMatchObject({ show: true, gift: true })
    for (const bad of [{ show: 'yes' }, { shown: true }])
      await expect(set(bad)).rejects.toThrow('Invalid request')
    await db.show(s, t, note(), [t.bruna])
    expect(await shown(s, t.c)).toHaveLength(1)
    // Switched off before it leaves.
    await db.asUser(t.bruna)
    await set({ show: false })
    expect(await db.sent(s, t.c)).toEqual([])
    // Another account in the same browser starts with what it asks.
    await db.asUser(t.ilse)
    expect((await db.register(s, sub, { show: true })).switches).toMatchObject({
      show: true,
      turn: false,
    })
    await db.asUser(t.bruna)
    expect((await db.register(s, sub, {})).switches).toMatchObject({ show: false })
  })

  it('a fault of the observer leaves the show, and the other notices, as they were', async () => {
    const t = await db.table(s)
    await ring(s, t.bruna, { show: true, gift: true })
    await db.system(
      `alter table ${priv(s)}.push_outbox add constraint broken check (kind <> 'shown') not valid`,
    )
    try {
      await db.show(s, t, note(), [t.bruna])
    } finally {
      await db.system(`alter table ${priv(s)}.push_outbox drop constraint broken`)
    }
    expect(await db.sees(s, t.bruna)).toHaveLength(1)
    expect(await shown(s, t.c)).toEqual([])
    await db.gold(s, t.c, t.dm, [[t.characters.Bruna!, 5]])
    expect((await db.sent(s, t.c)).map((x) => x.kind)).toEqual(['gift'])
  })

  it('goes after two days', async () => {
    const t = await db.table(s)
    const device = await ring(s, t.bruna)
    const add = (days: number) =>
      db.system(
        `insert into ${priv(s)}.push_outbox(device_id, campaign_id, kind, event_key, state, expires_at, settled_at)
          values ($1, $2, 'shown', $3, 'sent', now(), now() - make_interval(days => $4))`,
        [device, t.c, `show:${randomUUID()}`, days],
      )
    await add(1)
    await add(3)
    await db.system(`select ${priv(s)}.prune_stale_rows()`)
    expect(await shown(s, t.c)).toHaveLength(1)
  })
})
