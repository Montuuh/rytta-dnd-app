// RYT-235 (ADR 067, decision 2): what a DM's own AI may prepare, through the RPCs the DM screens
// use. Content the Players cannot see runs at once; anything Players see or will see (publishing,
// unpublishing, a running fight) and batches of more than 10 elements wait for the DM's approval in
// Rytta (D5). Updates keep every field the AI does not name. Rytta computes difficulty.
import * as z from 'zod'
import type { ToolContext, ToolDefinition } from './catalog.ts'
import { ToolError } from './core.ts'
import { assess } from './difficulty.ts'
import { queue } from './pending.ts'
import { draftOf, itemDraft } from './player-tools.ts'

const campaignId = z.string().uuid().describe('A campaign id from my_campaigns.')
const campaign = (args: Record<string, unknown>) => String(args.campaign_id)
const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const list = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : [])
const text = (value: unknown) => (typeof value === 'string' ? value : '')
/** The value the AI named, or the stored one. */
const pick = <T>(args: Record<string, unknown>, key: string, stored: T): T =>
  args[key] === undefined ? stored : (args[key] as T)

const challenge = z
  .string()
  .regex(/^(0|1\/8|1\/4|1\/2|[1-9]|1[0-9]|2[0-9]|30)$/)
  .describe('Challenge rating: 0, 1/8, 1/4, 1/2 or 1–30.')
const creatureTypes = [
  'aberration',
  'beast',
  'celestial',
  'construct',
  'dragon',
  'elemental',
  'fey',
  'fiend',
  'giant',
  'humanoid',
  'monstrosity',
  'ooze',
  'plant',
  'undead',
] as const

/** The party's levels as Rytta keeps them: the characters in play, level 1 without a sheet. */
async function partyLevels(context: ToolContext, campaignId: string): Promise<number[]> {
  const rows = list(await context.db.rpc('get_party_overview', { target_campaign: campaignId }))
  return rows
    .filter((row) => row.is_assigned)
    .map((row) => (typeof row.level === 'number' ? row.level : 1))
}

/** An encounter's status and revision, read with the DM's own client. */
async function encounterOf(context: ToolContext, campaignId: string, id: string) {
  const [row] = await context.db.select(
    'encounters',
    'id,status,revision',
    { campaign_id: campaignId, id },
    1,
  )
  if (!row) throw new ToolError('No such encounter in this campaign.')
  return { status: String(row.status), revision: Number(row.revision) }
}

const objective = z.object({
  id: z.string().uuid().optional().describe('Keep the id of an existing objective.'),
  body: z.string().min(1).max(200),
  visible: z.boolean().default(true),
  done: z.boolean().default(false),
})

/** A quest of the journal as the DM reads it, for an update. */
async function questOf(context: ToolContext, campaignId: string, id: string) {
  const journal = await context.db.rpc('list_quests', { target_campaign: campaignId })
  const quest = (isRecord(journal) ? list(journal.quests) : []).find((q) => q.id === id)
  if (!quest) throw new ToolError('No such quest in the journal.')
  return quest
}

/** A person of the cast as the DM reads it, for an update. */
async function personOf(context: ToolContext, campaignId: string, id: string) {
  const chronicles = await context.db.rpc('get_chronicles', { target_campaign: campaignId })
  const person = (isRecord(chronicles) ? list(chronicles.people) : []).find((p) => p.id === id)
  if (!person) throw new ToolError('No such person in the chronicle.')
  return person
}

