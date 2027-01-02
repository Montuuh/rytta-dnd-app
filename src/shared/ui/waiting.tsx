import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useBackToClose } from './use-back-to-close'
import './waiting.css'

const slowMs = 1500

/**
 * While a write is on its way what holds it stays: Back neither closes it nor leaves the page. It says
 * why as soon as somebody tries to close it, or when the answer takes its time.
 */
export function Waiting({ asked = false }: { asked?: boolean }) {
  const { t } = useTranslation()
  const [turn, setTurn] = useState(0)
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), slowMs)
    return () => window.clearTimeout(timer)
  }, [])
  const says = asked || slow || turn > 0
  return (
    <>
      <HeldEntry key={turn} onBack={() => setTurn(turn + 1)} />
      <p role="status" className="waiting" data-empty={says ? undefined : ''}>
        {says && t('stash.waits')}
      </p>
    </>
  )
}
function HeldEntry({ onBack }: { onBack: () => void }) {
  useBackToClose(true, onBack)
  return null
}
