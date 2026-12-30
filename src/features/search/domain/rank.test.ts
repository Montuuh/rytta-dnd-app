import { describe, expect, it } from 'vitest'
import index from '../../../../tests/fixtures/srd/glossary/index.json'
import { rankSearch, type RankOptions, type SearchResult } from './rank'
import { announcement } from './text'
import type { SearchDoc, SearchKind, SearchRole } from './types'

const doc = (kind: SearchKind, name: string, over: Partial<SearchDoc> = {}): SearchDoc => ({
  id: `${kind}-${name}`,
  kind,
  name,
  also: [],
  words: '',
  text: '',
  ...over,
})
const rules = index.map((row) =>
  doc('rule', row.es, {
    id: row.id,
    also: [row.en, ...((row as { sa?: string[] }).sa ?? [])],
    sort: row.cat === 'spell' || row.cat === 'damage' ? row.cat : undefined,
  }),
)
const go = [
  doc('go', 'Bestiario', { words: 'monstruos criaturas enemigos bestias' }),
  doc('go', 'Fijar nivel del grupo', { words: 'nivel grupo fijar personajes' }),
]
const rank = (
  docs: readonly SearchDoc[],
  query: string,
  options: Partial<RankOptions> = {},
): SearchResult<SearchDoc> => rankSearch(docs, query, { role: 'player', ...options })
const names = (result: SearchResult<SearchDoc>, kind: SearchKind) =>
  result.groups.find((group) => group.kind === kind)?.rows.map((row) => row.name) ?? []
const kinds = (result: SearchResult<SearchDoc>) => result.groups.map((group) => group.kind)

describe('RYT-257 ranking: the best match', () => {
  it('1. is idle while nothing is typed', () => {
    for (const query of ['', '   '])
      expect(rank(rules, query)).toMatchObject({ state: 'idle', best: null, groups: [], found: 0 })
  })

  it('2. is the exact name', () => {
    expect(rank(rules, 'Bola de fuego').best?.id).toBe('spell.fireball')
  })

  it('3. is the same without accents, in capitals or in the other language', () => {
    for (const query of ['agarrado', 'AGARRÁDO', 'grappled'])
      expect(rank(rules, query).best?.name).toBe('Agarrado')
  })

  it('4. forgives a small mistake, below any clean match', () => {
    expect(rank(rules, 'agarado').best?.name).toBe('Agarrado')
    expect(rank(rules, 'bola de fugo').best?.id).toBe('spell.fireball')
    const clean = doc('character', 'Agarado el Tuerto')
    expect(rank([...rules, clean], 'agarado').best).toBe(clean)
  })

  it('5. matches every word on its own', () => {
    expect(rank(rules, 'bola fuego').best?.id).toBe('spell.fireball')
  })

  it('5b. is a spell named with the word before the kind of damage', () => {
    for (const [query, id] of [
      ['relampago', 'spell.lightning-bolt'],
      ['relámpago', 'spell.lightning-bolt'],
      ['acido', 'spell.acid-arrow'],
      ['fire', 'spell.fireball'],
      ['cold', 'spell.cone-of-cold'],
    ] as const) {
      const result = rank(rules, query)
      expect(result.best?.id, query).toBe(id)
      expect(
        result.groups
          .flatMap(({ rows }) => rows.map((row) => row.id))
          .some((one) => one.startsWith('damage.')),
        query,
      ).toBe(true)
    }
    // No spell has the word, or something else is called just that.
    expect(rank(rules, 'fuego').best?.id).toBe('hazard.burning')
    expect(rank(rules, 'necrotico').best?.id).toBe('damage.necrotic')
    expect(rank(rules, 'fuerza').best?.id).toBe('ability.strength')
    const named = doc('character', 'Relámpago')
    expect(rank([...rules, named], 'relampago').best).toBe(named)
  })

  it('6. also lists what shares one word, below every full match', () => {
    const result = rank(rules, 'bola de fuego', { expanded: new Set(['rule']) })
    expect(names(result, 'rule')[0]).toBe('Bola de fuego de explosión retardada')
    expect(names(result, 'rule')).toEqual(
      expect.arrayContaining(['Muro de fuego', 'Descarga de fuego']),
    )
    const scroll = doc('item', 'Pergamino de bola de fuego')
    const wall = rules.find((rule) => rule.id === 'spell.wall-of-fire')!
    expect(rank([wall, scroll], 'bola de fuego').best).toBe(scroll)
  })

  it('7. breaks a tie for a Player: the rule, their item, then the fixed order', () => {
    const tied = (['person', 'go', 'quest', 'house', 'item', 'rule'] as const).map((kind) =>
      doc(kind, 'Marea'),
    )
    const order: SearchKind[] = []
    for (let left = tied; left.length > 0;) {
      const { best } = rank(left, 'marea')
      order.push(best!.kind)
      left = left.filter((one) => one !== best)
    }
    expect(order).toEqual(['rule', 'item', 'house', 'quest', 'person', 'go'])
  })

  it('8. breaks a tie for the DM with "Ir a", so a panel name and Enter opens the panel', () => {
    const docs = [doc('rule', 'Bestiario'), doc('store', 'Bestiario'), ...go]
    expect(rank(docs, 'bestiario', { role: 'dm' }).best?.kind).toBe('go')
  })

  it('9. gives the DM who types "nivel" the action, not a rule that mentions it', () => {
    const mention = doc('rule', 'Descanso largo', { text: 'Recuperas espacios de cada nivel.' })
    const result = rank([mention, ...rules, ...go], 'nivel', { role: 'dm' })
    expect(result.best?.name).toBe('Fijar nivel del grupo')
    expect(names(result, 'rule')).toContain('Descanso largo')
  })

  it('10. has no best card when all there is are guesses', () => {
    const mention = doc('rule', 'Cobertura', { text: 'Un barril protege a quien está detrás.' })
    const wall = doc('rule', 'Muro de fuego')
    for (const [docs, query] of [
      [[mention], 'barril'],
      [[wall], 'bola de fuego'],
    ] as const) {
      const result = rank(docs, query)
      expect(result).toMatchObject({ state: 'found', best: null, found: 1 })
      expect(names(result, 'rule')).toHaveLength(1)
    }
  })
})

