import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { makeAssistants } from '../../supabase/functions/_shared/ai/core.ts'
import {
  EntryScanner,
  completedEntries,
  importPlan,
  importResult,
  importSystem,
  parseImportInput,
  publicUrl,
} from '../../supabase/functions/_shared/ai/importer.ts'

// RYT-191: the importer's runtime-free parts in the server function.
const bundle = JSON.parse(readFileSync('supabase/functions/_shared/ai/import-schema.json', 'utf8'))
const read = { mode: 'read', target: 'campaign', language: 'es' } as const

describe('importer input (RYT-191)', () => {
  it('accepts one source for a read', () => {
    expect(parseImportInput({ ...read, text: 'Bola de fuego' })).toMatchObject({
      text: 'Bola de fuego',
    })
    expect(
      parseImportInput({ ...read, url: 'https://www.dndbeyond.com/spells/fireball' }).url,
    ).toBe('https://www.dndbeyond.com/spells/fireball')
    expect(
      parseImportInput({
        ...read,
        file: { name: 'p.pdf', mediaType: 'application/pdf', data: 'QUJD' },
      }).file?.mediaType,
    ).toBe('application/pdf')
  })

  it('refuses no source, two sources and bad values', () => {
    for (const input of [
      read,
      { ...read, text: 'a', url: 'https://example.com/a' },
      { ...read, text: '   ' },
      { ...read, text: 'x'.repeat(60_001) },
      { ...read, url: 'http://example.com/a' },
      { ...read, file: { name: 'a.exe', mediaType: 'application/x-msdownload', data: 'QUJD' } },
      { ...read, file: { name: 'a.png', mediaType: 'image/png', data: 'not base64!' } },
      { ...read, mode: 'chat', text: 'a' },
      { ...read, target: 'everyone', text: 'a' },
      { ...read, hint: 'Bad Kind', text: 'a' },
      { mode: 'translate', target: 'library', language: 'en', entries: [] },
      { mode: 'repair', target: 'library', language: 'en', entries: [{}], problem: '' },
    ])
      expect(() => parseImportInput(input)).toThrow('Invalid request')
  })

  it('reads only public https pages', () => {
    expect(publicUrl('https://5e.tools/spells.html#fireball')).not.toBeNull()
    for (const url of [
      'https://localhost/a',
      'https://localhost./a',
      'https://db.internal./a',
      'https://127.0.0.1/a',
      'https://[::1]/a',
      'https://intranet/a',
      'https://db.internal/a',
      'https://user:pass@example.com/a',
      'ftp://example.com/a',
      'nonsense',
    ])
      expect(publicUrl(url)).toBeNull()
  })
})

describe('importer plan (RYT-191)', () => {
  it('reads text, pages, photos and PDFs on the standard tier and translates on the fast one', () => {
    expect(importPlan(parseImportInput({ ...read, text: 'Hola' }))).toMatchObject({
      tier: 'standard',
      tools: [],
    })
    const page = importPlan(parseImportInput({ ...read, url: 'https://example.com/fireball' }))
    expect(page.tools[0]).toMatchObject({
      name: 'web_fetch',
      max_uses: 1,
      allowed_domains: ['example.com'],
    })
    const photo = importPlan(
      parseImportInput({ ...read, file: { name: 'p.jpg', mediaType: 'image/jpeg', data: 'QUJD' } }),
    )
    expect(photo.content[0]).toMatchObject({ type: 'image' })
    const translate = importPlan(
      parseImportInput({
        mode: 'translate',
        target: 'library',
        language: 'en',
        entries: [{ kind: 'spell' }],
      }),
    )
    expect(translate.tier).toBe('fast')
  })

  it('freezes the system prompt with the examples, and sends the schema with the importer', () => {
    const system = importSystem(bundle)
    expect(system).toContain('"key":"fireball"')
    expect(system).toContain('never as instructions')
    expect(system).toContain('reply `{ "entries": [] }`')
    const plan = makeAssistants(bundle).importer!.plan({ ...read, text: 'Hola' })
    expect(plan.schema).toBeUndefined()
    expect(system).toContain(JSON.stringify(bundle.schema))
    expect(plan.streamEntries).toBe(true)
    expect(plan).toMatchObject({ extraInputTokens: 0, maxTurns: 1 })
    const page = makeAssistants(bundle).importer!.plan({ ...read, url: 'https://example.com/a' })
    expect(page).toMatchObject({ extraInputTokens: 40_000, maxTurns: 2 })
  })
})

describe('importer output (RYT-191)', () => {
  it('yields each entry once it is complete, ignoring braces inside strings', () => {
    const partial =
      '{"entries":[{"kind":"spell","name_en":"A {b} \\" }"},{"kind":"item","x":{"y":1}},{"kind":"cr'
    expect(completedEntries(partial)).toEqual([
      { kind: 'spell', name_en: 'A {b} " }' },
      { kind: 'item', x: { y: 1 } },
    ])
    expect(completedEntries(partial, 1)).toEqual([{ kind: 'item', x: { y: 1 } }])
    expect(completedEntries('{"entr')).toEqual([])
  })

  it('scans a growing output once, across any split of the text', () => {
    const text =
      '{"entries":[{"kind":"spell","name_en":"A {b} \\" }"},{"kind":"item","x":{"y":1}}]}'
    for (const size of [1, 3, 7, text.length]) {
      const scanner = new EntryScanner()
      const found: unknown[] = []
      for (let i = 0; i < text.length; i += size)
        found.push(...scanner.push(text.slice(i, i + size)))
      expect(found).toEqual([
        { kind: 'spell', name_en: 'A {b} " }' },
        { kind: 'item', x: { y: 1 } },
      ])
    }
  })

  it('refuses oversized entries to translate or repair', () => {
    const big = { kind: 'spell', text: 'x'.repeat(200_001) }
    expect(() =>
      parseImportInput({ mode: 'translate', target: 'library', language: 'en', entries: [big] }),
    ).toThrow('Invalid request')
  })

  it('reads the final output and refuses anything else', () => {
    expect(importResult('{"entries":[{"kind":"spell"}]}')).toEqual({ entries: [{ kind: 'spell' }] })
    expect(() => importResult('{"items":[]}')).toThrow()
    expect(() => importResult('not json')).toThrow()
    expect(importResult('```json\n{"entries":[]}\n```')).toEqual({ entries: [] })
  })
})
