import { useEffect, type CSSProperties, type ReactNode } from 'react'
import { CloseButton, Drawer, Tabs } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { useTranslation } from 'react-i18next'
import { DrawerRoot } from '@/shared/ui/overlays'
import { useKeyboardInset } from '@/shared/ui/use-keyboard-inset'
import { usePhone } from '@/shared/ui/use-viewport'
import { isLeaf, leafKeys } from '../domain/leaves'
import { useLeaves } from './leaves-part'
import { closeCheatSheet, titleSelector } from './open-sheet'
import { panelId, tabsId } from './panel-ids'
import { Failure, Hinges, Waiting } from './sheet-parts'
import { sheetStore, useSheetStore } from './store'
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

/** The sheet over the page: from below on phones, a panel at the right from 48em. */
export function CheatSheet() {
  const { open } = useSheetStore()
  const phone = usePhone()
  const still = useReducedMotion()
  const area = useKeyboardInset(open)
  useEffect(() => (open ? holdFocus() : undefined), [open])
  // In pixels, as in the search: a rem would make it taller than the screen with large text.
  const root = { '--chs-height': `${Math.round(area.height * 0.94)}px` } as CSSProperties
  return (
    <DrawerRoot
      opened={open}
      onClose={closeCheatSheet}
      // The host answers Escape: a definition open over the sheet closes first.
      closeOnEscape={false}
      returnFocus={false}
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'var(--chs-height)' : 440}
      transitionProps={{ duration: still ? 0 : 180 }}
      onExitTransitionEnd={sheetStore.gone}
      classNames={{ content: 'chs-content', body: 'chs-body' }}
      styles={{ root, inner: { bottom: area.inset } }}
    >
      {/* The turn or the table behind stays in sight. */}
      <Drawer.Overlay backgroundOpacity={0.3} />
      <Drawer.Content data-phone={phone || undefined}>
        <Drawer.Body>
          <SheetBody
            title={
              <Drawer.Title className="chs-title">
                <SheetTitle />
              </Drawer.Title>
            }
          />
        </Drawer.Body>
      </Drawer.Content>
    </DrawerRoot>
  )
}

/** Takes focus at the opening. */
export function SheetTitle() {
  const { t } = useTranslation()
  return (
    <span tabIndex={-1} data-autofocus="" data-cheat-title="">
      {t('cheat.title')}
    </span>
  )
}

/** What every shape of the sheet holds: its head, the names of the leaves and the leaves. */
export function SheetBody({ title, tools }: { title: ReactNode; tools?: ReactNode }) {
  const { t } = useTranslation()
  const { leaf } = useSheetStore()
  const { Leaves, failed, reloads, retry } = useLeaves()
  return (
    <>
      <div className="chs-head">
        {title}
        {tools}
        <CloseButton
          size={44}
          iconSize={22}
          aria-label={t('cheat.close')}
          onClick={closeCheatSheet}
        />
      </div>
      <Tabs
        id={tabsId}
        value={leaf}
        onChange={(value) => isLeaf(value) && sheetStore.show(value)}
        unstyled
        className="chs-frame"
      >
        <Tabs.List className="chs-tabs" aria-label={t('cheat.leaves')}>
          {leafKeys.map((key) => (
            <Tabs.Tab
              key={key}
              value={key}
              className="chs-tab"
              aria-controls={Leaves ? panelId(key) : undefined}
            >
              {t(`cheat.leaf.${key}`)}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        <div className="chs-in">
          {Leaves ? (
            <Leaves />
          ) : (
            <div className="chs-leaf">
              <div className="chs-scroll">
                {failed ? (
                  <Failure
                    text={t('cheat.loadError')}
                    action={t(reloads ? 'error.reload' : 'common.retry')}
                    onAction={reloads ? () => window.location.reload() : retry}
                  />
                ) : (
                  <Waiting />
                )}
              </div>
              <Hinges />
            </div>
          )}
        </div>
      </Tabs>
    </>
  )
}
