import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// RYT-220, RYT-224: proposal pictures, change proposals and the cosmetic fields of a copy.
const migration = '20270113120000_item_proposal_pictures_and_changes.sql'
const db = new PGlite()
type Json = Record<string, unknown>
const schemas = ['public', 'pre'] as const
type Schema = (typeof schemas)[number]

const asUser = async (id: string) => {
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
}
const asAnon = async () => {
  await db.exec('reset role; set role anon')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
}
const asSystem = async () => {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
}
const res = async <T = Json>(sql: string, args: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, args)).rows[0]!.result
const json = (value: unknown) => JSON.stringify(value)

const emails = new Map<string, string>()
async function user(label: string) {
  const id = randomUUID()
  emails.set(id, `${label}-${id.slice(0, 8)}@example.com`)
  await asSystem()
  await db.query('insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())', [
    id,
    emails.get(id),
  ])
  return id
}
const sword = { name: 'Longsword', category: 'weapon', slot_kind: 'one_hand', weight_lb: 3 }
const stored = async (path: string) => {
  await asSystem()
  await db.query("insert into media.objects(bucket_id,name) values ('item-images',$1)", [path])
}
const pic = (schema: Schema, campaign: string, folder: string) =>
  `${schema}/${campaign}/${folder}/${randomUUID()}.webp`

function api(schema: Schema) {
  const s = schema
  return {
    authorize: (path: string, action: 'read' | 'write' | 'delete') =>
      res<boolean[]>('select public.media_authorize($1,$2,$3) result', [
        'item-images',
        [path],
        action,
      ]).then((r) => r[0]),
    save: (c: string, item: Json) =>
      res<{ id: string }>(`select ${s}.save_item_definition($1,null,null,$2,$3) result`, [
        c,
        json(item),
        randomUUID(),
      ]),
    grant: (c: string, ch: string, def: string, amount = 1) =>
      res<{ item_id: string }>(`select ${s}.grant_item($1,$2,$3,$4,$5) result`, [
        c,
        ch,
        def,
        amount,
        randomUUID(),
      ]),
    propose: (c: string, ch: string, draft: Json) =>
      res<{ id: string; revision: number }>(`select ${s}.propose_item($1,$2,$3,1,$4) result`, [
        c,
        ch,
        json(draft),
        randomUUID(),
      ]),
    change: (c: string, item: string, draft: Json, key = randomUUID()) =>
      res<{ id: string; revision: number }>(`select ${s}.propose_item_change($1,$2,$3,$4) result`, [
        c,
        item,
        json(draft),
        key,
      ]),
    image: (c: string, p: string, rev: number, path: string | null) =>
      res<{ revision: number }>(`select ${s}.set_proposal_image($1,$2,$3,$4,$5) result`, [
        c,
        p,
        rev,
        path,
        randomUUID(),
      ]),
    list: (c: string) => res<Json[]>(`select ${s}.list_item_proposals($1,null,true) result`, [c]),
    accept: (c: string, p: string, rev: number) =>
      res<{ definition_id: string }>(
        `select ${s}.resolve_item_proposal($1,$2,'accept',null,null,1,'',$3,$4) result`,
        [c, p, rev, randomUUID()],
      ),
    decide: (
      c: string,
      p: string,
      resolution: string,
      applyTo: string | null,
      rev: number,
      draft: Json | null = null,
    ) =>
      res<{ definition_id: string | null; status: string }>(
        `select ${s}.resolve_item_change($1,$2,$3,$4,$5,'',$6,$7) result`,
        [c, p, resolution, applyTo, draft ? json(draft) : null, rev, randomUUID()],
      ),
    copy: (
      c: string,
      item: string,
      rev: number,
      name: string | null,
      notes = '',
      path: string | null = null,
    ) =>
      res<{ revision: number }>(`select ${s}.set_item_copy($1,$2,$3,$4,$5,$6,$7) result`, [
        c,
        item,
        rev,
        name,
        notes,
        path,
        randomUUID(),
      ]),
    stack: async (item: string) => {
      await asSystem()
      return (
        await db.query<Json>(
          `select definition_id, custom_name, notes, image_path, revision::int from ${s}.inventory_items where id=$1`,
          [item],
        )
      ).rows[0]!
    },
    definition: async (id: string) => {
      await asSystem()
      return (
        await db.query<Json>(
          `select name, image_path, value_gp::float, revision::int from ${s}.item_definitions where id=$1`,
          [id],
        )
      ).rows[0]!
    },
  }
}

