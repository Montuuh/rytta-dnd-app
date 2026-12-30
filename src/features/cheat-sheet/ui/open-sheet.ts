import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { openerOf } from '@/shared/ui/opener'
import { firstLeaf, type LeafKey } from '../domain/leaves'
import { sheetStore, type OpenRule } from './store'

export const triggerSelector = '[data-cheat-trigger]'
export const titleSelector = '[data-cheat-title]'
/** The one in sight: the map has its own while it hides the page's header (RYT-281). */
const element = (selector: string) => {
  const all = [...document.querySelectorAll<HTMLElement>(selector)]
  return all.find((one) => one.getClientRects().length > 0) ?? all[0] ?? null
}

/**
 * Where an opening starts; the host knows the fight, where the reader left the sheet and whether it
 * can stand beside this screen now.
 */
export type Start = { leaf: LeafKey; fromTop: boolean; beside: boolean }
let start = (): Start => ({ leaf: firstLeaf, fromTop: false, beside: false })
export const startFrom = (from: () => Start) => {
  start = from
}

export function openCheatSheet() {
  const { open, shape } = sheetStore.get()
  // Asked for from the search, it may be at the side already.
  if (open) return shape === 'beside' ? focusTitle() : undefined
  const { leaf, fromTop, beside } = start()
  if (fromTop) sheetStore.keepPlace(leaf, 0)
  sheetStore.open({ leaf, opener: openerOf(), shape: beside ? 'beside' : 'over' })
  if (beside) stand()
}

/** At the side it stays, and opens there again, until it is closed there. */
function stand() {
  sheetStore.keep(true)
  sheetStore.reshape('beside')
  focusTitle()
}
/** The other two shapes are dialogs, which take focus by themselves. */
const focusTitle = () =>
  focusWhenReady(titleSelector, { preventScroll: true, leaving: '.chs-content[role="dialog"]' })

/** The four leaves at once. */
export const openWhole = () => sheetStore.reshape('whole')
/** From the whole sheet back to the side of the fight or the map, or over any other page. */
export function leaveWhole() {
  if (sheetStore.get().shape !== 'whole') return
  if (start().beside) stand()
  else sheetStore.reshape('over')
}

/** Back at the side by itself, where it was left: nobody asked for it now, so focus stays. */
export function returnToSide(leaf: LeafKey) {
  sheetStore.open({ leaf, opener: null, shape: 'beside' })
}
/** The window has no room for it any more; it returns with the room. Focus stays, too. */
export function stepAside() {
  sheetStore.close()
  sheetStore.gone()
}

function end(how: 'closed' | 'left') {
  const { open, opener, shape } = sheetStore.get()
  if (!open) return
  if (how === 'closed' && start().beside) sheetStore.keep(false)
  sheetStore.close()
  // It is no dialog: nothing says later that it has left.
  if (shape === 'beside') sheetStore.gone()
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
/** The reader is on another screen, where what was open over the last one has no place. */
export const dropCheatSheet = () => end('left')
/**
 * A link of the sheet takes the reader to another screen. At the side it goes on if that screen is
 * a fight or a map, and the host puts it away if it is not.
 */
export const leaveCheatSheet = () =>
  sheetStore.get().shape === 'beside' ? closeRule() : dropCheatSheet()

export const readRule = (rule: OpenRule) => sheetStore.read(rule)
export const closeRule = () => sheetStore.read(null)
export const closeMine = () => sheetStore.showMine(false)

/** Escape and Back undo one step. At the side there is nothing to undo but a rule read whole. */
export function stepBack() {
  const { rule, mine, shape } = sheetStore.get()
  if (rule) closeRule()
  else if (mine) closeMine()
  else if (shape === 'whole') leaveWhole()
  else if (shape === 'over') closeCheatSheet()
}
