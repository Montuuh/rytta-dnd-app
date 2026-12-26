import { Suspense, useCallback, useEffect, useState } from 'react'
import { lazyPart } from '@/shared/lib/failed-parts'
import { useChronicleAccess } from '../api'
import { hadLastTime } from './last-time-memory'
import { PartBoundary } from '@/shared/ui/part-boundary'
import './last-time.css'

// An adornment of Grupo: when its part cannot load (no connection), the characters still open.
const LastTimeCard = lazyPart(() =>
  import('./last-time-card').then((module) => ({ default: module.LastTimeCard })),
)

/**
 * RYT-258 (H9): "La última vez" at the top of Grupo. Where this device saw it before, its room is
 * kept from the first paint, so a slow answer does not push the characters down; it is given back
 * once the answer brings nothing or fails. Anywhere else nothing is kept for it.
 */
export function LastTime() {
  const { campaign, userId } = useChronicleAccess()
  return <Room key={`${userId}:${campaign.id}`} campaignId={campaign.id} />
}

/** In the card's place when its part cannot load. */
function Nothing({ tell }: { tell: () => void }) {
  useEffect(tell, [tell])
  return null
}

function Room({ campaignId }: { campaignId: string }) {
  const [kept, setKept] = useState(() => hadLastTime(campaignId))
  const giveBack = useCallback(() => setKept(false), [])
  return (
    <div className="last-time">
      <div className="last-time-room" data-kept={kept || undefined}>
        <PartBoundary fallback={<Nothing tell={giveBack} />}>
          <Suspense fallback={null}>
            <LastTimeCard onNothing={giveBack} />
          </Suspense>
        </PartBoundary>
      </div>
    </div>
  )
}
