import { Button, Group, Text } from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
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
import { ImportRunner, ImportStatus } from './import-runner'
import { useImportSession, type RunnerFooter } from './use-import-session'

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
  // RYT-195: a long import's entries, reviewed when its batch job is ready.
  const [pending, setPending] = useState<{ entries: unknown[]; label: string } | null>(null)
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
            review: (entries: unknown[], label: string) => {
              setPending({ entries, label })
              setHint('creature')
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
          pending={pending}
          onPendingTaken={() => setPending(null)}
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
  pending,
  onPendingTaken,
}: {
  campaignId: string
  userId: string
  hint: ImportHint
  open: boolean
  onClose: () => void
  onClosed: () => void
  spent: number | null
  cap: number | null
  pending: { entries: unknown[]; label: string } | null
  onPendingTaken: () => void
}) {
  const { t, i18n } = useTranslation()
  const language: ImportLanguage = i18n.resolvedLanguage === 'en' ? 'en' : 'es'
  const cache = useQueryClient()
  const templates = useQuery({ ...templatesQuery(userId, campaignId), enabled: open })
  const combat = useCombatAction(campaignId)
  const homebrew = useHomebrewAction(campaignId)
  const inventory = useInventoryAction(campaignId)
  const [saving, setSaving] = useState(false)
  const session = useImportSession({ campaignId, target: 'campaign', language, hint })
  const { load } = session
  useEffect(() => {
    if (!pending || !open) return
    onPendingTaken()
    load(pending.entries, pending.label)
  }, [pending, open, load, onPendingTaken])
  // Closing over proposals that were paid for and not added asks first (B2 of the UI review).
  const [confirming, setConfirming] = useState(false)
  const keep = useRef<HTMLButtonElement>(null)
  const add = useRef<HTMLButtonElement>(null)
  const again = useRef<HTMLButtonElement>(null)
  // Set when the question goes away without closing: focus returns to the footer's action.
  const kept = useRef(false)
  useEffect(() => {
    if (confirming) keep.current?.focus()
    else if (kept.current) {
      kept.current = false
      ;(add.current ?? again.current)?.focus()
    }
  }, [confirming])
  const keepReviewing = () => {
    kept.current = true
    setConfirming(false)
  }
  const requestClose = () => {
    if (saving) return
    // Escape or Back while the question is open answers it with "keep reviewing".
    if (confirming) keepReviewing()
    else if (session.unsaved) setConfirming(true)
    else onClose()
  }
  const discard = () => {
    setConfirming(false)
    session.reset()
    onClose()
  }

  const save = async ({ cards, source, mark, reset }: RunnerFooter) => {
    setSaving(true)
    let added = 0
    const attempted = cards.filter(
      (item) => item.ticked && (item.state === 'ready' || item.state === 'failed'),
    )
    for (const card of attempted) {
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
      if (added === attempted.length) {
        reset()
        onClose()
      }
    }
  }

  const ticked = session.ticked.length
  const footer = confirming ? (
    <div role="alertdialog" aria-labelledby="aii-discard" className="aii-confirm">
      <Text id="aii-discard" size="sm">
        {session.busy
          ? t('aiImport.discardReading')
          : t('aiImport.discard', { count: session.run.state.cards.length })}
      </Text>
      <Group justify="flex-end" gap="xs">
        <Button ref={keep} variant="default" onClick={keepReviewing}>
          {t('aiImport.keepReviewing')}
        </Button>
        <Button color="red" variant="light" onClick={discard}>
          {t('aiImport.discardConfirm')}
        </Button>
      </Group>
    </div>
  ) : session.run.state.phase === 'review' ? (
    <Group justify="space-between" gap="xs">
      <Button ref={again} variant="subtle" onClick={session.reset} disabled={saving}>
        {t('aiImport.again')}
      </Button>
      {session.choosable && (
        <Button
          ref={add}
          disabled={!ticked}
          loading={saving}
          onClick={() => void save(session.footer)}
        >
          {t('aiImport.add', { count: ticked })}
        </Button>
      )}
    </Group>
  ) : undefined

  return (
    <ContentSheet
      open={open}
      onClose={requestClose}
      onClosed={onClosed}
      title={t('aiImport.title')}
      tall
      top={session.busy && !confirming ? <ImportStatus session={session} /> : undefined}
      footer={footer}
    >
      <ImportRunner
        session={session}
        target="campaign"
        language={language}
        existingCreatures={templates.data?.map((template) => template.name)}
        spend={
          spent !== null && cap !== null ? (
            <Text size="sm" className="aii-spend">
              {t('aiImport.spend', { spent: usd(spent, language), cap: usd(cap, language) })}
            </Text>
          ) : null
        }
      />
    </ContentSheet>
  )
}
