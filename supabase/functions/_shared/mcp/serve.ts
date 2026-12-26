// Deno entry of the MCP server (RYT-233, ADR 067). One deployment per schema: `mcp` serves public,
// `mcp-pre` serves pre. Stateless Streamable HTTP: a fresh server per request.
//
// Every request: refuse browser origins (DNS rebinding), verify the OAuth access token against the
// project's signing keys (ES256), refuse tokens that are not OAuth tokens, then call the database
// with that token plus the server key, so RLS and the role-aware functions decide everything and
// the database's guard lets the token through only from here.
import { createMcpHandler } from '@modelcontextprotocol/server'
import { createClient } from 'npm:@supabase/supabase-js@2.119.2'
import { createRemoteJWKSet, jwtVerify } from 'npm:jose@6.3.1'
import type { Db } from '../ai/tools.ts'
import { catalog, coreTools, visibleTools } from './catalog.ts'
import {
  MAX_BODY_BYTES,
  bearer,
  metadataPath,
  oauthClient,
  originAllowed,
  protectedResourceMetadata,
  unauthorized,
  ToolError,
  type BeginResult,
  type Schema,
} from './core.ts'
import { boundedBytes, defaultFileHosts, downloadPicture, type Media } from './pictures.ts'
import { GateError, buildServer, type Gate } from './server.ts'

const env = (name: string) => Deno.env.get(name) ?? ''

/** The project's secret key: the new keys first, the legacy service key otherwise. */
function serviceKey(): string {
  try {
    const keys = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}') as Record<string, string>
    const key = keys.default ?? Object.values(keys)[0]
    if (key) return key
  } catch {
    // fall through to the legacy key
  }
  return env('SUPABASE_SERVICE_ROLE_KEY')
}

function anonKey(): string {
  const legacy = env('SUPABASE_ANON_KEY')
  if (legacy) return legacy
  try {
    const keys = JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}') as Record<string, string>
    return keys.default ?? Object.values(keys)[0] ?? ''
  } catch {
    return ''
  }
}

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('')

let serverKeyPromise: Promise<string> | null = null
let serverKeyAt = 0
/** The database forgets a key not registered for 7 days; register again every day. */
const REGISTER_EVERY_MS = 24 * 60 * 60 * 1000

/**
 * The server key the database guard accepts. It is derived from the function's own service key, so
 * no secret is stored or copied anywhere, and its SHA-256 is registered once per instance. The
 * service key does nothing else here: campaign data is always read and written with the member's
 * token.
 */
