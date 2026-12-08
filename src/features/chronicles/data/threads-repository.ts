import { z } from 'zod'
import type { ChronicleFunctions } from '@/shared/api/chronicle-functions'
import type { Json } from '@/shared/api/database.generated'
import { config } from '@/shared/lib/config'
import { chronicleError } from '../domain/chronicle'
import {
  arrangedSchema,
  kindSchema,
  movedSchema,
  plotSchema,
  stickySchema,
  threadMapSchema,
  threadSchema,
  zoneSchema,
  type ArrangePayload,
  type KindDraft,
  type MoveItem,
  type PlotDraft,
  type StickyDraft,
  type ThreadDraft,
  type ZoneDraft,
} from '../domain/threads'

async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new Error('Demo is read-only')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}

/** A refused write in words the map can act on; 'in-use' is a kind that threads still use. */
const fail = (message: string) =>
  new Error(
    /Kind in use/i.test(message)
      ? 'in-use'
      : /Name taken/i.test(message)
        ? 'taken'
        : chronicleError(message),
  )
const uuid = (value: string) => z.uuid().parse(value)

/** RYT-214: the map of threads; the first read creates the suggested kinds in `locale`. */
export async function getThreadMap(campaignId: string, locale: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('get_chronicle_map', {
      target_campaign: uuid(campaignId),
      locale: locale === 'en' ? 'en' : 'es',
    })
    .abortSignal(signal)
  if (error) throw fail(error.message)
  return threadMapSchema.parse(data)
}

type SaveRpc =
  | 'save_chronicle_kind'
  | 'save_chronicle_thread'
  | 'save_chronicle_sticky'
  | 'save_chronicle_zone'
  | 'save_chronicle_plot'
type RemoveRpc =
  | 'delete_chronicle_thread'
  | 'delete_chronicle_sticky'
  | 'delete_chronicle_zone'
  | 'delete_chronicle_plot'

async function save<T>(
  rpc: SaveRpc,
  arg: string,
  schema: z.ZodType<T>,
  campaignId: string,
  id: string,
  revision: number | null,
  payload: Json,
) {
  const args = {
    target_campaign: uuid(campaignId),
    [arg]: uuid(id),
    expected_revision: revision,
    payload,
  } as ChronicleFunctions[SaveRpc]['Args']
  const { data, error } = await (await client()).rpc(rpc, args)
  if (error) throw fail(error.message)
  return schema.parse(data)
}

async function remove(
  rpc: RemoveRpc,
  arg: string,
  campaignId: string,
  id: string,
  revision: number,
) {
  const args = {
    target_campaign: uuid(campaignId),
    [arg]: uuid(id),
    expected_revision: revision,
  } as ChronicleFunctions[RemoveRpc]['Args']
  const { error } = await (await client()).rpc(rpc, args)
  if (error) throw fail(error.message)
}

export const saveKind = (
  campaignId: string,
  id: string,
  revision: number | null,
  draft: KindDraft,
) => save('save_chronicle_kind', 'target_kind', kindSchema, campaignId, id, revision, draft)
export const saveThread = (
  campaignId: string,
  id: string,
  revision: number | null,
  draft: ThreadDraft,
) => save('save_chronicle_thread', 'target_thread', threadSchema, campaignId, id, revision, draft)
export const saveSticky = (
  campaignId: string,
  id: string,
  revision: number | null,
  draft: StickyDraft,
) => save('save_chronicle_sticky', 'target_sticky', stickySchema, campaignId, id, revision, draft)
export const saveZone = (
  campaignId: string,
  id: string,
  revision: number | null,
  draft: ZoneDraft,
) => save('save_chronicle_zone', 'target_zone', zoneSchema, campaignId, id, revision, draft)
export const savePlot = (
  campaignId: string,
  id: string,
  revision: number | null,
  draft: PlotDraft,
) => save('save_chronicle_plot', 'target_plot', plotSchema, campaignId, id, revision, draft)

export const deleteThread = (campaignId: string, id: string, revision: number) =>
  remove('delete_chronicle_thread', 'target_thread', campaignId, id, revision)
