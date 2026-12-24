import type { ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth'
import { campaignPackImagesOptions, noPackImages } from '@/shared/api/pack-images'
import { PackImagesContext } from '@/shared/ui/pack-images-context'
import { campaignsQuery } from '../api'
import { CampaignContext } from '../campaign-context'

/**
 * The open campaign for what lives in the frame, outside its pages: a sheet or a line that goes with the
 * reader from one to another. It reads what `CampaignBoundary` has read; without it, nothing is drawn.
 */
export function CampaignScope({
  campaignId,
  children,
}: {
  campaignId: string
  children: ReactNode
}) {
  const { state } = useAuth()
  const userId = state.user?.id
  const campaigns = useQuery({ ...campaignsQuery(userId ?? ''), enabled: Boolean(userId) })
  const campaign = campaigns.data?.find(({ id }) => id === campaignId)
  const images = useQuery(campaignPackImagesOptions(campaign ? userId : undefined, campaignId))
  if (!campaign) return null
  return (
    <CampaignContext.Provider value={campaign}>
      <PackImagesContext.Provider value={images.data ?? noPackImages}>
        {children}
      </PackImagesContext.Provider>
    </CampaignContext.Provider>
  )
}
