import { useEffect, useRef, type ReactNode } from 'react'
import { Button, CloseButton } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import { footRoom } from '@/shared/ui/foot-room'

export type Notice = {
  text: string
  /** It did not go through, or nobody knows: said at once. */
  failed?: boolean
  /** No answer came: the button asks again for the same. */
  unknown?: boolean
  /** The take that can be given back from here. */
  groupId?: string
}
type Action = { label: string; icon?: ReactNode; onPress: () => void }

const showFor = 20_000

/** What just happened, over the bar, with the way back for twenty seconds. */
export function FootNotice({
  text,
  failed = false,
  action,
  busy = false,
  onClose,
}: {
  text: string
  failed?: boolean
  action?: Action
  /** The action is on its way. */
  busy?: boolean
  /** `pressed`: by its cross, not by the clock. */
  onClose: (pressed: boolean) => void
}) {
  const { t } = useTranslation()
  const box = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  })
  useEffect(() => footRoom(box.current), [])
  useEffect(() => {
    // The time stops while a pointer or the keyboard is on it.
    let left = showFor
    const id = window.setInterval(() => {
      if (busy || box.current?.matches(':hover, :focus-within')) return
      left -= 500
      if (left <= 0) close.current(false)
    }, 500)
    return () => window.clearInterval(id)
  }, [text, busy])
  return (
    <div className="stash-notice" ref={box} data-failed={failed || undefined}>
      <p className="user-copy" role={failed ? 'alert' : undefined}>
        {text}
      </p>
      {action && (
        <Button
          variant="default"
          size="compact-md"
          className="stash-notice-back"
          leftSection={action.icon}
          aria-disabled={busy || undefined}
          onClick={() => !busy && action.onPress()}
        >
          {action.label}
        </Button>
      )}
      <CloseButton size={44} aria-label={t('stash.hideNotice')} onClick={() => onClose(true)} />
    </div>
  )
}
