import { Button, Modal } from '@mantine/core'
import { useReducedMotion } from '@mantine/hooks'
import { PanelRight, Pin } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useLocation } from 'react-router'
import { ModalRoot } from '@/shared/ui/overlays'
import { standsBeside } from '../domain/beside'
import { leafKeys } from '../domain/leaves'
import { leaveWhole } from './open-sheet'
import { SheetHead, SheetLeaves, SheetTitle } from './sheet-body'
import { sheetStore, useSheetStore } from './store'

/** D3: the four leaves of rules at once, for a tablet that stands on the table. */
export function Whole() {
  const { t } = useTranslation()
  const { open, shape, mine } = useSheetStore()
  const { pathname } = useLocation()
  const still = useReducedMotion()
  const whole = shape === 'whole'
  return (
    <ModalRoot
      opened={open && whole}
      // Back undoes one step; the cross closes the sheet.
      onClose={leaveWhole}
      closeOnEscape={false}
      returnFocus={false}
      fullScreen
      transitionProps={{ duration: still || !whole ? 0 : 180, transition: 'fade' }}
      onExitTransitionEnd={sheetStore.gone}
      classNames={{ content: 'chs-content chs-whole', body: 'chs-body' }}
    >
      <Modal.Overlay backgroundOpacity={0.3} />
      <Modal.Content>
        <Modal.Body>
          {whole && (
            <>
              <SheetHead
                title={
                  <Modal.Title className="chs-title">
                    <SheetTitle />
                  </Modal.Title>
                }
                tools={
                  <>
                    {leafKeys.includes('mine') && (
                      <Button
                        variant="default"
                        className="chs-tool"
                        leftSection={<Pin size={18} aria-hidden="true" />}
                        data-cheat-mine=""
                        aria-expanded={mine}
                        onClick={() => sheetStore.showMine(!mine)}
                      >
                        {t('cheat.leaf.mine')}
                      </Button>
                    )}
                    {standsBeside(pathname) && (
                      <Button
                        variant="default"
                        className="chs-tool"
                        leftSection={<PanelRight size={18} aria-hidden="true" />}
                        onClick={leaveWhole}
                      >
                        {t('cheat.beside')}
                      </Button>
                    )}
                  </>
                }
              />
              <SheetLeaves />
            </>
          )}
        </Modal.Body>
      </Modal.Content>
    </ModalRoot>
  )
}
