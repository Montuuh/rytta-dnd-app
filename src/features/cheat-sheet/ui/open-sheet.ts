import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { openerOf } from '@/shared/ui/opener'
import { firstLeaf, type LeafKey } from '../domain/leaves'
import { sheetStore, type OpenRule } from './store'

export const triggerSelector = '[data-cheat-trigger]'
export const titleSelector = '[data-cheat-title]'
const element = (selector: string) => document.querySelector<HTMLElement>(selector)

/** Where an opening starts; the host knows the fight and where the reader left the sheet. */
export type Start = { leaf: LeafKey; fromTop: boolean }
let start = (): Start => ({ leaf: firstLeaf, fromTop: false })
export const startFrom = (from: () => Start) => {
  start = from
}

export function openCheatSheet() {
  if (sheetStore.get().open) return
  const { leaf, fromTop } = start()
  if (fromTop) sheetStore.keepPlace(leaf, 0)
  sheetStore.open({ leaf, opener: openerOf() })
}

function end(how: 'closed' | 'left') {
  const { open, opener } = sheetStore.get()
  if (!open) return
  sheetStore.close()
  const back = () =>
    // Opened again before the last return ended: the new title keeps focus.
    sheetStore.get().open
      ? null
      : how === 'closed' && opener?.isConnected
        ? opener
        : ((how === 'closed' ? element(triggerSelector) : null) ?? element('#main-content'))
  back()?.focus({ preventScroll: true })
  focusWhenReady(back, { preventScroll: true, leaving: '.chs-content, .gl-sheet-content' })
}
/** The reader stays where they were. Safe to call twice. */
export const closeCheatSheet = () => end('closed')
/** A link of the sheet takes the reader to another screen. */
export const leaveCheatSheet = () => end('left')

export const readRule = (rule: OpenRule) => sheetStore.read(rule)
export const closeRule = () => sheetStore.read(null)

/** Escape and Back undo one step: the rule first, then the sheet. */
export const stepBack = () => (sheetStore.get().rule ? closeRule() : closeCheatSheet())
