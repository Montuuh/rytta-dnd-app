/**
 * RYT-276: which answers of the server are a failure. The database says no on purpose with four codes
 * (a rule of the game, something that is gone, a value, a permission), and a session that ended is not
 * a failure either. Anything else is: a statement that took too long, a constraint, a missing function.
 */
const onPurpose = new Set(['P0001', 'P0002', '22023', '42501', '40001', 'PGRST116'])

/**
 * What the database says of itself, for the classes whose text is of the schema (a constraint, a column, a
 * function that is not there). It quotes names there; from the first thing that is not one, nothing goes on.
 * The rest (a value it could not read, a statement that took too long) is its code alone.
 */
function ofTheSchema(code: string, message: unknown): string {
  if (typeof message !== 'string' || !/^(23|42|PGRST2)/.test(code)) return code
  const parts = message.slice(0, 600).split('"')
  const kept: string[] = []
  for (const [at, part] of parts.entries()) {
    if (
      at % 2 === 1 ? !/^[a-z_][a-z0-9_.]{0,62}$/.test(part) : !/^[A-Za-z0-9_ ,.:()-]*$/.test(part)
    )
      break
    kept.push(part)
  }
  const said = kept.join('"').replace(/\s+/g, ' ').trim()
  return said ? `${code}: ${said}`.slice(0, 300) : code
}

export type ServerFailure = { operation: string; code: string; error: string }

/** `rpc/buy_item`, `table/characters`, `functions/ai`: never an id, a filter or a file name. */
export function operationOf(address: string): string | null {
  let path: string
  try {
    path = new URL(address, 'http://host.invalid').pathname
  } catch {
    return null
  }
  const [, service, , ...rest] = path.split('/')
  const name = (value: string | undefined) =>
    value && /^[a-z0-9_-]{1,60}$/.test(value) ? value : null
  if (service === 'rest') {
    const called = rest[0] === 'rpc' ? name(rest[1]) : null
    if (rest[0] === 'rpc') return called && `rpc/${called}`
    return name(rest[0]) && `table/${rest[0]}`
  }
  if (service === 'functions') return name(rest[0]) && `functions/${rest[0]}`
  if (service === 'storage') return 'storage'
  if (service === 'auth') return name(rest[0]) && `auth/${rest[0]}`
  return null
}

/** The failure in an answer, or null. `body` is what a REST answer says of itself. */
export function serverFailure(
  address: string,
  status: number,
  body: unknown,
): ServerFailure | null {
  if (status < 400 || status === 401 || status === 429) return null
  const operation = operationOf(address)
  // Telling a failure that fails would never end.
  if (!operation || operation === 'rpc/report_failure') return null
  const rest = operation.startsWith('rpc/') || operation.startsWith('table/')
  if (!rest) {
    // A function answers 501 to 503 on purpose (no key, the model does not answer) and says so on screen.
    const fault = operation.startsWith('functions/')
      ? [500, 504, 546].includes(status)
      : status >= 500
    return fault ? { operation, code: `HTTP${status}`, error: `HTTP ${status}` } : null
  }
  const said = body as { code?: unknown; message?: unknown } | null
  const code =
    typeof said?.code === 'string' && /^[A-Z0-9]{5,8}$/.test(said.code) ? said.code : null
  if (code && (onPurpose.has(code) || /^PGRST3/.test(code))) return null
  if (!code) return { operation, code: `HTTP${status}`, error: `HTTP ${status}` }
  return { operation, code, error: ofTheSchema(code, said?.message) }
}
