import { z } from 'zod'
import type { AppSupabaseClient } from '@/shared/api/database.types'
import type { ShowFunctions, ShowWhat } from '@/shared/api/show-functions'
import { trackLiveChannel } from '@/shared/lib/live-poll'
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

type Answer<Data> = PromiseLike<{ data: Data | null; error: { message: string } | null }> & {
  abortSignal(signal: AbortSignal): Answer<Data>
}
/** The functions of `show-functions.ts`, for as long as `Database` does not hold them. */
type ShowClient = {
  rpc<Name extends keyof ShowFunctions>(
    name: Name,
    args?: ShowFunctions[Name]['Args'],
  ): Answer<ShowFunctions[Name]['Returns']>
}

export const showChannelKey = (userId: string) => `shows:${userId}`
const signalSchema = z.object({ campaign_id: z.uuid() })
let channelSerial = 0

export function createShowingRepository(client: AppSupabaseClient): ShowingRepository {
  const db = client as unknown as ShowClient
  async function ask<Name extends keyof ShowFunctions>(
    name: Name,
    args?: ShowFunctions[Name]['Args'],
    signal?: AbortSignal,
  ) {
    const request = db.rpc(name, args)
    const { data, error } = await (signal ? request.abortSignal(signal) : request)
    if (error) throw new ShowError(showReason(error.message))
    return data
  }
  const of = (campaignId: string) => ({ target_campaign: z.uuid().parse(campaignId) })
  return {
    mine: async (signal) => myShowsSchema.parse(await ask('get_my_shows', undefined, signal)),
    dm: async (campaignId, signal) =>
      dmShowsSchema.parse(await ask('get_dm_shows', of(campaignId), signal)),
    table: async (campaignId, signal) =>
      tableShowSchema.parse(await ask('get_table_show', of(campaignId), signal)),
    shown: async (campaignId, before, signal) =>
      shownPageSchema.parse(
        await ask(
          'list_shown',
          { ...of(campaignId), before_at: before, max_rows: shownPageSize },
          signal,
        ),
      ),
    show: async (campaignId, { what, people, keep, requestId }) =>
      dmShowsSchema.parse(
        await ask('show_to_table', {
          ...of(campaignId),
          what,
          people,
          keep,
          request_id: z.uuid().parse(requestId),
        }),
      ),
    async stop(campaignId, showId) {
      await ask('stop_showing', { ...of(campaignId), target_show: z.uuid().parse(showId) })
    },
    async remove(campaignId, showId) {
      await ask('remove_shown', { ...of(campaignId), target_show: z.uuid().parse(showId) })
    },
    async mark(showId, closed) {
      await ask('mark_show', { target_show: z.uuid().parse(showId), closed })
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
