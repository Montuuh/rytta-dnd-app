import type { LeafKey } from '../domain/leaves'

// The ids Mantine's Tabs gives its tabs, and the ones its panels would have: the leaves are a strip
// that scrolls, which its panels cannot be.
export const tabsId = 'cheat-sheet'
export const tabId = (leaf: LeafKey) => `${tabsId}-tab-${leaf}`
export const panelId = (leaf: LeafKey) => `${tabsId}-panel-${leaf}`
