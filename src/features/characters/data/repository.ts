import { z } from 'zod'
import { stackSchema, type TrainingKey } from '@/features/inventory'
import { config } from '@/shared/lib/config'
import { characterSchema, resourceSchema, type CharacterAction } from '../domain/character'
import { partyMemberSchema } from '../domain/party'
import {
  claimableCharacterSchema,
  claimError,
  rosterEntrySchema,
  rosterError,
} from '../domain/roster'
import {
  buildSchema,
  historyItemSchema,
  markerFor,
  playLockSchema,
  sheetRowSchema,
  sheetSummarySchema,
  vitalsSchema,
  vitalsSummarySchema,
  type SheetAction,
  type SheetSummary,
} from '../domain/sheet'
import {
  kitClaimSchema,
  kitErrorReason,
  kitPreviewSchema,
  kitUndoSchema,
  type KitClaimChoice,
} from '../domain/kit-review'
/** The marker exactly as the server accepts it; the UI never builds one it would refuse. */
function sendableMarker(value: string) {
  const marker = markerFor(value)
  if (marker === null) throw new Error('concentration')
  return marker
}
async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new Error('Demo is read-only')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}
/** Characters in play (RYT-044): active Player characters and the DM's unassigned ones. */
export async function listCharacters(campaignId: string, signal: AbortSignal, playerId?: string) {
  let query = (await client())
    .from('characters')
    .select(
      'id, campaign_id, user_id, name, character_resources(gold, water_units, rations, exhaustion, revision)',
    )
    .eq('campaign_id', z.uuid().parse(campaignId))
    .eq('is_active', true)
    .order('created_at')
    .abortSignal(signal)
  if (playerId) query = query.eq('user_id', playerId)
  const { data, error } = await query
  if (error) throw error
  return characterSchema.array().parse(data)
}
/**
 * RYT-044: every character the caller may read in the roster sense: Player characters (active,
 * in reserve, absent or archived) and, for the DM, the unassigned ones too (RYT-079: the DM marks
 * them absent from the roster listing). RLS scopes the rows.
 */