describe('RYT-257 ranking: the groups', () => {
  const many = (count: number, kind: SearchKind = 'item') =>
    Array.from({ length: count }, (_, at) => doc(kind, `Cuerda ${String(at).padStart(2, '0')}`))

  it('11. shows a group of three or fewer whole', () => {
    const [group] = rank([doc('rule', 'Cuerda'), ...many(3)], 'cuerda').groups
    expect(group).toMatchObject({ kind: 'item', total: 3 })
    expect(group!.rows).toHaveLength(3)
  })

  it('12. shows three of a longer one and how many there are, the best match aside', () => {
    const result = rank(many(12), 'cuerda')
    expect(result.groups[0]!.rows).toHaveLength(3)
    expect(result.groups[0]!.total).toBe(11)
    expect(result.groups[0]!.rows).not.toContain(result.best)
    expect(result.found).toBe(12)
  })

  it('13. opens a group in place, with every row it counted', () => {
    const expanded = new Set<SearchKind>(['item'])
    const result = rank([...many(80), ...many(9, 'quest')], 'cuerda', { expanded })
    expect(result.groups.map((group) => [group.kind, group.rows.length, group.total])).toEqual([
      ['item', 79, 79],
      ['quest', 3, 9],
    ])
  })

  it('keeps the fixed order whatever the order of the documents', () => {
    const all = (
      ['go', 'character', 'shop', 'person', 'quest', 'store', 'creature', 'house'] as const
    ).map((kind) => doc(kind, 'Farolillo rojo'))
    expect(kinds(rank([...all, doc('rule', 'Farolillo')], 'farolillo', { role: 'dm' }))).toEqual([
      'house',
      'creature',
      'store',
      'quest',
      'person',
      'shop',
      'character',
      'go',
    ])
  })

  it('20. leaves the finished, closed and archived last inside their group', () => {
    const docs = [
      doc('quest', 'Faro', { mark: 'done' }),
      doc('quest', 'El faro de sal'),
      doc('quest', 'Luces en el faro'),
      doc('person', 'Farera', { mark: 'archived' }),
      doc('person', 'La farera de guardia'),
      doc('rule', 'Far'),
    ]
    const result = rank(docs, 'far')
    expect(names(result, 'quest').at(-1)).toBe('Faro')
    expect(names(result, 'person')).toEqual(['La farera de guardia', 'Farera'])
    expect(result.groups[0]!.rows.at(-1)!.mark).toBe('done')
  })

  it('22. finds a hidden document for the DM, with its mark', () => {
    const hidden = doc('person', 'Rizz', { mark: 'hidden' })
    expect(rank([hidden], 'rizz', { role: 'dm' }).best).toBe(hidden)
  })

  it('23. takes one letter as the start of a name and nothing else', () => {
    const docs = [
      doc('rule', 'Agarrado'),
      doc('go', 'Almacén'),
      doc('go', 'Bestiario', { words: 'animales' }),
      doc('item', 'Vara', { also: ['Axe'], text: 'Arde al contacto.' }),
      doc('item', 'Poción de agua'),
    ]
    const result = rank(docs, 'a')
    // A letter is not a question yet: rows, and no answer on top.
    expect(result.best).toBeNull()
    expect([names(result, 'rule'), names(result, 'go')]).toEqual([['Agarrado'], ['Almacén']])
    expect(result.found).toBe(2)
  })
})

