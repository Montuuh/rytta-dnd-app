import { randomUUID } from 'node:crypto'
import type {
  Stash,
  StashAnswer,
  StashMovesPage,
  StashPerson,
} from '../../src/shared/api/stash-functions.ts'
import { openNotices, priv, sqlOf, type Row, type Schema } from './notices-fixture.ts'

// RYT-265: what the suites of the stash share. The database is the one of the notice suites, where PRE was
// copied before these files, so both schemas receive their DDL.
export const files = {
  tables: '20270302120000_stash.sql',
  rpcs: '20270302125000_stash_rpcs.sql',
  loot: '20270302130000_stash_loot_and_sales.sql',
}
export { priv, sqlOf, type Row, type Schema }
export const schemas = ['public', 'pre'] as const
export const json = (value: unknown) => JSON.stringify(value)

export type Stack = {
  id: string
  character_id: string
  definition_id: string
  quantity: number
  source: string
  custom_name: string | null
  image_path: string | null
  notes: string
  equipped_slot: string | null
  revision: number
}
export type Order = { order_id: string; status: string; total: number; gold: number }

export async function openStash() {
  const db = await openNotices()
  const { asUser, scalar, system, value } = db

  const rpc = {
    get: (s: Schema, c: string) => scalar<Stash>(`select ${s}.get_stash($1) result`, [c]),
    moves: (s: Schema, c: string, of: 'things' | 'gold', before: string | null = null, rows = 20) =>
      scalar<StashMovesPage>(`select ${s}.list_stash_moves($1,$2,$3,$4) result`, [
        c,
        of,
        before,
        rows,
      ]),
    leave: (
      s: Schema,
      c: string,
      who: string | null,
      lines: unknown,
      key: string | null = randomUUID(),
    ) =>
      scalar<StashAnswer>(`select ${s}.leave_in_stash($1,$2,$3,$4) result`, [
        c,
        who,
        json(lines),
        key,
      ]),
    take: (
      s: Schema,
      c: string,
      who: string | null,
      lines: unknown,
      key: string | null = randomUUID(),
    ) =>
      scalar<StashAnswer>(`select ${s}.take_from_stash($1,$2,$3,$4) result`, [
        c,
        who,
        json(lines),
        key,
      ]),
    giveBack: (
      s: Schema,
      c: string,
      group: string,
      who: string | null,
      key: string = randomUUID(),
    ) =>
      scalar<StashAnswer>(`select ${s}.return_to_stash($1,$2,$3,$4) result`, [c, group, who, key]),
    gold: (
      s: Schema,
      c: string,
      who: string | null,
      amount: number | null,
      key: string = randomUUID(),
    ) =>
      scalar<StashAnswer>(`select ${s}.change_stash_gold($1,$2,$3,$4) result`, [
        c,
        who,
        amount,
        key,
      ]),
    share: (
      s: Schema,
      c: string,
      people: string[] | null,
      seen: number | null,
      key: string = randomUUID(),
    ) =>
      scalar<StashAnswer>(`select ${s}.share_stash_gold($1,$2,$3,$4) result`, [
        c,
        people,
        seen,
        key,
      ]),
    remove: (s: Schema, c: string, lines: unknown, key: string = randomUUID()) =>
      scalar<StashAnswer>(`select ${s}.remove_from_stash($1,$2,$3) result`, [c, json(lines), key]),
    allOf: (s: Schema, c: string, who: string, key: string = randomUUID()) =>
      scalar<StashAnswer>(`select ${s}.stash_all_of($1,$2,$3) result`, [c, who, key]),
    loot: (
      s: Schema,
      c: string,
      allocations: unknown,
      gold: unknown = null,
      name: string | null = null,
      key: string = randomUUID(),
    ) =>
      scalar<{ allocations: Row[]; batch_id: string | null; gold?: Row & { movements: Row[] } }>(
        `select ${s}.distribute_loot($1,$2,$3,$4,$5) result`,
        [c, json(allocations), name, key, gold === null ? null : json(gold)],
      ),
  }

  /** An item of the storeroom, made by whoever is acting (the DM). */
  const define = async (s: Schema, c: string, item: Row) =>
    (
      await scalar<{ id: string }>(`select ${s}.save_item_definition($1,null,null,$2,$3) result`, [
        c,
        json({ category: 'gear', ...item }),
        randomUUID(),
      ])
    ).id
  /** Puts a stack in a satchel as it would be after any past, with its identity. */
  const stack = async (
    s: Schema,
    c: string,
    character: string,
    definition: string,
    quantity: number,
    over: Partial<Stack> = {},
  ) =>
    (
      await system<{ id: string }>(
        `insert into ${s}.inventory_items(campaign_id, character_id, definition_id, quantity, source,
           custom_name, image_path, notes, equipped_slot)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
        [
          c,
          character,
          definition,
          quantity,
          over.source ?? 'dm',
          over.custom_name ?? null,
          over.image_path ?? null,
          over.notes ?? '',
          over.equipped_slot ?? null,
        ],
      )
    )[0]!.id
  /** The stacks with units of a character. */
  const satchel = (s: Schema, character: string) =>
    system<Stack>(
      `select id, character_id, definition_id, quantity, source, custom_name, image_path, notes,
          equipped_slot, revision::int revision
         from ${s}.inventory_items where character_id = $1 and quantity > 0 order by created_at, id`,
      [character],
    )
  const purse = (s: Schema, character: string) =>
    value<number>(
      `select gold::float8 result from ${s}.character_resources where character_id = $1`,
      [character],
    )
  /** Gold from the DM, so the journal stays whole. */
  const award = (s: Schema, t: { c: string; dm: string }, character: string, amount: number) =>
    db.gold(s, t.c, t.dm, [[character, amount]])
  const absent = async (
    s: Schema,
    t: { c: string; dm: string },
    character: string,
    away: boolean,
  ) => {
    await asUser(t.dm)
    await scalar(`select ${s}.set_character_absent($1,$2,$3) result`, [t.c, character, away])
  }
  const named = async (s: Schema, who: string, username: string) => {
    await asUser(who)
    await scalar(`select ${s}.set_my_username($1) result`, [username])
  }
  const lotsOf = (s: Schema, c: string) =>
    system<{
      id: string
      definition_id: string
      quantity: number
      source: string
      custom_name: string | null
    }>(
      `select id, definition_id, quantity, source, custom_name from ${priv(s)}.stash_lots
        where campaign_id = $1 order by created_at, id`,
      [c],
    )
  /** Everything a refused operation must leave as it was. */
  const picture = async (s: Schema, c: string) =>
    json(
      await system(
        `select (select jsonb_agg(to_jsonb(i) order by i.id) from ${s}.inventory_items i where i.campaign_id = $1) items,
          (select jsonb_agg(to_jsonb(r) order by r.character_id) from ${s}.character_resources r where r.campaign_id = $1) purses,
          (select jsonb_agg(to_jsonb(l) order by l.id) from ${priv(s)}.stash_lots l where l.campaign_id = $1) lots,
          (select to_jsonb(x) from ${priv(s)}.stashes x where x.campaign_id = $1) stash,
          (select count(*) from ${priv(s)}.stash_moves m where m.campaign_id = $1) moves,
          (select count(*) from ${s}.inventory_events e where e.campaign_id = $1) events,
          (select count(*) from ${s}.gold_movements g where g.campaign_id = $1) journal`,
        [c],
      ),
    )
  return {
    ...db,
    rpc,
    define,
    stack,
    satchel,
    purse,
    award,
    absent,
    named,
    lotsOf,
    picture,
  }
}
export type StashDb = Awaited<ReturnType<typeof openStash>>
export type Table = Awaited<ReturnType<StashDb['table']>>
export const person = (stash: Stash, character: string): StashPerson | undefined =>
  stash.people.find((p) => p.character_id === character)
