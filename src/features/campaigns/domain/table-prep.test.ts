import { describe, expect, it } from 'vitest'
import type { CampaignStart } from './campaign-start'
import type { DmHomePrep } from './dm-home'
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

describe('RYT-255 (M9) Prepara tu mesa for every campaign', () => {
  const facts = (extra: Partial<DmHomePrep> = {}): DmHomePrep => ({
    recorded: false,
    hidden: false,
    players: 0,
    storeroom_live: 0,
    encounters: 0,
    session_started: false,
    ...extra,
  })
  const older = (prep: DmHomePrep, extra: Partial<TablePrepInput> = {}) =>
    tablePrepLines(input({ start: null, prep, ...extra }))

  it('works an older campaign out from what it has', () => {
    const lines = older(facts({ storeroom_live: 12, session_started: true }), {
      members: [{ role: 'dm' }, { role: 'player' }],
      encounters: 2,
    })
    expect(lines.map((line) => line.state)).toEqual(['done', 'done', 'done', 'done', 'done'])
    expect(lines[1]?.count).toBe(12)
  })

  it('ticks the modules line for a preset or more than Grupo, never for Grupo alone', () => {
    expect(older(facts(), { modules: presetModules('essential') })[0]?.state).toBe('done')
    expect(older(facts(), { modules: ['party', 'combat'] })[0]?.state).toBe('done')
    expect(older(facts(), { modules: ['party'] })[0]?.state).toBe('next')
    expect(older(facts(), { modules: [] })[0]?.state).toBe('next')
    expect(older(facts({ recorded: true }), { modules: ['party'] })[0]?.state).toBe('done')
  })

  it('ticks the invite line from the Players the facts count', () => {
    const lines = older(facts({ players: 3 }), { members: [] })
    expect(lines[2]).toMatchObject({ state: 'done', count: 3 })
  })

  it('takes the storeroom and session from the facts, not from a start record', () => {
    const lines = tablePrepLines(
      input({ start: start({ storeroom_live: 200, session_started: true }), prep: facts() }),
    )
    expect(lines[1]).toMatchObject({ state: 'next', count: 0 })
    expect(lines[4]?.state).toBe('todo')
  })

  it('shows the card for an older campaign with a gap until hidden or complete', () => {
    const gap = older(facts(), { modules: ['party'] })
    expect(showsTablePrep(null, gap, facts())).toBe(true)
    expect(showsTablePrep(null, gap, facts({ hidden: true }))).toBe(false)
    const complete = older(facts({ storeroom_live: 1, session_started: true }), {
      members: [{ role: 'player' }],
      encounters: 1,
    })
    expect(showsTablePrep(null, complete, facts())).toBe(false)
  })

  it('lets the facts decide hiding even where a start record says otherwise', () => {
    const lines = tablePrepLines(input())
    expect(showsTablePrep(start({ prep_hidden: false }), lines, facts({ hidden: true }))).toBe(
      false,
    )
  })
})
