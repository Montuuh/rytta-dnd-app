import { describe, expect, it } from 'vitest'
import type { PartyMember } from '../domain/party'
import type { SheetSummary } from '../domain/sheet'
import { partyLineState } from './party-line-state'

const id = '00000000-0000-4000-8000-000000000001'
const summary = (over: Partial<SheetSummary> = {}): SheetSummary => ({
  character_id: id,
  status: 'complete',
  level: 3,
  max_hp: 24,
  armor_class: 18,
  class_key: 'cleric',
  class_label: 'Cleric',
  current_hp: 18,
  temp_hp: 0,
  ...over,
})
const live = (over: Partial<PartyMember> = {}): PartyMember => ({
  id,
  name: 'Bruna',
  is_own: false,
  is_assigned: true,
  shares_live: true,
  sheet_status: 'complete',
  class_key: 'cleric',
  class_label: 'Cleric',
  level: 3,
  current_hp: 18,
  max_hp: 24,
  temp_hp: 0,
  armor_class: 18,
  exhaustion: 0,
  conditions: [],
  concentration: null,
  ...over,
})
const state = (over: Partial<Parameters<typeof partyLineState>[0]> = {}) =>
  partyLineState({
    summary: summary(),
    live: live(),
    exhaustion: 0,
    partyLevel: null,
    open: false,
    ...over,
  })

describe('RYT-262 the DM line of a character', () => {
  it('knows no class until one of its two reads arrives, and then whether there is none', () => {
    expect(state({ summary: undefined, live: undefined }).classKey).toBeUndefined()
    expect(state({ summary: undefined }).classKey).toBe('cleric')
    expect(state({ summary: summary({ class_key: null }), live: undefined }).classKey).toBeNull()
  })

  it('says the exhaustion of a finished character only while there is any', () => {
    expect(state().exhaustion).toBeNull()
    expect(state({ exhaustion: 2 }).exhaustion).toBe(2)
    expect(
      state({ exhaustion: 2, summary: summary({ status: 'draft' }), live: undefined }).exhaustion,
    ).toBeNull()
  })
  it('draws who a finished character is, the life and the armour', () => {
    expect(state()).toEqual({
      classKey: 'cleric',
      role: { classKey: 'cleric', classLabel: 'Cleric', level: 3 },
      draft: null,
      life: { current: 18, max: 24, temp: 0, ratio: 75, tempRatio: 0, tone: 'healthy' },
      armorClass: 18,
      conditions: [],
      moreConditions: [],
      concentration: null,
      exhaustion: null,
      levelUp: null,
      sharesLive: true,
    })
  })

  it('keeps temporary points inside the bar, also at full life', () => {
    expect(state({ summary: summary({ current_hp: 6, temp_hp: 6 }) }).life).toMatchObject({
      temp: 6,
      ratio: 25,
      tempRatio: 25,
      tone: 'critical',
    })
    expect(state({ summary: summary({ current_hp: 24, temp_hp: 5 }) }).life).toMatchObject({
      temp: 5,
      ratio: 100,
      tempRatio: 0,
    })
  })

  it('puts the unfinished sheet in place of the life, blank or started', () => {
    const draft = { sheet_status: 'draft' as const, level: null, class_key: null }
    const blank = state({
      summary: summary({ status: 'draft', class_key: null, class_label: null }),
      live: live(draft),
    })
    expect(blank).toMatchObject({ draft: { started: false }, role: null, life: null })
    expect(blank.armorClass).toBeNull()
    const started = state({ summary: summary({ status: 'draft' }), live: live(draft) })
    expect(started).toMatchObject({ draft: { started: true }, classKey: 'cleric', role: null })
  })

  it('draws the sheet before the overview arrives, without guessing what only it knows', () => {
    expect(state({ live: undefined, partyLevel: 5 })).toMatchObject({
      life: { current: 18, max: 24 },
      armorClass: 18,
      conditions: [],
      concentration: null,
      levelUp: null,
      sharesLive: null,
    })
  })

  it('takes the sheet from the overview while the summaries cannot be read', () => {
    expect(state({ summary: undefined })).toMatchObject({
      role: { classKey: 'cleric', level: 3 },
      life: { current: 18, max: 24 },
      armorClass: 18,
    })
  })

  it('has no life, armour or draft when nothing is known of the sheet', () => {
    const unknown = { life: null, armorClass: null, draft: null, role: null }
    expect(state({ summary: undefined, live: undefined })).toMatchObject(unknown)
    expect(
      state({ summary: undefined, live: live({ sheet_status: null, current_hp: null }) }),
    ).toMatchObject(unknown)
    expect(
      state({ summary: undefined, live: live({ current_hp: null, max_hp: null }) }).life,
    ).toBeNull()
  })

  it('names three conditions and counts the rest; an open line names them all', () => {
    const conditions: PartyMember['conditions'] = [
      'poisoned',
      'prone',
      'restrained',
      'stunned',
      'blinded',
    ]
    const member = live({ conditions })
    expect(state({ live: live({ conditions: conditions.slice(0, 3) }) }).moreConditions).toEqual([])
    expect(state({ live: member })).toMatchObject({
      conditions: ['poisoned', 'prone', 'restrained'],
      moreConditions: ['stunned', 'blinded'],
    })
    expect(state({ live: member, open: true })).toMatchObject({ conditions, moreConditions: [] })
  })

  it('shows the DM conditions and concentration that the character does not share', () => {
    expect(
      state({
        live: live({ shares_live: false, conditions: ['prone'], concentration: ' Bless ' }),
      }),
    ).toMatchObject({ conditions: ['prone'], concentration: 'Bless', sharesLive: false })
    expect(state({ live: live({ concentration: '  ' }) }).concentration).toBeNull()
  })

  it('marks the level-up only below a party level that is set', () => {
    const below = live({ below_party_level: true })
    expect(state({ live: below, partyLevel: 5 }).levelUp).toBe(5)
    expect(state({ live: below, partyLevel: null }).levelUp).toBeNull()
    expect(state({ partyLevel: 5 }).levelUp).toBeNull()
  })
})
