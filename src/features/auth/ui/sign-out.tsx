import { useRef, useState } from 'react'
import { Button, Flex, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { unsentDeviceData } from '@/shared/lib/device-data'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { Modal } from '@/shared/ui/overlays'
import { useAuth } from '../auth-context'

/**
 * Signing out takes this device's unsent notes and drafts away; with something still unsent,
 * it asks first.
 */
export function useSignOut() {
  const { t } = useTranslation()
  const { controller } = useAuth()
  const [asking, setAsking] = useState(false)
  // Cancel gives the keyboard back to what opened the question: a menu item is gone by then,
  // so its menu's trigger.
  const opener = useRef<HTMLElement | null>(null)
  const leave = () => {
    setAsking(false)
    void controller?.signOut()
  }
  const cancel = () => {
    setAsking(false)
    const back = opener.current
    if (back) focusWhenReady(() => (back.isConnected ? back : null))
  }
  const request = () => {
    if (!unsentDeviceData()) return leave()
    const active = document.activeElement as HTMLElement | null
    const menu = active?.closest<HTMLElement>('[role="menu"]')
    opener.current =
      (menu?.id && document.querySelector<HTMLElement>(`[aria-controls="${menu.id}"]`)) || active
    setAsking(true)
  }
  const dialog = (
    <Modal
      opened={asking}
      onClose={cancel}
      title={t('auth.signOutUnsent.title')}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      centered
    >
      <Stack gap="md">
        <Text>{t('auth.signOutUnsent.body')}</Text>
        <Flex direction={{ base: 'column-reverse', xs: 'row' }} justify="flex-end" gap="sm">
          <Button variant="default" onClick={cancel}>
            {t('action.cancel')}
          </Button>
          <Button color="red" variant="light" onClick={leave}>
            {t('auth.signOutUnsent.confirm')}
          </Button>
        </Flex>
      </Stack>
    </Modal>
  )
  return { request, dialog }
}