describe('RYT-257 ranking: what loads late', () => {
  const scroll = doc('item', 'Pergamino de marea')
  const quest = doc('quest', 'La marea baja')
  const person = doc('person', 'Marea')
  const rule = doc('rule', 'Marea viva')

  it('14. shows the rest and names the kind still loading', () => {
    const result = rank([rule, scroll], 'marea', { pending: ['quest'] })
    expect(result.state).toBe('found')
    expect(result.pending).toEqual(['quest'])
  })

  it('15. adds a late group after the shown ones and keeps the best match', () => {
    const first = rank([rule, scroll, quest], 'marea', { pending: ['person', 'house'] })
    expect([first.best, kinds(first)]).toEqual([rule, ['item', 'quest']])
    const late = [rule, scroll, quest, person, doc('house', 'Marea alta')]
    const second = rank(late, 'marea', { held: first.held })
    expect(second.best).toBe(rule)
    expect(kinds(second)).toEqual(['item', 'quest', 'house', 'person'])
    // A second late answer keeps the order the first one left.
    expect(kinds(rank(late, 'marea', { held: second.held }))).toEqual(kinds(second))
  })

  it('15b. does not put a best card over rows already shown', () => {
    const mention = doc('rule', 'Navegar', { text: 'La marea cambia cada seis horas.' })
    const first = rank([mention], 'marea', { pending: ['person'] })
    expect(first.best).toBeNull()
    const second = rank([mention, person], 'marea', { held: first.held })
    expect(second.best).toBeNull()
    expect(kinds(second)).toEqual(['rule', 'person'])
  })

  it('16. ranks everything again on the next key', () => {
    const first = rank([quest], 'mare', { pending: ['person'] })
    const next = rank([rule, scroll, quest, person], 'marea', { held: first.held })
    expect(next.best).toBe(person)
    expect(kinds(next)).toEqual(['rule', 'item', 'quest'])
  })

  it('17. drops a held best match that left the data and gives its place to the next', () => {
    const first = rank([person, rule, scroll], 'marea')
    expect(first.best).toBe(person)
    const second = rank([rule, scroll], 'marea', { held: first.held })
    expect(second.best).toBe(rule)
    const hidden = { ...person, mark: 'hidden' as const }
    expect(rank([hidden, rule, scroll], 'marea', { held: first.held }).best).toBe(rule)
  })

  it('18. says none once everything has loaded', () => {
    expect(rank(rules, 'zzzqqq')).toMatchObject({ state: 'none', best: null, groups: [] })
  })

  it('19. waits, and never says none, while something is still loading', () => {
    const waiting = rank(rules, 'zzzqqq', { pending: ['item'] })
    expect(waiting.state).toBe('waiting')
    expect(rank([doc('item', 'Zzzqqq')], 'zzzqqq', { held: waiting.held }).best).not.toBeNull()
  })
})

describe('RYT-257 ranking: nothing hidden reaches a Player', () => {
  const secret = 'Conspiración'
  const docs = [
    doc('quest', secret, { mark: 'hidden' }),
    doc('person', secret, { mark: 'hidden' }),
    doc('shop', secret, { mark: 'hidden' }),
    doc('creature', secret),
    doc('store', secret),
  ]
  const say = (role: SearchRole, shown: readonly SearchDoc[]) => {
    const result = rank(shown, secret, { role, pending: ['creature', 'store'] })
    return { result, said: announcement(result, secret) }
  }

  it('gives no row, no count, no waiting line and no announcement of its own', () => {
    const { result, said } = say('player', docs)
    expect(result).toMatchObject({ state: 'none', best: null, groups: [], found: 0, pending: [] })
    expect({ result, said }).toEqual(say('player', []))
  })

  it('does not count them beside what the Player can see', () => {
    const known = doc('quest', `La ${secret} del puerto`)
    const { result, said } = say('player', [...docs, known])
    expect(result).toMatchObject({ best: known, groups: [], found: 1 })
    expect(said).toEqual({ key: 'search.found', params: { count: 1 } })
  })

  it('gives the DM every one of them', () => {
    expect(say('dm', docs).result.found).toBe(docs.length)
  })
})

describe('RYT-257 ranking: speed', () => {
  it('24. ranks 2,000 documents in under 8 ms once their keys are folded', () => {
    const text =
      'Las tiradas de ataque contra ti tienen desventaja mientras dure el efecto. '.repeat(4)
    const docs = Array.from({ length: 2000 }, (_, at) => {
      const row = index[at % index.length]!
      return doc('rule', `${row.es} ${at}`, { also: [row.en], text })
    })
    const queries = ['bola de fugo', 'agarrado', 'zzzqqq', 'desventaja ataque', 'f']
    // The check before each push holds the budget; GitHub's machines are not all as fast (9.3 ms on one).
    const budget = import.meta.env.CI ? 16 : 8
    for (const query of queries) rank(docs, query)
    for (const query of queries) {
      // The best of several runs: the budget is the work, not what else the machine is doing.
      const runs = Array.from({ length: 15 }, () => {
        const start = performance.now()
        rank(docs, query)
        return performance.now() - start
      })
      expect(Math.min(...runs), query).toBeLessThan(budget)
    }
  })
})