export async function listRoster(campaignId: string, signal: AbortSignal, playerId?: string) {
  const db = await client()
  const campaign = z.uuid().parse(campaignId)
  let query = db
    .from('characters')
    .select('id, campaign_id, user_id, name, is_active, archived_at, absent, created_at')
    .eq('campaign_id', campaign)
    .order('created_at')
    .order('id')
    .abortSignal(signal)
  if (playerId) query = query.eq('user_id', z.uuid().parse(playerId))
  const [characters, sheets] = await Promise.all([
    query,
    db
      .from('character_sheets')
      .select('character_id, portrait_path')
      .eq('campaign_id', campaign)
      .abortSignal(signal),
  ])
  if (characters.error) throw characters.error
  if (sheets.error) throw sheets.error
  const portraits = new Map(
    z
      .object({ character_id: z.uuid(), portrait_path: z.string().nullable() })
      .array()
      .parse(sheets.data)
      .map((row) => [row.character_id, row.portrait_path]),
  )
  return rosterEntrySchema
    .array()
    .parse(characters.data)
    .map((entry) => ({ ...entry, portraitPath: portraits.get(entry.id) ?? null }))
}
/** RYT-096: the campaign's free characters, for an active Player (anyone else: 'forbidden'). */
export async function listClaimable(campaignId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('list_claimable_characters', { target_campaign: z.uuid().parse(campaignId) })
    .abortSignal(signal)
  if (error) throw new Error(claimError(error.message))
  return claimableCharacterSchema.array().parse(data)
}
/** RYT-096: an active Player takes a free character; returns its id (also when already theirs). */
export async function claimCharacter(campaignId: string, characterId: string) {
  const { data, error } = await (
    await client()
  ).rpc('claim_character', {
    target_campaign: z.uuid().parse(campaignId),
    target_character: z.uuid().parse(characterId),
  })
  if (error) throw new Error(claimError(error.message))
  return z.uuid().parse(data)
}
/** RYT-031: own + shared teammates for Players, every character (with sharing flag) for DMs. */
export async function getPartyOverview(campaignId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('get_party_overview', { target_campaign: z.uuid().parse(campaignId) })
    .abortSignal(signal)
  if (error) throw error
  return partyMemberSchema.array().parse(data)
}
export async function listAssignments(campaignId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .from('characters')
    .select('id, name, user_id')
    .eq('campaign_id', z.uuid().parse(campaignId))
    .order('created_at')
    .abortSignal(signal)
  if (error) throw error
  return z
    .object({ id: z.uuid(), name: z.string(), user_id: z.uuid().nullable() })
    .array()
    .parse(data)
}
export async function changeCharacter(
  campaignId: string,
  action: CharacterAction,
): Promise<string | null> {
  const db = await client()
  const target_campaign = z.uuid().parse(campaignId)
  let result
  switch (action.kind) {
    case 'create':
      result = await db.rpc('create_character', {
        target_campaign,
        character_name: characterSchema.shape.name.parse(action.name),
      })
      break
    case 'invite':
      result = await db.rpc('invite_character_player', {
        target_campaign,
        target_character: z.uuid().parse(action.characterId),
        invite_email: z.email().max(254).parse(action.email.trim()),
      })
      break
    case 'assign':
      result = await db.rpc('assign_character', {
        target_campaign,
        target_character: action.characterId,
        target_user: action.userId,
      })
      break
    case 'unassign':
      result = await db.rpc('unassign_character', {
        target_campaign,
        target_character: z.uuid().parse(action.characterId),
        expected_user: z.uuid().parse(action.expectedUser),
      })
      break
    case 'liveSharing':
      result = await db.rpc('set_character_live_sharing', {
        target_campaign,
        target_character: z.uuid().parse(action.characterId),
        enabled: z.boolean().parse(action.enabled),
      })
      break
    case 'createOwn':
      result = await db.rpc('create_own_character', {
        target_campaign,
        character_name: characterSchema.shape.name.parse(action.name),
        request_id: z.uuid().parse(action.requestId),
      })
      break
    case 'activate':
      result = await db.rpc('set_active_character', {
        target_campaign,
        target_character: z.uuid().parse(action.characterId),
      })
      break
    case 'absent':
      result = await db.rpc('set_character_absent', {
        target_campaign,
        target_character: z.uuid().parse(action.characterId),
        make_absent: z.boolean().parse(action.absent),
      })
      break
    case 'archive':
    case 'restore':
      result = await db.rpc(action.kind === 'archive' ? 'archive_character' : 'restore_character', {
        target_campaign,
        target_character: z.uuid().parse(action.characterId),
      })
      break
    case 'resources': {
      const v = resourceSchema.parse(action.values)
      result = await db.rpc('set_character_resources', {
        target_campaign,
        target_character: z.uuid().parse(action.characterId),
        expected_revision: v.revision,
        new_gold: v.gold,
        new_water: v.water_units,
        new_rations: v.rations,
        new_exhaustion: v.exhaustion,
        request_id: z.uuid().parse(action.requestId),
        gold_reason:
          z
            .string()
            .trim()
            .max(200)
            .parse(action.goldReason ?? '') || null,
      })
      break
    }
  }
  if (result.error) {
    const message = result.error.message
    if (message.includes('Stale revision')) throw new Error('stale')
    // Gold with cents before the server's release migration: 'Invalid request', detail 'amount'.
    if (message.includes('Invalid request') && result.error.details === 'amount')
      throw new Error('cents')
    throw new Error(rosterError(message))
  }
  return action.kind === 'createOwn' || action.kind === 'activate'
    ? z.uuid().parse(result.data)
    : null
}

const sheetColumns =
  'character_id, campaign_id, status, level, max_hp, armor_class, build, revision, portrait_path, equipment_hp'
const vitalsColumns =
  'character_id, current_hp, temp_hp, hit_dice_spent, death_successes, death_failures, heroic_inspiration, conditions, slots_used, tracker_uses, concentration, revision'
