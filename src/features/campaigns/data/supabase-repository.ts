import type { AppSupabaseClient } from '@/shared/api/database.types'
import { z } from 'zod'
import {
  auditEventSchema,
  campaignCovers,
  campaignSchema,
  createCampaignSchema,
  invitationSchema,
  inviteEmailSchema,
  memberSchema,
  MembershipError,
  membershipReason,
  sentInvitationSchema,
  type CampaignRepository,
} from '../domain/campaign'
import {
  campaignStartResultSchema,
  CampaignStartError,
  startChanges,
  startReason,
  starterUndoSchema,
} from '../domain/campaign-start'

function check(error: { message: string } | null) {
  if (!error) return
  throw new MembershipError(membershipReason(error.message))
}

function startCheck(error: { message: string } | null) {
  if (!error) return
  throw new CampaignStartError(startReason(error.message))
}

const chosenSchema = z.array(z.object({ pack: z.uuid(), category: z.string().max(20) })).max(200)
const modulesSchema = z.array(z.string().min(1).max(40)).max(12)

export function createSupabaseCampaignRepository(client: AppSupabaseClient): CampaignRepository {
  return {
    async list(signal) {
      let query = client.rpc('list_my_campaigns_with_modules')
      if (signal) query = query.abortSignal(signal)
      const { data, error } = await query
      check(error)
      return campaignSchema.array().parse(data)
    },
    async invitations(signal) {
      let query = client.rpc('list_my_invitations')
      if (signal) query = query.abortSignal(signal)
      const { data, error } = await query
      check(error)
      return invitationSchema.array().parse(data)
    },
    async members(campaignId, signal) {
      let query = client.rpc('list_campaign_members', { target_campaign: campaignId })
      if (signal) query = query.abortSignal(signal)
      const { data, error } = await query
      check(error)
      return memberSchema.array().parse(data)
    },
    async sentInvitations(campaignId, signal) {
      let query = client
        .from('campaign_invitations')
        .select('id, email, expires_at')
        .eq('campaign_id', campaignId)
        .eq('status', 'pending')
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
      if (signal) query = query.abortSignal(signal)
      const { data, error } = await query
      check(error)
      return sentInvitationSchema.array().parse(data)
    },
    async auditEvents(campaignId, signal, characterId) {
      let query = client
        .from('character_events')
        .select(
          'id, campaign_id, character_id, actor_id, kind, before_value, after_value, created_at',
        )
        .eq('campaign_id', campaignId)
        .order('created_at', { ascending: false })
        .limit(40)
      if (characterId) query = query.eq('character_id', characterId)
      if (signal) query = query.abortSignal(signal)
      const { data, error } = await query
      check(error)
      return auditEventSchema.array().parse(data)
    },
    async create(input) {
      const values = createCampaignSchema.parse({
        name: input.name,
        description: input.description,
      })
      // RYT-167: the campaign starts with exactly the chosen pack categories. RYT-246: the five
      // arguments after them are sent only when given, so a call without them is the old call
      // and leaves no start record.
      const { data, error } = await client.rpc('create_campaign_with_content', {
        campaign_name: values.name,
        campaign_description: values.description,
        chosen: chosenSchema.parse(input.chosen),
        ...(input.modules != null && { modules: modulesSchema.parse(input.modules) }),
        ...(input.cover != null && { cover: z.enum(campaignCovers).parse(input.cover) }),
        ...(input.basicItems !== undefined && { basic_items: input.basicItems }),
        ...(input.language !== undefined && {
          item_language: z.enum(['es', 'en']).parse(input.language),
        }),
        ...(input.requestId !== undefined && { request_id: z.uuid().parse(input.requestId) }),
      })
      // A request the server refuses (bad input, a request id of another account) is not a lost
      // connection: the create screen names it apart.
      if (
        error &&
        /Invalid request|Request mismatch|Forbidden|permission denied/i.test(error.message)
      )
        throw new CampaignStartError('forbidden')
      check(error)
      return z.uuid().parse(data)
    },
    async countBasicItems(chosen, signal) {
      let query = client.rpc('count_basic_items', { chosen: chosenSchema.parse(chosen) })
      if (signal) query = query.abortSignal(signal)
      const { data, error } = await query
      check(error)
      return z.number().int().min(0).parse(data)
    },
    async start(campaignId, signal) {
      let query = client.rpc('get_campaign_start', { target_campaign: z.uuid().parse(campaignId) })
      if (signal) query = query.abortSignal(signal)
      const { data, error } = await query
      startCheck(error)
      return campaignStartResultSchema.parse(data)
    },
    async updateStart(campaignId, change) {
      const { data, error } = await client.rpc('update_campaign_start', {
        target_campaign: z.uuid().parse(campaignId),
        change: z.enum(startChanges).parse(change),
      })
      startCheck(error)
      return campaignStartResultSchema.parse(data)
    },
    async undoStarterItems(campaignId, requestId) {
      const { data, error } = await client.rpc('undo_starter_items', {
        target_campaign: z.uuid().parse(campaignId),
        request_id: z.uuid().parse(requestId),
      })
      startCheck(error)
      return starterUndoSchema.parse(data)
    },
    async invite(campaignId, email) {
      const { data, error } = await client.rpc('invite_campaign_member', {
        target_campaign: z.uuid().parse(campaignId),
        invite_email: inviteEmailSchema.parse(email.trim().toLowerCase()),
      })
      check(error)
      return z.uuid().parse(data)
    },
    async respond(invitationId, accept) {
      const { data, error } = await client.rpc('respond_campaign_invitation', {
        invitation_id: invitationId,
        accept_invitation: accept,
      })
      if (error?.message.includes('Invitation unavailable'))
        throw new MembershipError('invitation-unavailable')
      check(error)
      return z.uuid().parse(data)
    },
    async revoke(invitationId) {
      const { error } = await client.rpc('revoke_campaign_invitation', {
        invitation_id: invitationId,
      })
      check(error)
    },
    async changeMember(campaignId, userId, role) {
      const { error } = await client.rpc('change_campaign_member', {
        target_campaign: campaignId,
        target_user: userId,
        new_role: role,
      })
      check(error)
    },
    async setModules(campaignId, modules) {
      const { data, error } = await client.rpc('set_campaign_modules', {
        target_campaign: z.uuid().parse(campaignId),
        modules: z.array(z.string()).parse(modules),
      })
      check(error)
      return z.array(z.string()).parse(data)
    },
  }
}
