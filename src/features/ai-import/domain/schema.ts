import { z } from 'zod'
import { importOutputSchema } from './entries'

type Json = Record<string, unknown>

// The schema goes into the importer's prompt as documentation of the shape to write, limits
// included (structured outputs cannot hold it: far more optional and union fields than they
// compile). The app checks the same limits with zod afterwards.
const dropped = new Set(['$schema', 'default'])
const formats = new Set([
  'date-time',
  'time',
  'date',
  'duration',
  'email',
  'hostname',
  'uri',
  'uuid',
])

function clean(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(clean)
  if (!node || typeof node !== 'object') return node
  const source = node as Json
  const out: Json = {}
  // A fixed-length tuple becomes an array of any of its item types.
  if (Array.isArray(source.prefixItems)) {
    out.type = 'array'
    out.items = { anyOf: (source.prefixItems as unknown[]).map(clean) }
    return out
  }
  // A record keyed by an enum becomes an object with those keys, each one optional.
  const keys = (source.propertyNames as Json | undefined)?.enum
  if (
    Array.isArray(keys) &&
    source.additionalProperties &&
    typeof source.additionalProperties === 'object'
  ) {
    const value = clean(source.additionalProperties)
    return {
      type: 'object',
      properties: Object.fromEntries(keys.map((name) => [String(name), value])),
      additionalProperties: false,
    }
  }
  for (const [name, value] of Object.entries(source)) {
    // Property and definition maps hold names, not keywords: keep every one of them.
    if (name === 'properties' || name === '$defs') {
      out[name] = Object.fromEntries(
        Object.entries(value as Json).map(([key, child]) => [key, clean(child)]),
      )
      continue
    }
    if (dropped.has(name)) continue
    if (name === 'format' && !formats.has(String(value))) continue
    if (name === 'additionalProperties') continue
    // Structured outputs take anyOf, not oneOf; the branches never overlap here.
    out[name === 'oneOf' ? 'anyOf' : name] = clean(value)
  }
  if (out.type === 'object') {
    out.additionalProperties = false
    if (!out.properties) out.properties = {}
  }
  return out
}

/** The JSON schema the importer's prompt documents: the import schemas without their limits. */
export function importJsonSchema(): Json {
  return clean(
    z.toJSONSchema(importOutputSchema, { io: 'input', unrepresentable: 'any', reused: 'ref' }),
  ) as Json
}
