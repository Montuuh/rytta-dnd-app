import { Suspense } from 'react'
import { useDocumentVisibility } from '@mantine/hooks'
import { useQuery } from '@tanstack/react-query'
import { useLocation } from 'react-router'
import { useAuth } from '@/features/auth'
import { useCampaign, useCampaignView, useIsRealDm } from '@/features/campaigns'
import { revealsQuery, useSeeReveals } from '@/features/inventory'
import { config } from '@/shared/lib/config'
import { lazyPart } from '@/shared/lib/failed-parts'
import { useShowOnScreen } from '@/shared/ui/show-context'

const RevealDialog = lazyPart(() =>
  import('./equipment/reveal').then((module) => ({ default: module.RevealDialog })),
)

/**
 * RYT-293: tells a Player what was found out of their things, on whatever screen of the campaign they are, one at a
 * time. Not to the DM nor in their view of a Player, not on the table's screen, and never over what is being shown.
 */
export function RevealLayer() {
  const realDm = useIsRealDm()
  const { playerPreview } = useCampaignView()
  const { pathname } = useLocation()
  if (config.VITE_DATA_MODE !== 'supabase' || realDm || playerPreview || /\/table$/.test(pathname))
    return null
  return <Reveals />
}

function Reveals() {
  const campaign = useCampaign()
  const { state } = useAuth()
  const reveals = useQuery(revealsQuery(state.user?.id ?? '', campaign.id))
  const see = useSeeReveals(campaign.id)
  const showing = useShowOnScreen()
  const visible = useDocumentVisibility() !== 'hidden'
  const next = reveals.data?.[0]
  if (!next || showing || !visible) return null
  return (
    <Suspense fallback={null}>
      <RevealDialog
        key={next.id}
        campaignId={campaign.id}
        reveal={next}
        onDone={() => void see([next.id])}
      />
    </Suspense>
  )
}
