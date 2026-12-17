import { describe, expect, it } from 'vitest'
import { forwardHeaders, forwardUrl } from '../../workers/mcp-proxy/src/index.ts'

// RYT-233: https://mcp.rytta.app forwards to the MCP Edge Function and marks the public host.
const target = 'https://ref.supabase.co/functions/v1/mcp'

describe('MCP proxy (RYT-233)', () => {
  it('keeps the path and query below the function', () => {
    expect(forwardUrl(target, 'https://mcp.rytta.app/')).toBe(target)
    expect(forwardUrl(target, 'https://mcp.rytta.app/.well-known/oauth-protected-resource')).toBe(
      `${target}/.well-known/oauth-protected-resource`,
    )
    expect(forwardUrl(`${target}/`, 'https://mcp.rytta.app/mcp?x=1')).toBe(`${target}/mcp?x=1`)
  })

  it('drops cookies and marks the public host', () => {
    const headers = forwardHeaders(
      new Headers({ cookie: 'a=b', authorization: 'Bearer t', 'x-mcp-public-host': 'evil' }),
    )
    expect(headers.get('cookie')).toBeNull()
    expect(headers.get('authorization')).toBe('Bearer t')
    expect(headers.get('x-mcp-public-host')).toBe('mcp.rytta.app')
  })
})
