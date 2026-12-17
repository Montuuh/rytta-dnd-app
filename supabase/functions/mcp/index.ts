// Production MCP server: schema public (ADR 067). Reached at https://mcp.rytta.app.
import { serveMcp } from '../_shared/mcp/serve.ts'

serveMcp('public', 'mcp')
