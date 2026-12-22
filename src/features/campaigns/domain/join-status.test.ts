import { describe, expect, it } from 'vitest'
import { invitationSchema } from './campaign'
import {
  campaignJoinRequestSchema,
  joinCodeSchema,
  joinPreviewSchema,
  joinReason,
  joinRequestResultSchema,
  joinRequestState,
  myJoinRequestSchema,
} from './join-status'

const id = '3f0c2c1e-8a6e-4b1e-9d1b-1f0b6b7f6a10'

describe('join statuses', () => {
  it('maps server errors to reasons', () => {
    expect(joinReason('Invalid code')).toBe('invalid-code')
    expect(joinReason('Too many attempts')).toBe('too-many-attempts')
    expect(joinReason('Member limit')).toBe('member-limit')
    expect(joinReason('Too many requests')).toBe('too-many-requests')
    expect(joinReason('Request unavailable')).toBe('request-unavailable')
    expect(joinReason('Forbidden')).toBe('forbidden')
    expect(joinReason('connection reset')).toBe('unavailable')
  })

  it('reads an unknown code with no table behind it', () => {
    const preview = joinPreviewSchema.parse({ status: 'unknown' })
    expect(preview).toMatchObject({
      status: 'unknown',
      campaign_id: null,
      campaign_name: null,
      dm_names: [],
      member_names: [],
      member_count: 0,
      request_id: null,
    })
  })

  it('reads an open table with its names', () => {
    const preview = joinPreviewSchema.parse({
      status: 'open',
      campaign_id: id,
      campaign_name: 'Eryndor',
      dm_names: ['Enric'],
      member_names: ['Ana', 'Biel'],
      member_count: 3,
      request_id: null,
      invitation_id: null,
    })
    expect(preview.campaign_name).toBe('Eryndor')
    expect(preview.member_names).toHaveLength(2)
  })

  it('refuses a status the app does not know', () => {
    expect(joinPreviewSchema.safeParse({ status: 'banned' }).success).toBe(false)
    expect(joinRequestResultSchema.safeParse({ status: 'x' }).success).toBe(false)
  })

  it('refuses a code outside the alphabet', () => {
    const row = { code: 'K7M2QX', expires_at: '2027-01-01T10:00:00+00:00', generation: 1 }
    expect(joinCodeSchema.safeParse(row).success).toBe(true)
    expect(joinCodeSchema.safeParse({ ...row, code: 'K7M2Q0' }).success).toBe(false)
  })

  it('reads a request row of the DM list with an open decision', () => {
    const row = campaignJoinRequestSchema.parse({
      id,
      user_id: id,
      display_name: 'Ana',
      email: 'ana@example.com',
      status: 'pending',
      created_at: '2027-01-01T10:00:00.123456+00:00',
      decided_at: null,
    })
    expect(row.decided_at).toBeNull()
  })

  it('reads a pending request past its expiry as lapsed', () => {
    const now = Date.parse('2027-01-03T12:00:00Z')
    expect(joinRequestState({ status: 'pending', expires_at: '2027-01-03T11:00:00Z' }, now)).toBe(
      'lapsed',
    )
    expect(joinRequestState({ status: 'pending', expires_at: '2027-01-03T13:00:00Z' }, now)).toBe(
      'pending',
    )
    expect(joinRequestState({ status: 'accepted', expires_at: '2027-01-03T11:00:00Z' }, now)).toBe(
      'accepted',
    )
  })
})

describe('RYT-260 the DM behind an invitation and a request', () => {
  const at = '2099-01-01T00:00:00Z'
  const request = {
    id,
    campaign_id: id,
    campaign_name: 'La Torre de Ceniza',
    status: 'pending',
    created_at: at,
    expires_at: at,
  }
  const invitation = {
    id,
    campaign_id: id,
    campaign_name: 'La Torre de Ceniza',
    character_id: null,
    character_name: null,
    email: 'player@example.com',
    expires_at: at,
  }

  it('keeps the username, and reads a DM without one and a server without the field', () => {
    expect(myJoinRequestSchema.parse({ ...request, dm_name: 'Enric_DM' }).dm_name).toBe('Enric_DM')
    expect(myJoinRequestSchema.parse({ ...request, dm_name: null }).dm_name).toBeNull()
    expect(myJoinRequestSchema.parse(request).dm_name).toBeUndefined()
    const named = invitationSchema.parse({ ...invitation, inviter_username: 'Enric_DM' })
    expect(named.inviter_username).toBe('Enric_DM')
    expect(invitationSchema.parse({ ...invitation, inviter_username: null })).toBeTruthy()
    expect(invitationSchema.parse(invitation).inviter_username).toBeUndefined()
  })
})
