import { z } from 'zod'
import type { AppSupabaseClient } from '@/shared/api/database.types'
import { trackLiveChannel } from '@/shared/lib/live-poll'
import {
  newsChannelKey,
  NewsError,
  newsModules,
  newsPageSize,
  newsReason,
  newsSummarySchema,
  parseNewsPage,
  type NewsModule,
  type NewsPage,
  type NewsSummary,
} from '../domain/news'

/** Realtime table of the SQL contract (`NewsSignalRow`): ids only, no kind or count. */
const newsSignalTable = 'news_signals'

export interface NewsRepository {
  /** One page of the tray, newest first; `before` is the previous page's `nextBefore`. */
  list(campaignId: string, before: string | null, signal?: AbortSignal): Promise<NewsPage>
  /** Counts of one campaign, or of every campaign of the caller with `null`. */
  summary(campaignId: string | null, signal?: AbortSignal): Promise<NewsSummary[]>
  markSeen(campaignId: string, shownUntil: string): Promise<number>
  markModuleSeen(campaignId: string, module: NewsModule): Promise<void>
  markCardShown(campaignId: string, ids: readonly string[]): Promise<void>
  /** Calls `onSignal` with the campaign of every signal, and with null on every (re)subscription
   * (something may have been missed). Returns the unsubscribe. */
  subscribe(userId: string, onSignal: (campaignId: string | null) => void): () => void
}

let channelSerial = 0
const campaign = (id: string) => z.uuid().parse(id)
const signalSchema = z.object({ campaign_id: z.uuid() })

export function createNewsRepository(client: AppSupabaseClient): NewsRepository {
  const check = <T>({ data, error }: { data: T; error: { message: string } | null }) => {
    if (error) throw new NewsError(newsReason(error.message))
    return data
  }
  return {
    async list(campaignId, before, signal) {
      const request = client.rpc('list_my_news', {
        target_campaign: campaign(campaignId),
        before_at: before === null ? null : z.iso.datetime({ offset: true }).parse(before),
        max_rows: newsPageSize,
      })
      const data = check(await (signal ? request.abortSignal(signal) : request))
      return parseNewsPage(data)
    },
    async summary(campaignId, signal) {
      const request = client.rpc('news_summary', {
        target_campaign: campaignId === null ? null : campaign(campaignId),
      })
      const data = check(await (signal ? request.abortSignal(signal) : request))
      return newsSummarySchema.array().parse(data ?? [])
    },
    async markSeen(campaignId, shownUntil) {
      const data = check(
        await client.rpc('mark_news_seen', {
          target_campaign: campaign(campaignId),
          shown_until: z.iso.datetime({ offset: true }).parse(shownUntil),
        }),
      )
      return z.number().int().nonnegative().catch(0).parse(data)
    },
    async markModuleSeen(campaignId, module) {
      check(
        await client.rpc('mark_news_module_seen', {
          target_campaign: campaign(campaignId),
          target_module: z.enum(newsModules).parse(module),
        }),
      )
    },
    async markCardShown(campaignId, ids) {
      check(
        await client.rpc('mark_news_card_shown', {
          target_campaign: campaign(campaignId),
          news_ids: z
            .array(z.uuid())
            .min(1)
            .max(20)
            .parse([...ids]),
        }),
      )
    },
    subscribe(userId, onSignal) {
      let stop: (() => void) | undefined
      let cancelled = false
      const key = newsChannelKey(z.uuid().parse(userId))
      const status = trackLiveChannel(key)
      void (async () => {
        try {
          const { activeSchema } = await import('@/shared/api/supabase')
          const channel = client
            .channel(`${key}:signals:${++channelSerial}`)
            .on(
              'postgres_changes',
              {
                event: 'INSERT',
                schema: activeSchema(),
                table: newsSignalTable,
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
          // The summary polls every 20 s without realtime.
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
