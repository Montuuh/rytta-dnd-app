import { useEffect, useRef } from 'react'
import { notifications } from '@mantine/notifications'
import { useSearchParams } from 'react-router'

/**
 * A link that arrived naming something that is not there (removed, or not for this viewer) says
 * so once and leaves the address clean, instead of opening nothing.
 */
export function useMissingLink(param: string, missing: boolean, message: string) {
  const [params, setParams] = useSearchParams()
  const value = params.get(param)
  // Only the link the place was opened with; what the place itself sets is already there.
  const arrived = useRef(value)
  useEffect(() => {
    if (!value || value !== arrived.current || !missing) return
    arrived.current = null
    notifications.show({ color: 'yellow', message })
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete(param)
        return next
      },
      { replace: true },
    )
  }, [value, missing, message, param, setParams])
}
