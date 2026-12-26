import { useEffect, type CSSProperties } from 'react'
import { Drawer } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { DrawerRoot } from '@/shared/ui/overlays'
import { useKeyboardInset } from '@/shared/ui/use-keyboard-inset'
import { usePhone } from '@/shared/ui/use-viewport'
import { Beside } from './beside'
import { closeCheatSheet, titleSelector } from './open-sheet'
import { SheetBody, SheetTitle } from './sheet-body'
import { sheetStore, useSheetStore } from './store'
import { Whole } from './whole'
import './sheet.css'

/** Where focus may be while the sheet is open over the page: in it, over it, or in a notice. */
const allowed = '[role="dialog"], .mantine-Notifications-root'

/** A page that is still arriving, or a part that comes back, gives focus to the page underneath. */
function holdFocus() {
  const onFocusIn = ({ target }: FocusEvent) => {
    if (!sheetStore.get().open || !(target instanceof Element) || target.closest(allowed)) return
    document.querySelector<HTMLElement>(titleSelector)?.focus({ preventScroll: true })
  }
  document.addEventListener('focusin', onFocusIn)
  return () => document.removeEventListener('focusin', onFocusIn)
}

/** The sheet in the frame it has now; each one draws it only while it is its own. */
export function CheatSheet() {
  const { open, shape } = useSheetStore()
  const dialog = open && shape !== 'beside'
  useEffect(() => (dialog ? holdFocus() : undefined), [dialog])
  return (
    <>
      {open && shape === 'beside' && <Beside />}
      <Over />
      <Whole />
    </>
  )
}

/** The sheet over the page: from below on phones, a panel at the right from 48em. */
function Over() {
  const { open, shape } = useSheetStore()
  const over = shape === 'over'
  const opened = open && over
  const phone = usePhone()
  const still = useReducedMotion()
  const area = useKeyboardInset(opened)
  // In pixels, as in the search: a rem would make it taller than the screen with large text.
  const root = { '--chs-height': `${Math.round(area.height * 0.94)}px` } as CSSProperties
  return (
    <DrawerRoot
      opened={opened}
      onClose={closeCheatSheet}
      // The host answers Escape: a definition open over the sheet closes first.
      closeOnEscape={false}
      returnFocus={false}
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'var(--chs-height)' : 440}
      // Into another frame it does not leave: it is already there.
      transitionProps={{ duration: still || !over ? 0 : 180 }}
      onExitTransitionEnd={sheetStore.gone}
      classNames={{ content: 'chs-content', body: 'chs-body' }}
      styles={{ root, inner: { bottom: area.inset } }}
    >
      {/* The turn or the table behind stays in sight. */}
      <Drawer.Overlay backgroundOpacity={0.3} />
      <Drawer.Content data-phone={phone || undefined}>
        <Drawer.Body>
          {over && (
            <SheetBody
              title={
                <Drawer.Title className="chs-title">
                  <SheetTitle />
                </Drawer.Title>
              }
            />
          )}
        </Drawer.Body>
      </Drawer.Content>
    </DrawerRoot>
  )
}
