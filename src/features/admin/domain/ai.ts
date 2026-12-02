import { z } from 'zod'

/** RYT-196: what the IA tab reads from admin_ai_month and admin_ai_log, and the sums it shows. */
const usd = z.coerce.number()
const optionalUsd = z.coerce.number().nullable()

export const aiAssistants = ['forge', 'importer', 'oracle'] as const
export type AiAssistantName = (typeof aiAssistants)[number]
export type AiLoggedAssistant = AiAssistantName | 'health'

export const aiMonthSchema = z.object({
  month_start: z.string(),
  month_end: z.string(),
  current: z.boolean(),
  enabled: z.boolean(),
  enabled_changed_at: z.string().nullable(),
  enabled_changed_by: z.string().nullable(),
  monthly_cap_usd: usd,
  campaign_cap_usd: usd,
  player_oracle_cap_usd: usd,
  requests_per_minute: z.number().int(),
  provider_credit_usd: optionalUsd,
  tiers: z.array(z.string()),
  spent_usd: usd,
  held_usd: usd,
  requests: z.number().int(),
  failures: z.number().int(),
  refusals: z.coerce.number().int(),
  by_assistant: z.array(
    z.object({
      assistant: z.enum(['health', 'forge', 'importer', 'oracle']),
      requests: z.number().int(),
      spent_usd: usd,
      held_usd: usd,
    }),
  ),
  campaigns: z.array(
    z.object({
      campaign_id: z.uuid(),
      name: z.string(),
      assistants: z.array(z.enum(aiAssistants)),
      own_cap_usd: optionalUsd,
      cap_usd: usd,
      granted_at: z.string().nullable(),
      spent_usd: usd,
      requests: z.number().int(),
    }),
  ),
  library: z.object({ requests: z.number().int(), spent_usd: usd }),
  last_check: z
    .object({
      at: z.string(),
      state: z.enum(['reserved', 'settled', 'failed', 'expired']),
      error: z.string().nullable(),
      cost_usd: usd,
      seconds: z.coerce.number().nullable(),
    })
    .nullable(),
})
export type AiMonth = z.infer<typeof aiMonthSchema>
export type AiCampaign = AiMonth['campaigns'][number]

export const aiLogEntrySchema = z.object({
  id: z.uuid(),
  type: z.enum(['request', 'refusal']),
  at: z.string(),
  settled_at: z.string().nullable(),
  assistant: z.enum(['health', 'forge', 'importer', 'oracle']),
  role: z.enum(['admin', 'dm', 'player']).nullable(),
  state: z.enum(['reserved', 'settled', 'failed', 'expired', 'refused']),
  mode: z.enum(['stream', 'batch']).nullable(),
  kind: z.string().nullable(),
  cost_usd: usd,
  input_tokens: z.number().int(),
  output_tokens: z.number().int(),
  cache_read_tokens: z.number().int(),
  cache_write_tokens: z.number().int(),
  error: z.string().nullable(),
  reason: z.string().nullable(),
  count: z.number().int(),
  campaign_id: z.uuid().nullable(),
  campaign: z.string().nullable(),
  user_id: z.uuid().nullable(),
  user: z.string().nullable(),
  email: z.string().nullable(),
})
export type AiLogEntry = z.infer<typeof aiLogEntrySchema>

export type AiLimits = {
  enabled: boolean
  monthlyCap: number
  campaignCap: number
  playerOracleCap: number
  requestsPerMinute: number
}

/** The first day of a month as the RPCs take it (YYYY-MM-01). */
export const monthKey = (iso: string) => iso.slice(0, 7) + '-01'

/** The current month and the eleven before it, newest first, as YYYY-MM-01 (UTC). */
export function recentMonths(now: Date, count = 12) {
  return Array.from({ length: count }, (_, back) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1))
    return date.toISOString().slice(0, 10)
  })
}

/**
 * Where the month ends at the pace so far. Null for a past month and during its first two days,
 * when one session would swing the figure.
 */
export function projection(
  month: Pick<AiMonth, 'current' | 'spent_usd' | 'month_start' | 'month_end'>,
  now: Date,
) {
  if (!month.current) return null
  const start = Date.parse(month.month_start)
  const end = Date.parse(month.month_end)
  const elapsed = now.getTime() - start
  if (elapsed < 2 * 24 * 60 * 60 * 1000) return null
  return (month.spent_usd * (end - start)) / elapsed
}

export type SpendLevel = 'ok' | 'near' | 'over'
/** P10 A: a warning from 80 percent of the cap, another at the cap. */
export function spendLevel(spent: number, cap: number): SpendLevel {
  if (cap <= 0) return spent > 0 ? 'over' : 'ok'
  if (spent >= cap) return 'over'
  return spent >= cap * 0.8 ? 'near' : 'ok'
}

