import { useState } from 'react'
import { ChevronRight, KeyRound } from 'lucide-react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from '@/shared/ui/kit/item'
import { Drawer, Modal } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import { joinRoute } from '../../domain/join-link'
import { JoinCodeForm } from './join-code-form'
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
      <Item
        variant="outline"
        className="join-row tw:min-h-14 tw:flex-nowrap tw:gap-3 tw:bg-card tw:text-left tw:hover:bg-accent"
        render={<button type="button" aria-haspopup="dialog" onClick={() => setOpened(true)} />}
      >
        <ItemMedia
          aria-hidden="true"
          className="tw:size-9 tw:rounded-md tw:bg-muted tw:text-primary"
        >
          <KeyRound size={18} />
        </ItemMedia>
        <ItemContent className="tw:min-w-0">
          <ItemTitle className="tw:text-base tw:font-semibold">{title}</ItemTitle>
        </ItemContent>
        <ItemActions aria-hidden="true" className="tw:text-muted-foreground">
          <ChevronRight size={18} />
        </ItemActions>
      </Item>
      {phone ? (
        <Drawer
          opened={opened}
          onClose={close}
          position="bottom"
          size="auto"
          title={title}
          classNames={{ content: 'join-sheet', title: 'join-sheet-title' }}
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
          classNames={{ title: 'join-sheet-title' }}
          closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        >
          {form}
        </Modal>
      )}
    </>
  )
}
