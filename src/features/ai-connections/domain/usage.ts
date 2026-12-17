import { z } from 'zod'

/** RYT-237: calls of members' AI per tool and campaign, counts only (super admins). */
export const usageRowSchema = z.object({
  tool: z.string(),
  toolset: z.string(),
  campaign_id: z.uuid().nullable(),
  campaign_name: z.string(),
  calls: z.number().int(),
  ok: z.number().int(),
  pending: z.number().int(),
  refused: z.number().int(),
  rate_limited: z.number().int(),
  errors: z.number().int(),
  last_at: z.string(),
})
export type UsageRow = z.infer<typeof usageRowSchema>

export const usageSchema = z.object({
  since: z.string(),
  members: z.number().int(),
  connections: z.number().int(),
  rows: z.array(usageRowSchema),
})
export type Usage = z.infer<typeof usageSchema>

/** Calls per tool across campaigns, most used first. */
export function byTool(rows: UsageRow[]) {
  const tools = new Map<string, { tool: string; calls: number; campaigns: number }>()
  for (const row of rows) {
    const entry = tools.get(row.tool) ?? { tool: row.tool, calls: 0, campaigns: 0 }
    entry.calls += row.calls
    entry.campaigns += 1
    tools.set(row.tool, entry)
  }
  return [...tools.values()].sort((a, b) => b.calls - a.calls || a.tool.localeCompare(b.tool))
}
