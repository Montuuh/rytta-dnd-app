import { PGlite } from '@electric-sql/pglite'
import { readFileSync, readdirSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// RYT-228: the storeroom's "In the packs" view takes items out and brings them back in bulk.
const db = new PGlite()
const dm = randomUUID(),
  player = randomUUID(),
  outsider = randomUUID(),
  otherDm = randomUUID()
const asUser = async (id: string) => {
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
}
const asAnon = async () => {
  await db.exec('reset role; set role anon')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
}
const one = async <T = unknown>(sql: string, args: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, args)).rows[0]!.result
const json = (value: unknown) => JSON.stringify(value)
type Impact = { id: string; holders: string[]; shops: string[]; open_orders: number }
type Result = {
  changed: string[]
  changed_count: number
  unchanged_count: number
  archived_listings: number
}

const define = async (c: string, item: Record<string, unknown>) =>
  (
    await one<{ id: string }>('select public.save_item_definition($1,null,null,$2,$3) result', [
      c,
      json(item),
      randomUUID(),
    ])
  ).id
const shop = (c: string, draft: Record<string, unknown>) =>
  one<string>('select public.save_shop($1,null,null,$2,$3) result', [c, json(draft), randomUUID()])
const listing = (c: string, s: string, draft: Record<string, unknown>) =>
  one<string>('select public.save_listing($1,$2,null,null,$3,$4) result', [
    c,
    s,
    json(draft),
    randomUUID(),
  ])
const impact = (c: string, ids: string[]) =>
  one<Impact[]>('select public.storeroom_removal_impact($1,$2) result', [c, ids])
const setArchived = (c: string, ids: string[], archived: boolean, key = randomUUID()) =>
  one<Result>('select public.set_items_archived($1,$2,$3,$4) result', [c, ids, archived, key])
const state = async (ids: string[]) => {
  await db.exec('reset role')
  return (
    await db.query<{ id: string; archived: boolean; revision: number; value_gp: number | null }>(
      'select id, archived, revision::int revision, value_gp::float8 value_gp from public.item_definitions where id = any($1) order by name',
      [ids],
    )
  ).rows
}
const listingArchived = async (l: string) => {
  await db.exec('reset role')
  return (
    await db.query<{ archived: boolean }>('select archived from public.shop_listings where id=$1', [
      l,
    ])
  ).rows[0]!.archived
}

