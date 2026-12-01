import type { Page } from '@playwright/test'
import { campaignId } from './identity.ts'

// RYT-196 SDK contract fixture: the IA tab's admin RPCs and the health request. Sums, roles and
// refusals are verified against PostgreSQL in tests/database/ai-admin-panel.test.ts.
type Json = Record<string, unknown>
const ironwood = '20000000-0000-4000-8000-0000000000a1'
const bera = '00000000-0000-4000-8000-0000000000b1'
const mara = '00000000-0000-4000-8000-0000000000b2'
const admin = '00000000-0000-4000-8000-0000000000b3'

export type AiFixtureOptions = {
  /** How far into the monthly cap the month is: about a quarter, past 80 percent or over it. */
  spend?: 'normal' | 'near' | 'over'
  empty?: boolean
  credit?: number | null
  health?: 'ok' | 'fail'
}

export function aiAdminState(options: AiFixtureOptions = {}) {
  const now = Date.now()
  const start = new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth(), 1))
  const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1))
  // Entries stay inside the current month whatever day the suite runs.
  const at = (hoursAgo: number) =>
    new Date(Math.max(now - hoursAgo * 3_600_000, start.getTime() + 60_000)).toISOString()
  const scale = options.spend === 'over' ? 4 : options.spend === 'near' ? 3.1 : 1
  const row = (patch: Json): Json => ({
    id: crypto.randomUUID(),
    type: 'request',
    settled_at: null,
    role: 'dm',
    state: 'settled',
    mode: 'stream',
    kind: null,
    input_tokens: 1800,
    output_tokens: 420,
    cache_read_tokens: 1200,
    cache_write_tokens: 0,
    error: null,
    reason: null,
    count: 1,
    campaign_id: ironwood,
    campaign: 'Ironwood Vale',
    user_id: mara,
    user: 'mara',
    email: 'mara@example.com',
    ...patch,
  })
  const log: Json[] = options.empty
    ? []
    : [
        row({
          at: at(1),
          assistant: 'oracle',
          role: 'player',
          user_id: bera,
          user: 'bera',
          email: 'bera@example.com',
          cost_usd: 0.012 * scale,
        }),
        row({
          at: at(1.5),
          assistant: 'importer',
          state: 'failed',
          error: 'bad_output',
          cost_usd: 0.41 * scale,
        }),
        row({
          at: at(2),
          type: 'refusal',
          assistant: 'oracle',
          role: null,
          state: 'refused',
          reason: 'ai_budget',
          count: 3,
          cost_usd: 0,
          input_tokens: 0,
          output_tokens: 0,
          cache_read_tokens: 0,
          user_id: bera,
          user: 'bera',
          email: 'bera@example.com',
        }),
        row({
          at: at(3),
          assistant: 'oracle',
          state: 'reserved',
          role: 'player',
          user_id: bera,
          user: 'bera',
          email: 'bera@example.com',
          cost_usd: 0.05 * scale,
        }),
        row({
          at: at(26),
          assistant: 'forge',
          cost_usd: 11.2 * scale,
          campaign_id: campaignId,
          campaign: 'The Sunken Coast',
        }),
        row({ at: at(28), assistant: 'importer', cost_usd: 6.5 * scale }),
        row({
          at: at(50),
          assistant: 'oracle',
          role: 'player',
          user_id: bera,
          user: 'bera',
          email: 'bera@example.com',
          cost_usd: 4.7 * scale,
        }),
        row({
          at: at(52),
          assistant: 'health',
          campaign_id: null,
          campaign: null,
          role: 'admin',
          user_id: admin,
          user: 'admin',
          email: 'admin@example.com',
          cost_usd: 0.0004,
        }),
      ]
  for (const entry of log)
    if (entry.type === 'request' && entry.state !== 'reserved')
      entry.settled_at = new Date(Date.parse(String(entry.at)) + 2400).toISOString()
  return {
    log,
    budget: {
      enabled: true,
      enabled_changed_at: null as string | null,
      enabled_changed_by: null as string | null,
      monthly_cap_usd: 90,
      campaign_cap_usd: 30,
      player_oracle_cap_usd: 2,
      requests_per_minute: 10,
      provider_credit_usd: options.credit === undefined ? 100 : options.credit,
    },
    access: new Map<string, { name: string; assistants: string[]; own: number | null }>(
      options.empty
        ? []
        : [
            [
              ironwood,
              { name: 'Ironwood Vale', assistants: ['forge', 'importer', 'oracle'], own: 12 },
            ],
            [campaignId, { name: 'The Sunken Coast', assistants: ['oracle'], own: null }],
          ],
    ),
    month(): Json {
      const charged = log.filter((e) => e.type === 'request')
      const sum = (rows: Json[]) => rows.reduce((acc, e) => acc + Number(e.cost_usd), 0)
      const assistants = [...new Set(charged.map((e) => String(e.assistant)))].sort()
      const health = charged.filter((e) => e.assistant === 'health')
      const spentIn = (id: string) => charged.filter((e) => e.campaign_id === id)
      const ids = new Set([
        ...this.access.keys(),
        ...(charged.map((e) => e.campaign_id).filter(Boolean) as string[]),
      ])
      const names: Record<string, string> = {
        [ironwood]: 'Ironwood Vale',
        [campaignId]: 'The Sunken Coast',
      }
      return {
        month_start: start.toISOString(),
        month_end: end.toISOString(),
        current: true,
        ...this.budget,
        tiers: ['deep', 'fast', 'standard'],
        spent_usd: sum(charged),
        held_usd: sum(charged.filter((e) => e.state === 'reserved')),
        requests: charged.length,
        failures: charged.filter((e) => e.state === 'failed').length,
        refusals: log
          .filter((e) => e.type === 'refusal')
          .reduce((acc, e) => acc + Number(e.count), 0),
        by_assistant: assistants.map((assistant) => {
          const rows = charged.filter((e) => e.assistant === assistant)
          return {
            assistant,
            requests: rows.length,
            spent_usd: sum(rows),
            held_usd: sum(rows.filter((e) => e.state === 'reserved')),
          }
        }),
        campaigns: [...ids]
          .map((id) => {
            const access = this.access.get(id)
            return {
              campaign_id: id,
              name: access?.name ?? names[id] ?? 'Campaign',
              assistants: access?.assistants ?? [],
              own_cap_usd: access?.own ?? null,
              cap_usd: access?.own ?? this.budget.campaign_cap_usd,
              granted_at: access ? start.toISOString() : null,
              spent_usd: sum(spentIn(id)),
              requests: spentIn(id).length,
            }
          })
          .sort((a, b) => a.name.localeCompare(b.name)),
        library: { requests: 0, spent_usd: 0 },
        last_check: health[0]
          ? {
              at: health[0].at,
              state: health[0].state,
              error: health[0].error,
              cost_usd: health[0].cost_usd,
              seconds: 2.4,
            }
          : null,
      }
    },
  }
}

