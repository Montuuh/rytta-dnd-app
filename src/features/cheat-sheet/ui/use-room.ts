import { useSyncExternalStore } from 'react'
import { readWindow } from '@/shared/ui/use-page-at-least'
import { hasRoom } from '../domain/beside'

const resized = (changed: () => void) => {
  window.addEventListener('resize', changed)
  // Larger letters move the page without another window.
  const observer = new ResizeObserver(changed)
  observer.observe(document.documentElement)
  return () => {
    window.removeEventListener('resize', changed)
    observer.disconnect()
  }
}

/** The window has room for more than the sheet over the page. */
export const useRoom = () =>
  useSyncExternalStore(
    resized,
    () => hasRoom(readWindow()),
    () => false,
  )
