import { describe, expect, it } from 'vitest'
import { campaignModules, moduleGroups } from '../ui/module-catalog'
import {
  modulePresets,
  presetModules,
  presetOf,
  shippedModuleCount,
  shippedModuleKeys,
} from './module-presets'

describe('RYT-246 module presets', () => {
  it('keeps the eight shipped keys equal to the module catalogue', () => {
    expect([...shippedModuleKeys].sort()).toEqual(campaignModules.map((m) => m.key).sort())
    expect(shippedModuleKeys).toHaveLength(8)
  })

  it('names the two fixed presets', () => {
    expect(presetModules('full')).toEqual([...shippedModuleKeys])
    expect(presetModules('essential')).toEqual(['party', 'inventory', 'combat'])
    expect(modulePresets.essential).toEqual(['party', 'inventory', 'combat'])
  })

  it('returns a new array each time', () => {
    const first = presetModules('full')
    first.pop()
    expect(presetModules('full')).toHaveLength(8)
  })

  it('reads a set of modules as full, essential or custom, in any order', () => {
    expect(presetOf([...shippedModuleKeys].reverse())).toBe('full')
    expect(presetOf(['combat', 'party', 'inventory'])).toBe('essential')
    expect(presetOf(['party'])).toBe('custom')
    expect(presetOf(['party', 'inventory', 'combat', 'shops'])).toBe('custom')
    expect(presetOf([])).toBe('custom')
  })

  it('compares shipped keys only', () => {
    expect(presetOf([...shippedModuleKeys, 'atlas', 'memories'])).toBe('full')
    expect(presetOf(['party', 'inventory', 'combat', 'atlas'])).toBe('essential')
    expect(presetOf(['atlas', 'stronghold'])).toBe('custom')
    expect(presetOf(['party', 'party', 'inventory', 'combat'])).toBe('essential')
  })

  it('counts the shipped modules the Players see', () => {
    expect(shippedModuleCount(['party'])).toBe(1)
    expect(shippedModuleCount([...shippedModuleKeys, 'atlas'])).toBe(8)
    expect(shippedModuleCount(['party', 'party', 'atlas'])).toBe(1)
  })
})

describe('RYT-246 module groups', () => {
  it('groups the eight modules by the moment they are used, once each', () => {
    expect(moduleGroups.map((group) => [group.key, group.modules])).toEqual([
      ['table', ['party', 'combat', 'tabletop']],
      ['between', ['inventory', 'shops', 'quests', 'chronicles']],
      ['reference', ['glossary']],
    ])
    expect(moduleGroups.flatMap((group) => group.modules).sort()).toEqual(
      [...shippedModuleKeys].sort(),
    )
  })
})
