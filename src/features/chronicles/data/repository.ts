import { z } from 'zod'
import { config } from '@/shared/lib/config'
import { trackLiveChannel } from '@/shared/lib/live-poll'
import {
  chronicleError,
  chronicleSchema,
  episodeSchema,
  factSchema,
  membershipSchema,
  personSchema,
  revisionSchema,
  type EpisodeDraft,
  type FactDraft,
  type GroupField,
  type MembershipDraft,
  type PersonDraft,
} from '../domain/chronicle'
import type { BatchAnswer, BatchOp } from '../domain/faction-convert'

async function client() {
  if (config.VITE_DATA_MODE !== 'supabase') throw new Error('Demo is read-only')
  const { getSupabase } = await import('@/shared/api/supabase')
  return getSupabase(config.VITE_SUPABASE_URL!, config.VITE_SUPABASE_PUBLISHABLE_KEY!)
}

const fail = (message: string) => new Error(chronicleError(message))
const uuid = (value: string) => z.uuid().parse(value)

/** RYT-213: the cast and episodes, as the database lets the caller read them. */
export async function getChronicles(campaignId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('get_chronicles', { target_campaign: uuid(campaignId) })
    .abortSignal(signal)
  if (error) throw fail(error.message)
  return chronicleSchema.parse(data)
}

export async function savePerson(
  campaignId: string,
  personId: string,
  revision: number | null,
  draft: PersonDraft,
) {
  const { data, error } = await (
    await client()
  ).rpc('save_chronicle_person', {
    target_campaign: uuid(campaignId),
    target_person: uuid(personId),
    expected_revision: revision,
    payload: draft,
  })
  if (error) throw fail(error.message)
  return personSchema.parse(data)
}

export async function archivePerson(
  campaignId: string,
  personId: string,
  revision: number,
  archived: boolean,
) {
  const { data, error } = await (
    await client()
  ).rpc('archive_chronicle_person', {
    target_campaign: uuid(campaignId),
    target_person: uuid(personId),
    expected_revision: revision,
    archived,
  })
  if (error) throw fail(error.message)
  return personSchema.parse(data)
}

export async function saveNote(campaignId: string, personId: string, body: string) {
  const { data, error } = await (
    await client()
  ).rpc('save_chronicle_note', {
    target_campaign: uuid(campaignId),
    target_person: uuid(personId),
    body,
  })
  if (error) throw fail(error.message)
  return personSchema.parse(data)
}

export async function saveFact(
  campaignId: string,
  factId: string,
  revision: number | null,
  draft: FactDraft,
) {
  const { data, error } = await (
    await client()
  ).rpc('save_chronicle_fact', {
    target_campaign: uuid(campaignId),
    target_fact: uuid(factId),
    expected_revision: revision,
    payload: draft,
  })
  if (error) throw fail(error.message)
  return factSchema.parse(data)
}

export async function deleteFact(campaignId: string, factId: string, revision: number) {
  const { error } = await (
    await client()
  ).rpc('delete_chronicle_fact', {
    target_campaign: uuid(campaignId),
    target_fact: uuid(factId),
    expected_revision: revision,
  })
  if (error) throw fail(error.message)
}

/** RYT-238: creates or edits who belongs to a faction and when. */
export async function saveMembership(
  campaignId: string,
  membershipId: string,
  revision: number | null,
  draft: MembershipDraft,
) {
  const { data, error } = await (
    await client()
  ).rpc('save_chronicle_membership', {
    target_campaign: uuid(campaignId),
    target_membership: uuid(membershipId),
    expected_revision: revision,
    payload: draft,
  })
  if (error) throw fail(error.message)
  return membershipSchema.parse(data)
}

export async function deleteMembership(campaignId: string, membershipId: string, revision: number) {
  const { error } = await (
    await client()
  ).rpc('delete_chronicle_membership', {
    target_campaign: uuid(campaignId),
    target_membership: uuid(membershipId),
    expected_revision: revision,
  })
  if (error) throw fail(error.message)
}

/** RYT-240: thread, membership and person writes as one step, all or none. */
export async function applyBatch(campaignId: string, operations: BatchOp[]) {
  const { data, error } = await (
    await client()
  ).rpc('apply_chronicle_batch', {
    target_campaign: uuid(campaignId),
    operations,
  })
  if (error) throw fail(error.message)
  return z
    .array(
      z.object({
        id: z.uuid(),
        revision: z.number().int().optional(),
        deleted: z.boolean().optional(),
      }),
    )
    .parse(data) satisfies BatchAnswer[]
}

