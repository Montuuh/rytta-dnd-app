import { BookOpen } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import type { SearchEntry, SearchKind } from '../domain/types'
import { nextResults, noResults, type Results, type ResultsInput } from './results'
import { activeOption, choiceOf, optionsOf, resultsScreen } from './screen'

const quest = (id: string, name: string, text = ''): SearchEntry => ({
  id,
  kind: 'quest',
  name,
  also: [],
  words: '',
  text,
  source: { kind: 'quest', questId: id, status: 'active', next: null },
})
const shop = (id: string, name: string): SearchEntry => ({
  id,
  kind: 'shop',
  name,
  also: [],
  words: '',
  text: '',
  source: { kind: 'shop', shopId: id, sold: null },
})
const place = (id: string, name: string): SearchEntry => ({
  id,
  kind: 'go',
  name,
  also: [],
  words: '',
  text: '',
  source: { kind: 'go', to: '/x', icon: BookOpen, place: 'screen' },
})
const input = (docs: SearchEntry[], over: Partial<ResultsInput> = {}): ResultsInput => ({
  docs,
  query: 'faro',
  role: 'player',
  expanded: [],
  pending: [],
  ...over,
})
const run = (...inputs: ResultsInput[]) => inputs.reduce<Results>(nextResults, noResults)
const drawn = ({ best, groups }: Results) => [
  best?.id ?? null,
  ...groups.map(
    ({ id, rows, folded }) =>
      `${id}: ${rows.map((row) => row.id).join(' ')}${folded ? ` +${folded}` : ''}`,
  ),
]
const quests = (count: number, from = 1) =>
  Array.from({ length: count }, (_, at) => quest(`q${at + from}`, `Faro ${at + from}`))
const waiting: SearchKind[] = ['quest']

describe('results on screen', () => {
  it('shows the best and three of each kind', () => {
    const screen = run(input([quest('q0', 'Faro'), ...quests(5)]))
    expect(drawn(screen)).toEqual(['q0', 'quest: q1 q2 q3 +5'])
    expect(screen.groups[0]!.next?.id).toBe('q4')
  })
  it('gives back the same screen for the same words and documents', () => {
    const first = input(quests(3))
    const screen = run(first)
    expect(nextResults(screen, { ...first, pending: [] })).toBe(screen)
  })
  it('unfolds a group below the rows already read', () => {
    const docs = [quest('q0', 'Faro'), ...quests(5)]
    expect(drawn(run(input(docs), input(docs, { expanded: ['quest'] })))).toEqual([
      'q0',
      'quest: q1 q2 q3 q4 q5',
    ])
  })
  it('puts a kind that arrives late under everything', () => {
    const now = [shop('s1', 'Faro'), place('g1', 'Faro viejo')]
    const later = [quest('q1', 'Faro'), ...now]
    expect(drawn(run(input(now, { pending: waiting }), input(later)))).toEqual([
      's1',
      'go: g1',
      'quest: q1',
    ])
  })
  it('new words order everything again', () => {
    const now = [shop('s1', 'Faro'), place('g1', 'Faro viejo')]
    const later = [quest('q1', 'Faro'), ...now]
    const screen = run(
      input(now, { pending: waiting }),
      input(later),
      input(later, { query: 'far' }),
    )
    expect(screen.groups.map(({ id }) => id)).toEqual(['shop', 'go'])
    expect(screen.best?.id).toBe('q1')
  })
  it('a short group that grows sends the rest below, never between', () => {
    const now = [shop('s1', 'Faro'), quest('q1', 'Faro uno'), place('g1', 'Faro viejo')]
    const more = quest('q2', 'La torre', 'junto al faro')
    expect(drawn(run(input(now), input([...now, more])))).toEqual([
      's1',
      'quest: q1',
      'go: g1',
      'quest+: q2',
    ])
  })
  it('a folded group that grows only counts more', () => {
    const now = [quest('q0', 'Faro'), ...quests(4), place('g1', 'Faro viejo')]
    expect(drawn(run(input(now), input([...now, quest('q9', 'Faro 0')])))).toEqual([
      'q0',
      'quest: q1 q2 q3 +5',
      'go: g1',
    ])
  })
  it('late rows stay put when another kind lands after them', () => {
    const now = [shop('s1', 'Faro'), quest('q1', 'Faro uno')]
    const second = [...now, quest('q2', 'Faro dos')]
    expect(drawn(run(input(now), input(second), input([...second, place('g1', 'Faro')])))).toEqual([
      's1',
      'quest: q1',
      'quest+: q2',
      'go: g1',
    ])
  })
  it('drops at once what the reader may no longer see, the best included', () => {
    const now = [quest('q0', 'Faro'), quest('q1', 'Faro uno'), shop('s1', 'Faro sur')]
    expect(drawn(run(input(now), input(now.slice(1))))).toEqual(['q1', 'shop: s1'])
  })
  it('starts over when the search is emptied', () => {
    expect(run(input(quests(2)), input(quests(2), { query: ' ' })).state).toBe('idle')
  })
})

describe('rows the arrows reach', () => {
  const screen = resultsScreen(run(input([quest('q0', 'Faro'), ...quests(5)])))
  const options = optionsOf(screen)
  it('are the best, the rows and the one that unfolds', () => {
    expect(options.map(({ id }) => id)).toEqual([
      'quest:q0',
      'quest:q1',
      'quest:q2',
      'quest:q3',
      'more:quest',
    ])
    expect(choiceOf(options.at(-1)!)).toEqual({ do: 'expand', kind: 'quest', next: 'quest:q4' })
  })
  it('the first is picked until another is, and again when that one leaves', () => {
    const active = (id: string | null) =>
      activeOption(options, { query: 'faro', active: id, keys: false })?.id
    expect(active(null)).toBe('quest:q0')
    expect(active('quest:q2')).toBe('quest:q2')
    expect(active('quest:gone')).toBe('quest:q0')
    expect(activeOption([], { query: 'faro', active: null, keys: false })).toBeNull()
  })
  it('before typing nothing is, until the arrows reach it', () => {
    const active = (id: string | null, keys: boolean) =>
      activeOption(options, { query: ' ', active: id, keys })?.id
    expect(active(null, false)).toBeUndefined()
    expect(active(null, true)).toBeUndefined()
    expect(active('quest:q2', false)).toBeUndefined()
    expect(active('quest:q2', true)).toBe('quest:q2')
  })
})
