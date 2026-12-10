import { notifications } from '@mantine/notifications'
import { useTranslation } from 'react-i18next'
import { bookCode } from '../domain/book'
import type { ChronicleErrorCode } from '../domain/chronicle'
import { UndoLine } from './undo-line'

const codes: ChronicleErrorCode[] = [
  'forbidden',
  'stale',
  'quota',
  'invalid',
  'gone',
  'removed',
  'taken',
  'inUse',
  'episodeTaken',
  'pen',
]

/** A refused or failed write, said in words. */
export function useSaveFailed() {
  const { t } = useTranslation()
  return (error: unknown) => {
    const message = error instanceof Error ? error.message : ''
    const code = codes.find((c) => c === message) ?? 'unavailable'
    notifications.show({ color: 'red', message: t(`chronicles.saveError.${code}`) })
  }
}

/** RYT-216: a refused book write, said in words. */
export function useBookFailed() {
  const { t } = useTranslation()
  return (error: unknown) =>
    notifications.show({
      color: 'red',
      message: t(`book.saveError.${bookCode(error)}`),
    })
}

/** Says what just happened and offers Undo for a while. */
export function useUndoNotice() {
  const { t } = useTranslation()
  /** `below` puts it at the foot of the screen, clear of the header, as on the threads map. */
  return (text: string, onUndo: () => Promise<void>, below = false) => {
    const id = `chronicles-${crypto.randomUUID()}`
    notifications.show({
      id,
      ...(below ? { position: 'bottom-center' as const } : {}),
      message: <UndoLine id={id} text={text} onUndo={onUndo} />,
      autoClose: 10_000,
      withCloseButton: true,
      closeButtonProps: { 'aria-label': t('common.close'), size: 44 } as never,
    })
  }
}
