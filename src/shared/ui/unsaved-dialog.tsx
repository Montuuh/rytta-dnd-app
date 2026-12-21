import { Button, Flex, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Modal } from './overlays'

/**
 * Before leaving something typed behind: `loses` when it goes for good, otherwise it waits on this
 * device. The way back to writing has the keyboard.
 */
export function UnsavedDialog({
  opened,
  loses,
  body,
  onStay,
  onGo,
}: {
  opened: boolean
  loses: boolean
  /** What happens with it, when there is more to say than the title does. */
  body?: string
  onStay: () => void
  onGo: () => void
}) {
  const { t } = useTranslation()
  const words = body ?? (loses ? null : t('cover.write.staysHere'))
  return (
    <Modal
      opened={opened}
      onClose={onStay}
      title={t(loses ? 'cover.write.discardTitle' : 'book.unsaved')}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      centered
    >
      <Stack gap="md">
        {words && <Text>{words}</Text>}
        <Flex direction={{ base: 'column-reverse', xs: 'row' }} justify="flex-end" gap="sm">
          <Button variant="default" mih={44} data-autofocus onClick={onStay}>
            {t('cover.write.keepWriting')}
          </Button>
          <Button variant="light" mih={44} color={loses ? 'red' : undefined} onClick={onGo}>
            {t(loses ? 'cover.write.discard' : 'cover.write.leave')}
          </Button>
        </Flex>
      </Stack>
    </Modal>
  )
}
