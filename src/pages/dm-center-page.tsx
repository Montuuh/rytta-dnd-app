import { Suspense } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Navigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  CampaignMembers,
  DmPanelTitle,
  QueryFeedback,
  partyLevelHref,
  useCampaign,
  useCampaignView,
} from '@/features/campaigns'
import { BestiaryMenu, BestiaryPanel } from '@/features/combat'
import { CampaignContentPanel } from '@/features/campaign-content'
import {
  characterRosterQuery,
  hasActiveCharacter,
  MemberCharacterLine,
  MemberCharacterSheet,
  PartyFace,
  rosterOf,
} from '@/features/characters'
import { TreasuryPanel, TreasuryRefresh } from '@/features/economy'
import { useCampaignPortraits, usePendingProposalCount } from '@/features/inventory'
import { useAuth } from '@/features/auth'
import { useAiTools } from '@/shared/ui/ai-tools-context'
import { ItemStore } from './item-store'
import { lazyPart } from '@/shared/lib/failed-parts'
import { PartBoundary } from '@/shared/ui/part-boundary'
import { usePhone } from '@/shared/ui/use-viewport'

// RYT-233: the AI connections feature loads on its own, never with the app shell.
const CampaignAiPanel = lazyPart(() =>
  import('@/features/ai-connections').then((module) => ({ default: module.CampaignAiPanel })),
)

export function DmCenterPage() {
  const campaign = useCampaign()
  const [params] = useSearchParams()
  // RYT-179: Prepare session is no longer a panel; its steps are pending work on the home.
  if (params.get('panel') === 'prepare') return <Navigate to={`/campaign/${campaign.id}`} replace />
  // RYT-232: the retired Party level panel answers with the Party view, where the level now lives.
  if (params.get('panel') === 'level')
    return <Navigate to={partyLevelHref(campaign.id, params.get('do') === 'set')} replace />
  return <DmCenter />
}

function DmCenter() {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const { state } = useAuth()
  const { playerPreview } = useCampaignView()
  const phone = usePhone()
  const [params] = useSearchParams()
  const dm = campaign.role === 'dm' && !playerPreview
  const encounter = params.get('panel') === 'bestiary' ? params.get('encounter') : null
  const focusedBestiary = dm && Boolean(encounter)
  const manage = dm && !focusedBestiary
  const roster = useQuery({ ...characterRosterQuery(state.user!.id, campaign.id), enabled: manage })
  const portraits = useCampaignPortraits(campaign.id)
  const face = (id: string, name: string) => (
    <PartyFace
      campaignId={campaign.id}
      characterId={id}
      name={name}
      path={portraits.get(id)}
      size={44}
    />
  )
  const proposals = usePendingProposalCount(campaign.id, manage)
  // RYT-195 (P21 A): adventures and long imports in preparation, beside the campaign's content.
  const JobsPanel = useAiTools()?.JobsPanel
  if (focusedBestiary) return <BestiaryPanel key={encounter} campaignId={campaign.id} />

  return (
    <CampaignMembers
      itemsPanel={dm ? <ItemStore campaignId={campaign.id} /> : undefined}
      bestiaryPanel={dm ? <BestiaryPanel campaignId={campaign.id} /> : undefined}
      // From 48em the panel shows its own title, with the menu beside it.
      bestiaryMenu={dm && phone ? <BestiaryMenu campaignId={campaign.id} /> : undefined}
      contentPanel={
        dm ? (
          <>
            {JobsPanel && <JobsPanel />}
            <CampaignContentPanel
              campaignId={campaign.id}
              title={<DmPanelTitle panel="content" id="campaign-content-title" />}
            />
          </>
        ) : undefined
      }
      treasuryPanel={
        dm ? (
          <PartBoundary look="panel" name={t('dm.panelTreasury')}>
            <Suspense fallback={<QueryFeedback pending error={false} retry={() => {}} />}>
              <TreasuryPanel campaignId={campaign.id} />
            </Suspense>
          </PartBoundary>
        ) : undefined
      }
      treasuryRefresh={dm ? <TreasuryRefresh campaignId={campaign.id} /> : undefined}
      aiPanel={
        dm ? (
          <PartBoundary look="panel" name={t('dm.panelAi')}>
            <Suspense fallback={<QueryFeedback pending error={false} retry={() => {}} />}>
              <CampaignAiPanel campaignId={campaign.id} />
            </Suspense>
          </PartBoundary>
        ) : undefined
      }
      rosterFeedback={
        <QueryFeedback
          pending={roster.isPending}
          error={roster.isError}
          cause={roster.error}
          retry={() => void roster.refetch()}
        />
      }
      memberCharacters={(member) =>
        roster.isSuccess &&
        (member.role === 'player' || hasActiveCharacter(roster.data, member.user_id)) ? (
          <MemberCharacterLine
            campaignId={campaign.id}
            userId={member.user_id}
            roster={roster.data}
            showEmpty={member.role === 'player'}
          />
        ) : null
      }
      memberFace={(member) => {
        const active = rosterOf(roster.data ?? [], member.user_id).active
        return active ? face(active.id, active.name) : null
      }}
      characterFace={face}
      memberCharacterSheet={(member, sheet) =>
        roster.isSuccess ? (
          <MemberCharacterSheet
            campaignId={campaign.id}
            userId={member.user_id}
            roster={roster.data}
            manage={member.role === 'player'}
            {...sheet}
          />
        ) : null
      }
      pendingProposals={proposals}
    />
  )
}
