import { describe, expect, it } from 'vitest'
import index from '../../../../tests/fixtures/srd/glossary/index.json'
import en from '../../../../tests/fixtures/srd/glossary/en.json'
import es from '../../../../tests/fixtures/srd/glossary/es.json'
import { entryBodySchema, indexRowSchema, type Block, type EntryBody } from './types'

const rows = indexRowSchema.array().parse(index)
const bodies = { en: en as Record<string, unknown>, es: es as Record<string, unknown> }

const blockText = (blocks: Block[]) =>
  blocks
    .flatMap((b) =>
      b.t === 'p'
        ? [b.lead ?? '', b.x]
        : b.t === 'ul'
          ? b.items
          : [b.caption ?? '', ...(b.head ?? []), ...b.rows.flat()],
    )
    .join(' ')

const origin = (id: string) => /^feature\.(species|feat)-/.test(id)

describe('RYT-008 bundled SRD content contract', () => {
  it('covers the SRD 5.2.1 rules glossary, rules terms and every spell', () => {
    const count = (cat: string) => rows.filter((r) => r.cat === cat).length
    expect(rows.length).toBe(838)
    expect(count('condition')).toBe(15)
    expect(count('action')).toBe(12)
    expect(count('spell')).toBe(339)
    expect(count('skill')).toBe(18)
    expect(count('ability')).toBe(6)
    expect(count('damage')).toBe(13)
    expect(count('property')).toBe(10)
    expect(count('mastery')).toBe(8)
    // 232 class features, 6 options split from them (RYT-102), 33 species traits, 17 feats.
    expect(count('feature')).toBe(288)
  })

  it('RYT-071 class features: every class and SRD subclass, levels 1–20, never auto-linked', () => {
    const features = rows.filter((r) => r.cat === 'feature' && !origin(r.id))
    expect(new Set(features.map((r) => r.fc)).size).toBe(12)
    expect(new Set(features.filter((r) => r.sb).map((r) => r.sb)).size).toBe(12)
    for (const row of features) {
      expect(row.nl, row.id).toBe(1)
      expect(row.fc, row.id).toBeDefined()
      expect(row.lv! >= 1 && row.lv! <= 20, row.id).toBe(true)
    }
    for (const row of rows.filter((r) => r.cat !== 'feature' || origin(r.id)))
      expect(row.fc === undefined && row.sb === undefined && (row.lv ?? 0) <= 9, row.id).toBe(true)
  })

  it('RYT-102 species traits and feats: no class, never auto-linked; split options keep a parent', () => {
    const traits = rows.filter((r) => r.id.startsWith('feature.species-'))
    const feats = rows.filter((r) => r.id.startsWith('feature.feat-'))
    expect(traits).toHaveLength(33)
    expect(feats).toHaveLength(17)
    for (const row of [...traits, ...feats]) {
      expect(row.cat, row.id).toBe('feature')
      expect(row.nl, row.id).toBe(1)
    }
    expect(rows.find((r) => r.id === 'feature.species-goliath-giant-ancestry')?.es).toBe(
      'Linaje gigante',
    )
    expect(rows.find((r) => r.id === 'feature.feat-savage-attacker')?.es).toBe('Atacante salvaje')
    for (const id of [
      'feature.monk-flurry-of-blows',
      'feature.monk-patient-defense',
      'feature.monk-step-of-the-wind',
      'feature.cleric-divine-spark',
      'feature.cleric-turn-undead',
      'feature.paladin-divine-sense',
    ])
      expect(rows.find((r) => r.id === id)?.lv, id).toBeGreaterThan(0)
  })

  it('has a valid body for every id in both languages and nothing else', () => {
    for (const language of ['en', 'es'] as const) {
      const body = bodies[language]
      expect(Object.keys(body).sort()).toEqual(rows.map((r) => r.id).sort())
      for (const row of rows) {
        const parsed = entryBodySchema.safeParse(body[row.id])
        expect(parsed.success, `${language} ${row.id}`).toBe(true)
        const entry = parsed.data as EntryBody
        if (row.cat === 'spell') expect(entry.spell, row.id).toBeDefined()
      }
    }
  })

  it('keeps auto-linked names unique per language so links are unambiguous', () => {
    // The SRD reuses a few words (Reach, Alcance, Fuerza, Fuego); those are never auto-linked.
    for (const language of ['en', 'es'] as const) {
      const seen = new Map<string, string>()
      for (const row of rows.filter((r) => r.cat !== 'feature')) {
        const key = `${row.cat === 'spell' ? 'spell' : 'term'}:${row[language].toLocaleLowerCase()}`
        const previous = seen.get(key)
        if (previous)
          expect(
            row.nl === 1 && rows.find((r) => r.id === previous)?.nl === 1,
            `${language} ${row[language]}`,
          ).toBe(true)
        seen.set(key, row.id)
      }
    }
  })

  it('contains plain text only: no HTML, no stray markup or extraction artefacts', () => {
    for (const language of ['en', 'es'] as const)
      for (const [id, value] of Object.entries(bodies[language])) {
        const entry = value as EntryBody
        const text = [
          entry.summary,
          blockText(entry.blocks),
          entry.legacy ? blockText(entry.legacy.blocks) : '',
          ...(entry.facts ?? []).map((f) => f[1]),
        ].join(' ')
        expect(text, id).not.toMatch(/<[a-z/!]/i)
        expect(text, id).not.toMatch(/�|­|‑/)
        // Balanced emphasis markers.
        expect((text.match(/\*/g) ?? []).length % 2, id).toBe(0)
      }
  })

  it('RYT-268 has no word split by the extraction in Spanish', () => {
    const texts = Object.entries(bodies.es).flatMap(([id, value]) => {
      const found: [string, string][] = []
      const visit = (node: unknown, key: string) => {
        // `t` is the kind of a block and `components` is "VSM".
        if (key === 't' || key === 'components') return
        if (typeof node === 'string') found.push([id, node])
        else if (node && typeof node === 'object')
          for (const [name, child] of Object.entries(node)) visit(child, name)
      }
      visit(value, '')
      return found
    })
    const wordsOf = (pattern: RegExp) =>
      new Set(texts.flatMap(([, text]) => text.toLowerCase().match(pattern) ?? []))
    const words = wordsOf(/(?<![\p{L}\d])\p{L}+/gu)
    const wordsWithoutVowelBefore = wordsOf(/(?<![\p{L}\d]|(?<!\p{L})[aeouy] )\p{L}+/gu)
    for (const [id, text] of texts) {
      // A letter that is no word by itself, unless it is a unit after a number: "9 m", "20 km/h".
      const alone = [...text.matchAll(/(?<![\p{L}\d/])(?![aeouyºª])\p{L}(?![\p{L}\d.])/giu)].filter(
        (match) => !(/[mhlg]/.test(match[0]) && /[\d½] $/.test(text.slice(0, match.index))),
      )
      expect(
        alone.map((match) => text.slice(match.index, match.index + 20)),
        id,
      ).toEqual([])
      // "a taque", "o bjetivo": what follows the vowel is a word nowhere else.
      for (const [split, vowel, rest] of text
        .toLowerCase()
        .matchAll(/(?<!\p{L})([aeouy]) (\p{L}+)/gu))
        if (words.has(`${vowel}${rest}`))
          expect(wordsWithoutVowelBefore.has(rest!), `${id}: ${split}`).toBe(true)
      expect(text, id).not.toMatch(/\p{L}-$/u)
    }
  })

  it('RYT-268 has no table cell cut between two rows or two columns', () => {
    for (const language of ['en', 'es'] as const)
      for (const [id, value] of Object.entries(bodies[language])) {
        const tables = (value as EntryBody).blocks.filter((block) => block.t === 'table')
        const others = (bodies.en[id] as EntryBody).blocks.filter((block) => block.t === 'table')
        expect(
          tables.map((table) => table.rows.map((row) => row.length)),
          id,
        ).toEqual(others.map((table) => table.rows.map((row) => row.length)))
        for (const cell of tables.flatMap((table) => table.rows.flat())) {
          expect(cell.split('(').length, `${id}: ${cell}`).toBe(cell.split(')').length)
          expect(cell, id).not.toMatch(/-$| (?:de|del|con|y|a|la|el)$/)
        }
      }
  })

  it('offers quick facts for every condition and action, and 2014 rules where they differ', () => {
    for (const row of rows.filter((r) => r.cat === 'condition' || r.cat === 'action'))
      for (const language of ['en', 'es'] as const)
        expect((bodies[language][row.id] as EntryBody).facts?.length, row.id).toBeGreaterThan(0)
    const grappled = bodies.es['condition.grappled'] as EntryBody
    expect(grappled.facts?.map((f) => f[0])).toEqual(['cause', 'speed', 'attack', 'escape', 'ends'])
    expect(grappled.legacy?.blocks.length).toBeGreaterThan(0)
    expect(rows.find((r) => r.id === 'rule.two-weapon-fighting')?.ed).toBe('2014')
  })

  it('pairs official English and Spanish names', () => {
    const byId = new Map(rows.map((r) => [r.id, r]))
    expect(byId.get('condition.grappled')).toMatchObject({ en: 'Grappled', es: 'Agarrado' })
    expect(byId.get('condition.exhaustion')).toMatchObject({ en: 'Exhaustion', es: 'Cansancio' })
    expect(byId.get('condition.exhaustion')?.sa).toContain('Agotamiento')
    expect(byId.get('spell.fireball')).toMatchObject({
      es: 'Bola de fuego',
      lv: 3,
      sc: 'evocation',
    })
    expect(byId.get('action.disengage')).toMatchObject({ es: 'Destrabarse' })
  })
})
