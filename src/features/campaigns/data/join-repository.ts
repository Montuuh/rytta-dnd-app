import { z } from 'zod'
import type { AppSupabaseClient } from '@/shared/api/database.types'
import type { JoinFunctions } from '@/shared/api/join-functions'
import { trackLiveChannel } from '@/shared/lib/live-poll'
import { isJoinCode, normalizeJoinCode } from '../domain/join-code'
import {
  campaignJoinRequestSchema,
  joinChannelKey,
  joinCodeSchema,
  joinDecideAllSchema,
  joinDecisionSchema,
  JoinError,
  joinPreviewSchema,
  joinReason,
  joinRequestResultSchema,
  myJoinRequestSchema,
  type CampaignJoinRequest,
  type JoinCode,
  type JoinDecideAll,
  type JoinDecision,
  type JoinPreview,
  type JoinRequestResult,
  type JoinScope,
  type MyJoinRequest,
} from '../domain/join-status'

/** Results are read as unknown and parsed with zod; names and arguments come from the SQL contract. */
type JoinRpcName = keyof JoinFunctions
interface RpcResponse {
  data: unknown
  error: { message: string } | null
}
interface RpcBuilder extends PromiseLike<RpcResponse> {
  abortSignal(signal: AbortSignal): PromiseLike<RpcResponse>
}

export interface JoinRepository {
  ensureCode(campaignId: string, signal?: AbortSignal): Promise<JoinCode>
  renewCode(campaignId: string, expectedGeneration: number): Promise<JoinCode>
  preview(code: string, signal?: AbortSignal): Promise<JoinPreview>
  request(code: string): Promise<JoinRequestResult>
  withdraw(requestId: string): Promise<void>
  mine(signal?: AbortSignal): Promise<MyJoinRequest[]>
  list(
    campaignId: string,
    includeRecent: boolean,
    signal?: AbortSignal,
  ): Promise<CampaignJoinRequest[]>
  decide(requestId: string, accept: boolean): Promise<JoinDecision>
  /** Accepts every waiting request in arrival order until the seats run out. */
  decideAll(campaignId: string): Promise<JoinDecideAll>
  /** Calls `onChange` on every signal and on every (re)subscription; returns the unsubscribe. */
  subscribe(scope: JoinScope, onChange: () => void): () => void
}

/**
 * Each subscription gets its own channel: the client hands back an existing channel for a name
 * already in use, so a second screen watching the same table (the notices and the table display)
 * would otherwise add listeners to a joined channel and lose them when the first one leaves.
 */
let channelSerial = 0

/** A `returns table` RPC answers an array of rows; a `returns jsonb` one answers the object. */
const firstRow = (data: unknown) => (Array.isArray(data) ? data[0] : data)

function codeOf(input: string) {
  const code = normalizeJoinCode(input)
  // A malformed code cannot match anything: refuse it here, nothing is sent or counted.
  if (!isJoinCode(code)) throw new JoinError('invalid-code')
  return code
}

export function createJoinRepository(client: AppSupabaseClient): JoinRepository {
  function rpc<N extends JoinRpcName>(
    name: N,
    args: JoinFunctions[N]['Args'],
    signal?: AbortSignal,
  ) {
    const builder = (
      client as unknown as {
        rpc(name: JoinRpcName, args: Record<string, unknown>): RpcBuilder
      }
    ).rpc(name, args)
    return signal ? builder.abortSignal(signal) : builder
  }
  async function run<N extends JoinRpcName>(
    name: N,
    args: JoinFunctions[N]['Args'],
    signal?: AbortSignal,
  ) {
    const { data, error } = await rpc(name, args, signal)
    if (error) throw new JoinError(joinReason(error.message))
    return data
  }

  return {
    async ensureCode(campaignId, signal) {
      const data = await run(
        'ensure_campaign_join_code',
        { target_campaign: z.uuid().parse(campaignId) },
        signal,
      )
      return joinCodeSchema.parse(firstRow(data))
    },
    async renewCode(campaignId, expectedGeneration) {
      const data = await run('renew_campaign_join_code', {
        target_campaign: z.uuid().parse(campaignId),
        expected_generation: z.number().int().parse(expectedGeneration),
      })
      return joinCodeSchema.parse(firstRow(data))
    },
    async preview(code, signal) {
      const data = await run('preview_campaign_join', { join_code: codeOf(code) }, signal)
      return joinPreviewSchema.parse(data)
    },
    async request(code) {
      const data = await run('request_campaign_join', { join_code: codeOf(code) })
      return joinRequestResultSchema.parse(data)
    },
    async withdraw(requestId) {
      await run('withdraw_campaign_join', { join_request_id: z.uuid().parse(requestId) })
    },
    async mine(signal) {
      const data = await run('my_join_requests', {}, signal)
      return myJoinRequestSchema.array().parse(data ?? [])
    },
    async list(campaignId, includeRecent, signal) {
      const data = await run(
        'list_campaign_join_requests',
        { target_campaign: z.uuid().parse(campaignId), include_recent: includeRecent },
        signal,
      )
      return campaignJoinRequestSchema.array().parse(data ?? [])
    },
    async decide(requestId, accept) {
      const data = await run('decide_campaign_join', {
        join_request_id: z.uuid().parse(requestId),
        accept,
      })
      return joinDecisionSchema.parse(firstRow(data))
    },
    async decideAll(campaignId) {
      const data = await run('decide_all_campaign_joins', {
        target_campaign: z.uuid().parse(campaignId),
      })
      return joinDecideAllSchema.parse(firstRow(data))
    },
    subscribe(scope, onChange) {
      let stop: (() => void) | undefined
      let cancelled = false
      const status = trackLiveChannel(joinChannelKey(scope))
      void (async () => {
        try {
          const { activeSchema } = await import('@/shared/api/supabase')
          const filter =
            scope.kind === 'player'
              ? `user_id=eq.${z.uuid().parse(scope.userId)}`
              : `campaign_id=eq.${z.uuid().parse(scope.campaignId)}`
          const channel = client
            .channel(`${joinChannelKey(scope)}:signals:${++channelSerial}`)
            .on(
              'postgres_changes',
              { event: '*', schema: activeSchema(), table: 'join_request_signals', filter },
              () => onChange(),
            )
            .subscribe((next) => {
              if (cancelled) return
              // Up: a (re)connection may have missed events. Down: the fast poll starts at once.
              status.set(next === 'SUBSCRIBED')
              onChange()
            })
          stop = () => void client.removeChannel(channel)
          if (cancelled) stop()
        } catch {
          // Polling keeps the state fresh without realtime.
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
