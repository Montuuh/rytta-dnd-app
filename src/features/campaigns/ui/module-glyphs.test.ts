import { expect, it } from 'vitest'
import { allDifferent } from '@/shared/ui/glyphs/drawn.testing'
import { dmPanelIcons } from './dm-panel-meta'
import { campaignModules } from './module-catalog'

it('draws every module and every panel of the DM, no two alike', () => {
  expect(
    allDifferent(Object.fromEntries(campaignModules.map(({ key, glyph }) => [key, glyph]))),
  ).toBe(true)
  expect(allDifferent(dmPanelIcons)).toBe(true)
})
