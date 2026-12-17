import { notifications, notificationsStore } from '@mantine/notifications'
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
  'factionInUse',
  'overlaps',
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

const control = 'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])'

/** Where Mantine shows its notices, one root per corner or edge. */
export const noticesRoot = '.mantine-Notifications-root'

/**
 * Calls `changed` once a frame later when a notice at the foot is shown, changed, settled after
 * its entrance or closed. Watched for changes, not sizes: a notice entering while the map measures
 * its people would change size twice in one frame, which a ResizeObserver reports as a loop.
 */
export function watchNotices(changed: () => void) {
  const root = document.querySelector<HTMLElement>(`${noticesRoot}[data-position="bottom-center"]`)
  if (!root) return () => undefined
  let frame = 0
  const later = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(changed)
  }
  const observer = new MutationObserver(later)
  observer.observe(root, { childList: true, subtree: true, attributes: true, characterData: true })
  root.addEventListener('transitionend', later)
  return () => {
    cancelAnimationFrame(frame)
    observer.disconnect()
    root.removeEventListener('transitionend', later)
  }
}

/** Says what just happened and offers Undo for a while. */
export function useUndoNotice() {
  const { t } = useTranslation()
  /**
   * `below` puts it at the foot of the screen, clear of the header, as on the threads map. After
   * Undo the keyboard goes back to what had it when the notice opened, or `onLost` places it when
   * that is gone or turned off. Answers the notice's id.
   */
  return (text: string, onUndo: () => Promise<void>, below = false, onLost?: () => void) => {
    const id = `chronicles-${crypto.randomUUID()}`
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    // A control, not the page or a region that took the focus when it opened.
    const restore = () => {
      if (
        opener?.isConnected &&
        opener.matches(control) &&
        !opener.matches(':disabled, [aria-disabled="true"]')
      )
        opener.focus({ preventScroll: true })
      else onLost?.()
    }
    notifications.show({
      id,
      ...(below ? { position: 'bottom-center' as const } : {}),
      message: <UndoLine id={id} text={text} onUndo={onUndo} restore={restore} />,
      autoClose: 10_000,
      withCloseButton: true,
      closeButtonProps: {
        'aria-label': t('common.close'),
        size: 44,
      } as never,
    })
    return id
  }
}

/** Whether a notice is still on screen. */
export const noticeShown = (id: string) =>
  notificationsStore.getState().notifications.some((n) => n.id === id)
