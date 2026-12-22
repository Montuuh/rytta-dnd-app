import { Suspense, useState } from 'react'
import { lazyPart } from '@/shared/lib/failed-parts'
import { useChronicleAccess } from '../api'
import { hadLastTime } from './last-time-memory'
import './last-time.css'

// An adornment of Grupo: when its part cannot load (no connection), the characters still open.
const LastTimeCard = lazyPart(() =>
  import('./last-time-card').then(
    (module) => ({ default: module.LastTimeCard }),
    () => ({ default: () => null }),
  ),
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

function Room({ campaignId }: { campaignId: string }) {
  const [kept, setKept] = useState(() => hadLastTime(campaignId))
  return (
    <div className="last-time">
      <div className="last-time-room" data-kept={kept || undefined}>
        <Suspense fallback={null}>
          <LastTimeCard onNothing={() => setKept(false)} />
        </Suspense>
      </div>
    </div>
  )
}