/**
 * The month strip: each assistant's charged spend, then the open reservations as one segment,
 * scaled to the cap (or to the spend, once it passed the cap).
 */
export function stripSegments(
  month: Pick<AiMonth, 'by_assistant' | 'monthly_cap_usd' | 'spent_usd'>,
) {
  const scale = Math.max(month.monthly_cap_usd, month.spent_usd, 0.000001)
  const order: AiLoggedAssistant[] = ['forge', 'importer', 'oracle', 'health']
  const segments: { key: AiLoggedAssistant | 'held'; usd: number; share: number }[] = []
  for (const assistant of order) {
    const row = month.by_assistant.find((r) => r.assistant === assistant)
    if (row) segments.push({ key: assistant, usd: row.spent_usd - row.held_usd, share: 0 })
  }
  const held = month.by_assistant.reduce((sum, row) => sum + row.held_usd, 0)
  segments.push({ key: 'held', usd: held, share: 0 })
  return segments
    .filter((segment) => segment.usd > 0)
    .map((segment) => ({ ...segment, share: segment.usd / scale }))
}

/** Spend per account in a campaign for the month, largest first. */
export function spendByMember(log: AiLogEntry[], campaignId: string) {
  const people = new Map<
    string,
    { user: string; role: AiLogEntry['role']; usd: number; requests: number }
  >()
  for (const entry of log) {
    if (entry.campaign_id !== campaignId || entry.type !== 'request') continue
    const key = entry.user_id ?? 'unknown'
    const row = people.get(key) ?? { user: entry.user ?? '', role: entry.role, usd: 0, requests: 0 }
    row.usd += entry.cost_usd
    row.requests += 1
    people.set(key, row)
  }
  return [...people.values()].sort((a, b) => b.usd - a.usd)
}

export type LogFilter = {
  failures: boolean
  campaignId: string | null
  assistant: AiLoggedAssistant | null
}
export const failed = (entry: AiLogEntry) =>
  entry.type === 'refusal' || entry.state === 'failed' || entry.state === 'expired'

export function filterLog(log: AiLogEntry[], filter: LogFilter) {
  return log.filter(
    (entry) =>
      (!filter.failures || failed(entry)) &&
      (!filter.campaignId || entry.campaign_id === filter.campaignId) &&
      (!filter.assistant || entry.assistant === filter.assistant),
  )
}

/** The reader's own calendar day of an instant, as the log groups and labels it. */
const localDay = (iso: string) => {
  const date = new Date(iso)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

/** Entries grouped by the reader's day, newest first, matching the local times shown. */
export function byDay(log: AiLogEntry[]) {
  const days: { day: string; entries: AiLogEntry[] }[] = []
  for (const entry of log) {
    const day = localDay(entry.at)
    const last = days.at(-1)
    if (last?.day === day) last.entries.push(entry)
    else days.push({ day, entries: [entry] })
  }
  return days
}

const csvCell = (value: unknown) => {
  const text = value === null || value === undefined ? '' : String(value)
  // A leading formula character would run in a spreadsheet; quote it as text.
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return /[",\n\r;]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

/** P13 A: the month's log as CSV. No prompt text exists to include. */
export function logCsv(log: AiLogEntry[]) {
  const header = [
    'at',
    'type',
    'assistant',
    'state',
    'reason_or_error',
    'count',
    'cost_usd',
    'input_tokens',
    'output_tokens',
    'cache_read_tokens',
    'cache_write_tokens',
    'campaign',
    'user',
    'email',
    'role',
  ]
  const rows = log.map((e) => [
    e.at,
    e.type,
    e.assistant,
    e.state,
    e.reason ?? e.error ?? '',
    e.count,
    e.cost_usd.toFixed(6),
    e.input_tokens,
    e.output_tokens,
    e.cache_read_tokens,
    e.cache_write_tokens,
    e.campaign ?? '',
    e.user ?? '',
    e.email ?? '',
    e.role ?? '',
  ])
  return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n'
}

/** Error and refusal codes the tab explains in words; anything else reads as a generic failure. */
export const knownAiCodes = [
  'forbidden',
  'ai_disabled',
  'ai_rate',
  'ai_budget',
  'ai_unconfigured',
  'provider_error',
  'provider_unavailable',
  'bad_output',
  'too_long',
  'refused',
  'stopped',
  'missing',
  'errored',
  'canceled',
  'expired',
] as const
export type KnownAiCode = (typeof knownAiCodes)[number]
export const aiCode = (code: string | null): KnownAiCode | 'other' =>
  (knownAiCodes as readonly string[]).includes(code ?? '') ? (code as KnownAiCode) : 'other'
