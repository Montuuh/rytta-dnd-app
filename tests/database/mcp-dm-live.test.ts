import { PGlite } from '@electric-sql/pglite'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { etlCommand, withExposureSql } from '../../scripts/lib/pre-etl.mts'

// RYT-236 (ADR 067, decision 5, D8 B): what a DM's AI changes during play waits for the DM.
const migration = '20270131120000_mcp_dm_live_play.sql'
const db = new PGlite()
const schemas = ['public', 'pre'] as const
type Schema = (typeof schemas)[number]
type Json = Record<string, unknown>

const serverKey = 'k'.repeat(16) + randomUUID()
const claude = randomUUID()
const callback = 'https://claude.ai/api/mcp/auth_callback'

const setClaims = async (claims: Json, headers: Json) => {
  await db.query(
    "select set_config('request.jwt.claims', $1, false), set_config('request.headers', $2, false), set_config('request.path', '', false)",
    [JSON.stringify(claims), JSON.stringify(headers)],
  )
}
const asUser = async (id: string) => {
  await db.exec('reset role; set role authenticated')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id])
  await setClaims({ sub: id, role: 'authenticated' }, {})
}
const asServer = async (id: string) => {
  await asUser(id)
  await setClaims(
    { sub: id, role: 'authenticated', client_id: claude },
    { 'x-rytta-mcp': serverKey },
  )
}
const asSystem = async () => {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', '', false)")
  await setClaims({}, {})
}
const scalar = async <T = unknown>(sql: string, args: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, args)).rows[0]!.result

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

async function connect(schema: Schema, who: string, campaigns: string[], toolsets: string[]) {
  const id = `auth-${randomUUID()}`
  await asSystem()
  await db.query(
    `insert into auth.oauth_authorizations(authorization_id,client_id,user_id,redirect_uri,resource,status,expires_at)
     values ($1,$2,$3,$4,'https://mcp.rytta.app','pending',now() + interval '10 minutes')`,
    [id, claude, who, callback],
  )
  await db.query(
    'insert into auth.oauth_consents(id,user_id,client_id,scopes,granted_at) values ($1,$2,$3,$4,now())',
    [randomUUID(), who, claude, 'email'],
  )
  await asUser(who)
  return scalar<string>(`select ${schema}.mcp_save_connection($1,$2,$3) result`, [
    id,
    campaigns,
    toolsets,
  ])
}

async function table(schema: Schema) {
  const dm = await user('dm'),
    player = await user('player')
  await asUser(dm)
  const c = await scalar<string>(`select ${schema}.create_campaign('Astyr') result`)
  const invitation = await scalar(`select ${schema}.invite_campaign_member($1,$2) result`, [
    c,
    emails.get(player),
  ])
  await asUser(player)
  await db.query(`select ${schema}.respond_campaign_invitation($1,true)`, [invitation])
  const arin = await scalar<string>(`select ${schema}.create_own_character($1,'Arin',$2) result`, [
    c,
    randomUUID(),
  ])
  await asUser(dm)
  await db.query(`select ${schema}.mcp_set_campaign_access($1,true,true,0)`, [c])
  const all = [
    'combat',
    'economy',
    'characters',
    'items',
    'reveal',
    'encounters',
    'story',
    'homebrew',
  ]
  await connect(schema, dm, [c], all)
  await connect(schema, player, [c], ['player'])
  const queueAs = async (who: string, tool: string, toolset: string, kind: string, call: Json) => {
    await asServer(who)
    const begun = await scalar<Json>(`select ${schema}.mcp_begin($1,$2,$3,true,null) result`, [
      tool,
      toolset,
      c,
    ])
    if (begun.status !== 'ok') return begun
    return scalar<Json>(`select ${schema}.mcp_queue($1,$2,$3,$4) result`, [
      begun.action,
      kind,
      { title: 'A change', lines: [], visible_to_players: true },
      call,
    ])
  }
  /** Queues a change as the DM's AI and approves it as the DM. */
  const run = async (tool: string, toolset: string, kind: string, call: Json) => {
    const queued = await queueAs(dm, tool, toolset, kind, call)
    expect(queued, kind).toMatchObject({ status: 'pending' })
    await asUser(dm)
    return scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [queued.id])
  }
  const gold = async () => {
    await asSystem()
    return scalar<number>(
      `select gold::int result from ${schema}.character_resources where character_id = $1`,
      [arin],
    )
  }
  return { dm, player, c, arin, queueAs, run, gold }
}

