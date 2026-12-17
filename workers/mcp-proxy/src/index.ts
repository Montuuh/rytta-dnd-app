// RYT-233 (ADR 067): forwards https://mcp.rytta.app to the MCP Edge Function. Paths and queries are
// kept below the function; cookies never travel. The function checks the token, the origin and
// everything else.
export interface Env {
  TARGET: string
}

/** The function URL for a request to the public address. */
export function forwardUrl(target: string, request: string): string {
  const url = new URL(request)
  return `${target.replace(/\/$/, '')}${url.pathname === '/' ? '' : url.pathname}${url.search}`
}

/** The headers sent on: the client's own, without cookies, plus the public host marker. */
export function forwardHeaders(source: Headers): Headers {
  const headers = new Headers(source)
  headers.delete('cookie')
  headers.delete('host')
  headers.set('x-mcp-public-host', 'mcp.rytta.app')
  return headers
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const method = request.method.toUpperCase()
    if (!['GET', 'POST', 'DELETE', 'OPTIONS'].includes(method))
      return new Response('Method not allowed', { status: 405 })
    const response = await fetch(forwardUrl(env.TARGET, request.url), {
      method,
      headers: forwardHeaders(request.headers),
      body: method === 'GET' || method === 'OPTIONS' ? undefined : request.body,
      redirect: 'manual',
    })
    const headers = new Headers(response.headers)
    headers.delete('set-cookie')
    return new Response(response.body, { status: response.status, headers })
  },
}
