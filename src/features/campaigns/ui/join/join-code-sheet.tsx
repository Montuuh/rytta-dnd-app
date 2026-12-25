import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { KeyGlyph } from '@/shared/ui/glyphs/drawings/key'
import { Drawer, Modal } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { joinRoute } from '../../domain/join-link'
import { JoinCodeForm } from './join-code-form'
import '@/shared/ui/rows.css'
import './join.css'

/**
 * RYT-245 (I4 A): the "Unirse con un código" row of My campaigns and the small sheet it opens (a
 * dialog on a tablet). A complete code goes to the join page, which shows the table first.
 */
export function JoinCodeRow() {
  const { t } = useTranslation()
  const phone = usePhone()
  const navigate = useNavigate()
  const [opened, setOpened] = useState(false)
  const close = () => setOpened(false)
  const title = t('join.hub.row')
  const form = (
    <JoinCodeForm
      autoFocus
      onCode={(code) => {
        setOpened(false)
        void navigate(joinRoute(code))
      }}
    />
  )
  return (
    <>
      <div className="rows">
        <div className="rows-line">
          <button
            type="button"
            className="rows-press"
            aria-haspopup="dialog"
            onClick={() => setOpened(true)}
          >
            <span className="rows-face" aria-hidden="true">
              <KeyGlyph size={24} />
            </span>
            <span className="rows-words rows-name">{title}</span>
            <ChevronRight size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
      {phone ? (
        <Drawer
          opened={opened}
          onClose={close}
          position="bottom"
          size="auto"
          title={title}
          className="bottom-sheet"
          closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        >
          {form}
        </Drawer>
      ) : (
        <Modal
          opened={opened}
          onClose={close}
          centered
          size="sm"
          title={title}
          closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        >
          {form}
        </Modal>
      )}
    </>
  )
}
