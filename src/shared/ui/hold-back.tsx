import { useState } from 'react'
import { useBackToClose } from './use-back-to-close'

/** While it is mounted, Back does nothing: it neither closes the sheet around it nor leaves the page. */
export function HoldBack() {
  const [turn, setTurn] = useState(0)
  return <HeldEntry key={turn} onBack={() => setTurn(turn + 1)} />
}
function HeldEntry({ onBack }: { onBack: () => void }) {
  useBackToClose(true, onBack)
  return null
}
