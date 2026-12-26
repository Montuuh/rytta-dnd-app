// RYT-233 (ADR 067): one MCP server instance per HTTP request. Every tool call passes the gate
// first (`mcp_begin`: grant, connection, campaign, role, the DM's switch, toolset and rate) and
// reports how it ended (`mcp_finish`). Runtime-free: the Deno entry passes the gate and database.
import { McpServer } from '@modelcontextprotocol/server'
import type { Db } from '../ai/tools.ts'
import type { ToolDefinition } from './catalog.ts'
import { ToolError, envelope, failure, instructions, refusal, type BeginResult } from './core.ts'
import { PictureResult, type Media } from './pictures.ts'

/** Why the gate refused before reaching the connection's own checks. */
export class GateError extends Error {
  readonly reason: 'not_set_up' | 'revoked' | 'forbidden'
  constructor(reason: 'not_set_up' | 'revoked' | 'forbidden') {
    super(reason)
    this.reason = reason
  }
}

export interface Gate {
  begin(
    tool: string,
    toolset: string,
    campaign: string | null,
    write: boolean,
    target: string | null,
  ): Promise<BeginResult>
  finish(action: string, outcome: 'ok' | 'error' | 'pending', target: string | null): Promise<void>
}

const text = (body: string, isError = false) => ({
  content: [{ type: 'text' as const, text: body }],
  ...(isError ? { isError: true } : {}),
})

export const SERVER_VERSION = '1.0.0'

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Ids in lower case, as the database stores and compares them, at any depth of the arguments. */
export function lowerIds(value: unknown): unknown {
  if (typeof value === 'string') return uuidPattern.test(value) ? value.toLowerCase() : value
  if (Array.isArray(value)) return value.map(lowerIds)
  if (value && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, lowerIds(v)]))
  return value
}

/**
 * The MCP server for one request, with `listed` as the tools it offers. `dbFor` gives the member's
 * database for one open call: the database lets the server in only inside a call its gate opened.
 */
export function buildServer(options: {
  listed: ToolDefinition[]
  gate: Gate
  dbFor: (action: string) => Db
  /** RYT-242: the media Worker as the member for one open call; absent where pictures are off. */
  mediaFor?: (action: string) => Media
}) {
  const server = new McpServer({ name: 'rytta', version: SERVER_VERSION }, { instructions })
  for (const tool of options.listed) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.input,
        annotations: {
          readOnlyHint: !tool.write,
          destructiveHint: tool.sensitive === true,
          idempotentHint: !tool.write,
          openWorldHint: false,
        },
        ...(tool.fileParams ? { _meta: { 'openai/fileParams': tool.fileParams } } : {}),
      },
      async (input: Record<string, unknown>) => {
        const args = lowerIds(input ?? {}) as Record<string, unknown>
        const campaign = typeof args.campaign_id === 'string' ? args.campaign_id : null
        const target = tool.target?.(args) ?? null
        let gate: BeginResult
        try {
          gate = await options.gate.begin(tool.name, tool.toolset, campaign, tool.write, target)
        } catch (error) {
          const reason = error instanceof GateError ? error.reason : 'forbidden'
          return text(reason === 'forbidden' ? 'Not available.' : refusal(reason), true)
        }
        if (gate.status !== 'ok') return text(refusal(gate.status), true)
        try {
          const result = await tool.run(
            {
              db: options.dbFor(gate.action),
              campaigns: gate.campaigns,
              action: gate.action,
              media: options.mediaFor?.(gate.action),
            },
            args,
          )
          const data = result instanceof PictureResult ? result.data : result
          // A queued change already closed its call as pending (mcp_queue); finishing it again
          // would be refused, as the call is no longer open.
          if (!isQueued(data)) await options.gate.finish(gate.action, 'ok', target).catch(() => {})
          if (result instanceof PictureResult && result.image)
            return {
              content: [
                { type: 'text' as const, text: envelope(data) },
                {
                  type: 'image' as const,
                  data: result.image.data,
                  mimeType: result.image.mimeType,
                },
              ],
            }
          return text(envelope(data))
        } catch (error) {
          await options.gate.finish(gate.action, 'error', target).catch(() => {})
          if (error instanceof ToolError) return text(error.message, true)
          return text(failure(error instanceof Error ? error.message : undefined), true)
        }
      },
    )
  }
  return server
}

/** A tool result that recorded a pending change for the member to approve (pending.ts). */
function isQueued(data: unknown): boolean {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as { status?: unknown }).status === 'waiting_for_approval'
  )
}
