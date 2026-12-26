import { useCallback, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { useCampaign, useCampaignView } from '@/features/campaigns'
import { useGlossary } from '@/features/glossary'
import { useConnectionPhase } from '@/shared/lib/connection-context'
import type { SearchKindSource, UseSearchDocs } from './types'
import {
  useCreatureKind,
  useFight,
  useGoKind,
  useItemKind,
  useParty,
  usePersonKind,
  useQuestKind,
  useRuleKinds,
  useSearchCharacter,
  useShopKind,
  useStoreKind,
  type SearchReader,
} from './use-kinds'

const noModules: readonly string[] = []
const none: SearchKindSource['docs'] = []

/**
 * RYT-257: everything the search reads for this reader, from the same queries as the pages. The
 * effective role decides: the DM in Player view gets the kinds of a Player, and the kinds only a DM
 * has are neither requested nor read from what the DM's own pages left in the cache.
 */
export const useSearchDocs: UseSearchDocs = ({ open }) => {
  const { i18n } = useTranslation()
  const { state } = useAuth()
  const campaign = useCampaign()
  const { playerPreview, previewUserId } = useCampaignView()
  const glossary = useGlossary()
  const offline = useConnectionPhase() === 'offline'
  const userId = state.user?.id ?? ''
  const language = i18n.resolvedLanguage === 'en' ? 'en' : 'es'
  const modules = campaign.player_modules ?? noModules
  const { id: campaignId, role } = campaign
  const reader = useMemo(
    (): SearchReader => ({
      open: open && userId !== '',
      offline,
      userId,
      campaignId,
      role,
      preview: playerPreview ? { userId: previewUserId } : null,
      modules,
      language,
    }),
    [open, offline, userId, campaignId, role, playerPreview, previewUserId, modules, language],
  )

  const requestBodies = glossary?.requestBodies
  useEffect(() => {
    if (open) requestBodies?.()
  }, [open, requestBodies])

  const { rule, house } = useRuleKinds(reader)
  const character = useSearchCharacter(reader)
  const characterId = character.data ?? null
  const item = useItemKind(reader, character)
  const creature = useCreatureKind(reader)
  const store = useStoreKind(reader)
  const quest = useQuestKind(reader)
  const person = usePersonKind(reader)
  const shop = useShopKind(reader, character)
  const party = useParty(reader, characterId)
  const fight = useFight(reader, characterId)
  const go = useGoKind(reader)

  const kinds = [rule, house, item, creature, store, quest, person, shop, party.kind, go]
  const sources = kinds.filter((kind) => kind !== null)
  // Ten kinds in a fixed order, so the list of dependencies never changes its length.
  const docs = useMemo(
    () => kinds.flatMap((kind) => kind?.docs ?? none),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    kinds.map((kind) => kind?.docs ?? none),
  )

  const catalog = glossary?.catalog ?? null
  const bodies = glossary?.bodies ?? null
  const nameOf = useCallback((id: string) => catalog?.byId.get(id)?.name ?? null, [catalog])
  const answer = useMemo(() => ({ language, bodies, nameOf }), [language, bodies, nameOf])

  const retry = glossary?.retry
  return {
    role,
    rulesText: {
      failed: bodies === null && Boolean(glossary?.bodiesError),
      retry: () => retry?.(),
    },
    sources,
    docs,
    pending: sources.filter((source) => source.status === 'loading').map((source) => source.kind),
    answer,
    idle: {
      role,
      preview: playerPreview ? { characterId } : null,
      modules,
      party: party.own,
      combat: fight,
      catalog: open ? catalog : null,
      bodiesReady: bodies !== null,
      go: role === 'dm' ? (go?.docs ?? []) : [],
      offline,
      pagePath: glossary?.pagePath ?? null,
    },
    offline,
  }
}
