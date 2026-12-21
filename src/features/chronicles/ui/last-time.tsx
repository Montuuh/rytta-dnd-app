import { lazy, Suspense, useState } from 'react'
import { useChronicleAccess } from '../api'
import { lastTimeSeen } from './last-time-memory'
import './last-time.css'

// An adornment of Grupo: when its part cannot load (no connection), the characters still open.
const LastTimeCard = lazy(() =>
  import('./last-time-card').then(
    (module) => ({ default: module.LastTimeCard }),
    () => ({ default: () => null }),
  ),
)

/**
 * RYT-258 (H9): "La última vez" at the top of Grupo. Its room is kept from the first paint, so a
 * slow answer never pushes the characters down; a table known to have told nothing gets none.
 */
export function LastTime() {
  const { campaign, userId } = useChronicleAccess()
  return <Room key={`${userId}:${campaign.id}`} campaignId={campaign.id} />
}

function Room({ campaignId }: { campaignId: string }) {
  const [before] = useState(() => lastTimeSeen(campaignId))
  return (
    <div className="last-time">
      <div className="last-time-room" data-kept={before !== 'none' || undefined}>
        <Suspense fallback={null}>
          <LastTimeCard />
        </Suspense>
      </div>
    </div>
  )
}
