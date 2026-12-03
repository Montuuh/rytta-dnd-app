import { describe, expect, it } from 'vitest'
import { buildContext } from '../context'
import { character, id, snapshotOf } from '../fixtures'
import type { Snapshot } from '../snapshot'
import { analyze } from '../engine'
import { c6 } from './c6'
import { h2 } from './h2'

const run = (rule: typeof c6, patch: Partial<Snapshot>) => rule(buildContext(snapshotOf(patch)))
const hero = character(1)
const promise = (n: number, patch: Partial<NonNullable<Snapshot['promises']>[number]> = {}) => ({
  id: id('e', n),
  quest_id: id('f', n),
  quest_status: 'completed',
  gold: 200,
  status: 'open' as const,
  ...patch,
})

describe('RYT-211 C6 promises owed on completed quests', () => {
  it('raises one finding for every open promise on a completed quest', () => {
    const [finding] = run(c6, { promises: [promise(1), promise(2, { gold: 50 })] })
    expect(finding).toMatchObject({
      rule: 'C6',
      severity: 'warning',
      text: 'C6',
      params: { count: 2, totalGp: 250 },
    })
  })
  it('stays quiet for paid, void and not yet completed promises', () => {
    expect(
      run(c6, {
        promises: [
          promise(1, { status: 'paid' }),
          promise(2, { status: 'void' }),
          promise(3, { quest_status: 'active' }),
        ],
      }),
    ).toEqual([])
    expect(run(c6, {})).toEqual([])
  })
  it('uses the items wording when no gold is promised', () => {
    expect(run(c6, { promises: [promise(1, { gold: null })] })[0]?.text).toBe('C6.items')
  })
  it('counts for the command centre home until it is accepted', () => {
    const open = analyze(snapshotOf({ characters: [hero], promises: [promise(1)] }))
    expect(open.homeCount).toBe(1)
  })
})

describe('RYT-211 H2 gold changed by hand without a reason', () => {
  const journal = (unreasoned_count: number, unreasoned_net: number) => ({
    reconstructed_until: null,
    manual: [
      {
        character_id: hero.id,
        count: unreasoned_count,
        unreasoned_count,
        unreasoned_net,
        last_at: null,
      },
    ],
  })
  // Level 5 at the default charter: the wealth target is the SRD curve's.
  it('is a note when three adjustments move a real share of the target', () => {
    const [finding] = run(h2, { characters: [hero], journal: journal(4, 900) })
    expect(finding).toMatchObject({ rule: 'H2', severity: 'note', subject: `character:${hero.id}` })
    expect(finding?.params).toMatchObject({ name: 'Hero 1', count: 4, netGp: 900 })
  })
  it('ignores a few taps and a net below five percent of the band target', () => {
    expect(run(h2, { characters: [hero], journal: journal(2, 900) })).toEqual([])
    expect(run(h2, { characters: [hero], journal: journal(9, 3) })).toEqual([])
  })
  it('never counts for the home', () => {
    const analysis = analyze(snapshotOf({ characters: [hero], journal: journal(5, 900) }))
    expect(analysis.open.some((f) => f.rule === 'H2')).toBe(true)
    expect(analysis.homeCount).toBe(0)
  })
})
