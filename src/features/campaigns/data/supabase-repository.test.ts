import { describe, expect, it, vi } from 'vitest'
import type { AppSupabaseClient } from '@/shared/api/database.types'
import { CampaignStartError } from '../domain/campaign-start'
import { createSupabaseCampaignRepository } from './supabase-repository'

// RYT-246: creation has one path (create_campaign_with_content); the five new arguments are sent
// only when given, so the old three-argument call stays the old call; the start RPCs are parsed.
const campaign = '00000000-0000-4000-8000-000000000001'
const pack = '00000000-0000-4000-8000-000000000002'
const request = '00000000-0000-4000-8000-000000000003'
type Reply = { data?: unknown; error?: { message: string } | null }

function repository(reply: Reply = { data: campaign }) {
  const rpc = vi.fn(() => {
    const result = Promise.resolve({ data: reply.data ?? null, error: reply.error ?? null })
    return Object.assign(result, { abortSignal: () => result })
  })
  const client = { rpc } as unknown as AppSupabaseClient
  return { repo: createSupabaseCampaignRepository(client), rpc }
}
const chosen = [{ pack, category: 'items' }]

describe('RYT-246 campaign creation', () => {
  it('sends exactly the three arguments of the old call when nothing new is given', async () => {
    const { repo, rpc } = repository()
    await expect(repo.create({ name: ' Torre ', description: '', chosen })).resolves.toBe(campaign)
    expect(rpc).toHaveBeenCalledWith('create_campaign_with_content', {
      campaign_name: 'Torre',
      campaign_description: '',
      chosen,
    })
  })

  it('sends the modules, cover, basic set, language and request id when given', async () => {
    const { repo, rpc } = repository()
    await repo.create({
      name: 'Torre',
      description: 'Ceniza',
      chosen,
      modules: ['party', 'combat'],
      cover: 'forest',
      basicItems: true,
      language: 'en',
      requestId: request,
    })
    expect(rpc).toHaveBeenCalledWith('create_campaign_with_content', {
      campaign_name: 'Torre',
      campaign_description: 'Ceniza',
      chosen,
      modules: ['party', 'combat'],
      cover: 'forest',
      basic_items: true,
      item_language: 'en',
      request_id: request,
    })
  })

  it('refuses an unknown cover, a long module list or a bad request id before calling', async () => {
    const { repo, rpc } = repository()
    const base = { name: 'Torre', description: '', chosen }
    await expect(repo.create({ ...base, cover: 'moon' as never })).rejects.toThrow()
    await expect(
      repo.create({ ...base, modules: Array.from({ length: 13 }, (_, at) => `m${at}`) }),
    ).rejects.toThrow()
    await expect(repo.create({ ...base, requestId: 'nope' })).rejects.toThrow()
    expect(rpc).not.toHaveBeenCalled()
  })

  it('names a refused request apart from a lost connection or a quota', async () => {
    const failed = (message: string) =>
      repository({ error: { message } }).repo.create({ name: 'Torre', description: '', chosen })
    for (const message of ['Invalid request', 'Request mismatch', 'Forbidden'])
      await expect(failed(message)).rejects.toMatchObject({ reason: 'forbidden' })
    await expect(failed('Campaign limit reached')).rejects.toMatchObject({
      reason: 'campaign-limit',
    })
    await expect(failed('Failed to fetch')).rejects.toMatchObject({ reason: 'unavailable' })
  })
})

describe('RYT-246 start record', () => {
  const start = {
    starter_count: 200,
    starter_live: 200,
    starter_notice: 'open',
    prep_hidden: false,
    storeroom_live: 200,
    session_started: false,
  }

  it('parses the record, and null for an older campaign', async () => {
    await expect(repository({ data: start }).repo.start(campaign)).resolves.toEqual(start)
    await expect(repository({ data: null }).repo.start(campaign)).resolves.toBeNull()
  })

  it('rejects a record that does not match the contract', async () => {
    await expect(
      repository({ data: { ...start, starter_notice: 'maybe' } }).repo.start(campaign),
    ).rejects.toThrow()
  })

  it('sends the change and returns the new record', async () => {
    const { repo, rpc } = repository({ data: { ...start, prep_hidden: true } })
    await expect(repo.updateStart(campaign, 'hide_prep')).resolves.toMatchObject({
      prep_hidden: true,
    })
    expect(rpc).toHaveBeenCalledWith('update_campaign_start', {
      target_campaign: campaign,
      change: 'hide_prep',
    })
  })

  it('undoes with one request id and reads the counts', async () => {
    const { repo, rpc } = repository({
      data: { changed: ['a'], changed_count: 200, unchanged_count: 0, archived_listings: 0 },
    })
    await expect(repo.undoStarterItems(campaign, request)).resolves.toEqual({
      changed_count: 200,
      unchanged_count: 0,
      archived_listings: 0,
    })
    expect(rpc).toHaveBeenCalledWith('undo_starter_items', {
      target_campaign: campaign,
      request_id: request,
    })
  })

  it('names why an undo failed', async () => {
    const refused = (message: string) =>
      repository({ error: { message } }).repo.undoStarterItems(campaign, request)
    await expect(refused('Open orders')).rejects.toMatchObject({ reason: 'open-orders' })
    await expect(refused('Forbidden')).rejects.toMatchObject({ reason: 'forbidden' })
    await expect(refused('boom')).rejects.toBeInstanceOf(CampaignStartError)
  })

  it('counts the basic items of a content choice', async () => {
    const { repo, rpc } = repository({ data: 200 })
    await expect(repo.countBasicItems(chosen)).resolves.toBe(200)
    expect(rpc).toHaveBeenCalledWith('count_basic_items', { chosen })
  })
})
