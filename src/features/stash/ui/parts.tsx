import type { ReactNode } from 'react'
import { Alert, Button, type ButtonProps } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Drawer } from '@/shared/ui/overlays'
import { usePhone } from '@/shared/ui/use-viewport'
import type { StashWriter } from '../api'
import type { StashAction } from '../data/repository'
import { useStashReasonText } from './reason-text'

/** Every sheet of the stash: from below on a phone, at the side from a tablet up. */
export function StashSheet({
  title,
  onClose,
  children,
}: {
  title: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  return (
    <Drawer
      opened
      onClose={onClose}
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'auto' : 420}
      title={title}
      closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
      classNames={{ content: 'stash-sheet', title: 'stash-sheet-title', body: 'stash-sheet-body' }}
    >
      {children}
    </Drawer>
  )
}

/** Why the last write did not go through. Nothing is said twice: a change of gold has its own line. */
export function WriteFailure({ writer }: { writer: StashWriter }) {
  const text = useStashReasonText()
  if (!writer.reason || writer.reason === 'stale') return null
  return (
    <Alert color="red" role="alert" className="stash-failure">
      {text(writer.reason)}
    </Alert>
  )
}

/**
 * The button that moves things. While its write is on the way it says so and a second press does
 * nothing; after an answer that never came it sends the same request again.
 */
export function ActButton({
  writer,
  kind,
  busy,
  blocked = false,
  describedBy,
  onAct,
  children,
  ...props
}: Omit<ButtonProps, 'onClick'> & {
  writer: StashWriter
  kind: StashAction['kind']
  busy: string
  blocked?: boolean
  describedBy?: string
  onAct: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const lost = writer.reason === 'lost' && writer.lastKind === kind
  return (
    <Button
      {...props}
      aria-disabled={writer.pending || (blocked && !lost) || undefined}
      aria-describedby={describedBy}
      onClick={() => {
        if (writer.pending) return
        if (lost) writer.retry()
        else if (!blocked) onAct()
      }}
    >
      {writer.action?.kind === kind ? busy : lost ? t('common.retry') : children}
    </Button>
  )
}