function serverKey(url: string): Promise<string> {
  if (serverKeyPromise && Date.now() - serverKeyAt > REGISTER_EVERY_MS) serverKeyPromise = null
  serverKeyPromise ??= (async () => {
    serverKeyAt = Date.now()
    const secret = serviceKey()
    if (!secret) throw new Error('mcp_unconfigured')
    const encoder = new TextEncoder()
    const hmac = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    )
    const key = hex(await crypto.subtle.sign('HMAC', hmac, encoder.encode('rytta-mcp-server-v1')))
    const hash = hex(await crypto.subtle.digest('SHA-256', encoder.encode(key)))
    const admin = createClient(url, secret, {
      db: { schema: 'public' },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { error } = await admin.rpc('mcp_register_server_key', { key_hash: hash })
    if (error) throw new Error('mcp_unconfigured')
    return key
  })().catch((error) => {
    serverKeyPromise = null
    throw error
  })
  return serverKeyPromise
}

/**
 * The member's own database view, marked as coming from the MCP server, and, once the gate opened
 * a call, naming it: the database accepts the server's requests only inside an open call.
 */
function memberClient(url: string, token: string, schema: Schema, key: string, action?: string) {
  const headers: Record<string, string> = { Authorization: `Bearer ${token}`, 'x-rytta-mcp': key }
  if (action) headers['x-rytta-mcp-action'] = action
  return createClient(url, anonKey(), {
    db: { schema },
    global: { headers },
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

type MemberClient = ReturnType<typeof memberClient>

function memberDb(client: MemberClient, user: string): Db {
  return {
    user,
    async rpc(name, args) {
      const { data, error } = await client.rpc(name, args)
      if (error) throw new Error(error.message)
      return data
    },
    async select(table, columns, filters, limit = 200) {
      let query = client.from(table).select(columns).limit(limit)
      for (const [column, value] of Object.entries(filters)) query = query.eq(column, value)
      const { data, error } = await query
      if (error) throw new Error(error.message)
      return (data ?? []) as unknown as Record<string, unknown>[]
    },
  }
}

function memberGate(client: MemberClient, forCall: (action: string) => MemberClient): Gate {
  return {
    async begin(tool, toolset, campaign, write, target) {
      const { data, error } = await client.rpc('mcp_begin', {
        tool,
        toolset,
        target_campaign: campaign,
        is_write: write,
        target,
      })
      if (error) {
        if (error.message.includes('Connection not set up')) throw new GateError('not_set_up')
        if (error.message.includes('Connection revoked')) throw new GateError('revoked')
        throw new GateError('forbidden')
      }
      return data as BeginResult
    },
    async finish(action, outcome, target) {
      await forCall(action).rpc('mcp_finish', {
        target_action: action,
        final_outcome: outcome,
        target,
      })
    },
  }
}

/** RYT-242: the media Worker that stores and signs pictures, and Rytta's public media host. */
const mediaWorker = 'https://files.rytta.app'
const publicMediaHost = 'https://media.rytta.app/'

/**
 * The media Worker as the member, inside one open call: the same headers the database accepts
 * from this server (the member's token, the server key and the call), which the Worker passes on.
 * Pictures run in production only: PRE's calls are logged where the media schema does not look.
 */
function memberMedia(token: string, key: string, action: string): Media {
  const headers = {
    Authorization: `Bearer ${token}`,
    'x-rytta-mcp': key,
    'x-rytta-mcp-action': action,
  }
  const hosts = env('MCP_FILE_HOSTS')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean)
  const encode = (path: string) => path.split('/').map(encodeURIComponent).join('/')
  return {
    environment: 'public',
    download: (file) =>
      downloadPicture(file, fetch, hosts.length ? hosts : defaultFileHosts, (line) =>
        console.log(line),
      ),
    async upload(bucket, path, bytes) {
      const response = await fetch(`${mediaWorker}/storage/v1/object/${bucket}/${encode(path)}`, {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'image/webp',
          'Content-Length': String(bytes.byteLength),
        },
        body: bytes,
      }).catch(() => null)
      if (!response?.ok) {
        await response?.body?.cancel()
        throw new ToolError(
          response?.status === 403
            ? 'Rytta refused to store the picture: no permission, or the campaign is out of storage.'
            : 'The picture could not be stored. Try again.',
        )
      }
      await response.body?.cancel()
    },
    async forget(bucket, path) {
      const response = await fetch(`${mediaWorker}/storage/v1/object/${bucket}`, {
        method: 'DELETE',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: [path] }),
      }).catch(() => null)
      await response?.body?.cancel()
    },
    async sign(bucket, path) {
      const response = await fetch(
        `${mediaWorker}/storage/v1/object/sign/${bucket}/${encode(path)}`,
        {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ expiresIn: 3600 }),
        },
      ).catch(() => null)
      if (!response?.ok) {
        await response?.body?.cancel()
        return null
      }
      const body = (await response.json().catch(() => null)) as { signedURL?: unknown } | null
      return typeof body?.signedURL === 'string' && body.signedURL.startsWith('/object/sign/')
        ? `${mediaWorker}/storage/v1${body.signedURL}`
        : null
    },
    async read(link) {
      if (
        !link.startsWith(`${mediaWorker}/storage/v1/object/sign/`) &&
        !link.startsWith(publicMediaHost)
      )
        return null
      const response = await fetch(link, { redirect: 'error' }).catch(() => null)
      if (!response?.ok) {
        await response?.body?.cancel()
        return null
      }
      return boundedBytes(response, 5 * 1024 * 1024)
    },
  }
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  })

