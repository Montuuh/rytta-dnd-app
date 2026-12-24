import { useEffect, useState, type ReactNode } from 'react'
import { Alert, Button, type ButtonProps } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { Drawer } from '@/shared/ui/overlays'
import { useHoldSecondTap } from './use-second-tap'
import { useBackToClose } from '@/shared/ui/use-back-to-close'
import { usePhone } from '@/shared/ui/use-viewport'
import type { StashWriter } from '../api'
import type { StashAction } from '../data/repository'
import { useStashReasonText } from './reason-text'

/** Every sheet of the stash: from below on a phone, at the side from a tablet up. */
export function StashSheet({
  title,
  busy,
  content,
  onClose,
  children,
}: {
  title: ReactNode
  /** A write is on its way: the sheet waits with it, whatever is pressed. */
  busy: boolean
  /** Which of its contents it shows: a second tap never lands on the next one. */
  content: string
  onClose: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const phone = usePhone()
  const [asked, setAsked] = useState(false)
  if (asked && !busy) setAsked(false)
  useHoldSecondTap(content)
  return (
    <Drawer
      opened
      onClose={() => {
        if (busy) setAsked(true)
        else onClose()
      }}
      closeOnEscape={!busy}
      closeOnClickOutside={!busy}
      position={phone ? 'bottom' : 'right'}
      size={phone ? 'auto' : 420}
      title={title}
      closeButtonProps={{
        'aria-label': t('common.close'),
        'aria-disabled': busy || undefined,
        size: 44,
      }}
      classNames={{ content: 'stash-sheet', title: 'stash-sheet-title', body: 'stash-sheet-body' }}
    >
      {children}
      {busy && <Waiting asked={asked} />}
    </Drawer>
  )
}

const slowMs = 1500

/**
 * While a write is on its way what holds it stays: Back neither closes it nor leaves the page. It says
 * why as soon as somebody tries to close it, or when the answer takes its time.
 */
export function Waiting({ asked = false }: { asked?: boolean }) {
  const { t } = useTranslation()
  const [turn, setTurn] = useState(0)
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), slowMs)
    return () => window.clearTimeout(timer)
  }, [])
  const says = asked || slow || turn > 0
  return (
    <>
      <HeldEntry key={turn} onBack={() => setTurn(turn + 1)} />
      <p role="status" className="stash-line stash-waiting" data-empty={says ? undefined : ''}>
        {says && t('stash.waits')}
      </p>
    </>
  )
}
function HeldEntry({ onBack }: { onBack: () => void }) {
  useBackToClose(true, onBack)
  return null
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
  const mine = writer.asked?.kind === kind
  const lost = writer.reason === 'lost' && mine
  return (
    <Button
      {...props}
      // Enter still held from what brought the keyboard here is not a press of this.
      onKeyDown={(event) => event.repeat && event.preventDefault()}
      aria-disabled={(writer.held && !lost) || (blocked && !lost) || undefined}
      aria-describedby={describedBy}
      onClick={() => {
        if (lost) writer.retry()
        else if (!writer.held && !blocked) onAct()
      }}
    >
      {writer.pending && mine ? busy : lost ? t('common.retry') : children}
    </Button>
  )
}
