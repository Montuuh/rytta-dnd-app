import { z } from 'zod'
import { JOIN_ALPHABET, JOIN_CODE_LENGTH } from './join-code'

/**
 * RYT-245: what `preview_campaign_join` and `request_campaign_join` answer for a code. A wrong,
 * renewed or expired code is `unknown`, never an error, so failed attempts are recorded.
 */
export const joinStatuses = [
  'unknown',
  'open',
  'member',
  'pending',
  'refused',
  'full',
  'invited',
] as const
export type JoinStatus = (typeof joinStatuses)[number]

/** Server states of one join request; `lapsed` is a pending row past its expiry. */
export const joinRequestStatuses = [
  'pending',
  'accepted',
  'refused',
  'withdrawn',
  'lapsed',
] as const
export type JoinRequestStatus = (typeof joinRequestStatuses)[number]

const isoDate = z.iso.datetime({ offset: true })
const uuidOrNull = z.uuid().nullable().default(null)
const names = z.array(z.string()).default([])

export const joinCodeSchema = z.object({
  code: z.string().regex(new RegExp(`^[${JOIN_ALPHABET}]{${JOIN_CODE_LENGTH}}$`)),
  expires_at: isoDate,
  generation: z.number().int(),
})
export type JoinCode = z.infer<typeof joinCodeSchema>

/** The table behind a code, for the confirmation screen. Names never fall back to an email. */
export const joinPreviewSchema = z.object({
  status: z.enum(joinStatuses),
  campaign_id: uuidOrNull,
  campaign_name: z.string().nullable().default(null),
  dm_names: names,
  member_names: names,
  member_count: z.number().int().nonnegative().default(0),
  request_id: uuidOrNull,
  invitation_id: uuidOrNull,
})
export type JoinPreview = z.infer<typeof joinPreviewSchema>

export const joinRequestResultSchema = z.object({
  status: z.enum(joinStatuses),
  campaign_id: uuidOrNull,
  request_id: uuidOrNull,
})
export type JoinRequestResult = z.infer<typeof joinRequestResultSchema>

/** One of the viewer's own requests (hub card, waiting screen). */
export const myJoinRequestSchema = z.object({
  id: z.uuid(),
  campaign_id: z.uuid(),
  campaign_name: z.string(),
  status: z.enum(joinRequestStatuses),
  created_at: isoDate,
  expires_at: isoDate,
  /** The DM's username; null without one, absent from a server before RYT-260. */
  dm_name: z.string().nullish(),
})
export type MyJoinRequest = z.infer<typeof myJoinRequestSchema>

/** One request to a DM's table. `email` is for the DM's eyes; the signal table carries none. */
export const campaignJoinRequestSchema = z.object({
  id: z.uuid(),
  user_id: z.uuid(),
  display_name: z.string(),
  email: z.string().max(254),
  status: z.enum(joinRequestStatuses),
  created_at: isoDate,
  decided_at: isoDate.nullable().default(null),
})
export type CampaignJoinRequest = z.infer<typeof campaignJoinRequestSchema>

export const joinDecisionSchema = z.object({
  status: z.enum(['accepted', 'refused']),
  campaign_id: z.uuid(),
  user_id: z.uuid(),
})
export type JoinDecision = z.infer<typeof joinDecisionSchema>

/** "Aceptar a todos" (J5, table view only): `full` when the seats ran out before the last one. */
export const joinDecideAllSchema = z.object({
  status: z.enum(['accepted', 'full']),
  campaign_id: z.uuid(),
  accepted: z.array(z.uuid()).default([]),
  remaining: z.number().int().nonnegative().default(0),
})
export type JoinDecideAll = z.infer<typeof joinDecideAllSchema>

/** A pending request past its expiry reads as lapsed (the server runs no cleanup job). */
export function joinRequestState(
  request: Pick<MyJoinRequest, 'status' | 'expires_at'>,
  now: number = Date.now(),
): JoinRequestStatus {
  return request.status === 'pending' && Date.parse(request.expires_at) <= now
    ? 'lapsed'
    : request.status
}

/** Why a join action failed; every value is a text the screens show. */
export type JoinReason =
  | 'invalid-code'
  | 'too-many-attempts'
  | 'member-limit'
  | 'too-many-requests'
  | 'request-unavailable'
  | 'forbidden'
  | 'offline'
  | 'unavailable'
export class JoinError extends Error {
  readonly reason: JoinReason
  constructor(reason: JoinReason) {
    super(reason)
    this.reason = reason
  }
}
const joinMessages: [string, JoinReason][] = [
  ['Invalid code', 'invalid-code'],
  ['Too many attempts', 'too-many-attempts'],
  ['Member limit', 'member-limit'],
  ['Too many requests', 'too-many-requests'],
  ['Request unavailable', 'request-unavailable'],
  ['Forbidden', 'forbidden'],
]
/** Maps a database error message of the join RPCs to a typed reason, as `membershipReason` does. */
export function joinReason(message: string): JoinReason {
  return joinMessages.find(([text]) => message.includes(text))?.[1] ?? 'unavailable'
}

/** Who a realtime subscription listens for: the waiting Player or the DM of one table. */
export type JoinScope = { kind: 'player'; userId: string } | { kind: 'dm'; campaignId: string }

/** Key of the shared live-channel registry; the polls read it to know the channel is up. */
export const joinChannelKey = (scope: JoinScope) =>
  scope.kind === 'player' ? `join:user:${scope.userId}` : `join:campaign:${scope.campaignId}`
