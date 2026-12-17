// RYT-233 (ADR 067): a real MCP client for probing Rytta's MCP server end to end (OAuth with dynamic
// registration and PKCE, then tools). Tokens stay in this process's memory and are never printed.
//
//   node scripts/mcp-probe.mjs [server-url] [--consent http://localhost:5173] [--calls calls.json]
//
// The default server is the PRE function. Supabase Auth sends the browser to the production consent
// page; with --consent the script prints the same page on that origin, which records the connection
// in PRE. `calls.json` is an array of { "name": "...", "arguments": { ... } }; each result is printed.
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import {
  Client,
  StreamableHTTPClientTransport,
  UnauthorizedError,
} from '@modelcontextprotocol/client'

const args = process.argv.slice(2)
const flag = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args.splice(i, 2)[1] : undefined
}
const consentOrigin = flag('--consent')
const callsFile = flag('--calls')
const server = new URL(args[0] ?? 'https://ekscdsmniukuxqjixapu.supabase.co/functions/v1/mcp-pre')
const port = 43111
const redirectUrl = `http://127.0.0.1:${port}/callback`

const store = { client: undefined, tokens: undefined, verifier: '', state: crypto.randomUUID() }
const provider = {
  get redirectUrl() {
    return redirectUrl
  },
  clientMetadata: {
    client_name: 'Rytta probe',
    redirect_uris: [redirectUrl],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  },
  state: () => store.state,
  clientInformation: () => store.client,
  saveClientInformation: (info) => {
    store.client = info
  },
  tokens: () => store.tokens,
  saveTokens: (tokens) => {
    store.tokens = tokens
  },
  saveCodeVerifier: (verifier) => {
    store.verifier = verifier
  },
  codeVerifier: () => store.verifier,
  redirectToAuthorization: (url) => {
    console.log('\nOpen this address while signed in to Rytta:\n' + url.toString())
    if (consentOrigin)
      console.log(
        `\nSupabase will send you to https://rytta.app/oauth/consent?authorization_id=…\n` +
          `For PRE, open the same path on ${consentOrigin} instead (keep the authorization_id).`,
      )
  },
}

function waitForCallback() {
  return new Promise((resolve, reject) => {
    const http = createServer((req, res) => {
      const url = new URL(req.url ?? '/', redirectUrl)
      if (url.pathname !== '/callback') {
        res.writeHead(404).end()
        return
      }
      res
        .writeHead(200, { 'content-type': 'text/plain' })
        .end('Rytta probe: you can close this tab.')
      http.close()
      if (url.searchParams.get('state') !== store.state) reject(new Error('state mismatch'))
      else if (url.searchParams.get('error')) reject(new Error('authorization denied'))
      else resolve(url.searchParams)
    })
    http.listen(port, '127.0.0.1')
  })
}

async function connect() {
  const client = new Client({ name: 'rytta-probe', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(server, { authProvider: provider }))
  return client
}

let client
try {
  client = await connect()
} catch (error) {
  if (!(error instanceof UnauthorizedError)) throw error
  const params = await waitForCallback()
  const transport = new StreamableHTTPClientTransport(server, { authProvider: provider })
  await transport.finishAuth(params)
  client = await connect()
}

const { tools } = await client.listTools()
console.log('\nTools:', tools.map((t) => t.name).join(', '))
const calls = callsFile
  ? JSON.parse(readFileSync(callsFile, 'utf8'))
  : [{ name: 'my_campaigns', arguments: {} }]
for (const call of calls) {
  const started = Date.now()
  const result = await client.callTool(call)
  const text = result.content?.map((c) => c.text ?? '').join('') ?? ''
  console.log(
    `\n${call.name} (${Date.now() - started} ms, ${text.length} chars${result.isError ? ', error' : ''}):\n` +
      text.slice(0, 2000),
  )
}
await client.close()
