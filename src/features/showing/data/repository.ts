import { z } from 'zod'
import type { AppSupabaseClient } from '@/shared/api/database.types'
import type { ShowWhat } from '@/shared/api/show-functions'
import { trackLiveChannel } from '@/shared/lib/live-poll'
import { isRefusal } from '../domain/sending'
import {
  dmShowsSchema,
  myShowsSchema,
  ShowError,
  showReason,
  shownPageSchema,
  shownPageSize,
  tableShowSchema,
  type DmShows,
  type MyShow,
  type ShownPage,
  type TableShowing,
} from '../domain/shows'

export type ShowInput = {
  what: ShowWhat
  /** null: everybody. */
  people: string[] | null
  keep: boolean
  requestId: string
}

export interface ShowingRepository {
  mine(signal?: AbortSignal): Promise<MyShow[]>
  dm(campaignId: string, signal?: AbortSignal): Promise<DmShows>
  table(campaignId: string, signal?: AbortSignal): Promise<TableShowing | null>
  shown(campaignId: string, before: string | null, signal?: AbortSignal): Promise<ShownPage>
  show(campaignId: string, input: ShowInput): Promise<DmShows>
  stop(campaignId: string, showId: string): Promise<void>
  remove(campaignId: string, showId: string): Promise<void>
  mark(showId: string, closed: boolean): Promise<void>
  /** Calls `onSignal` with the campaign of every signal, and with null on every (re)subscription:
   * something may have been missed. Returns the unsubscribe. */
  subscribe(userId: string, onSignal: (campaignId: string | null) => void): () => void
}

/** Later than this, what was sent counts as having no answer. */
const answerMs = 15_000

export const showChannelKey = (userId: string) => `shows:${userId}`
const signalSchema = z.object({ campaign_id: z.uuid() })
let channelSerial = 0

export function createShowingRepository(client: AppSupabaseClient): ShowingRepository {
  type Answer = { data: unknown; error: { message: string; code?: string } | null }
  type Request = PromiseLike<Answer> & { abortSignal(signal: AbortSignal): PromiseLike<Answer> }
  async function read(request: Request, signal?: AbortSignal) {
    const { data, error } = await (signal ? request.abortSignal(signal) : request)
    if (error) throw new ShowError(showReason(error.message))
    return data
  }
  const of = (campaignId: string) => ({ target_campaign: z.uuid().parse(campaignId) })
  return {
    mine: async (signal) => myShowsSchema.parse(await read(client.rpc('get_my_shows'), signal)),
    dm: async (campaignId, signal) =>
      dmShowsSchema.parse(await read(client.rpc('get_dm_shows', of(campaignId)), signal)),
    table: async (campaignId, signal) =>
      tableShowSchema.parse(await read(client.rpc('get_table_show', of(campaignId)), signal)),
    shown: async (campaignId, before, signal) =>
      shownPageSchema.parse(
        await read(
          client.rpc('list_shown', {
            ...of(campaignId),
            before_at: before,
            max_rows: shownPageSize,
          }),
          signal,
        ),
      ),
    async show(campaignId, { what, people, keep, requestId }) {
      const args = {
        ...of(campaignId),
        what,
        people,
        keep,
        request_id: z.uuid().parse(requestId),
      }
      const request: Request = client.rpc('show_to_table', args)
      const { data, error } = (await request
        .abortSignal(AbortSignal.timeout(answerMs))
        .then(undefined, () => ({ data: null, error: { message: '' } }))) as Answer
      if (error) {
        const reason = showReason(error.message)
        throw new ShowError(reason === 'unavailable' && !isRefusal(error.code) ? 'lost' : reason)
      }
      const answer = dmShowsSchema.safeParse(data)
      if (!answer.success) throw new ShowError('lost')
      return answer.data
    },
    // Without an answer in time they fail: done twice they are done once.
    async stop(campaignId, showId) {
      await read(
        client.rpc('stop_showing', { ...of(campaignId), target_show: z.uuid().parse(showId) }),
        AbortSignal.timeout(answerMs),
      )
    },
    async remove(campaignId, showId) {
      await read(
        client.rpc('remove_shown', { ...of(campaignId), target_show: z.uuid().parse(showId) }),
        AbortSignal.timeout(answerMs),
      )
    },
    async mark(showId, closed) {
      await read(
        client.rpc('mark_show', { target_show: z.uuid().parse(showId), closed }),
        AbortSignal.timeout(answerMs),
      )
    },
    subscribe(userId, onSignal) {
      let stop: (() => void) | undefined
      let cancelled = false
      const key = showChannelKey(z.uuid().parse(userId))
      const status = trackLiveChannel(key)
      void (async () => {
        try {
          const { activeSchema } = await import('@/shared/api/supabase')
          const channel = client
            .channel(`${key}:signals:${++channelSerial}`)
            .on(
              'postgres_changes',
              {
                // One row per person and campaign: the first signal inserts it, the rest raise it.
                event: '*',
                schema: activeSchema(),
                table: 'show_signals',
                filter: `user_id=eq.${userId}`,
              },
              (change) => {
                const row = signalSchema.safeParse(change.new)
                onSignal(row.success ? row.data.campaign_id : null)
              },
            )
            .subscribe((next) => {
              if (cancelled) return
              status.set(next === 'SUBSCRIBED')
              onSignal(null)
            })
          stop = () => void client.removeChannel(channel)
          if (cancelled) stop()
        } catch {
          // The reads go on without realtime, more often.
        }
      })()
      return () => {
        cancelled = true
        status.release()
        stop?.()
      }
    },
  }
}
