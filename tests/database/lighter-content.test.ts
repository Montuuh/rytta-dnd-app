import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { migrated } from './migrated.ts'

// RYT-302: what the packs hold is read with less work, and the answers are the ones of before.
const db = await migrated({ preBefore: '20270312130000_lighter_content_reads.sql' })
type Json = Record<string, unknown>
const editor = randomUUID()
const reader = randomUUID()
const srd = randomUUID()
const other = randomUUID()

const scalar = async <T = unknown>(sql: string, args: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, args)).rows[0]!.result
const asSystem = () => db.exec('reset role')
const asUser = async (id: string) => {
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
}

/** Every way an entry can be in the library: its draft and what is published of it. */
const names = { name_en: 'One', name_es: 'Uno' }
const entry = { ...names, data: { index: { n: 1 } }, deleted: false }
const published = { published_name_en: 'One', published_name_es: 'Uno', published_data: entry.data }
const states: Record<string, { row: Json; state: string }> = {
  same: { row: { ...entry, ...published }, state: 'published' },
  'same-in-another-order': {
    row: { ...entry, data: { b: 1, a: 2.0 }, ...published, published_data: { a: 2, b: 1 } },
    state: 'published',
  },
  'never-published': { row: entry, state: 'new' },
  'deleted-before-publishing': { row: { ...entry, deleted: true }, state: 'new' },
  removed: { row: { ...entry, ...published, deleted: true }, state: 'deleted' },
  'other-data': { row: { ...entry, ...published, data: { index: { n: 2 } } }, state: 'changed' },
  'other-name': { row: { ...entry, ...published, name_en: 'Two' }, state: 'changed' },
  'other-name-es': { row: { ...entry, ...published, name_es: 'Dos' }, state: 'changed' },
  'published-without-a-name': {
    row: { ...entry, ...published, published_name_es: null },
    state: 'changed',
  },
}
const pendingKeys = Object.keys(states)
  .filter((key) => states[key]!.state !== 'published')
  .sort()

const insert = (table: string, rows: Json[]) =>
  db.query(
    `insert into ${table} (${Object.keys(rows[0]!).join(', ')})
     select ${Object.keys(rows[0]!).join(', ')} from jsonb_populate_recordset(null::${table}, $1)`,
    [JSON.stringify(rows)],
  )
const versions = (pack: string, kind: string, rows: Record<string, Json | null>, version = 1) =>
  insert(
    'public.content_entry_versions',
    Object.entries(rows).map(([key, data]) => ({
      pack_id: pack,
      kind,
      key,
      version,
      name_en: data && `${key} en`,
      name_es: key === 'no-spanish-name' ? '' : data && `${key} es`,
      data,
    })),
  )

beforeAll(async () => {
  await db.query(
    `insert into auth.users(id, email, email_confirmed_at, created_at)
     select id, id || '@example.com', now(), now() from unnest($1::uuid[]) id`,
    [[editor, reader]],
  )
  await db.query('insert into private.super_admins (user_id) values ($1)', [editor])
  await insert(
    'public.content_packs',
    [
      [srd, 'srd-5-2-1'],
      [other, 'other-pack'],
    ].map(([id, slug]) => ({
      id,
      slug,
      title_en: slug,
      title_es: slug,
      description_en: '',
      description_es: '',
      license: '',
      attribution: '',
      visibility: 'public',
      version: 2,
      revision: 1,
      owner_id: editor,
      created_at: '2027-01-01',
      updated_at: '2027-01-01',
      published_at: '2027-01-01',
    })),
  )
  for (const [key, { row }] of Object.entries(states))
    await insert('public.content_entries', [
      {
        id: randomUUID(),
        pack_id: other,
        kind: 'item',
        key,
        revision: 1,
        updated_at: '2027-01-01',
        ...row,
      },
    ])
  for (const pack of [srd, other]) {
    await versions(pack, 'spell', {
      whole: {
        index: { level: 3, en: 'Given', es: 'Dado' },
        en: { text: 'text' },
        es: { text: 'texto' },
      },
      'only-english': { index: { level: 1 }, en: { text: 'text' } },
      'only-spanish': { index: { en: '', es: '' }, es: { text: 'texto' } },
      'no-spanish-name': { index: { level: 0 }, en: null, es: 'not an object' },
      'odd-index': { index: ['not', 'an', 'object'], en: {} },
      'no-index': { es: {} },
      'removed-later': { index: {}, en: {} },
      'changed-later': { index: { level: 1 }, en: { text: 'old' } },
    })
    await versions(
      pack,
      'spell',
      { 'removed-later': null, 'changed-later': { index: { level: 2 }, en: { text: 'new' } } },
      2,
    )
    await versions(pack, 'rule', { one: { index: { chapter: 1 }, en: { body: ['a'] } } })
    await versions(pack, 'table', { numbers: { index: {}, en: { rows: [] } } })
    await versions(pack, 'item', { rope: { index: {}, en: {} } })
  }
}, 60_000)
afterAll(() => db.close())