export const creationTools: ToolDefinition[] = [
  {
    name: 'list_my_creatures',
    title: "The DM's creatures",
    toolset: 'bestiary',
    write: false,
    description:
      "The campaign's own creatures (homebrew stat blocks): creature_id, revision, name, challenge, type, hit points and armor class. Pack creatures come from search_creatures.",
    input: z.object({ campaign_id: campaignId }),
    run: async (context, args) => ({
      creatures: list(
        await context.db.rpc('list_combatant_templates', { target_campaign: campaign(args) }),
      ).map((t) => ({
        creature_id: t.id,
        revision: t.revision,
        name: t.name,
        challenge: t.challenge ?? null,
        type: t.creature_type ?? null,
        max_hp: t.max_hp,
        armor_class: t.armor_class,
        side: t.side,
      })),
    }),
  },
  {
    name: 'save_creature',
    title: 'Save a creature',
    toolset: 'bestiary',
    write: true,
    description:
      "Creates a creature in the campaign's bestiary, or updates one (creature_id and revision from list_my_creatures; fields not given keep their value). Only the DM sees it until it fights in a visible encounter. Use search_creatures first for an existing pack creature.",
    input: z.object({
      campaign_id: campaignId,
      creature_id: z.string().uuid().optional(),
      revision: z.number().int().min(0).optional(),
      name: z.string().min(1).max(80).optional(),
      max_hp: z.number().int().min(1).max(99999).optional(),
      armor_class: z.number().int().min(0).max(99).optional(),
      initiative_bonus: z.number().int().min(-20).max(30).optional(),
      challenge: challenge.optional(),
      creature_type: z.enum(creatureTypes).optional(),
      side: z.enum(['enemy', 'ally']).optional(),
      hp_formula: z
        .string()
        .regex(/^[1-9][0-9]{0,2}d(4|6|8|10|12|20)([+-][0-9]{1,4})?$/)
        .optional()
        .describe('Hit dice such as 4d8+8.'),
      notes: z.string().max(2000).optional(),
    }),
    target: (args) => `creature:${typeof args.creature_id === 'string' ? args.creature_id : 'new'}`,
    run: async (context, args) => {
      const updating = typeof args.creature_id === 'string'
      if (updating !== (typeof args.revision === 'number'))
        throw new ToolError('To update a creature give both creature_id and revision.')
      let stored: Record<string, unknown> = {}
      if (updating) {
        const found = list(
          await context.db.rpc('list_combatant_templates', { target_campaign: campaign(args) }),
        ).find((t) => t.id === args.creature_id)
        if (!found) throw new ToolError('No such creature in this campaign.')
        stored = found
      } else if (typeof args.name !== 'string' || typeof args.max_hp !== 'number') {
        throw new ToolError('A new creature needs a name and max_hp.')
      }
      const data = {
        name: pick(args, 'name', stored.name),
        max_hp: pick(args, 'max_hp', stored.max_hp),
        armor_class: pick(args, 'armor_class', stored.armor_class ?? 10),
        initiative_bonus: pick(args, 'initiative_bonus', stored.initiative_bonus ?? 0),
        legendary_max: stored.legendary_max ?? 0,
        side: pick(args, 'side', stored.side ?? 'enemy'),
        notes: pick(args, 'notes', stored.notes ?? ''),
        ...(args.challenge ? { challenge: args.challenge } : {}),
        ...(args.creature_type ? { creature_type: args.creature_type } : {}),
        ...(args.hp_formula ? { hp_formula: args.hp_formula } : {}),
      }
      const saved = await context.db.rpc('save_combatant_template', {
        target_campaign: campaign(args),
        target_template: updating ? args.creature_id : null,
        expected_revision: updating ? args.revision : null,
        data,
        request_id: context.action,
      })
      return { saved: true, creature: saved }
    },
  },
  {
    name: 'list_encounters',
    title: 'Encounters',
    toolset: 'encounters',
    write: false,
    description:
      "The campaign's encounters: encounter_id, name, status (draft, initiative, active, ended), round and how many combatants. Drafts are prepared fights only the DM sees.",
    input: z.object({ campaign_id: campaignId }),
    run: async (context, args) => ({
      encounters: list(
        await context.db.rpc('list_encounters', { target_campaign: campaign(args) }),
      ).map((e) => ({
        encounter_id: e.id,
        name: e.name,
        status: e.status,
        round: e.round,
        combatants: e.combatants,
      })),
    }),
  },
  {
    name: 'encounter_difficulty',
    title: 'Encounter difficulty',
    toolset: 'encounters',
    write: false,
    description:
      "Rytta's difficulty for a group of enemies against the party in play (SRD 5.2.1 XP budgets): the party's Low, Moderate and High budgets, the XP spent and where it lands. Give the enemies' challenge ratings and counts; allies never count. Use it before adding creatures.",
    input: z.object({
      campaign_id: campaignId,
      enemies: z
        .array(
          z.object({
            cr: challenge,
            count: z.number().int().min(1).max(30),
            name: z.string().max(80).optional(),
          }),
        )
        .min(1)
        .max(20),
    }),
    run: async (context, args) => {
      const levels = await partyLevels(context, campaign(args))
      if (!levels.length) throw new ToolError('The party has no characters in play yet.')
      return assess(levels, args.enemies as { cr: string; count: number; name?: string }[])
    },
  },
  {
    name: 'create_encounter',
    title: 'Create an encounter',
    toolset: 'encounters',
    write: true,
    description:
      'Creates a draft encounter. Only the DM sees drafts. Then add creatures and characters with add_to_encounter.',
    input: z.object({ campaign_id: campaignId, name: z.string().min(1).max(80) }),
    target: () => 'encounter:new',
    run: async (context, args) => {
      const result = (await context.db.rpc('create_encounter', {
        target_campaign: campaign(args),
        encounter_name: args.name,
        request_id: context.action,
      })) as Record<string, unknown>
      return { encounter_id: result.encounter_id, status: result.status }
    },
  },
  {
    name: 'add_to_encounter',
    title: 'Add to an encounter',
    toolset: 'encounters',
    write: true,
    sensitive: true,
    description:
      'Adds creatures (from list_my_creatures, or typed with their numbers) and party characters to an encounter that has not ended. Adding to a draft runs at once; adding to a fight Players can see, or more than 10 at once, waits for the DM to approve it in Rytta.',
    input: z.object({
      campaign_id: campaignId,
      encounter_id: z.string().uuid(),
      creatures: z
        .array(
          z.object({
            creature_id: z.string().uuid().optional(),
            name: z.string().min(1).max(70).optional(),
            count: z.number().int().min(1).max(20).default(1),
            max_hp: z.number().int().min(1).max(99999).optional(),
            armor_class: z.number().int().min(0).max(99).optional(),
            side: z.enum(['enemy', 'ally']).optional(),
            hidden: z.boolean().default(false),
          }),
        )
        .max(30)
        .default([]),
      character_ids: z.array(z.string().uuid()).max(30).default([]),
    }),
    target: (args) => `encounter:${String(args.encounter_id)}`,
    run: async (context, args) => {
      const creatures = args.creatures as Record<string, unknown>[]
      const characters = args.character_ids as string[]
      if (!creatures.length && !characters.length)
        throw new ToolError('Add at least one creature or character.')
      for (const creature of creatures)
        if (!creature.creature_id && !creature.name)
          throw new ToolError('Each creature needs a creature_id or a name.')
      const encounter = await encounterOf(context, campaign(args), String(args.encounter_id))
      if (encounter.status === 'ended') throw new ToolError('That encounter has ended.')
      const entries = [
        ...creatures.map((creature) => ({
          kind: 'npc',
          ...(creature.creature_id ? { template_id: creature.creature_id } : {}),
          ...(creature.name ? { name: creature.name } : {}),
          count: creature.count ?? 1,
          ...(creature.max_hp ? { max_hp: creature.max_hp } : {}),
          ...(creature.armor_class !== undefined ? { armor_class: creature.armor_class } : {}),
          ...(creature.side ? { side: creature.side } : {}),
          hidden: creature.hidden === true,
        })),
        ...characters.map((id) => ({ kind: 'character', character_id: id })),
      ]
      const total = creatures.reduce((sum, c) => sum + Number(c.count ?? 1), 0) + characters.length
      if (total > 10 || encounter.status !== 'draft')
        return queue(
          context,
          'add_combatants',
          {
            title: `Add ${total} combatants to an encounter`,
            lines: [],
            visible_to_players: encounter.status !== 'draft',
          },
          { encounter: args.encounter_id, entries },
        )
      const result = (await context.db.rpc('add_combatants', {
        target_campaign: campaign(args),
        target_encounter: args.encounter_id,
        entries,
        request_id: context.action,
      })) as Record<string, unknown>
      return { added: result.added, encounter_id: args.encounter_id }
    },
  },
  {
    name: 'plan_encounter',
    title: 'Plan an encounter',
    toolset: 'encounters',
    write: true,
    description:
      'Sets the planned reward of a draft encounter and, optionally, which party characters attend (the full list; characters not in it are taken out). What is not given keeps its value.',
    input: z.object({
      campaign_id: campaignId,
      encounter_id: z.string().uuid(),
      reward: z.string().max(2000).optional(),
      attendees: z.array(z.string().uuid()).max(300).optional(),
    }),
    target: (args) => `encounter:${String(args.encounter_id)}`,
    run: async (context, args) => {
      const encounter = await encounterOf(context, campaign(args), String(args.encounter_id))
      if (encounter.status !== 'draft')
        throw new ToolError('Only a draft encounter can be planned.')
      const plan = await context.db.rpc('get_encounter_plan', {
        target_campaign: campaign(args),
        target_encounter: args.encounter_id,
      })
      const stored = isRecord(plan) ? plan : {}
      await context.db.rpc('save_encounter_plan', {
        target_campaign: campaign(args),
        target_encounter: args.encounter_id,
        expected_revision: encounter.revision,
        target_scene: stored.sceneId ?? null,
        planned_reward: pick(args, 'reward', text(stored.reward)),
        attendees: args.attendees ?? null,
        request_id: context.action,
      })
      return { planned: true, encounter_id: args.encounter_id }
    },
  },
  {
    name: 'duplicate_encounter',
    title: 'Duplicate an encounter',
    toolset: 'encounters',
    write: true,
    description:
      'Copies a draft encounter, its plan and its creatures at full health, under a new name.',
    input: z.object({
      campaign_id: campaignId,
      encounter_id: z.string().uuid(),
      name: z.string().min(1).max(80),
    }),
    target: (args) => `encounter:${String(args.encounter_id)}`,
    run: async (context, args) => {
      const result = (await context.db.rpc('duplicate_encounter_plan', {
        target_campaign: campaign(args),
        target_encounter: args.encounter_id,
        encounter_name: args.name,
        request_id: context.action,
      })) as Record<string, unknown>
      return { encounter_id: result.encounter_id }
    },
  },
  {
    name: 'create_character',
    title: 'Create a character',
    toolset: 'characters',
    write: true,
    description:
      'Creates a character in the campaign with no player (an NPC, or a character to invite a Player to later). Its sheet is filled in Rytta.',
    input: z.object({ campaign_id: campaignId, name: z.string().trim().min(1).max(100) }),
    target: () => 'character:new',
    run: async (context, args) => ({
      character_id: await context.db.rpc('create_character', {
        target_campaign: campaign(args),
        character_name: args.name,
      }),
    }),
  },
  {
    name: 'create_item',
    title: 'Create an item',
    toolset: 'items',
    write: true,
    description:
      "Creates an item in the campaign's storeroom. Players see it only once it is given to them or sold in a shop. Existing items are edited in Rytta, which keeps their properties and what characters carry.",
    input: z.object({
      campaign_id: campaignId,
      ...itemDraft,
      value_gp: z.number().min(0).max(100000000).optional(),
    }),
    target: () => 'item:new',
    run: async (context, args) => {
      const saved = await context.db.rpc('save_item_definition', {
        target_campaign: campaign(args),
        target_definition: null,
        expected_revision: null,
        item: {
          ...draftOf(args),
          ...(typeof args.value_gp === 'number' ? { value_gp: args.value_gp } : {}),
        },
        request_id: context.action,
      })
      return { created: true, item: saved }
    },
  },
  {
    name: 'save_quest',
    title: 'Save a quest',
    toolset: 'story',
    write: true,
    sensitive: true,
    description:
      "Creates a quest, or updates one (quest_id and revision from quests; fields not given keep their value, and objectives given replace the list, keeping ids). A draft only the DM sees saves at once; publishing, unpublishing or changing a published quest waits for the DM's approval in Rytta.",
    input: z.object({
      campaign_id: campaignId,
      quest_id: z.string().uuid().optional(),
      revision: z.number().int().min(0).optional(),
      title: z.string().min(1).max(120).optional(),
      summary: z.string().max(4000).optional(),
      status: z.enum(['rumour', 'active', 'completed', 'failed']).optional(),
      published: z.boolean().optional(),
      dm_note: z.string().max(4000).optional(),
      objectives: z.array(objective).max(20).optional(),
    }),
    target: (args) => `quest:${typeof args.quest_id === 'string' ? args.quest_id : 'new'}`,
    run: async (context, args) => {
      const updating = typeof args.quest_id === 'string'
      if (updating !== (typeof args.revision === 'number'))
        throw new ToolError('To update a quest give both quest_id and revision.')
      const stored = updating ? await questOf(context, campaign(args), String(args.quest_id)) : {}
      if (!updating && typeof args.title !== 'string')
        throw new ToolError('A new quest needs a title.')
      const wasPublished = stored.published === true
      const objectives = Array.isArray(args.objectives)
        ? (args.objectives as Record<string, unknown>[])
        : list(stored.objectives)
      const payload = {
        title: pick(args, 'title', stored.title),
        summary: pick(args, 'summary', text(stored.summary)),
        status: pick(args, 'status', stored.status ?? 'active'),
        published: pick(args, 'published', wasPublished),
        note: pick(args, 'dm_note', text(stored.note)),
        objectives: objectives.map((o) => ({
          id: typeof o.id === 'string' ? o.id : crypto.randomUUID(),
          body: o.body,
          visible: o.visible !== false,
          done: o.done === true,
        })),
      }
      const quest = updating ? String(args.quest_id) : crypto.randomUUID()
      const expected = updating ? Number(args.revision) : null
      // Players see a published quest: any change to one, and any change of visibility, waits.
      if (payload.published || wasPublished)
        return queue(
          context,
          'save_quest',
          {
            title: `${payload.published ? 'Publish' : 'Unpublish'} the quest "${String(payload.title)}"`,
            lines: [],
            visible_to_players: true,
          },
          { quest, expected_revision: expected, payload },
        )
      const saved = await context.db.rpc('save_quest', {
        target_campaign: campaign(args),
        target_quest: quest,
        expected_revision: expected,
        payload,
      })
      return { saved: true, quest: saved }
    },
  },
  {
    name: 'chronicle_cast',
    title: 'Chronicle cast',
    toolset: 'story',
    write: false,
    description:
      "The campaign's chronicle as the DM reads it: episodes, the cast (person_id, revision, name, kind: a person or a faction, role, place, dm_only) and who belongs to which faction and from which episode until which (memberships). A thread to a faction holds for each of its members while they belong to it.",
    input: z.object({ campaign_id: campaignId }),
    run: async (context, args) => {
      const chronicles = await context.db.rpc('get_chronicles', { target_campaign: campaign(args) })
      const people = isRecord(chronicles) ? list(chronicles.people) : []
      return {
        episodes: isRecord(chronicles)
          ? list(chronicles.episodes).map((e) => ({ number: e.number, title: e.title }))
          : [],
        people: people.map((p) => ({
          person_id: p.id,
          revision: p.revision,
          name: p.name,
          kind: p.kind === 'faction' ? 'faction' : 'person',
          role: p.role,
          faction: p.faction,
          place: p.place,
          dm_only: p.dm_only,
          ...(text(p.description) ? { description: text(p.description).slice(0, 300) } : {}),
        })),
        memberships: isRecord(chronicles)
          ? list(chronicles.memberships).map((m) => ({
              person_id: m.person_id,
              faction_id: m.faction_id,
              from_episode: m.from_episode,
              until_episode: m.until_episode ?? null,
              main: m.main === true,
              dm_only: m.dm_only === true,
            }))
          : [],
      }
    },
  },
  {
    name: 'thread_kinds',
    title: 'Kinds of threads',
    toolset: 'story',
    write: true,
    description:
      'The kinds of threads that can join two people of the chronicle (kind_id, name). Opening them for the first time sets up the default kinds, as opening the map in Rytta does.',
    input: z.object({ campaign_id: campaignId, language: z.enum(['en', 'es']).default('en') }),
    target: () => 'thread_kinds',
    run: async (context, args) => {
      const map = await context.db.rpc('get_chronicle_map', {
        target_campaign: campaign(args),
        locale: args.language === 'es' ? 'es' : 'en',
      })
      return {
        kinds: isRecord(map)
          ? list(map.kinds).map((k) => ({
              kind_id: k.id,
              name: k.name ?? null,
              dm_only: k.dm_only,
            }))
          : [],
      }
    },
  },
  {
    name: 'save_person',
    title: 'Save a person',
    toolset: 'story',
    write: true,
    sensitive: true,
    description:
      "Creates a person or a faction of the chronicle's cast (kind), DM-only unless said otherwise, or updates one (person_id and revision from chronicle_cast; fields not given keep their value). Showing one to Players, hiding one, or changing one they see waits for the DM's approval in Rytta.",
    input: z.object({
      campaign_id: campaignId,
      person_id: z.string().uuid().optional(),
      revision: z.number().int().min(0).optional(),
      name: z.string().min(1).max(80).optional(),
      kind: z.enum(['person', 'faction']).optional(),
      aliases: z.array(z.string().min(1).max(60)).max(8).optional(),
      role: z.string().max(120).optional(),
      description: z.string().max(600).optional(),
      faction: z.string().max(60).optional(),
      place: z.string().max(60).optional(),
      first_episode: z.number().int().min(1).max(999).nullable().optional(),
      dm_only: z.boolean().optional(),
    }),
    target: (args) => `person:${typeof args.person_id === 'string' ? args.person_id : 'new'}`,
    run: async (context, args) => {
      const updating = typeof args.person_id === 'string'
      if (updating !== (typeof args.revision === 'number'))
        throw new ToolError('To update a person give both person_id and revision.')
      const stored = updating ? await personOf(context, campaign(args), String(args.person_id)) : {}
      if (!updating && typeof args.name !== 'string')
        throw new ToolError('A new person needs a name.')
      const wasVisible = updating && stored.dm_only === false
      const payload = {
        name: pick(args, 'name', stored.name),
        kind: pick(args, 'kind', stored.kind === 'faction' ? 'faction' : 'person'),
        aliases: pick(args, 'aliases', Array.isArray(stored.aliases) ? stored.aliases : []),
        role: pick(args, 'role', text(stored.role)),
        description: pick(args, 'description', text(stored.description)),
        faction: pick(args, 'faction', text(stored.faction)),
        place: pick(args, 'place', text(stored.place)),
        played_by: text(stored.played_by),
        shape: stored.shape ?? 'circle',
        size: stored.size ?? 2,
        first_episode: pick(args, 'first_episode', stored.first_episode ?? null),
        dm_only: pick(args, 'dm_only', updating ? stored.dm_only !== false : true),
      }
      const person = updating ? String(args.person_id) : crypto.randomUUID()
      const expected = updating ? Number(args.revision) : null
      if (!payload.dm_only || wasVisible)
        return queue(
          context,
          'save_person',
          {
            title: `${payload.dm_only ? 'Hide' : 'Show'} "${String(payload.name)}" in the chronicle`,
            lines: [],
            visible_to_players: true,
          },
          { person, expected_revision: expected, payload },
        )
      const saved = await context.db.rpc('save_chronicle_person', {
        target_campaign: campaign(args),
        target_person: person,
        expected_revision: expected,
        payload,
      })
      return { saved: true, person: saved }
    },
  },
  {
    name: 'save_thread',
    title: 'Join two people',
    toolset: 'story',
    write: true,
    sensitive: true,
    description:
      "Creates a thread between two entries of the cast, people or factions (kind_id from thread_kinds), from an episode on; a thread to a faction holds for each of its members. A thread not marked dm_only may be seen by Players, so it waits for the DM's approval in Rytta.",
    input: z.object({
      campaign_id: campaignId,
      from_person: z.string().uuid(),
      to_person: z.string().uuid(),
      kind_id: z.string().uuid(),
      motive: z.string().max(140).default(''),
      certainty: z.enum(['confirmed', 'suspected', 'rumour']).default('confirmed'),
      from_episode: z.number().int().min(1).max(999),
      until_episode: z.number().int().min(2).max(1000).nullable().default(null),
      dm_only: z.boolean().default(true),
    }),
    target: () => 'thread:new',
    run: async (context, args) => {
      const thread = crypto.randomUUID()
      const payload = {
        from_person: args.from_person,
        to_person: args.to_person,
        kind_id: args.kind_id,
        motive: args.motive,
        certainty: args.certainty,
        from_episode: args.from_episode,
        until_episode: args.until_episode,
        picture_id: null,
        dm_only: args.dm_only !== false,
      }
      if (!payload.dm_only)
        return queue(
          context,
          'save_thread',
          { title: 'Show a new thread in the chronicle', lines: [], visible_to_players: true },
          { thread, payload },
        )
      const saved = await context.db.rpc('save_chronicle_thread', {
        target_campaign: campaign(args),
        target_thread: thread,
        expected_revision: null,
        payload,
      })
      return { saved: true, thread: saved }
    },
  },
  {
    name: 'add_live_note',
    title: 'Add a session note',
    toolset: 'story',
    write: true,
    sensitive: true,
    description:
      "Adds a text note to the session's live notes (they become the chapter draft at session close). A note not marked dm_only is seen by Players, so it waits for the DM's approval in Rytta.",
    input: z.object({
      campaign_id: campaignId,
      body: z.string().min(1).max(1000),
      dm_only: z.boolean().default(true),
    }),
    target: () => 'live_note:new',
    run: async (context, args) => {
      const note = crypto.randomUUID()
      const payload = {
        kind: 'text',
        body: args.body,
        dm_only: args.dm_only !== false,
        noted_at: new Date().toISOString(),
      }
      if (!payload.dm_only)
        return queue(
          context,
          'live_note',
          {
            title: 'Add a session note the Players will read',
            lines: [],
            visible_to_players: true,
          },
          { note, payload },
        )
      const saved = await context.db.rpc('add_chronicle_live_note', {
        target_campaign: campaign(args),
        target_note: note,
        payload,
      })
      return { saved: true, note: saved }
    },
  },
  {
    name: 'save_glossary_entry',
    title: 'Save a homebrew rule',
    toolset: 'homebrew',
    write: true,
    sensitive: true,
    description:
      "Creates an entry of the campaign's homebrew glossary (a rule, condition, action, spell or lore). Players read the glossary, so every entry waits for the DM's approval in Rytta. Existing entries are edited in Rytta.",
    input: z.object({
      campaign_id: campaignId,
      category: z.enum(['rule', 'condition', 'action', 'spell', 'lore', 'other']),
      name: z.string().min(1).max(80),
      aliases: z.array(z.string().min(1).max(60)).max(10).default([]),
      summary: z.string().max(280).default(''),
      body: z.string().max(8000).default(''),
      facts: z
        .array(z.object({ label: z.string().min(1).max(40), value: z.string().min(1).max(200) }))
        .max(8)
        .default([]),
    }),
    target: () => 'glossary:new',
    run: async (context, args) =>
      queue(
        context,
        'glossary_entry',
        { title: `Glossary: ${String(args.name)}`, lines: [], visible_to_players: true },
        {
          entry: crypto.randomUUID(),
          expected_revision: null,
          payload: {
            category: args.category,
            name: args.name,
            aliases: args.aliases,
            summary: args.summary,
            body: args.body,
            facts: args.facts,
            srd_ref: null,
          },
        },
      ),
  },
]