export type AiAdminState = ReturnType<typeof aiAdminState>

/** Answers the IA tab's RPCs from the state; returns false for any other admin method. */
export function answerAi(state: AiAdminState, method: string, body: Json): unknown | undefined {
  switch (method) {
    case 'admin_ai_month':
      return body.p_month
        ? {
            ...state.month(),
            current: false,
            spent_usd: 0,
            by_assistant: [],
            requests: 0,
            failures: 0,
            refusals: 0,
            held_usd: 0,
            campaigns: [],
            last_check: null,
          }
        : state.month()
    case 'admin_ai_log':
      return body.p_month ? [] : state.log
    case 'admin_ai_set_access': {
      const id = String(body.p_campaign)
      const list = (body.p_assistants as string[]) ?? []
      if (!list.length) state.access.delete(id)
      else
        state.access.set(id, {
          name: id === campaignId ? 'The Sunken Coast' : 'Ironwood Vale',
          assistants: list,
          own: (body.p_monthly_cap_usd as number | null) ?? null,
        })
      return { campaign_id: id, assistants: list }
    }
    case 'admin_ai_set_budget':
      if (state.budget.enabled !== body.p_enabled) {
        state.budget.enabled_changed_at = new Date().toISOString()
        state.budget.enabled_changed_by = 'admin'
      }
      Object.assign(state.budget, {
        enabled: body.p_enabled,
        monthly_cap_usd: body.p_monthly_cap_usd,
        campaign_cap_usd: body.p_campaign_cap_usd,
        player_oracle_cap_usd: body.p_player_oracle_cap_usd,
        requests_per_minute: body.p_requests_per_minute,
      })
      return state.month()
    case 'admin_ai_set_credit':
      state.budget.provider_credit_usd = (body.p_credit_usd as number | null) ?? null
      return { provider_credit_usd: state.budget.provider_credit_usd }
  }
  return undefined
}

/** The server function for the connection check: a health request settles or is refused. */
export async function installAiHealth(
  page: Page,
  state: AiAdminState,
  result: 'ok' | 'fail' = 'ok',
) {
  const requests: Json[] = []
  await page.route(/\/functions\/v1\/ai(-pre)?$/, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204 })
    const body = route.request().postDataJSON() as Json
    requests.push(body)
    if (result === 'fail')
      return route.fulfill({ status: 503, json: { code: 'provider_unavailable' } })
    state.log.unshift({
      ...state.log.find((e) => e.assistant === 'health'),
      id: crypto.randomUUID(),
      at: new Date().toISOString(),
      settled_at: new Date(Date.now() + 1200).toISOString(),
    })
    await route.fulfill({
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
      body: `event: done\ndata: ${JSON.stringify({ result: { ok: true }, costUsd: 0.0004 })}\n\n`,
    })
  })
  return requests
}
