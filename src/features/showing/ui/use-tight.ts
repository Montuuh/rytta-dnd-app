import { useMediaQuery } from '@mantine/hooks'
import { useLocation } from 'react-router'
import { usePhone } from '@/shared/ui/use-viewport'

const fight = /^\/campaign\/[^/]+\/combat(?:\/|$)/
const map = /^\/campaign\/[^/]+\/tabletop\/[^/]+/

/** Where there is least room the strip keeps to one row: a phone on its side, a fight on a phone, and
 * the map, where it lies over the board. Who has opened it waits behind "Ver". */
export function useTight() {
  const phone = usePhone()
  const low = useMediaQuery('(max-height: 30em)', undefined, { getInitialValueInEffect: false })
  const { pathname } = useLocation()
  return (
    low || map.test(pathname) || (phone && (fight.test(pathname) || pathname.endsWith('/tabletop')))
  )
}