export async function getSheet(campaignId: string, characterId: string, signal: AbortSignal) {
  const db = await client()
  const campaign = z.uuid().parse(campaignId)
  const character = z.uuid().parse(characterId)
  const [owner, sheet, vitals] = await Promise.all([
    db
      .from('characters')
      .select('id, name, user_id, absent')
      .eq('campaign_id', campaign)
      .eq('id', character)
      .abortSignal(signal)
      .maybeSingle(),
    db
      .from('character_sheets')
      .select(sheetColumns)
      .eq('campaign_id', campaign)
      .eq('character_id', character)
      .abortSignal(signal)
      .maybeSingle(),
    db
      .from('character_vitals')
      .select(vitalsColumns)
      .eq('campaign_id', campaign)
      .eq('character_id', character)
      .abortSignal(signal)
      .maybeSingle(),
  ])
  for (const result of [owner, sheet, vitals]) if (result.error) throw result.error
  // RLS hides other characters entirely; a missing row means not found or forbidden.
  if (!owner.data || !sheet.data || !vitals.data) return null
  return {
    character: z
      .object({
        id: z.uuid(),
        name: z.string(),
        user_id: z.uuid().nullable(),
        // RYT-079: an absent character's sheet is read-only for its Player.
        absent: z.boolean().default(false),
      })
      .parse(owner.data),
    sheet: sheetRowSchema.parse(sheet.data),
    vitals: vitalsSchema.parse(vitals.data),
  }
}
export async function listSheetSummaries(campaignId: string, signal: AbortSignal) {
  const db = await client()
  const campaign = z.uuid().parse(campaignId)
  const [sheets, vitals] = await Promise.all([
    db
      .from('character_sheets')
      .select(
        'character_id, status, level, max_hp, armor_class, class_key:build->>classKey, class_label:build->>classLabel',
      )
      .eq('campaign_id', campaign)
      .abortSignal(signal),
    db
      .from('character_vitals')
      .select('character_id, current_hp, temp_hp')
      .eq('campaign_id', campaign)
      .abortSignal(signal),
  ])
  if (sheets.error) throw sheets.error
  if (vitals.error) throw vitals.error
  const hp = new Map(
    vitalsSummarySchema
      .array()
      .parse(vitals.data)
      .map((row) => [row.character_id, row]),
  )
  return sheetSummarySchema
    .array()
    .parse(sheets.data)
    .map((row): SheetSummary => ({
      ...row,
      current_hp: hp.get(row.character_id)?.current_hp ?? 0,
      temp_hp: hp.get(row.character_id)?.temp_hp ?? 0,
    }))
}
const partyPersonSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  is_active: z.boolean(),
})
/** RYT-292: what every character of the table wears, for the DM. Two characters of one Player are two lines. */
export async function listPartyEquipment(campaignId: string, signal: AbortSignal) {
  const db = await client()
  const campaign = z.uuid().parse(campaignId)
  // The server answers a thousand rows at most: a long campaign carries more things than that.
  const page = 1000
  const everything = async () => {
    const rows: unknown[] = []
    for (;;) {
      const { data, error } = await db
        .from('inventory_items')
        .select(
          'id, campaign_id, character_id, definition_id, quantity, equipped_slot, source, notes, custom_name, image_path, attunement, revision',
        )
        .eq('campaign_id', campaign)
        .gt('quantity', 0)
        .order('created_at')
        .order('id')
        .range(rows.length, rows.length + page - 1)
        .abortSignal(signal)
      if (error) throw error
      rows.push(...data)
      if (data.length < page) return stackSchema.array().parse(rows)
    }
  }
  const [people, sheets, stacks] = await Promise.all([
    db
      .from('characters')
      .select('id, name, is_active')
      .eq('campaign_id', campaign)
      .is('archived_at', null)
      .order('name')
      .abortSignal(signal),
    db
      .from('character_sheets')
      .select(sheetColumns)
      .eq('campaign_id', campaign)
      .abortSignal(signal),
    everything(),
  ])
  for (const result of [people, sheets]) if (result.error) throw result.error
  // A sheet that cannot be read leaves out its character, not the whole table.
  const rows = new Map(
    (sheets.data ?? []).flatMap((row) => {
      const read = sheetRowSchema.safeParse(row)
      return read.success ? [[read.data.character_id, read.data] as const] : []
    }),
  )
  return partyPersonSchema
    .array()
    .parse(people.data)
    .filter((person) => person.is_active)
    .map((person) => {
      const sheet = rows.get(person.id)
      return {
        id: person.id,
        name: person.name,
        portraitPath: sheet?.portrait_path ?? null,
        // Null until the sheet is begun: there is nothing to count with.
        sheet: sheet?.build
          ? {
              build: sheet.build,
              level: sheet.level,
              armorClass: sheet.armor_class,
              maxHp: sheet.max_hp,
              equipmentHp: sheet.equipment_hp,
            }
          : null,
        stacks: stacks.filter((stack) => stack.character_id === person.id),
      }
    })
}

