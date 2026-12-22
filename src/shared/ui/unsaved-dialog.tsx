import { Button, Flex, Stack, Text } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Modal } from './overlays'

/** Before something typed goes for good. The way back to writing has the keyboard. */
export function UnsavedDialog({
  opened,
  body,
  onStay,
  onGo,
}: {
  opened: boolean
  /** What happens with it, when there is more to say than the title does. */
  body?: string
  onStay: () => void
  onGo: () => void
}) {
  const { t } = useTranslation()
  return (
    <Modal
      opened={opened}
      onClose={onStay}
      title={t('cover.write.discardTitle')}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      centered
    >
      <Stack gap="md">
        {body && <Text>{body}</Text>}
        <Flex direction={{ base: 'column-reverse', xs: 'row' }} justify="flex-end" gap="sm">
          <Button variant="default" mih={44} data-autofocus onClick={onStay}>
            {t('cover.write.keepWriting')}
          </Button>
          <Button variant="light" mih={44} color="red" onClick={onGo}>
            {t('cover.write.discard')}
          </Button>
        </Flex>
      </Stack>
    </Modal>
  )
}
