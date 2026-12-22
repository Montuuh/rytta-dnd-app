import { Suspense, useMemo, type ComponentProps } from 'react'
import { lazyPart } from '@/shared/lib/failed-parts'
import { Outlet } from 'react-router'
import { useCampaign } from '@/features/campaigns'
import { config } from '@/shared/lib/config'
import { listingMarkId, TreasuryContext, type TreasuryTools } from '@/shared/ui/treasury-context'

// The pieces (and the rules they run) load when a price screen first draws one.
const Mark = lazyPart(() =>
  import('./listing-mark').then((module) => ({ default: module.ListingMark })),
)
const Fix = lazyPart(() =>
  import('./listing-mark').then((module) => ({ default: module.ListingFix })),
)
const Resale = lazyPart(() =>
  import('./resale-hint').then((module) => ({ default: module.ResaleHint })),
)
const Modifier = lazyPart(() =>
  import('./resale-hint').then((module) => ({ default: module.ModifierHint })),
)
const Check = lazyPart(() =>
  import('./proposal-check').then((module) => ({ default: module.ProposalCheck })),
)

function ListingMark(props: ComponentProps<typeof Mark>) {
  return (
    <Suspense fallback={<span id={listingMarkId(props.listingId)} hidden />}>
      <Mark {...props} />
    </Suspense>
  )
}
function ListingFix(props: ComponentProps<typeof Fix>) {
  return (
    <Suspense fallback={null}>
      <Fix {...props} />
    </Suspense>
  )
}
function ResaleHint(props: ComponentProps<typeof Resale>) {
  return (
    <Suspense fallback={null}>
      <Resale {...props} />
    </Suspense>
  )
}
function ModifierHint(props: ComponentProps<typeof Modifier>) {
  return (
    <Suspense fallback={null}>
      <Modifier {...props} />
    </Suspense>
  )
}
function ProposalCheck(props: ComponentProps<typeof Check>) {
  return (
    <Suspense fallback={null}>
      <Check {...props} />
    </Suspense>
  )
}

/**
 * RYT-209 (ADR 064): offers the Treasury's marks, fixes and checks to the screens that set prices,
 * only to the campaign DM of a live campaign. The pieces read the shared snapshot themselves, so
 * a DM who never opens a price screen never reads it from here.
 */
export function CampaignTreasuryLayer() {
  const campaign = useCampaign()
  const live = config.VITE_DATA_MODE === 'supabase' && campaign.role === 'dm'
  const tools = useMemo<TreasuryTools | null>(
    () =>
      live
        ? {
            campaignId: campaign.id,
            ListingMark,
            ListingFix,
            ResaleHint,
            ModifierHint,
            ProposalCheck,
          }
        : null,
    [live, campaign.id],
  )
  return (
    <TreasuryContext.Provider value={tools}>
      <Outlet />
    </TreasuryContext.Provider>
  )
}
