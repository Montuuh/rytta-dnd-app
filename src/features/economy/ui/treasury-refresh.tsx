import { RefreshControl } from '@/shared/ui/refresh-control'
import { useTreasuryAnalysis } from '../api'

/** The Treasury's refresh control, handed to the command-centre shell so phones and tablets place it as the other panels' (the same cached snapshot). */
export function TreasuryRefresh({ campaignId }: { campaignId: string }) {
  const { query } = useTreasuryAnalysis(campaignId)
  return (
    <RefreshControl
      onRefresh={() => void query.refetch()}
      fetching={query.isFetching}
      updatedAt={query.dataUpdatedAt}
    />
  )
}