describe('what is not published yet', () => {
  it('is what private.content_entry_state says, for every state an entry can be in', async () => {
    await asSystem()
    const { rows } = await db.query<{ key: string; state: string }>(
      'select e.key, private.content_entry_state(e) state from public.content_entries e',
    )
    expect(Object.fromEntries(rows.map(({ key, state }) => [key, state]))).toEqual(
      Object.fromEntries(Object.entries(states).map(([key, { state }]) => [key, state])),
    )
    await asUser(editor)
    const library = await scalar<{ packs: { id: string; pending?: number }[] }>(
      'select public.get_content_library() result',
    )
    expect(library.packs.find(({ id }) => id === other)!.pending).toBe(pendingKeys.length)
    expect(library.packs.find(({ id }) => id === srd)!.pending).toBe(0)
    const changes = await scalar<{ key: string; state: string }[]>(
      'select public.list_content_changes($1) result',
      [other],
    )
    expect(changes.map(({ key }) => key)).toEqual(pendingKeys)
    for (const { key, state } of changes) expect(state).toBe(states[key]!.state)
  })

  it('is told to its editors only', async () => {
    await asUser(reader)
    const library = await scalar<{ editor: boolean; packs: Json[] }>(
      'select public.get_content_library() result',
    )
    expect(library.editor).toBe(false)
    expect(library.packs).toHaveLength(2)
    for (const pack of library.packs) expect(pack).not.toHaveProperty('pending')
    await expect(db.query('select public.list_content_changes($1)', [other])).rejects.toThrow(
      /Forbidden/,
    )
  })

  it('is had from the index, in both environments, without comparing the entries again', async () => {
    await asSystem()
    for (const schema of ['public', 'pre']) {
      const source = await scalar<string>(
        `select prosrc result from pg_proc where oid = '${schema}.get_content_library()'::regprocedure`,
      )
      // The count as the function writes it, for one pack.
      const count = /\(select count\(\*\) from \w+\.content_entries e\s+where[\s\S]+?\)\) end/
        .exec(source)![0]
        .replace(/ end$/, '')
        .replace('p.id', `'${other}'`)
      const plan = (await db.query<Json>(`explain select ${count}`)).rows
        .map((row) => row['QUERY PLAN'])
        .join('\n')
      expect(plan).toContain('content_entries_pending')
      expect(plan).not.toMatch(/Filter/)
    }
  })
})

describe('the rules of a pack', () => {
  const before = 'private.rule_pack_part_before'
  const call = (fn: string, pack: string, category: string, version: number, part: string) =>
    scalar(`select ${fn}($1, $2, $3, $4) result`, [pack, category, version, part])

  it('are, to the letter, the ones of before', async () => {
    await asSystem()
    const old = /create or replace function private\.rule_pack_part\([\s\S]+?\n\$fn\$;/.exec(
      readFileSync('supabase/migrations/20261220120000_pack_rules.sql', 'utf8'),
    )![0]
    await db.exec(old.replace('private.rule_pack_part', before))
    for (const pack of [srd, other])
      for (const category of ['spells', 'classes', 'rules'])
        for (const version of [0, 1, 2])
          for (const part of ['index', 'en', 'es'])
            expect(
              await call('private.rule_pack_part', pack, category, version, part),
              `${category} ${version} ${part}`,
            ).toEqual(await call(before, pack, category, version, part))
    const { rows } = (await call('private.rule_pack_part', srd, 'spells', 2, 'index')) as {
      rows: { id: string }[]
    }
    expect(rows).toHaveLength(7)
  })

  it('are refused over 8 MB, be it before or after they are put together', async () => {
    await asSystem()
    const long = "jsonb_build_object('en', repeat('x', 120000))"
    // Numbers take four times their text once unpacked: that alone never refuses them.
    const numbers = `jsonb_build_object('en', (select jsonb_agg(1) from generate_series(1, 40000)))`
    const fill = async (entries: number, data: string) => {
      await db.exec('begin')
      await db.query(
        `insert into public.content_entry_versions (pack_id, kind, key, version, name_en, name_es, data)
         select $1, 'rule', 'long-' || n, 1, 'Long', 'Largo', ${data}
           from generate_series(1, $2::integer) n`,
        [other, entries],
      )
    }
    for (const [entries, data, refused] of [
      [60, long, false],
      [60, numbers, false],
      [75, long, true],
      [150, long, true],
    ] as const) {
      await fill(entries, data)
      try {
        const answer = call('private.rule_pack_part', other, 'rules', 1, 'en')
        if (refused) await expect(answer).rejects.toThrow(/Too large/)
        else expect(Object.keys(((await answer) as { bodies: Json }).bodies)).toHaveLength(61)
      } finally {
        await db.exec('rollback')
      }
    }
  })

  it('belong to the functions that check who asks', async () => {
    await asSystem()
    for (const schema of ['private', 'pre_private'])
      for (const role of ['anon', 'authenticated'])
        expect(
          await scalar(
            `select has_function_privilege('${role}', '${schema}.rule_pack_part(uuid,text,integer,text)', 'execute') result`,
          ),
        ).toBe(false)
    for (const fn of ['get_content_library()', 'list_content_changes(uuid)'])
      for (const schema of ['public', 'pre'])
        expect(
          await scalar(
            `select array[has_function_privilege('anon', '${schema}.${fn}', 'execute'),
               has_function_privilege('authenticated', '${schema}.${fn}', 'execute')] result`,
          ),
        ).toEqual([false, true])
  })
})
