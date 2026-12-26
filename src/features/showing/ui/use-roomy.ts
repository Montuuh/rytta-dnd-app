import { useSyncExternalStore } from 'react'

const listen = (changed: () => void) => {
  window.addEventListener('resize', changed)
  return () => window.removeEventListener('resize', changed)
}
/** In letters, not in pixels: with large text a tablet has the room of a phone. */
const lettersAcross = () =>
  window.innerWidth / Number.parseFloat(getComputedStyle(document.documentElement).fontSize)

/** Whether the paper fits beside its fields at the width it is read with. */
export const useRoomy = () => useSyncExternalStore(listen, () => lettersAcross() >= 46)