async function table(schema: Schema) {
  const a = api(schema)
  const dm = await user('dm'),
    player = await user('player'),
    peer = await user('peer'),
    outsider = await user('outsider'),
    otherDm = await user('otherdm')
  const join = async (c: string, who: string) => {
    await asUser(dm)
    const invitation = await res<string>(`select ${schema}.invite_campaign_member($1,$2) result`, [
      c,
      emails.get(who),
    ])
    await asUser(who)
    await db.query(`select ${schema}.respond_campaign_invitation($1,true)`, [invitation])
  }
  const own = async (c: string, who: string, name: string) => {
    await asUser(who)
    return res<string>(`select ${schema}.create_own_character($1,$2,$3) result`, [
      c,
      name,
      randomUUID(),
    ])
  }
  await asUser(dm)
  const c = await res<string>(`select ${schema}.create_campaign('Proposals') result`)
  await asUser(otherDm)
  await res<string>(`select ${schema}.create_campaign('Elsewhere') result`)
  await join(c, player)
  await join(c, peer)
  const arin = await own(c, player, 'Arin')
  const bea = await own(c, peer, 'Bea')
  await asUser(dm)
  const def = (await a.save(c, { ...sword, value_gp: 15 })).id
  const arinSword = (await a.grant(c, arin, def)).item_id
  const beaSword = (await a.grant(c, bea, def)).item_id
  return { a, c, dm, player, peer, outsider, otherDm, arin, bea, def, arinSword, beaSword }
}

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;
    create publication supabase_realtime;
    create schema storage;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text, owner uuid, metadata jsonb);
    alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated, anon;
    grant select, insert, delete on storage.objects to authenticated;`)
  const files = readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()
  for (const file of files.filter((f) => f < migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
  await db.exec(
    withExposureSql(
      etlCommand(['--apply']).query,
      readFileSync('supabase/maintenance/expose-pre.sql', 'utf8'),
    ),
  )
  for (const file of files.filter((f) => f >= migration))
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
}, 120000)
afterAll(() => db.close())

describe('proposal pictures (RYT-220)', () => {
  it.each(schemas)(
    '%s: the proposer pictures a pending proposal and the item keeps it',
    async (schema) => {
      const t = await table(schema)
      const { a } = t
      await asUser(t.player)
      const p = await a.propose(t.c, t.arin, {
        name: 'Grove lute',
        category: 'gear',
        balance_note: 'Like a common instrument with a once-a-day charm.',
      })
      const path = pic(schema, t.c, p.id)
      expect(await a.authorize(path, 'write')).toBe(true)
      await expect(a.image(t.c, p.id, p.revision, path)).rejects.toThrow('Image unavailable')
      await expect(a.image(t.c, p.id, p.revision, pic(schema, t.c, t.def))).rejects.toThrow(
        'Invalid image path',
      )
      await stored(path)
      // Others cannot write it, nor read it while pending.
      for (const who of [t.peer, t.outsider, t.otherDm]) {
        await asUser(who)
        expect(await a.authorize(path, 'write')).toBe(false)
        expect(await a.authorize(path, 'read')).toBe(false)
        await expect(a.image(t.c, p.id, p.revision, path)).rejects.toThrow('Forbidden')
      }
      await asUser(t.player)
      const set = await a.image(t.c, p.id, p.revision, path)
      expect(await a.authorize(path, 'read')).toBe(true)
      await asUser(t.dm)
      expect(await a.authorize(path, 'read')).toBe(true)
      const [listed] = await a.list(t.c)
      expect(listed).toMatchObject({
        kind: 'new',
        image_path: path,
        balance_note: 'Like a common instrument with a once-a-day charm.',
      })
      const accepted = await a.accept(t.c, p.id, set.revision)
      expect(await a.definition(accepted.definition_id)).toMatchObject({ image_path: path })
      // The proposer carries it and still reads it; the closed proposal takes no new picture.
      await asUser(t.player)
      expect(await a.authorize(path, 'read')).toBe(true)
      expect(await a.authorize(path, 'write')).toBe(false)
      await expect(a.image(t.c, p.id, set.revision, null)).rejects.toThrow(
        /Proposal closed|Stale revision/,
      )
      await asAnon()
      await expect(a.image(t.c, p.id, set.revision, null)).rejects.toThrow(/permission denied/)
    },
  )
})

describe('change proposals (RYT-224)', () => {
  it.each(schemas)('%s: a change accepted for the copy leaves the item alone', async (schema) => {
    const t = await table(schema)
    const { a } = t
    await asUser(t.peer)
    await expect(a.change(t.c, t.arinSword, { ...sword, name: 'Winterfang' })).rejects.toThrow(
      'Forbidden',
    )
    await asUser(t.player)
    await expect(
      a.change(t.c, t.arinSword, { ...sword, name: 'Winterfang', value_gp: 900 }),
    ).rejects.toThrow('Forbidden')
    const p = await a.change(t.c, t.arinSword, { ...sword, name: 'Winterfang' })
    await expect(a.change(t.c, t.arinSword, { ...sword, name: 'Other' })).rejects.toThrow(
      'Change pending',
    )
    const path = pic(schema, t.c, p.id)
    await stored(path)
    await asUser(t.player)
    const set = await a.image(t.c, p.id, p.revision, path)
    await expect(a.decide(t.c, p.id, 'accept', 'copy', set.revision)).rejects.toThrow('Forbidden')
    await asUser(t.dm)
    const [listed] = await a.list(t.c)
    expect(listed).toMatchObject({
      kind: 'change',
      target_item_id: t.arinSword,
      current: { name: 'Longsword', value_gp: 15 },
      other_holders: 1,
    })
    await expect(a.accept(t.c, p.id, set.revision)).rejects.toThrow('Invalid request')
    const done = await a.decide(t.c, p.id, 'accept', 'copy', set.revision)
    expect(done.status).toBe('accepted')
    expect(done.definition_id).not.toBe(t.def)
    expect(await a.stack(t.arinSword)).toMatchObject({ definition_id: done.definition_id })
    expect(await a.stack(t.beaSword)).toMatchObject({ definition_id: t.def })
    expect(await a.definition(t.def)).toMatchObject({ name: 'Longsword', image_path: null })
    expect(await a.definition(done.definition_id!)).toMatchObject({
      name: 'Winterfang',
      image_path: path,
      value_gp: 15,
    })
  })

  it.each(schemas)(
    '%s: a change accepted for the campaign changes every holder',
    async (schema) => {
      const t = await table(schema)
      const { a } = t
      await asUser(t.player)
      const p = await a.change(t.c, t.arinSword, { ...sword, name: 'Fine longsword' })
      await asUser(t.dm)
      await a.decide(t.c, p.id, 'accept', 'campaign', p.revision, {
        ...sword,
        name: 'Fine longsword',
        value_gp: 25,
      })
      expect(await a.definition(t.def)).toMatchObject({ name: 'Fine longsword', value_gp: 25 })
      expect(await a.stack(t.beaSword)).toMatchObject({ definition_id: t.def })
      // A rejected change leaves everything as it was.
      await asUser(t.player)
      const again = await a.change(t.c, t.arinSword, { ...sword, name: 'Nope' })
      await asUser(t.dm)
      expect((await a.decide(t.c, again.id, 'reject', null, again.revision)).status).toBe(
        'rejected',
      )
      expect(await a.definition(t.def)).toMatchObject({ name: 'Fine longsword' })
      for (const who of [t.outsider, t.otherDm]) {
        await asUser(who)
        await expect(a.change(t.c, t.arinSword, sword)).rejects.toThrow('Forbidden')
      }
      await asAnon()
      await expect(a.change(t.c, t.arinSword, sword)).rejects.toThrow(/permission denied/)
    },
  )
})

describe('own copies (RYT-224, P10 A)', () => {
  it.each(schemas)(
    '%s: the Player names, annotates and pictures their copy only',
    async (schema) => {
      const t = await table(schema)
      const { a } = t
      const path = pic(schema, t.c, t.arinSword)
      await asUser(t.peer)
      expect(await a.authorize(path, 'write')).toBe(false)
      await expect(a.copy(t.c, t.arinSword, 1, 'Mine')).rejects.toThrow('Forbidden')
      await asUser(t.player)
      expect(await a.authorize(path, 'write')).toBe(true)
      await stored(path)
      const rev = ((await a.stack(t.arinSword)).revision as number) ?? 0
      await asUser(t.player)
      await a.copy(t.c, t.arinSword, rev, '  Winterfang ', 'From my father', path)
      expect(await a.stack(t.arinSword)).toMatchObject({
        custom_name: 'Winterfang',
        notes: 'From my father',
        image_path: path,
      })
      await asUser(t.player)
      await expect(a.copy(t.c, t.arinSword, rev, 'Stale')).rejects.toThrow('Stale revision')
      // Members read the picture of a copy; outsiders do not.
      await asUser(t.peer)
      expect(await a.authorize(path, 'read')).toBe(true)
      for (const who of [t.outsider, t.otherDm]) {
        await asUser(who)
        expect(await a.authorize(path, 'read')).toBe(false)
        await expect(a.copy(t.c, t.arinSword, rev + 1, 'X')).rejects.toThrow('Forbidden')
      }
      await asUser(t.dm)
      await a.copy(t.c, t.arinSword, rev + 1, null)
      expect(await a.stack(t.arinSword)).toMatchObject({ custom_name: null, image_path: null })
    },
  )
})
