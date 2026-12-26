import { Button, VisuallyHidden } from '@mantine/core'
import { useTranslation } from 'react-i18next'
import type { BookAuthor, Chapter, PenState } from '../domain/book'
import { authorName } from './words'

/** Someone else holds the pen (L6 A): ask for the turn, or take it after two minutes. */
export function PenNotice({
  id,
  pen,
  chapter,
  dm,
  writer,
  onTake,
  onAsk,
}: {
  id: string
  pen: PenState
  chapter: Chapter
  dm: boolean
  writer: string
  onTake: () => void
  onAsk: () => void
}) {
  const { t } = useTranslation()
  const seconds = Math.ceil(pen.takeIn / 1000)
  const wait = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
  const free = pen.idle || (pen.asked && pen.takeIn === 0)
  const line = pen.asked
    ? pen.takeIn > 0
      ? t('book.askedWait', { time: wait })
      : t('book.askedReady')
    : chapter.request
      ? t('book.otherAsked', { name: authorName(t, chapter.request.by) })
      : null
  const who = t(pen.idle ? 'book.writingIdle' : 'book.writing', { name: writer })
  // The live region says what changed; the clock ticks outside it so it is not read every second.
  const spoken = [
    who,
    pen.asked
      ? t(pen.takeIn > 0 ? 'book.askedPending' : 'book.askedReady')
      : chapter.request
        ? t('book.otherAsked', { name: authorName(t, chapter.request.by) })
        : null,
  ]
    .filter(Boolean)
    .join('. ')
  return (
    <div className="chr-book-pen" id={id} tabIndex={-1}>
      <VisuallyHidden role="status">{spoken}</VisuallyHidden>
      <span className="chr-book-pen-who user-copy" aria-hidden="true">
        {who}
        {line && <small>{line}</small>}
      </span>
      <span className="chr-book-pen-actions">
        {!pen.asked && !pen.idle && (
          <Button variant="default" size="compact-md" mih={44} onClick={onAsk}>
            {t('book.ask')}
          </Button>
        )}
        {(free || dm) && (
          <Button variant="default" size="compact-md" mih={44} onClick={onTake}>
            {t('book.takeNow')}
          </Button>
        )}
      </span>
    </div>
  )
}

/** Someone asks the writer for the turn (L6 A): hand it over, or go on writing. */
export function PenAsked({
  by,
  blocked = false,
  onGive,
  onKeep,
}: {
  by: BookAuthor
  /** What is written cannot be saved right now, so it cannot be handed over either. */
  blocked?: boolean
  onGive: () => void
  onKeep: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="chr-book-pen" role="status">
      <span className="chr-book-pen-who user-copy">
        {t('book.askedYou', { name: authorName(t, by) })}
      </span>
      <span className="chr-book-pen-actions">
        <Button
          variant="default"
          size="compact-md"
          mih={44}
          aria-disabled={blocked || undefined}
          onClick={() => !blocked && onGive()}
        >
          {t('book.give')}
        </Button>
        <Button variant="subtle" size="compact-md" mih={44} onClick={onKeep}>
          {t('book.keep')}
        </Button>
      </span>
    </div>
  )
}
