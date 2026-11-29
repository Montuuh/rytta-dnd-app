import { Button, Group, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Outlet } from 'react-router'
import { useAuth } from '@/features/auth'
import { useCampaign } from '@/features/campaigns'
import { templatesQuery, useCombatAction } from '@/features/combat'
import { useHomebrewAction } from '@/features/glossary'
import { useInventoryAction } from '@/features/inventory'
import { config } from '@/shared/lib/config'
import { ContentSheet } from '@/shared/ui/content-sheet'
import { ImportLauncherContext, type ImportHint } from '@/shared/ui/import-launcher-context'
import { loadStatus } from '../data/repository'
import { destinationOf, toDefinition, toHomebrew, toTemplate } from '../domain/convert'
import { isCampaignKind, type ImportLanguage } from '../domain/entries'
import { ImportRunner, type RunnerFooter } from './import-runner'

const usd = (value: number, language: ImportLanguage) =>
  new Intl.NumberFormat(language, { style: 'currency', currency: 'USD' }).format(value)

const statusKey = (userId: string, campaignId: string) =>
  ['private', userId, 'campaign', campaignId, 'ai-status'] as const

/**
 * RYT-191 (ADR 062, P1 A): offers the importer to the bestiary, the glossary and the storeroom of
 * a campaign whose DM has it enabled, and opens its sheet. Players, other campaigns and the demo
 * get nothing.
 */
export function CampaignImportLayer() {
  const campaign = useCampaign()
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const [hint, setHint] = useState<ImportHint | null>(null)
  const [mounted, setMounted] = useState(false)
  const status = useQuery({
    queryKey: statusKey(userId, campaign.id),
    queryFn: ({ signal }) => loadStatus(campaign.id, signal),
    enabled: Boolean(userId) && campaign.role === 'dm' && config.VITE_DATA_MODE === 'supabase',
    staleTime: 60_000,
    retry: false,
  })
  const available = status.data?.assistants.includes('importer') ?? false
  const launcher = useMemo(
    () =>
      available
        ? {
            open: (next: ImportHint) => {
              setHint(next)
              setMounted(true)
            },
          }
        : null,
    [available],
  )
  return (
    <ImportLauncherContext.Provider value={launcher}>
      <Outlet />
      {mounted && (
        <CampaignImportSheet
          campaignId={campaign.id}
          userId={userId}
          hint={hint ?? 'creature'}
          open={hint !== null}
          onClose={() => setHint(null)}
          onClosed={() => setMounted(false)}
          spent={status.data?.campaign_spent_usd ?? null}
          cap={status.data?.campaign_cap_usd ?? null}
        />
      )}
    </ImportLauncherContext.Provider>
  )
}

function CampaignImportSheet({
  campaignId,
  userId,
  hint,
  open,
  onClose,
  onClosed,
  spent,
  cap,
}: {
  campaignId: string
  userId: string
  hint: ImportHint
  open: boolean
  onClose: () => void
  onClosed: () => void
  spent: number | null
  cap: number | null
}) {
  const { t, i18n } = useTranslation()
  const language: ImportLanguage = i18n.resolvedLanguage === 'en' ? 'en' : 'es'
  const cache = useQueryClient()
  const templates = useQuery({ ...templatesQuery(userId, campaignId), enabled: open })
  const combat = useCombatAction(campaignId)
  const homebrew = useHomebrewAction(campaignId)
  const inventory = useInventoryAction(campaignId)
  const [saving, setSaving] = useState(false)

  const save = async ({ cards, source, mark, reset }: RunnerFooter) => {
    setSaving(true)
    let added = 0
    for (const card of cards.filter((item) => item.ticked && item.state === 'ready')) {
      const entry = card.entry!
      if (!isCampaignKind(entry.kind)) continue
      try {
        const destination = destinationOf(entry.kind)
        if (destination === 'bestiary')
          await combat.mutateAsync({
            kind: 'saveTemplate',
            templateId: null,
            revision: null,
            data: toTemplate(entry, language, source),
          })
        else if (destination === 'glossary')
          await homebrew.mutateAsync({
            kind: 'save',
            entryId: crypto.randomUUID(),
            revision: null,
            draft: toHomebrew(entry, language, source),
          })
        else
          await inventory.mutateAsync({
            kind: 'define',
            definitionId: null,
            expectedRevision: null,
            draft: toDefinition(entry, language, source),
          })
        mark(card.id, 'saved')
        added++
      } catch (error) {
        mark(card.id, 'failed', error instanceof Error ? error.message : 'unavailable')
      }
    }
    setSaving(false)
    void cache.invalidateQueries({ queryKey: statusKey(userId, campaignId) })
    if (added) {
      notifications.show({ message: t('aiImport.added', { count: added }) })
      if (added === cards.filter((item) => item.ticked || item.state === 'saved').length) {
        reset()
        onClose()
      }
    }
  }

  return (
    <ContentSheet
      open={open}
      onClose={() => {
        if (!saving) onClose()
      }}
      onClosed={onClosed}
      title={t('aiImport.title')}
      tall
    >
      <ImportRunner
        campaignId={campaignId}
        target="campaign"
        language={language}
        hint={hint}
        existingCreatures={templates.data?.map((template) => template.name)}
        spend={
          spent !== null && cap !== null ? (
            <Text size="sm" className="aii-spend">
              {t('aiImport.spend', { spent: usd(spent, language), cap: usd(cap, language) })}
            </Text>
          ) : null
        }
        footer={(run) => {
          const ticked = run.cards.filter((card) => card.ticked && card.state === 'ready').length
          return (
            <Group justify="space-between" wrap="nowrap" className="aii-footer">
              <Button variant="subtle" onClick={run.reset} disabled={saving}>
                {t('aiImport.again')}
              </Button>
              <Button disabled={!ticked} loading={saving} onClick={() => void save(run)}>
                {t('aiImport.add', { count: ticked })}
              </Button>
            </Group>
          )
        }}
      />
    </ContentSheet>
  )
}
