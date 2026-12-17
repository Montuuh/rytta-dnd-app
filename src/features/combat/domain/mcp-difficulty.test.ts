import { describe, expect, it } from 'vitest'
import { characterBudget, difficultyBand, partyBudget } from './difficulty'
import { xpForCr } from '@/features/bestiary'
import {
  assess,
  budgetPerCharacter,
  xpByCr,
} from '../../../../supabase/functions/_shared/mcp/difficulty'

// RYT-235: the MCP server computes difficulty with exactly the app's SRD 5.2.1 tables.
describe('MCP encounter difficulty (RYT-235)', () => {
  it('uses the same XP budgets and XP per challenge rating as the app', () => {
    for (let level = 1; level <= 20; level++) {
      const [low, moderate, high] = budgetPerCharacter[level - 1]!
      expect({ low, moderate, high }).toEqual(characterBudget(level))
    }
    for (const [cr, xp] of Object.entries(xpByCr))
      expect(xp).toBe(xpForCr(cr as Parameters<typeof xpForCr>[0]))
  })

  it('lands in the same band as the encounter builder', () => {
    const levels = [3, 3, 4, 5]
    const budget = partyBudget(levels)
    for (const creatures of [
      [{ cr: '1/4', count: 4 }],
      [{ cr: '2', count: 3 }],
      [{ cr: '5', count: 2 }],
      [{ cr: '1', count: 1 }],
    ]) {
      const result = assess(levels, creatures)
      const band = difficultyBand(result.xp, budget)
      expect(result.budget).toEqual(budget)
      expect(result.difficulty).toBe(band === 'aboveHigh' ? 'above_high' : band)
    }
  })

  it('names what it cannot rate instead of guessing', () => {
    expect(assess([2], [{ cr: '1/3', count: 1, name: 'Odd thing' }]).unrated).toEqual(['Odd thing'])
    expect(assess([2], []).difficulty).toBe('none')
  })
})
