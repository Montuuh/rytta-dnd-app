import { BookOpen } from 'lucide-react'
import { describe, expect, it } from 'vitest'
import type { IdleSection } from '../domain/idle'
import type { SearchEntryOf } from '../domain/types'
import { choiceOf, idleOrder, idleScreen, idleSections, optionsOf } from './screen'

const go = (id: string, place: 'panel' | 'action'): SearchEntryOf<'go'> => ({
  id,
  kind: 'go',
  name: id,
  also: [],
  words: '',
  text: '',
  source: { kind: 'go', to: `/${id}`, icon: BookOpen, place },
})
const affects: IdleSection = {
  kind: 'affects',
  conditions: [{ id: 'condition.grappled', name: 'Agarrado', level: null, readable: true }],
}
const turn: IdleSection = {
  kind: 'turn',
  shown: ['action.attack', 'action.hide'],
  all: ['action.attack', 'action.dash', 'action.hide', 'action.ready'],
}
const recent: IdleSection = { kind: 'recent', queries: ['cobertura'] }
const ids = (sections: IdleSection[], order = idleOrder(null, sections, true), all = false) =>
  idleScreen(order, sections, all).blocks.map(({ id }) => id)

describe('before typing', () => {
  it('draws nothing while the reader’s moment is still unknown', () => {
    expect(idleOrder(null, [recent], false)).toBeNull()
    expect(idleScreen(null, [recent], false)).toEqual({ state: 'settling', blocks: [] })
  })
  it('draws what affects the reader, their turn and the last searches', () => {
    expect(ids([affects, turn, recent])).toEqual(['conditions', 'turn', 'recent'])
  })
  it('puts what arrives later under what is already there', () => {
    const first = idleOrder(null, [recent], true)
    const then = idleOrder(first, [affects, turn, recent], true)
    expect(then).toEqual(['recent', 'affects', 'turn'])
    expect(ids([affects, turn, recent], then)).toEqual(['recent', 'conditions', 'turn'])
  })
  it('keeps the order while nothing new comes', () => {
    const first = idleOrder(null, [affects, recent], true)
    expect(idleOrder(first, [recent], true)).toBe(first)
  })
  it('splits the DM’s places from the actions', () => {
    const sections: IdleSection[] = [
      { kind: 'go', entries: [go('home', 'panel'), go('loot', 'action')] },
    ]
    expect(ids(sections)).toEqual(['panels', 'go-actions'])
  })
  it('with nothing to offer is an empty page', () => expect(ids([])).toEqual([]))
})

describe('with nothing of the reader’s own', () => {
  const otherwise: IdleSection = { kind: 'browse', categories: ['condition', 'spell'] }
  it('offers somewhere to start, and only then', () => {
    expect(idleSections(null, { sections: [], otherwise })).toEqual([otherwise])
    expect(idleSections(null, { sections: [recent], otherwise })).toEqual([recent])
    expect(idleSections(null, { sections: [], otherwise: null })).toEqual([])
  })
  it('keeps it once drawn, with what arrives late below', () => {
    const shown = idleOrder(null, [otherwise], true)
    const sections = idleSections(shown, { sections: [affects], otherwise })
    expect(ids([...sections], idleOrder(shown, sections, true))).toEqual(['browse', 'conditions'])
  })
  it('a category leads to its page', () => {
    const [first] = optionsOf(idleScreen(['browse'], [otherwise], false))
    expect(choiceOf(first!)).toEqual({ do: 'browse', category: 'condition' })
  })
})

describe('the actions of a turn', () => {
  const order = idleOrder(null, [turn], true)
  it('show the common ones and the way to the rest', () => {
    const options = optionsOf(idleScreen(order, [turn], false))
    expect(options.map(({ id }) => id)).toEqual([
      'turn:action.attack',
      'turn:action.hide',
      'all-actions',
    ])
    expect(choiceOf(options.at(-1)!)).toEqual({ do: 'all-actions', next: 'turn:action.dash' })
  })
  it('unfold after the ones already read', () => {
    expect(optionsOf(idleScreen(order, [turn], true)).map(({ id }) => id)).toEqual([
      'turn:action.attack',
      'turn:action.hide',
      'turn:action.dash',
      'turn:action.ready',
    ])
  })
})

it('a condition and an action open as rules, a last search runs again', () => {
  const [condition, action, , search] = optionsOf(
    idleScreen(['affects', 'turn', 'recent'], [affects, turn, recent], false),
  ).filter(({ type }) => type !== 'all-actions')
  expect(choiceOf(condition!)).toEqual({ do: 'read', ruleId: 'condition.grappled' })
  expect(choiceOf(action!)).toEqual({ do: 'read', ruleId: 'action.attack' })
  expect(choiceOf(search!)).toEqual({ do: 'run', query: 'cobertura' })
})