beforeAll(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to authenticated, anon; grant execute on function auth.uid() to authenticated, anon;
    create table auth.oauth_clients(id uuid primary key, client_name text, redirect_uris text, deleted_at timestamptz);
    create table auth.oauth_authorizations(id uuid primary key default gen_random_uuid(), authorization_id text unique,
      client_id uuid, user_id uuid, redirect_uri text, resource text, status text, expires_at timestamptz);
    create table auth.oauth_consents(id uuid primary key, user_id uuid, client_id uuid, scopes text,
      granted_at timestamptz, revoked_at timestamptz);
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
  await db.query('insert into auth.oauth_clients(id,client_name,redirect_uris) values ($1,$2,$3)', [
    claude,
    'Claude',
    callback,
  ])
  await db.query('insert into mcp.server_keys(hash) values ($1)', [
    createHash('sha256').update(serverKey).digest('hex'),
  ])
}, 180000)
afterAll(() => db.close())

describe.each(schemas)('%s: DM changes during play', (schema) => {
  it('moves gold, supplies, the level and vitals only once approved', async () => {
    const t = await table(schema)
    expect(await t.gold()).toBe(0)
    const given = await t.run('give_gold', 'economy', 'give_gold', {
      payload: { split: 'each', lines: [{ character_id: t.arin, amount: 30 }], reason: 'Bounty' },
    })
    expect(given).toMatchObject({ status: 'approved' })
    expect(await t.gold()).toBe(30)
    expect(
      await t.run('charge_gold', 'economy', 'charge_gold', {
        payload: { lines: [{ character_id: t.arin, amount: 50 }], reason: 'Toll' },
      }),
    ).toMatchObject({ status: 'failed', error: 'Insufficient gold' })
    expect(await t.gold()).toBe(30)
    const group = (given.result as Json).group_id
    expect(await t.run('undo_gold', 'economy', 'undo_gold', { group })).toMatchObject({
      status: 'approved',
    })
    expect(await t.gold()).toBe(0)
    expect(await t.run('set_party_level', 'characters', 'party_level', { level: 3 })).toMatchObject(
      {
        status: 'approved',
      },
    )
    await asSystem()
    const resources = await scalar<Json>(
      `select jsonb_build_object('revision', revision) result from ${schema}.character_resources where character_id = $1`,
      [t.arin],
    )
    expect(
      await t.run('set_resources', 'characters', 'set_resources', {
        character: t.arin,
        expected_revision: resources.revision,
        gold: 0,
        water: 4,
        rations: 2,
        exhaustion: 1,
        reason: null,
      }),
    ).toMatchObject({ status: 'approved' })
    // A vitals change read against an old revision is refused, not overwritten.
    expect(
      await t.run('set_character_hp', 'characters', 'set_vitals', {
        character: t.arin,
        expected_revision: 999,
        current_hp: 0,
        temp_hp: 0,
        hit_dice_spent: 0,
        death_successes: 0,
        death_failures: 0,
        heroic_inspiration: false,
        conditions: [],
        slots_used: [0, 0, 0, 0, 0, 0, 0, 0, 0],
        tracker_uses: {},
      }),
    ).toMatchObject({ status: 'failed', error: 'Stale revision' })
  })

  it('gives, removes and archives items, and stocks a new shop', async () => {
    const t = await table(schema)
    await asUser(t.dm)
    const potion = (
      await scalar<Json>(`select ${schema}.save_item_definition($1,null,null,$2,$3) result`, [
        t.c,
        { name: 'Potion', category: 'consumable', value_gp: 50 },
        randomUUID(),
      ])
    ).id
    const given = await t.run('give_item', 'items', 'grant_item', {
      character: t.arin,
      definition: potion,
      amount: 2,
    })
    expect(given).toMatchObject({ status: 'approved' })
    const stack = (given.result as Json).item_id
    await asSystem()
    const stackRevision = await scalar<number>(
      `select revision::int result from ${schema}.inventory_items where id = $1`,
      [stack],
    )
    expect(
      await t.run('remove_item', 'items', 'remove_item', {
        item: stack,
        expected_revision: stackRevision,
        amount: 1,
      }),
    ).toMatchObject({ status: 'approved' })
    await asSystem()
    expect(
      await scalar<number>(`select quantity result from ${schema}.inventory_items where id = $1`, [
        stack,
      ]),
    ).toBe(1)
    const shop = await t.run('create_shop', 'economy', 'save_shop', {
      definition: {
        name: 'Market',
        visibility: 'party',
        mode: 'auto',
        resale_percent: 50,
        is_open: true,
        access: [],
      },
    })
    expect(shop).toMatchObject({ status: 'approved' })
    const shopId = (shop.result as Json).id
    expect(
      await t.run('sell_in_shop', 'economy', 'save_listing', {
        shop: shopId,
        definition: {
          definition_id: potion,
          price: 40,
          stock: null,
          visibility: 'shop',
          access: [],
        },
      }),
    ).toMatchObject({ status: 'approved' })
    expect(
      await t.run('start_market_event', 'economy', 'market_event', {
        event: randomUUID(),
        payload: {
          name: 'Festival',
          player_line: null,
          percent: -10,
          categories: ['consumable'],
          shop_ids: [shopId],
        },
      }),
    ).toMatchObject({ status: 'approved' })
    await asSystem()
    const revision = await scalar<number>(
      `select revision::int result from ${schema}.item_definitions where id = $1`,
      [potion],
    )
    expect(
      await t.run('archive_item', 'items', 'archive_item', {
        definition: potion,
        expected_revision: revision,
      }),
    ).toMatchObject({ status: 'approved' })
  })

  it('reveals and deletes only once approved', async () => {
    const t = await table(schema)
    await asUser(t.dm)
    const quest = randomUUID()
    const objective = randomUUID()
    await db.query(`select ${schema}.save_quest($1,$2,null,$3)`, [
      t.c,
      quest,
      {
        title: 'Hidden',
        summary: '',
        status: 'active',
        published: false,
        note: '',
        objectives: [{ id: objective, body: 'Secret step', visible: false, done: false }],
      },
    ])
    await asSystem()
    const questRevision = await scalar<number>(
      `select revision::int result from ${schema}.quests where id = $1`,
      [quest],
    )
    expect(
      await t.run('reveal_quest', 'reveal', 'reveal_quest', {
        quest,
        expected_revision: questRevision,
        payload: {
          title: 'Hidden',
          summary: '',
          status: 'active',
          published: true,
          note: '',
          objectives: [{ id: objective, body: 'Secret step', visible: true, done: false }],
        },
      }),
    ).toMatchObject({ status: 'approved' })
    await asSystem()
    expect(
      await scalar<boolean>(`select published result from ${schema}.quests where id = $1`, [quest]),
    ).toBe(true)
    const after = await scalar<number>(
      `select revision::int result from ${schema}.quests where id = $1`,
      [quest],
    )
    expect(
      await t.run('delete_quest', 'story', 'delete_quest', { quest, expected_revision: after }),
    ).toMatchObject({ status: 'approved' })
    await asUser(t.dm)
    const encounter = (
      await scalar<Json>(`select ${schema}.create_encounter($1,'Old',$2) result`, [
        t.c,
        randomUUID(),
      ])
    ).encounter_id
    expect(
      await t.run('delete_encounter', 'encounters', 'delete_encounter', {
        encounter,
        expected_revision: 999,
      }),
    ).toMatchObject({ status: 'failed', error: 'Stale revision' })
    await asSystem()
    const encounterRevision = await scalar<number>(
      `select revision::int result from ${schema}.encounters where id = $1`,
      [encounter],
    )
    expect(
      await t.run('delete_encounter', 'encounters', 'delete_encounter', {
        encounter,
        expected_revision: encounterRevision,
      }),
    ).toMatchObject({ status: 'approved' })
    await asSystem()
    expect(
      await scalar<number>(`select count(*)::int result from ${schema}.encounters where id = $1`, [
        encounter,
      ]),
    ).toBe(0)
  })

  it('keeps live-play kinds away from Players, other toolsets and malformed calls', async () => {
    const t = await table(schema)
    expect(
      await t.queueAs(t.player, 'give_gold', 'economy', 'give_gold', { payload: {} }),
    ).toMatchObject({ status: 'toolset_not_granted' })
    await expect(
      t.queueAs(t.dm, 'give_gold', 'items', 'give_gold', { payload: {} }),
    ).rejects.toThrow(/Invalid request/)
    await expect(
      t.queueAs(t.dm, 'delete_quest', 'story', 'delete_quest', { quest: randomUUID() }),
    ).rejects.toThrow(/Invalid request/)
    await expect(
      t.queueAs(t.dm, 'resolve_proposal', 'items', 'resolve_proposal', {
        proposal: randomUUID(),
        resolution: 'merge',
        expected_revision: 0,
        quantity: 1,
      }),
    ).rejects.toThrow(/Invalid request/)
  })

  it('damages and sets conditions in a running fight only once approved', async () => {
    const t = await table(schema)
    await asUser(t.dm)
    const encounter = (
      await scalar<Json>(`select ${schema}.create_encounter($1,'Bridge',$2) result`, [
        t.c,
        randomUUID(),
      ])
    ).encounter_id
    await db.query(`select ${schema}.add_combatants($1,$2,$3,$4)`, [
      t.c,
      encounter,
      [{ kind: 'npc', name: 'Ogre', count: 1, max_hp: 59 }],
      randomUUID(),
    ])
    await db.query(`select ${schema}.set_encounter_status($1,$2,'initiative',$3)`, [
      t.c,
      encounter,
      randomUUID(),
    ])
    await asSystem()
    const ogre = await scalar<string>(
      `select id::text result from ${schema}.encounter_combatants where encounter_id = $1`,
      [encounter],
    )
    const hp = () =>
      scalar<number>(`select current_hp result from ${schema}.encounter_combatants where id = $1`, [
        ogre,
      ])
    expect(
      await t.run('apply_hp', 'combat', 'apply_hp', {
        encounter,
        mode: 'damage',
        hits: [{ combatant_id: ogre, amount: 9 }],
      }),
    ).toMatchObject({ status: 'approved' })
    await asSystem()
    expect(await hp()).toBe(50)
    expect(
      await t.run('set_condition', 'combat', 'set_condition', {
        combatant: ogre,
        condition: 'prone',
        enabled: true,
      }),
    ).toMatchObject({ status: 'approved' })
  })

  it('changes nothing before approval or after a rejection, and shows the DM what will change', async () => {
    const t = await table(schema)
    const queued = await t.queueAs(t.dm, 'give_gold', 'economy', 'give_gold', {
      payload: { split: 'each', lines: [{ character_id: t.arin, amount: 30 }], reason: 'Bounty' },
    })
    expect(queued).toMatchObject({ status: 'pending' })
    expect(await t.gold()).toBe(0)
    await asUser(t.dm)
    const [pending] = await scalar<Json[]>(`select ${schema}.mcp_my_pending($1) result`, [t.c])
    expect(pending!.preview).toEqual({
      visible_to_players: true,
      fields: [
        { label: 'Reason', value: 'Bounty' },
        { label: 'Arin', value: '0.00 + 30 gp' },
      ],
    })
    expect(
      await scalar<Json>(`select ${schema}.mcp_decide($1,false) result`, [queued.id]),
    ).toMatchObject({ status: 'rejected' })
    expect(
      await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [queued.id]),
    ).toMatchObject({ status: 'rejected' })
    expect(await t.gold()).toBe(0)
  })

  it('refuses anon, outsiders, the Player and the AI itself as deciders', async () => {
    const t = await table(schema)
    const queued = await t.queueAs(t.dm, 'set_party_level', 'characters', 'party_level', {
      level: 5,
    })
    await asSystem()
    await db.exec('set role anon')
    await expect(db.query(`select ${schema}.mcp_decide($1,true)`, [queued.id])).rejects.toThrow()
    await expect(db.query(`select ${schema}.mcp_my_pending(null)`)).rejects.toThrow()
    for (const who of [await user('outsider'), t.player]) {
      await asUser(who)
      await expect(db.query(`select ${schema}.mcp_decide($1,true)`, [queued.id])).rejects.toThrow(
        /unavailable/,
      )
    }
    await asServer(t.dm)
    await expect(db.query(`select ${schema}.mcp_decide($1,true)`, [queued.id])).rejects.toThrow()
    await asSystem()
    expect(
      await scalar<number | null>(
        `select party_level result from ${schema}.campaigns where id = $1`,
        [t.c],
      ),
    ).toBeNull()
  })

  it('never reaches into another campaign, even with its ids', async () => {
    const t = await table(schema)
    const other = await table(schema)
    await asUser(other.dm)
    const sword = (
      await scalar<Json>(`select ${schema}.save_item_definition($1,null,null,$2,$3) result`, [
        other.c,
        { name: 'Sword', category: 'weapon', value_gp: 15 },
        randomUUID(),
      ])
    ).id
    expect(
      await t.run('give_gold', 'economy', 'give_gold', {
        payload: { split: 'each', lines: [{ character_id: other.arin, amount: 30 }], reason: 'x' },
      }),
    ).toMatchObject({ status: 'failed' })
    expect(await other.gold()).toBe(0)
    expect(
      await t.run('give_item', 'items', 'grant_item', {
        character: t.arin,
        definition: sword,
        amount: 1,
      }),
    ).toMatchObject({ status: 'failed' })
    // The other DM's AI, granted only its own campaign, cannot ask for a change in this one.
    await asServer(other.dm)
    expect(
      await scalar<Json>(`select ${schema}.mcp_begin('give_gold','economy',$1,true,null) result`, [
        t.c,
      ]),
    ).not.toMatchObject({ status: 'ok' })
  })

  it('reveals a person, resolves proposals, deletes a glossary entry and sets vitals', async () => {
    const t = await table(schema)
    await asUser(t.dm)
    const person = randomUUID()
    const secret = {
      name: 'Varo',
      aliases: ['The Duke'],
      role: 'Lord',
      description: 'Serves the lich.',
      faction: '',
      place: '',
      played_by: '',
      shape: 'circle',
      size: 2,
      first_episode: null,
      dm_only: true,
    }
    await db.query(`select ${schema}.save_chronicle_person($1,$2,null,$3)`, [t.c, person, secret])
    await asSystem()
    // A fact open to Players, hidden until now only because the person was.
    await db.query(
      `insert into ${schema}.chronicle_facts(id,campaign_id,person_id,kind,status,body,certainty,from_episode)
       values ($1,$2,$3,'status','dead','Killed by the duke','suspected',1)`,
      [randomUUID(), t.c, person],
    )
    // A thread to a visible person, and a note on that thread, hidden only by the secret person.
    await asUser(t.dm)
    const friend = randomUUID()
    await db.query(`select ${schema}.save_chronicle_person($1,$2,null,$3)`, [
      t.c,
      friend,
      { ...secret, name: 'Mira', aliases: [], description: '', dm_only: false },
    ])
    const map = await scalar<Json>(`select ${schema}.get_chronicle_map($1,'en') result`, [t.c])
    const kind = (map.kinds as Json[]).find((k) => !k.dm_only)!
    const thread = randomUUID()
    await db.query(`select ${schema}.save_chronicle_thread($1,$2,null,$3)`, [
      t.c,
      thread,
      {
        from_person: person,
        to_person: friend,
        kind_id: kind.id,
        motive: 'Old debt',
        certainty: 'confirmed',
        from_episode: 1,
        until_episode: null,
        picture_id: null,
        dm_only: false,
      },
    ])
    await asSystem()
    await db.query(
      `insert into ${schema}.chronicle_stickies(id,campaign_id,thread_id,x,y,colour,body)
       values ($1,$2,$3,0,0,'yellow','Owes Mira 300 gp')`,
      [randomUUID(), t.c, thread],
    )
    const personRevision = await scalar<number>(
      `select revision::int result from ${schema}.chronicle_people where id = $1`,
      [person],
    )
    const reveal = await t.queueAs(t.dm, 'reveal_person', 'reveal', 'reveal_person', {
      person,
      expected_revision: personRevision,
      payload: { ...secret, dm_only: false },
    })
    await asUser(t.dm)
    const [pending] = await scalar<Json[]>(`select ${schema}.mcp_my_pending($1) result`, [t.c])
    expect((pending!.preview as Json).fields).toEqual(
      expect.arrayContaining([
        { label: 'Also known as', value: 'The Duke' },
        { label: 'Description', value: 'Serves the lich.' },
        { label: 'Fact', value: 'dead: Killed by the duke (suspected)' },
        { label: 'Thread', value: `Mira (${String(kind.name)}): Old debt` },
        { label: 'Note', value: 'Owes Mira 300 gp' },
      ]),
    )
    expect(
      await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [reveal.id]),
    ).toMatchObject({ status: 'approved' })
    await asSystem()
    expect(
      await scalar<boolean>(`select dm_only result from ${schema}.chronicle_people where id = $1`, [
        person,
      ]),
    ).toBe(false)

    for (const resolution of ['accept', 'reject']) {
      await asUser(t.player)
      const proposal = (
        await scalar<Json>(`select ${schema}.propose_item($1,$2,$3,1,$4) result`, [
          t.c,
          t.arin,
          { name: `Lantern ${resolution}`, category: 'gear' },
          randomUUID(),
        ])
      ).id
      await asSystem()
      const revision = await scalar<number>(
        `select revision::int result from ${schema}.item_proposals where id = $1`,
        [proposal],
      )
      expect(
        await t.run('resolve_proposal', 'items', 'resolve_proposal', {
          proposal,
          resolution,
          expected_revision: revision,
          quantity: resolution === 'accept' ? 1 : null,
          note: 'Fine',
        }),
        resolution,
      ).toMatchObject({ status: 'approved' })
      await asSystem()
      expect(
        await scalar<string>(`select status result from ${schema}.item_proposals where id = $1`, [
          proposal,
        ]),
      ).toBe(resolution === 'accept' ? 'accepted' : 'rejected')
    }

    await asUser(t.dm)
    const entry = randomUUID()
    await db.query(`select ${schema}.save_glossary_entry($1,$2,null,$3)`, [
      t.c,
      entry,
      {
        category: 'rule',
        name: 'Toll',
        aliases: [],
        summary: '',
        body: '',
        facts: [],
        srd_ref: null,
      },
    ])
    await asSystem()
    const entryRevision = await scalar<number>(
      `select revision::int result from ${schema}.glossary_entries where id = $1`,
      [entry],
    )
    expect(
      await t.run('delete_glossary_entry', 'homebrew', 'delete_glossary', {
        entry,
        expected_revision: entryRevision,
      }),
    ).toMatchObject({ status: 'approved' })

    await asSystem()
    const vitals = await scalar<Json>(
      `select jsonb_build_object('revision', revision) result from ${schema}.character_vitals where character_id = $1`,
      [t.arin],
    )
    expect(
      await t.run('set_character_hp', 'characters', 'set_vitals', {
        character: t.arin,
        expected_revision: vitals.revision,
        current_hp: 0,
        temp_hp: 2,
        hit_dice_spent: 0,
        death_successes: 0,
        death_failures: 0,
        heroic_inspiration: false,
        conditions: ['prone'],
        slots_used: [0, 0, 0, 0, 0, 0, 0, 0, 0],
        tracker_uses: {},
      }),
    ).toMatchObject({ status: 'approved' })
    await asSystem()
    expect(
      await scalar<Json>(
        `select jsonb_build_object('hp', current_hp, 'temp', temp_hp, 'conditions', conditions, 'slots', slots_used) result from ${schema}.character_vitals where character_id = $1`,
        [t.arin],
      ),
    ).toEqual({ hp: 0, temp: 2, conditions: ['prone'], slots: [0, 0, 0, 0, 0, 0, 0, 0, 0] })
  })

  it('keeps the preview as it was when decided, and shows none to a member who lost the role', async () => {
    const t = await table(schema)
    const given = await t.run('give_gold', 'economy', 'give_gold', {
      payload: { split: 'each', lines: [{ character_id: t.arin, amount: 30 }], reason: 'Bounty' },
    })
    expect(given).toMatchObject({ status: 'approved' })
    expect((given.preview as Json).fields).toContainEqual({ label: 'Arin', value: '0.00 + 30 gp' })
    const queued = await t.queueAs(t.dm, 'set_party_level', 'characters', 'party_level', {
      level: 4,
    })
    await asSystem()
    await db.query(
      `update ${schema}.campaign_members set active = false where campaign_id = $1 and user_id = $2`,
      [t.c, t.dm],
    )
    await asUser(t.dm)
    const mine = await scalar<Json[]>(`select ${schema}.mcp_my_pending(null) result`)
    const waiting = mine.find((p) => p.id === queued.id)
    expect(waiting).toBeDefined()
    expect(waiting!.preview).toBeNull()
  })

  it('never shows another campaign in a preview, even with its ids', async () => {
    const t = await table(schema)
    const other = await table(schema)
    await asUser(other.dm)
    const sword = (
      await scalar<Json>(`select ${schema}.save_item_definition($1,null,null,$2,$3) result`, [
        other.c,
        { name: 'Vorpal sword', category: 'weapon', value_gp: 15 },
        randomUUID(),
      ])
    ).id
    const person = randomUUID()
    await db.query(`select ${schema}.save_chronicle_person($1,$2,null,$3)`, [
      other.c,
      person,
      {
        name: 'Hidden lich',
        aliases: [],
        role: '',
        description: 'Their secret',
        faction: '',
        place: '',
        played_by: '',
        shape: 'circle',
        size: 2,
        first_episode: null,
        dm_only: true,
      },
    ])
    await asSystem()
    await other.run('give_gold', 'economy', 'give_gold', {
      payload: { split: 'each', lines: [{ character_id: other.arin, amount: 777 }], reason: 'y' },
    })
    await t.queueAs(t.dm, 'give_gold', 'economy', 'give_gold', {
      payload: { split: 'each', lines: [{ character_id: other.arin, amount: 1 }], reason: 'x' },
    })
    await t.queueAs(t.dm, 'give_item', 'items', 'grant_item', {
      character: other.arin,
      definition: sword,
      amount: 1,
    })
    await t.queueAs(t.dm, 'reveal_person', 'reveal', 'reveal_person', {
      person,
      expected_revision: 1,
      payload: { name: 'Shown', dm_only: false },
    })
    await asUser(t.dm)
    const previews = JSON.stringify(
      (await scalar<Json[]>(`select ${schema}.mcp_my_pending($1) result`, [t.c])).map(
        (p) => p.preview,
      ),
    )
    for (const secret of ['777', 'Vorpal', 'Hidden lich', 'Their secret'])
      expect(previews, secret).not.toContain(secret)
  })

  it('keeps the new helpers private, a broken preview readable and an expired change blank', async () => {
    const t = await table(schema)
    const internal = schema === 'pre' ? 'pre_private' : 'private'
    await asSystem()
    for (const fn of [
      'mcp_person_reveal(uuid,uuid)',
      'mcp_kind_role(text)',
      'mcp_safe_preview(text,uuid,jsonb)',
      'mcp_pending_preview(text,uuid,jsonb)',
      'mcp_field(text,text)',
    ])
      for (const role of ['anon', 'authenticated'])
        expect(
          await scalar<boolean>(`select has_function_privilege($1, $2, 'execute') result`, [
            role,
            `${internal}.${fn}`,
          ]),
          `${role} ${fn}`,
        ).toBe(false)
    expect(
      await scalar<Json>(`select ${internal}.mcp_safe_preview('give_gold', $1, $2) result`, [
        t.c,
        { payload: { lines: [{ character_id: 'not-an-id', amount: 1 }] } },
      ]),
    ).toEqual({
      visible_to_players: true,
      incomplete: true,
      fields: [{ label: 'Change', value: 'give_gold' }],
    })
    const queued = await t.queueAs(t.dm, 'set_party_level', 'characters', 'party_level', {
      level: 6,
    })
    await asSystem()
    await db.query(
      `update ${internal}.mcp_pending set expires_at = now() - interval '1 minute' where id = $1`,
      [queued.id],
    )
    await asUser(t.dm)
    const [listed] = await scalar<Json[]>(`select ${schema}.mcp_my_pending($1) result`, [t.c])
    expect(listed).toMatchObject({ status: 'expired', preview: null })
    expect(
      await scalar<Json>(`select ${schema}.mcp_decide($1,true) result`, [queued.id]),
    ).toMatchObject({ status: 'expired', preview: null })
  })
})
