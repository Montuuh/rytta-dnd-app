import { describe, expect, it } from 'vitest'
import { importEntrySchema } from './entries'
import { importJsonSchema } from './schema'

// RYT-191: the server function cannot import the app's zod schemas, so it reads this generated
// file. Regenerate it with `AI_SCHEMA_WRITE=1 npx vitest run src/features/ai-import/domain/schema.test.ts`.
const target = 'supabase/functions/_shared/ai/import-schema.json'
// Node built-ins reached at run time: the app's type configuration has no Node types.
type Fs = {
  readFileSync(path: string, encoding: 'utf8'): string
  writeFileSync(path: string, data: string): void
}
const { readFileSync, writeFileSync } = (await import(`node:${'fs'}`)) as Fs
const writing = Boolean(
  (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env
    .AI_SCHEMA_WRITE,
)
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))

/** Three SRD 5.2.1 entries (CC-BY-4.0) as the model must write them. */
function examples() {
  const glossary = read('tests/fixtures/srd/glossary/index.json') as Record<string, unknown>[]
  const fireball = glossary.find((row) => row.id === 'spell.fireball')!
  const bestiary = read('tests/fixtures/srd/bestiary/index.json').monsters as Record<
    string,
    unknown
  >[]
  const owlbear = bestiary.find((row) => row.id === 'owlbear')!
  const item = (
    read('tests/fixtures/srd/items/basic-items.json').items as Record<string, never>[]
  ).find((row) => row.key === 'longsword')!
  return [
    {
      kind: 'spell',
      key: 'fireball',
      name_en: fireball.en,
      name_es: fireball.es,
      data: {
        index: fireball,
        en: read('tests/fixtures/srd/glossary/en.json')['spell.fireball'],
        es: read('tests/fixtures/srd/glossary/es.json')['spell.fireball'],
      },
    },
    {
      kind: 'creature',
      key: 'owlbear',
      name_en: owlbear.en,
      name_es: owlbear.es,
      data: {
        index: {
          cr: owlbear.cr,
          ac: owlbear.ac,
          hp: owlbear.hp,
          init: owlbear.init,
          size: owlbear.size,
          type: owlbear.type,
        },
        en: read('tests/fixtures/srd/bestiary/en.json').monsters.owlbear,
        es: read('tests/fixtures/srd/bestiary/es.json').monsters.owlbear,
      },
    },
    {
      kind: 'item',
      key: 'longsword',
      name_en: (item.name as unknown as { en: string }).en,
      name_es: (item.name as unknown as { es: string }).es,
      data: {
        index: {
          category: item.category,
          icon: item.icon,
          slot_kind: item.slot_kind,
          weightLb: item.weightLb,
          costCp: item.costCp,
          properties: item.properties,
        },
        en: { description: 'A versatile martial blade.' },
        es: { description: 'Una hoja marcial versátil.' },
      },
    },
  ]
}

describe('importer schema for the server function (RYT-191)', () => {
  it('keeps every example valid against the app schemas', () => {
    for (const entry of examples()) expect(importEntrySchema.safeParse(entry).success).toBe(true)
  })

  it('matches the committed file', () => {
    const generated = `${JSON.stringify({ schema: importJsonSchema(), examples: examples() })}\n`
    if (writing) writeFileSync(target, generated)
    expect(readFileSync(target, 'utf8')).toBe(generated)
  })
})
