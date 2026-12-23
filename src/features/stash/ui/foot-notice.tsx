import { useEffect, useRef } from 'react'
import { Button, CloseButton } from '@mantine/core'
import { Undo2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { footRoom } from '@/shared/ui/foot-room'

export type Notice = {
  text: string
  /** It was refused: said at once. */
  failed?: boolean
  /** The take that can be given back from here. */
  groupId?: string
}

const showFor = 20_000

/** What just happened, over the bar, with the way back for twenty seconds. */
export function FootNotice({
  notice,
  busy,
  onGiveBack,
  onClose,
}: {
  notice: Notice
  busy: boolean
  onGiveBack: (groupId: string) => void
  onClose: () => void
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
      if (left <= 0) close.current()
    }, 500)
    return () => window.clearInterval(id)
  }, [notice, busy])
  const { groupId } = notice
  return (
    <div className="stash-notice" ref={box} data-failed={notice.failed || undefined}>
      <p className="user-copy" role={notice.failed ? 'alert' : undefined}>
        {notice.text}
      </p>
      {groupId && (
        <Button
          variant="default"
          size="compact-md"
          className="stash-notice-back"
          leftSection={<Undo2 size={18} aria-hidden="true" />}
          aria-disabled={busy || undefined}
          onClick={() => !busy && onGiveBack(groupId)}
        >
          {busy ? t('stash.givingBack') : t('stash.giveBack')}
        </Button>
      )}
      <CloseButton size={44} aria-label={t('stash.hideNotice')} onClick={onClose} />
    </div>
  )
}