/** RYT-290: says that a character is trained in something, or that the class decides. */
export async function setTraining(
  campaignId: string,
  characterId: string,
  training_key: TrainingKey,
  known: boolean | null,
) {
  const db = await client()
  const result = await db.rpc('set_character_training', {
    target_campaign: z.uuid().parse(campaignId),
    target_character: z.uuid().parse(characterId),
    training_key,
    known,
  })
  if (result.error)
    throw new Error(/Forbidden/.test(result.error.message) ? 'forbidden' : 'unavailable')
}
export async function changeSheet(campaignId: string, action: SheetAction) {
  const db = await client()
  const target_campaign = z.uuid().parse(campaignId)
  const target_character = z.uuid().parse(action.characterId)
  const request_id = z.uuid().parse(action.requestId)
  let result
  if (action.kind === 'save') {
    const build = buildSchema.parse(action.draft.build)
    result = await db.rpc('save_character_sheet', {
      target_campaign,
      target_character,
      expected_revision: action.expectedRevision,
      new_level: sheetRowSchema.shape.level.parse(action.draft.level),
      new_max_hp: sheetRowSchema.shape.max_hp.parse(action.draft.maxHp),
      new_armor_class: sheetRowSchema.shape.armor_class.parse(action.draft.armorClass),
      new_build: build,
      mark_complete: action.complete,
      request_id,
    })
  } else if (action.kind === 'rename') {
    result = await db.rpc('rename_character', {
      target_campaign,
      target_character,
      new_name: z.string().trim().min(1).max(100).parse(action.name),
    })
  } else {
    const v = vitalsSchema.parse(action.values)
    result = await db.rpc('set_character_vitals', {
      target_campaign,
      target_character,
      expected_revision: v.revision,
      new_current_hp: v.current_hp,
      new_temp_hp: v.temp_hp,
      new_hit_dice_spent: v.hit_dice_spent,
      new_death_successes: v.death_successes,
      new_death_failures: v.death_failures,
      new_heroic_inspiration: v.heroic_inspiration,
      new_conditions: v.conditions,
      new_slots_used: v.slots_used,
      new_tracker_uses: v.tracker_uses,
      request_id,
      // Left out, the server keeps the marker: a hit point or slot tap never touches it.
      ...(action.concentration
        ? {
            change_concentration: true,
            new_concentration:
              action.concentration.value === null
                ? null
                : sendableMarker(action.concentration.value),
          }
        : {}),
    })
  }
  if (result.error) {
    const message = result.error.message
    throw new Error(
      message.includes('Stale revision')
        ? 'stale'
        : message.includes('Encounter locked')
          ? 'locked'
          : message.includes('Character absent')
            ? 'absent'
            : message.includes('Invalid concentration')
              ? 'concentration'
              : message.includes('Use level up')
                ? 'level-up'
                : // RYT-247: a Player's class or background is fixed while a kit is granted.
                  message.includes('Starting kit granted')
                  ? 'kit-locked'
                  : message.includes('Forbidden')
                    ? 'forbidden'
                    : 'unavailable',
    )
  }
  return result.data
}

export async function getPlayLock(campaignId: string, characterId: string, signal: AbortSignal) {
  const db = await client()
  const result = await db
    .rpc('get_character_play_lock', {
      target_campaign: z.uuid().parse(campaignId),
      target_character: z.uuid().parse(characterId),
    })
    .abortSignal(signal)
  if (result.error) throw result.error
  return playLockSchema.parse(result.data)
}
export const historyPageSize = 30
export async function getHistory(
  campaignId: string,
  characterId: string,
  before: string | null,
  signal: AbortSignal,
) {
  const db = await client()
  const result = await db
    .rpc('get_character_history', {
      target_campaign: z.uuid().parse(campaignId),
      target_character: z.uuid().parse(characterId),
      before_at: before,
      page_size: historyPageSize,
    })
    .abortSignal(signal)
  if (result.error) throw result.error
  return historyItemSchema.array().max(50).parse(result.data)
}

/** RYT-247: the starting kits of a class and a background in this campaign, each line saying
 * whether the campaign can give it. A side without a kit is null. */
export async function previewStartingKit(
  campaignId: string,
  classKey: string | null,
  backgroundKey: string | null,
  signal: AbortSignal,
) {
  const key = z.string().max(100).nullable()
  const result = await (
    await client()
  )
    .rpc('preview_starting_kit', {
      target_campaign: z.uuid().parse(campaignId),
      class_key: key.parse(classKey),
      background_key: key.parse(backgroundKey),
    })
    .abortSignal(signal)
  if (result.error) throw new Error(kitErrorReason(result.error.message))
  return kitPreviewSchema.parse(result.data)
}
/** RYT-247: gives a saved, complete character its kit once. The server reads the class and the
 * background from the sheet and the items and gold from the base pack; only the choice travels. */
export async function claimStartingKit(
  campaignId: string,
  characterId: string,
  choice: KitClaimChoice,
  requestId: string,
) {
  const result = await (
    await client()
  ).rpc('claim_starting_kit', {
    target_campaign: z.uuid().parse(campaignId),
    target_character: z.uuid().parse(characterId),
    choice,
    request_id: z.uuid().parse(requestId),
  })
  if (result.error) throw new Error(kitErrorReason(result.error.message))
  return kitClaimSchema.parse(result.data)
}
/** RYT-247: the DM takes back a character's kit: what is left of its items and gold. */
export async function undoStartingKit(campaignId: string, characterId: string, requestId: string) {
  const result = await (
    await client()
  ).rpc('undo_starting_kit', {
    target_campaign: z.uuid().parse(campaignId),
    target_character: z.uuid().parse(characterId),
    request_id: z.uuid().parse(requestId),
  })
  if (result.error) throw new Error(kitErrorReason(result.error.message))
  return kitUndoSchema.parse(result.data)
}