export const deleteSticky = (campaignId: string, id: string, revision: number) =>
  remove('delete_chronicle_sticky', 'target_sticky', campaignId, id, revision)
export const deleteZone = (campaignId: string, id: string, revision: number) =>
  remove('delete_chronicle_zone', 'target_zone', campaignId, id, revision)
export const deletePlot = (campaignId: string, id: string, revision: number) =>
  remove('delete_chronicle_plot', 'target_plot', campaignId, id, revision)

/** Deletes a kind; the threads that use it move to `moveTo` first. */
export async function deleteKind(
  campaignId: string,
  id: string,
  revision: number,
  moveTo: string | null,
) {
  const { error } = await (
    await client()
  ).rpc('delete_chronicle_kind', {
    target_campaign: uuid(campaignId),
    target_kind: uuid(id),
    expected_revision: revision,
    move_to: moveTo ? uuid(moveTo) : null,
  })
  if (error) throw fail(error.message)
}

/** Moves people at once, all or nothing; `revision` is null for someone not on the map yet. */
export async function movePeople(
  campaignId: string,
  items: (MoveItem & { revision: number | null })[],
) {
  const { data, error } = await (
    await client()
  ).rpc('move_chronicle_people', { target_campaign: uuid(campaignId), payload: items })
  if (error) throw fail(error.message)
  return movedSchema.parse(data)
}

/**
 * One arrangement of the map (people, zones that carry what they hold, plot cards, notes), all or
 * nothing. The answer holds the arrangement's id and what the caller may see of it.
 */
export async function arrangeMap(campaignId: string, payload: ArrangePayload) {
  const { data, error } = await (
    await client()
  ).rpc('arrange_chronicle_map', { target_campaign: uuid(campaignId), payload })
  if (error) throw fail(error.message)
  return arrangedSchema.parse(data)
}

/** Reverts one arrangement by id; the revert is an arrangement itself, so undoing it redoes. */
export async function undoArrangement(campaignId: string, id: string) {
  const { data, error } = await (
    await client()
  ).rpc('undo_chronicle_arrangement', {
    target_campaign: uuid(campaignId),
    target_arrangement: uuid(id),
  })
  if (error) throw fail(error.message)
  return arrangedSchema.parse(data)
}

const historySchema = z.array(
  z.object({
    id: z.number().int(),
    action: z.enum(['create', 'update', 'delete', 'restore', 'archive', 'unarchive']),
    snapshot: z.record(z.string(), z.unknown()),
    author: z.object({ id: z.uuid(), name: z.string().nullable() }).nullable(),
    at: z.string(),
    dm_only: z.boolean().default(false),
  }),
)
export type ElementRevision = z.infer<typeof historySchema>[number]
export type MapElementKind = 'kind' | 'thread' | 'sticky' | 'zone' | 'plot'

/** The newest changes of one map element, newest first. */
export async function listElementHistory(
  campaignId: string,
  kind: MapElementKind,
  id: string,
  signal: AbortSignal,
) {
  const { data, error } = await (
    await client()
  )
    .rpc('list_chronicle_history', { target_campaign: uuid(campaignId), kind, element: uuid(id) })
    .abortSignal(signal)
  if (error) throw fail(error.message)
  return historySchema.parse(data)
}

/** D3 A: the DM hides a kind of thread or a zone from Players, or shows it again. */
export async function setMapSecret(
  campaignId: string,
  element: 'kind' | 'zone',
  id: string,
  revision: number,
  secret: boolean,
) {
  const db = await client()
  if (element === 'kind') {
    const { data, error } = await db.rpc('set_chronicle_kind_secret', {
      target_campaign: uuid(campaignId),
      target_kind: uuid(id),
      expected_revision: revision,
      secret,
    })
    if (error) throw fail(error.message)
    return kindSchema.parse(data)
  }
  const { data, error } = await db.rpc('set_chronicle_zone_secret', {
    target_campaign: uuid(campaignId),
    target_zone: uuid(id),
    expected_revision: revision,
    secret,
  })
  if (error) throw fail(error.message)
  return zoneSchema.parse(data)
}
