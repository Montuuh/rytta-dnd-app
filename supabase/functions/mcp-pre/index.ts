// PRE MCP server: schema pre (ADR 067). For local development and probes only.
import { serveMcp } from '../_shared/mcp/serve.ts'

serveMcp('pre', 'mcp-pre')
