import { useState } from 'react'
import { Button } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { localizedName } from '@/shared/lib/translations'
import { Modal } from '@/shared/ui/overlays'
import type { ItemDefinition } from '../domain/item'
import { useSecretChoice } from './use-secret-choice'

/** RYT-293 (D1): asks the DM how something with a secret will be seen by whoever gets it. Null when they think better. */
export function HowSeen({
  campaignId,
  item,
  hide = false,
  accept,
  onDone,
}: {
  campaignId: string
  item: ItemDefinition
  /** Opened to hide it: the switch is on already. */
  hide?: boolean
  accept: string
  onDone: (made: ItemDefinition | null) => void
}) {
  const { t, i18n } = useTranslation()
  const { node, resolve } = useSecretChoice(campaignId, item, hide)
  const [state, setState] = useState<'ready' | 'pending' | 'failed' | 'curseText'>('ready')
  return (
    <Modal
      opened
      centered
      onClose={() => state !== 'pending' && onDone(null)}
      title={localizedName(item, i18n.language)}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      data-how-seen
    >
      {node}
      <p role="alert" className="secret-failed">
        {state === 'failed' && t('inventory.error.unavailable')}
        {state === 'curseText' && t('secret.error.curseText')}
      </p>
      <Button
        size="md"
        fullWidth
        data-autofocus
        loading={state === 'pending'}
        onClick={() => {
          setState('pending')
          void resolve(item).then(onDone, (failure) =>
            setState((failure as Error).message === 'curseText' ? 'curseText' : 'failed'),
          )
        }}
      >
        {accept}
      </Button>
    </Modal>
  )
}
