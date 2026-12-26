import { Text } from '@mantine/core'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, Suspense, useContext, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CampaignImportLayer, loadStatus } from '@/features/ai-import'
import { useAuth } from '@/features/auth'
import { useCampaign } from '@/features/campaigns'
import { partyOverviewQuery } from '@/features/characters'
import { config } from '@/shared/lib/config'
import {
  AiToolsContext,
  type AiTools,
  type ForgePanelProps,
  type ProposeProps,
} from '@/shared/ui/ai-tools-context'
import { crForParty } from '../domain/forge'
import { ForgePanel } from './forge-panel'
import { JobsPanel } from './jobs-panel'
import { Propose } from './propose'
import { lazyPart } from '@/shared/lib/failed-parts'
import { PartBoundary } from '@/shared/ui/part-boundary'

const OracleSheet = lazyPart(() =>
  import('@/features/ai-oracle').then((module) => ({ default: module.OracleSheet })),
)

type Config = {
  campaignId: string
  partyCr: string
  partyLevel: number
  spent: number | null
  cap: number | null
}
const ConfigContext = createContext<Config | null>(null)

const usd = (value: number, language: string) =>
  new Intl.NumberFormat(language, { style: 'currency', currency: 'USD' }).format(value)

/** The Forge's "Describe" panel with the campaign it works for. */
function CampaignForgePanel(props: ForgePanelProps) {
  const { t, i18n } = useTranslation()
  const config = useContext(ConfigContext)!
  return (
    <ForgePanel
      {...props}
      campaignId={config.campaignId}
      partyCr={config.partyCr}
      spend={
        config.spent !== null && config.cap !== null ? (
          <Text size="sm" c="dimmed" className="tw:tabular-nums">
            {t('aiImport.spend', {
              spent: usd(config.spent, i18n.language),
              cap: usd(config.cap, i18n.language),
            })}
          </Text>
        ) : null
      }
    />
  )
}

/** RYT-221: the Forge in a Player's item proposal; the campaign's spend stays with the DM. */
function CampaignProposalForge(props: Omit<ForgePanelProps, 'kind' | 'kinds' | 'purpose'>) {
  const config = useContext(ConfigContext)!
  return (
    <ForgePanel
      {...props}
      kind="item"
      purpose="proposal"
      campaignId={config.campaignId}
      partyCr={config.partyCr}
    />
  )
}

function CampaignPropose(props: ProposeProps) {
  const config = useContext(ConfigContext)!
  return <Propose {...props} campaignId={config.campaignId} />
}

function CampaignJobs() {
  const config = useContext(ConfigContext)!
  return <JobsPanel campaignId={config.campaignId} partyLevel={config.partyLevel} />
}

const statusKey = (userId: string, campaignId: string) =>
  ['private', userId, 'campaign', campaignId, 'ai-status'] as const

/**
 * RYT-191 to RYT-195 (ADR 062): the campaign's AI layer. It reads which assistants the reader may
 * use and offers them to the screens through shared contexts: the importer, the Forge's
 * "Describe" and "Propose", the DM Center's jobs and the Oracle sheet. Players get only the
 * Oracle; a campaign without AI, the demo and signed-out readers get nothing.
 */
export function CampaignAiLayer() {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const cache = useQueryClient()
  const live = Boolean(userId) && config.VITE_DATA_MODE === 'supabase'
  const status = useQuery({
    queryKey: statusKey(userId, campaign.id),
    queryFn: ({ signal }) => loadStatus(campaign.id, signal),
    enabled: live,
    staleTime: 60_000,
    retry: false,
  })
  const assistants = status.data?.assistants ?? []
  const forge = campaign.role === 'dm' && assistants.includes('forge')
  const oracle = assistants.includes('oracle')
  // RYT-221 (P4 B): Players draft item proposals whenever the campaign has the Forge.
  const proposalForge = campaign.role !== 'dm' && assistants.includes('forge')
  // RYT-218 (S12 B): any pen holder may turn a chapter into prose when the campaign has the Forge.
  const chapterProse = assistants.includes('forge')
  const party = useQuery({ ...partyOverviewQuery(userId, campaign.id), enabled: live && forge })
  const levels = (party.data ?? []).filter((row) => row.is_assigned).map((row) => row.level)
  const partyCr = crForParty(levels)
  const known = levels.filter((level): level is number => typeof level === 'number')
  const partyLevel = known.length ? Math.round(known.reduce((a, b) => a + b, 0) / known.length) : 1

  const [seed, setSeed] = useState<{ question?: string; about?: 'character' } | null>(null)
  const [oracleOpen, setOracleOpen] = useState(false)
  const [oracleMounted, setOracleMounted] = useState(false)

  const configValue = useMemo<Config>(
    () => ({
      campaignId: campaign.id,
      partyCr,
      partyLevel,
      spent: status.data?.campaign_spent_usd ?? null,
      cap: status.data?.campaign_cap_usd ?? null,
    }),
    [
      campaign.id,
      partyCr,
      partyLevel,
      status.data?.campaign_spent_usd,
      status.data?.campaign_cap_usd,
    ],
  )
  const tools = useMemo<AiTools | null>(
    () =>
      forge || oracle || proposalForge
        ? {
            campaignId: campaign.id,
            ...(forge
              ? {
                  ForgePanel: CampaignForgePanel,
                  Propose: CampaignPropose,
                  JobsPanel: CampaignJobs,
                }
              : {}),
            ...(proposalForge ? { ProposalForge: CampaignProposalForge } : {}),
            ...(chapterProse ? { chapterProse: true as const } : {}),
            ...(oracle
              ? {
                  openOracle: (next?: { question?: string; about?: 'character' }) => {
                    setSeed(next ?? {})
                    setOracleOpen(true)
                    setOracleMounted(true)
                  },
                }
              : {}),
          }
        : null,
    [forge, oracle, proposalForge, chapterProse, campaign.id],
  )

  return (
    <ConfigContext.Provider value={configValue}>
      <AiToolsContext.Provider value={tools}>
        <CampaignImportLayer />
        {oracleMounted && oracle && (
          <PartBoundary
            look="sheet"
            name={t('aiOracle.title')}
            onClose={() => {
              setOracleOpen(false)
              setOracleMounted(false)
            }}
          >
            <Suspense fallback={null}>
              <OracleSheet
                campaignId={campaign.id}
                userId={userId}
                open={oracleOpen}
                seed={seed}
                remainingUsd={status.data?.oracle_remaining_usd ?? null}
                onClose={() => setOracleOpen(false)}
                onClosed={() => setOracleMounted(false)}
                onSpent={() =>
                  void cache.invalidateQueries({ queryKey: statusKey(userId, campaign.id) })
                }
              />
            </Suspense>
          </PartBoundary>
        )}
      </AiToolsContext.Provider>
    </ConfigContext.Provider>
  )
}