/** E1 A: creates or edits an episode (number, title, date). */
export async function saveEpisode(
  campaignId: string,
  episodeId: string,
  revision: number | null,
  draft: EpisodeDraft,
) {
  const { data, error } = await (
    await client()
  ).rpc('save_chronicle_episode', {
    target_campaign: uuid(campaignId),
    target_episode: uuid(episodeId),
    expected_revision: revision,
    payload: draft,
  })
  if (error) throw fail(error.message)
  return episodeSchema.parse(data)
}

/** E1 A: removes an episode nothing names any more (DM only). */
export async function deleteEpisode(campaignId: string, episodeId: string, revision: number) {
  const { error } = await (
    await client()
  ).rpc('delete_chronicle_episode', {
    target_campaign: uuid(campaignId),
    target_episode: uuid(episodeId),
    expected_revision: revision,
  })
  if (error) throw fail(error.message)
}

/** G1 A: renames or merges a place or a faction for everyone who has it (DM only). */
export async function renameGroup(
  campaignId: string,
  field: GroupField,
  from: string,
  to: string,
  only: string[] | null,
) {
  const { data, error } = await (
    await client()
  ).rpc('rename_chronicle_group', {
    target_campaign: uuid(campaignId),
    field,
    from_name: from,
    to_name: to,
    only_people: only ? only.map(uuid) : null,
  })
  if (error) throw fail(error.message)
  return z.object({ people: z.array(personSchema) }).parse(data).people
}

/** Every logged change of a person, its life line and its note, newest first. */
export async function listPersonHistory(campaignId: string, personId: string, signal: AbortSignal) {
  const { data, error } = await (
    await client()
  )
    .rpc('list_chronicle_person_history', {
      target_campaign: uuid(campaignId),
      target_person: uuid(personId),
    })
    .abortSignal(signal)
  if (error) throw fail(error.message)
  return z.array(revisionSchema).parse(data)
}

export async function restoreRevision(campaignId: string, revisionId: number) {
  const { error } = await (
    await client()
  ).rpc('restore_chronicle_revision', {
    target_campaign: uuid(campaignId),
    target_revision: z.number().int().positive().parse(revisionId),
  })
  if (error) throw fail(error.message)
}

export const chroniclesChannelKey = (campaignId: string) => `chronicles:${campaignId}`

/** What changed: `revision` moves with the cast, map and album, `book` with the book (RYT-216). */
export type ChronicleSignal = { revision: number; book: number } | null
const signalRow = z.object({ revision: z.number(), book_revision: z.number().optional() })

/** Follows the campaign's secret-free chronicle signal; polling covers a missing channel. */
export function subscribeChronicles(
  campaignId: string,
  onChange: (signal: ChronicleSignal) => void,
) {
  let stop: (() => void) | undefined
  let cancelled = false
  const status = trackLiveChannel(chroniclesChannelKey(campaignId))
  void (async () => {
    try {
      const db = await client()
      const { activeSchema } = await import('@/shared/api/supabase')
      const campaign = uuid(campaignId)
      const channel = db
        .channel(`chronicles:${campaign}`)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: activeSchema(),
            table: 'chronicle_signals',
            filter: `campaign_id=eq.${campaign}`,
          },
          (change) => {
            const row = signalRow.safeParse(change.new)
            onChange(
              row.success
                ? { revision: row.data.revision, book: row.data.book_revision ?? 0 }
                : null,
            )
          },
        )
        .subscribe((next) => {
          if (cancelled) return
          status.set(next === 'SUBSCRIBED')
          if (next === 'SUBSCRIBED') onChange(null)
        })
      stop = () => void db.removeChannel(channel)
      if (cancelled) stop()
    } catch {
      // Polling keeps the cast fresh without realtime.
    }
  })()
  return () => {
    cancelled = true
    status.release()
    stop?.()
  }
}

/** D2 A: the DM erases one logged change; it stays in the history as erased (DM only). */
export async function redactRevision(campaignId: string, revisionId: number) {
  const { error } = await (
    await client()
  ).rpc('redact_chronicle_revision', {
    target_campaign: uuid(campaignId),
    target_revision: z.number().int().positive().parse(revisionId),
  })
  if (error) throw fail(error.message)
}
