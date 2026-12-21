import { describe, expect, it } from 'vitest'
import type { CampaignStart } from './campaign-start'
import { presetModules } from './module-presets'
import {
  showsTablePrep,
  tablePrepLines,
  tablePrepProgress,
  type TablePrepInput,
} from './table-prep'

const start = (extra: Partial<CampaignStart> = {}): CampaignStart => ({
  starter_count: 200,
  starter_live: 200,
  starter_notice: 'open',
  prep_hidden: false,
  storeroom_live: 200,
  session_started: false,
  ...extra,
})
const input = (extra: Partial<TablePrepInput> = {}): TablePrepInput => ({
  start: start(),
  modules: presetModules('full'),
  members: [{ role: 'dm' }],
  pendingInvitations: 0,
  encounters: 0,
  ...extra,
})
const states = (extra: Partial<TablePrepInput> = {}) =>
  tablePrepLines(input(extra)).map((line) => line.state)

describe('RYT-246 Prepara tu mesa', () => {
  it('lists the five lines in order', () => {
    expect(tablePrepLines(input()).map((line) => line.key)).toEqual([
      'modules',
      'storeroom',
      'invite',
      'encounter',
      'session',
    ])
  })

  it('lands on 2 de 5 after creating with the basic set', () => {
    const lines = tablePrepLines(input())
    expect(states()).toEqual(['done', 'done', 'next', 'todo', 'todo'])
    expect(tablePrepProgress(lines)).toEqual({ done: 2, total: 5, next: 'invite' })
    expect(lines[0]).toMatchObject({ preset: 'full' })
    expect(lines[1]).toMatchObject({ count: 200 })
  })

  it('names the preset the modules equal', () => {
    expect(tablePrepLines(input({ modules: presetModules('essential') }))[0]?.preset).toBe(
      'essential',
    )
    expect(tablePrepLines(input({ modules: ['party'] }))[0]?.preset).toBe('custom')
  })

  it('leaves the storeroom open when the basic set was left out or undone', () => {
    expect(states({ start: start({ storeroom_live: 0, starter_count: 0 }) })).toEqual([
      'done',
      'next',
      'todo',
      'todo',
      'todo',
    ])
  })

  it('ticks the invite line for a Player, a pending invitation or a join request', () => {
    expect(states({ members: [{ role: 'dm' }, { role: 'player' }] })[2]).toBe('done')
    expect(states({ pendingInvitations: 1 })[2]).toBe('done')
    expect(states({ joinRequests: 1 })[2]).toBe('done')
    expect(states({ members: [{ role: 'dm' }, { role: 'dm' }] })[2]).toBe('next')
    expect(
      tablePrepLines(input({ members: [{ role: 'player' }, { role: 'player' }] }))[2]?.count,
    ).toBe(2)
  })

  it('ticks the encounter line for any encounter, even a draft', () => {
    expect(states({ encounters: 1 })).toEqual(['done', 'done', 'next', 'done', 'todo'])
  })

  it('ticks the session line from the start record only', () => {
    expect(states({ start: start({ session_started: true }) })[4]).toBe('done')
    expect(states({ encounters: 3 })[4]).toBe('todo')
  })

  it('keeps one next line: the first that is not done', () => {
    const all = states({
      members: [{ role: 'player' }],
      encounters: 1,
      start: start({ session_started: true }),
    })
    expect(all).toEqual(['done', 'done', 'done', 'done', 'done'])
    expect(states({ encounters: 1, start: start({ session_started: true }) })).toEqual([
      'done',
      'done',
      'next',
      'done',
      'done',
    ])
  })

  it('counts nothing as done for a campaign with no start record', () => {
    const lines = tablePrepLines(input({ start: null }))
    expect(lines.map((line) => line.state)).toEqual(['next', 'todo', 'todo', 'todo', 'todo'])
    expect(showsTablePrep(null, lines)).toBe(false)
  })

  it('shows the card for a new campaign until hidden or finished', () => {
    const lines = tablePrepLines(input())
    expect(showsTablePrep(start(), lines)).toBe(true)
    expect(showsTablePrep(start({ prep_hidden: true }), lines)).toBe(false)
    const finished = tablePrepLines(
      input({
        members: [{ role: 'player' }],
        encounters: 1,
        start: start({ session_started: true }),
      }),
    )
    expect(tablePrepProgress(finished)).toEqual({ done: 5, total: 5, next: null })
    expect(showsTablePrep(start({ session_started: true }), finished)).toBe(false)
  })
})