/** Reads at most `limit` bytes of a body; null when it is larger. */
async function boundedText(req: Request, limit: number): Promise<string | null> {
  if (!req.body) return ''
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let offset = 0
  for (const chunk of chunks) {
    all.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(all)
}

export function serveMcp(schema: Schema, functionName: 'mcp' | 'mcp-pre') {
  const url = env('SUPABASE_URL').replace(/\/$/, '')
  const issuer = `${url}/auth/v1`
  const jwks = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`))

  Deno.serve(async (req) => {
    // The public address proxies here and says so; anything else is the function's own URL.
    const resource =
      schema === 'public' && req.headers.get('x-mcp-public-host') === 'mcp.rytta.app'
        ? 'https://mcp.rytta.app'
        : `${url}/functions/v1/${functionName}`
    if (!originAllowed(schema, req.headers.get('origin')))
      return json(403, { error: 'origin_not_allowed' })
    const path = new URL(req.url).pathname
    if (req.method === 'GET' && path.endsWith(metadataPath))
      return json(200, protectedResourceMetadata(resource, url))
    if (req.method !== 'POST') return json(405, { error: 'method_not_allowed' })

    const token = bearer(req)
    if (!token) return unauthorized(resource, 'invalid_request')
    let user: string
    let client: string | null
    let expires: number | undefined
    try {
      const { payload } = await jwtVerify(token, jwks, {
        issuer,
        audience: 'authenticated',
        algorithms: ['ES256', 'RS256'],
        requiredClaims: ['sub', 'exp'],
      })
      if (payload.role !== 'authenticated' || payload.is_anonymous === true)
        return unauthorized(resource)
      client = oauthClient(payload as Record<string, unknown>)
      user = typeof payload.sub === 'string' ? payload.sub : ''
      expires = payload.exp
    } catch {
      return unauthorized(resource)
    }
    // Only OAuth tokens: a session of Rytta itself is never accepted here.
    if (!client || !user) return unauthorized(resource)

    if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY_BYTES)
      return json(413, { error: 'too_large' })
    const raw = await boundedText(req, MAX_BODY_BYTES)
    if (raw === null) return json(413, { error: 'too_large' })
    let body: unknown
    try {
      body = JSON.parse(raw)
    } catch {
      return json(400, { error: 'invalid_json' })
    }
    if (Array.isArray(body)) return json(400, { error: 'batch_not_supported' })

    let key: string
    try {
      key = await serverKey(url)
    } catch {
      return json(503, { error: 'unavailable' })
    }
    const member = memberClient(url, token, schema, key)
    const forCall = (action: string) => memberClient(url, token, schema, key, action)
    const gate = memberGate(member, forCall)
    const dbFor = (action: string) => memberDb(forCall(action), user)
    const mediaFor =
      schema === 'public' ? (action: string) => memberMedia(token, key, action) : undefined

    // Listing asks the gate once, so the list shows only what this connection may use.
    let listed = catalog
    const method =
      body && typeof body === 'object' ? (body as Record<string, unknown>).method : undefined
    if (method === 'tools/list') {
      try {
        const context = await gate.begin('list_tools', 'core', null, false, null)
        listed =
          context.status === 'ok'
            ? visibleTools(catalog, context.toolsets, context.campaigns)
            : coreTools
      } catch (error) {
        if (error instanceof GateError && error.reason === 'revoked') return unauthorized(resource)
        listed = coreTools
      }
    }

    const handler = createMcpHandler(() => buildServer({ listed, gate, dbFor, mediaFor }), {
      responseMode: 'json',
      maxRequestBodySize: MAX_BODY_BYTES,
      onerror: () => {},
      logger: { debug() {}, warn() {} },
    })
    return handler.fetch(
      new Request(req.url, { method: 'POST', headers: req.headers, body: raw }),
      { authInfo: { token, clientId: client, scopes: [], expiresAt: expires } },
    )
  })
}
