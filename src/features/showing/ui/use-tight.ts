import { useMediaQuery } from '@mantine/hooks'
import { useLocation } from 'react-router'
import { usePhone } from '@/shared/ui/use-viewport'

const table = /^\/campaign\/[^/]+\/(?:combat|tabletop)(?:\/|$)/

/** Where there is least height the strip keeps to one row: a phone on its side, and on a phone a fight
 * or the map. Who has opened it waits behind "Ver". */
export function useTight() {
  const phone = usePhone()
  const low = useMediaQuery('(max-height: 30em)', undefined, { getInitialValueInEffect: false })
  const { pathname } = useLocation()
  return low || (phone && table.test(pathname))
}
