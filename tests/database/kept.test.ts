import type { PGlite } from '@electric-sql/pglite'
import { mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { reach } from './kept.ts'

// RYT-286: a suite may start from a database kept by another run, and never from a wrong one.
const folder = mkdtempSync(join(tmpdir(), 'kept-databases-'))
afterAll(() => rmSync(folder, { recursive: true, force: true }))

const table = 'create table notes(id int generated always as identity, body text, made timestamptz)'
const note = (body: string) => `insert into notes(body, made) values ('${body}', clock_timestamp())`
const read = async (db: PGlite) => {
  const { rows } = await db.query<{ body: string; made: Date }>(
    'select body, made from notes order by id',
  )
  await db.close()
  return { bodies: rows.map((row) => row.body), made: rows.map((row) => row.made.getTime()) }
}
const run = async (steps: string[], options = {}) =>
  read(await reach(steps, { folder, ...options }))
const date = (days: number) => {
  const when = new Date(Date.now() - days * 24 * 60 * 60 * 1000)
  for (const name of readdirSync(folder)) utimesSync(join(folder, name), when, when)
}

describe('databases kept between runs', { timeout: 60_000 }, () => {
  it('runs only what nobody has run, and gives each suite its own', async () => {
    const built = await run([table, note('first')])
    expect(built.bodies).toEqual(['first'])
    const mine = await reach([table, note('first')], { folder })
    await mine.exec(note('only here'))
    expect(await read(mine)).toMatchObject({ bodies: ['first', 'only here'] })
    const longer = await run([table, note('first'), note('second')])
    expect(longer.bodies).toEqual(['first', 'second'])
    expect(longer.made[0]).toBe(built.made[0])
  })

  it('never starts from before a change, wherever it is', async () => {
    expect((await run([table, note('changed'), note('second')])).bodies).toEqual([
      'changed',
      'second',
    ])
    expect((await run([table, note('second')])).bodies).toEqual(['second'])
    expect((await run([`${table};`, note('first'), note('second')])).bodies).toEqual([
      'first',
      'second',
    ])
  })

  it('keeps nothing of a sequence that fails', async () => {
    const before = readdirSync(folder)
    await expect(run([table, note('first'), 'select 1/0'])).rejects.toThrow(/division by zero/)
    expect(readdirSync(folder)).toEqual(before)
  })

  it('leaves nothing of the session, built or kept', async () => {
    const steps = [table, "set role pg_read_all_data; select set_config('app.who', 'me', false)"]
    for (const from of ['built', 'kept']) {
      const db = await reach(steps, { folder })
      const { rows } = await db.query(
        "select current_user::text who, coalesce(current_setting('app.who', true), '') setting",
      )
      expect(rows, from).toEqual([{ who: 'postgres', setting: '' }])
      await db.close()
    }
  })

  it('builds it again when it is a week old, or broken', async () => {
    const steps = [table, note('first')]
    const built = await run(steps)
    date(6.9)
    expect(await run(steps)).toEqual(built)
    date(7.1)
    const again = await run(steps)
    expect(again.made[0]).toBeGreaterThan(built.made[0]!)
    // What was too old is gone.
    expect(readdirSync(folder)).toHaveLength(2)
    for (const name of readdirSync(folder)) writeFileSync(join(folder, name), 'half a file')
    const third = await run(steps)
    expect(third.bodies).toEqual(['first'])
    expect(third.made[0]).toBeGreaterThan(again.made[0]!)
  })

  it('takes away what has gone longest without use, and can do without any', async () => {
    const used = [table, note('first')]
    await run([table, note('unused')])
    date(1)
    const before = readdirSync(folder)
    expect(before).toHaveLength(3)
    const mine = await run(used)
    const { size } = statSync(join(folder, before[0]!))
    // Room for the one just written, the one it started from and the one just used.
    await run([table, note('newest')], { maxBytes: size * 3.5 })
    const left = readdirSync(folder)
    expect(left).toHaveLength(3)
    expect(left.filter((name) => before.includes(name))).toHaveLength(2)
    expect(await run(used)).toEqual(mine)
    expect((await run([table, note('fresh')], { fresh: true })).bodies).toEqual(['fresh'])
    expect(readdirSync(folder)).toEqual(left)
  })
})