async function setup() {
  await asUser(dm)
  const c = await one<string>("select public.create_campaign('Storeroom') result")
  const ch = await one<string>("select public.create_character($1, 'Arin') result", [c])
  const invite = await one<string>('select public.invite_character_player($1,$2,$3) result', [
    c,
    ch,
    'player@example.com',
  ])
  await asUser(player)
  await db.query('select public.respond_campaign_invitation($1,true)', [invite])
  await asUser(dm)
  const sword = await define(c, { name: 'Longsword', category: 'weapon', value_gp: 15 })
  const rope = await define(c, { name: 'Rope', category: 'gear', value_gp: 1 })
  const torch = await define(c, { name: 'Torch', category: 'gear', value_gp: 0.01 })
  const smith = await shop(c, { name: 'Smith', visibility: 'party', mode: 'approval' })
  const smithSword = await listing(c, smith, { definition_id: sword, price: 18 })
  const smithRope = await listing(c, smith, { definition_id: rope, price: 1 })
  await db.query('select public.grant_item($1,$2,$3,2,$4)', [c, ch, sword, randomUUID()])
  return { c, ch, sword, rope, torch, smith, smithSword, smithRope }
}

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;`)
  for (const [id, email] of [
    [dm, 'dm@example.com'],
    [player, 'player@example.com'],
    [outsider, 'other@example.com'],
    [otherDm, 'otherdm@example.com'],
  ])
    await db.query('insert into auth.users(id,email,email_confirmed_at) values ($1,$2,now())', [
      id,
      email,
    ])
  for (const file of readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort())
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'))
}, 30000)
afterAll(() => db.close())

describe('RYT-228 bulk take out and bring back: access matrix', () => {
  it('denies the impact and the bulk change to anon, outsiders, Players and other DMs', async () => {
    const s = await setup()
    await asUser(otherDm)
    const elsewhere = await one<string>("select public.create_campaign('Elsewhere') result")
    for (const user of [outsider, otherDm, player]) {
      await asUser(user)
      await expect(impact(s.c, [s.sword])).rejects.toThrow(/Forbidden/)
      await expect(setArchived(s.c, [s.sword], true)).rejects.toThrow(/Forbidden/)
      await expect(setArchived(s.c, [s.sword], false)).rejects.toThrow(/Forbidden/)
    }
    // A DM of another campaign cannot reach these items through their own campaign.
    await asUser(otherDm)
    await expect(impact(elsewhere, [s.sword])).rejects.toThrow(/Item unavailable/)
    await expect(setArchived(elsewhere, [s.sword], true)).rejects.toThrow(/Item unavailable/)
    await expect(setArchived(elsewhere, [s.sword], false)).rejects.toThrow(/Item unavailable/)
    await asAnon()
    await expect(impact(s.c, [s.sword])).rejects.toThrow(/permission denied/)
    await expect(setArchived(s.c, [s.sword], true)).rejects.toThrow(/permission denied/)
    expect((await state([s.sword])).map((d) => d.archived)).toEqual([false])
  })

  it('refuses empty, oversized and null lists and a null state', async () => {
    const s = await setup()
    await asUser(dm)
    await expect(impact(s.c, [])).rejects.toThrow(/Invalid request/)
    await expect(setArchived(s.c, [], true)).rejects.toThrow(/Invalid request/)
    await expect(
      setArchived(
        s.c,
        Array.from({ length: 501 }, () => randomUUID()),
        true,
      ),
    ).rejects.toThrow(/Invalid request/)
    await expect(
      one('select public.set_items_archived($1,$2,null,$3) result', [s.c, [s.sword], randomUUID()]),
    ).rejects.toThrow(/Invalid request/)
    await expect(setArchived(s.c, [s.sword, randomUUID()], true)).rejects.toThrow(
      /Item unavailable/,
    )
    await expect(
      one('select public.set_items_archived($1,null,true,$2) result', [s.c, randomUUID()]),
    ).rejects.toThrow(/Invalid request/)
    await expect(
      one('select public.storeroom_removal_impact($1,null) result', [s.c]),
    ).rejects.toThrow(/Invalid request/)
    await expect(
      one('select public.set_items_archived($1, array[$2::uuid, null], true, $3) result', [
        s.c,
        s.sword,
        randomUUID(),
      ]),
    ).rejects.toThrow(/Invalid request/)
  })

  it('refuses a replay to a DM who is no longer the DM', async () => {
    const s = await setup()
    await asUser(dm)
    const key = randomUUID()
    await setArchived(s.c, [s.torch], true, key)
    await db.exec('reset role')
    await db.query(
      "update public.campaign_members set role = 'player' where campaign_id = $1 and user_id = $2",
      [s.c, dm],
    )
    await asUser(dm)
    await expect(setArchived(s.c, [s.torch], true, key)).rejects.toThrow(/Forbidden/)
    await expect(impact(s.c, [s.torch])).rejects.toThrow(/Forbidden/)
  })
})

describe('RYT-228 bulk take out and bring back', () => {
  it('names carriers and shops, archives in one transaction and replays a retry', async () => {
    const s = await setup()
    await asUser(dm)
    const before = await impact(s.c, [s.sword, s.rope, s.torch, s.sword])
    const byId = new Map(before.map((entry) => [entry.id, entry]))
    expect(byId.get(s.sword)).toMatchObject({ holders: ['Arin'], shops: ['Smith'], open_orders: 0 })
    expect(byId.get(s.rope)).toMatchObject({ holders: [], shops: ['Smith'], open_orders: 0 })
    expect(byId.get(s.torch)).toMatchObject({ holders: [], shops: [], open_orders: 0 })
    // A character out of the roster is not named.
    await db.exec('reset role')
    await db.query(
      'update public.characters set archived_at = now(), is_active = false where id = $1',
      [s.ch],
    )
    await asUser(dm)
    expect((await impact(s.c, [s.sword]))[0]).toMatchObject({ holders: [] })
    await db.exec('reset role')
    await db.query(
      'update public.characters set archived_at = null, is_active = true where id = $1',
      [s.ch],
    )
    await asUser(dm)
    const key = randomUUID()
    const result = await setArchived(s.c, [s.sword, s.rope, s.torch], true, key)
    expect(result).toMatchObject({ changed_count: 3, unchanged_count: 0, archived_listings: 2 })
    await asUser(dm)
    expect(await setArchived(s.c, [s.torch, s.rope, s.sword], true, key)).toEqual(result)
    await asUser(dm)
    await expect(setArchived(s.c, [s.sword], true, key)).rejects.toThrow(/Request mismatch/)
    expect((await state([s.sword, s.rope, s.torch])).every((d) => d.archived)).toBe(true)
    expect(await listingArchived(s.smithSword)).toBe(true)
    // Carried units stay with the character.
    await asUser(player)
    const held = await db.query<{ quantity: number }>(
      'select quantity from public.inventory_items where definition_id=$1',
      [s.sword],
    )
    expect(held.rows).toEqual([{ quantity: 2 }])
  })

  it('brings items back with their own price; listings stay archived; repeats change nothing', async () => {
    const s = await setup()
    await asUser(dm)
    await setArchived(s.c, [s.sword, s.rope], true)
    await asUser(dm)
    const back = await setArchived(s.c, [s.sword, s.rope, s.torch], false)
    expect(back).toMatchObject({ changed_count: 2, unchanged_count: 1, archived_listings: 0 })
    expect(new Set(back.changed)).toEqual(new Set([s.sword, s.rope]))
    const rows = await state([s.sword, s.rope, s.torch])
    expect(rows.map((d) => [d.archived, d.value_gp])).toEqual([
      [false, 15],
      [false, 1],
      [false, 0.01],
    ])
    expect(await listingArchived(s.smithRope)).toBe(true)
    await asUser(dm)
    expect(await setArchived(s.c, [s.sword], false)).toMatchObject({
      changed_count: 0,
      unchanged_count: 1,
    })
    // The item can be granted again once it is back.
    await asUser(dm)
    await db.query('select public.grant_item($1,$2,$3,1,$4)', [s.c, s.ch, s.rope, randomUUID()])
  })

  it('refuses the whole request while one item has an open order', async () => {
    const s = await setup()
    await db.exec('reset role')
    await db.query(
      `select private.move_gold(campaign_id, character_id, 100 - gold, 'manual', null)
         from public.character_resources where character_id = $1 and gold <> 100`,
      [s.ch],
    )
    await asUser(player)
    await one('select public.checkout($1,$2,$3,$4,$5,$6) result', [
      s.c,
      s.smith,
      s.ch,
      json([{ listing_id: s.smithSword, quantity: 1 }]),
      '',
      randomUUID(),
    ])
    await asUser(dm)
    const open = await impact(s.c, [s.sword])
    expect(open[0]).toMatchObject({ open_orders: 1 })
    await expect(setArchived(s.c, [s.torch, s.sword], true)).rejects.toThrow(/Open orders/)
    expect((await state([s.sword, s.torch])).map((d) => d.archived)).toEqual([false, false])
    // Items without an order are still taken out on their own.
    await asUser(dm)
    expect(await setArchived(s.c, [s.torch], true)).toMatchObject({ changed_count: 1 })
  })
})
