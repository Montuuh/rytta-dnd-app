import { describe, expect, it } from 'vitest'
import {
  aiCode,
  aiLogEntrySchema,
  byDay,
  filterLog,
  logCsv,
  projection,
  recentMonths,
  spendByMember,
  spendLevel,
  stripSegments,
  type AiLogEntry,
} from './ai'

const entry = (patch: Partial<AiLogEntry>): AiLogEntry =>
  aiLogEntrySchema.parse({
    id: crypto.randomUUID(),
    type: 'request',
    at: '2026-12-10T20:00:00Z',
    settled_at: '2026-12-10T20:00:02Z',
    assistant: 'oracle',
    role: 'player',
    state: 'settled',
    mode: 'stream',
    kind: null,
    cost_usd: 0.01,
    input_tokens: 100,
    output_tokens: 50,
    cache_read_tokens: 0,
    cache_write_tokens: 0,
    error: null,
    reason: null,
    count: 1,
    campaign_id: '00000000-0000-4000-8000-000000000001',
    campaign: 'Astyr',
    user_id: '00000000-0000-4000-8000-0000000000a1',
    user: 'bera',
    email: 'bera@example.com',
    ...patch,
  })

describe('AI admin month (RYT-196)', () => {
  it('projects the month end from the pace so far, only for the current month', () => {
    const month = {
      current: true,
      spent_usd: 10,
      month_start: '2026-12-01T00:00:00Z',
      month_end: '2027-01-01T00:00:00Z',
    }
    expect(projection(month, new Date('2026-12-11T00:00:00Z'))).toBeCloseTo(31, 6)
    expect(projection(month, new Date('2026-12-02T12:00:00Z'))).toBeNull()
    expect(projection({ ...month, current: false }, new Date('2026-12-11T00:00:00Z'))).toBeNull()
  })

  it('warns from 80 percent and at the cap', () => {
    expect(spendLevel(71.9, 90)).toBe('ok')
    expect(spendLevel(72, 90)).toBe('near')
    expect(spendLevel(90, 90)).toBe('over')
    expect(spendLevel(0, 0)).toBe('ok')
    expect(spendLevel(0.01, 0)).toBe('over')
  })

  it('splits the strip by assistant with open reservations apart, scaled to the cap', () => {
    const segments = stripSegments({
      monthly_cap_usd: 90,
      spent_usd: 23,
      by_assistant: [
        { assistant: 'oracle', requests: 300, spent_usd: 5, held_usd: 1 },
        { assistant: 'forge', requests: 40, spent_usd: 18, held_usd: 0 },
      ],
    })
    expect(segments.map((s) => [s.key, s.usd])).toEqual([
      ['forge', 18],
      ['oracle', 4],
      ['held', 1],
    ])
    expect(segments.reduce((sum, s) => sum + s.share, 0)).toBeCloseTo(23 / 90, 6)
    // Past the cap, the strip scales to the spend and stays full width.
    const over = stripSegments({
      monthly_cap_usd: 10,
      spent_usd: 12,
      by_assistant: [{ assistant: 'forge', requests: 1, spent_usd: 12, held_usd: 0 }],
    })
    expect(over[0]!.share).toBe(1)
  })

  it('lists twelve months back from the current one', () => {
    const months = recentMonths(new Date('2026-12-15T10:00:00Z'))
    expect(months[0]).toBe('2026-12-01')
    expect(months[1]).toBe('2026-11-01')
    expect(months.at(-1)).toBe('2026-01-01')
  })
})

describe('AI admin log (RYT-196)', () => {
  const log = [
    entry({ at: '2026-12-10T21:00:00Z', cost_usd: 0.02 }),
    entry({ at: '2026-12-10T20:00:00Z', state: 'failed', error: 'bad_output', assistant: 'forge' }),
    entry({
      at: '2026-12-09T19:00:00Z',
      type: 'refusal',
      state: 'refused',
      reason: 'ai_budget',
      count: 3,
      cost_usd: 0,
      role: null,
    }),
    entry({
      at: '2026-12-09T18:00:00Z',
      campaign_id: null,
      campaign: null,
      assistant: 'importer',
      role: 'admin',
      user_id: '00000000-0000-4000-8000-0000000000b2',
      user: '=cmd',
    }),
  ]

  it('filters failures, campaign and assistant, and groups by day', () => {
    expect(filterLog(log, { failures: true, campaignId: null, assistant: null })).toHaveLength(2)
    expect(
      filterLog(log, { failures: false, campaignId: null, assistant: 'importer' }),
    ).toHaveLength(1)
    expect(
      filterLog(log, {
        failures: false,
        campaignId: '00000000-0000-4000-8000-000000000001',
        assistant: null,
      }),
    ).toHaveLength(3)
    expect(byDay(log).map((day) => [day.day, day.entries.length])).toEqual([
      ['2026-12-10', 2],
      ['2026-12-09', 2],
    ])
  })

  it('sums a campaign by person from its requests, not its refusals', () => {
    expect(spendByMember(log, '00000000-0000-4000-8000-000000000001')).toEqual([
      { user: 'bera', role: 'player', usd: 0.03, requests: 2 },
    ])
  })

  it('writes a CSV that a spreadsheet will not run as a formula', () => {
    const csv = logCsv(log)
    const lines = csv.trimEnd().split('\r\n')
    expect(lines[0]).toBe(
      'at,type,assistant,state,reason_or_error,count,cost_usd,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,campaign,user,email,role',
    )
    expect(lines).toHaveLength(5)
    expect(lines[3]).toContain('refusal,oracle,refused,ai_budget,3,0.000000')
    expect(lines[4]).toContain(",'=cmd,")
  })

  it('names known codes and falls back for the rest', () => {
    expect(aiCode('ai_budget')).toBe('ai_budget')
    expect(aiCode('something_new')).toBe('other')
    expect(aiCode(null)).toBe('other')
  })
})
