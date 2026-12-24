import { Button } from '@mantine/core'
import { NotebookTabs } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { wantLeaves } from './leaves-part'
import { closeCheatSheet, openCheatSheet } from './open-sheet'
import { useSheetStore } from './store'

/** D2: the cheat sheet's own button in the DM's header, one touch on every screen. */
export function CheatSheetTrigger() {
  const { t } = useTranslation()
  const { open } = useSheetStore()
  return (
    <Button
      variant="subtle"
      className="account-button profile-trigger-btn chs-trigger"
      data-cheat-trigger=""
      leftSection={<NotebookTabs size={18} aria-hidden="true" />}
      aria-label={t('cheat.title')}
      aria-haspopup="dialog"
      aria-expanded={open}
      onPointerEnter={wantLeaves}
      onPointerDown={wantLeaves}
      onFocus={wantLeaves}
      onClick={open ? closeCheatSheet : openCheatSheet}
    >
      <span className="profile-label">{t('cheat.title')}</span>
    </Button>
  )
}
