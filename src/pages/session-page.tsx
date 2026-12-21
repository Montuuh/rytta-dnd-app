import { Suspense, useLayoutEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Alert,
  Button,
  Group,
  NativeSelect,
  Paper,
  Stack,
  Text,
  Textarea,
  Title,
} from '@mantine/core'
import { Link, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { QueryFeedback, useCampaign } from '@/features/campaigns'
import {
  CombatSummary,
  combatStateQuery,
  encountersQuery,
  encounterPlanQuery,
  type SessionContinuity,
  sessionContinuityQuery,
  useSaveSessionContinuity,
} from '@/features/combat'
import {
  chroniclesScope,
  LastSummaryPage,
  SessionChapterStep,
  type ChapterStepDraft,
  type ClosedEpisode,
} from '@/features/chronicles'
import { LootDrawer, catalogueQuery } from '@/features/inventory'
import { Modal } from '@/shared/ui/overlays'
import { PageHead } from '@/shared/ui/page-head'
import { usePromiseTools } from '@/shared/ui/promise-context'
import './session-page.css'

function useContinuity() {
  const campaign = useCampaign()
  const { state } = useAuth()
  return useQuery(sessionContinuityQuery(state.user!.id, campaign.id))
}

export function SessionPage() {
  const campaign = useCampaign()
  return campaign.role === 'dm' ? <DmJournal key={campaign.id} /> : <LastSummaryPage />
}

function DmJournal() {
  const campaign = useCampaign()
  const promises = usePromiseTools()
  const { t } = useTranslation()
  const saved = useContinuity()
  const [params, setParams] = useSearchParams()
  const journalHeading = useRef<HTMLHeadingElement>(null)
  const [closed, setClosed] = useState(false)
  // The episode the close told, to open from the journal.
  const [told, setTold] = useState<ClosedEpisode>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const encounterId = params.get('encounter')
  const editing = params.has('close') || Boolean(encounterId)
  // Back from the close: the journal takes the keyboard in the same frame its buttons leave.
  const returning = useRef(false)
  useLayoutEffect(() => {
    if (editing || !returning.current) return
    returning.current = false
    journalHeading.current?.focus()
  }, [editing])
  const enter = () => {
    setClosed(false)
    setParams({ close: '1' })
  }
  if (editing && saved.data)
    return (
      <CloseSession
        key={`${encounterId || campaign.id}/${reloadKey}`}
        saved={saved.data}
        requestedEncounter={encounterId}
        onReload={async () => {
          const result = await saved.refetch()
          if (result.isSuccess) setReloadKey((value) => value + 1)
        }}
        onExit={(completed, episode) => {
          setClosed(completed)
          setTold(episode ?? null)
          returning.current = true
          setParams({}, { replace: true })
        }}
      />
    )
  return (
    <Stack>
      <PageHead title={t('session.journal')} headingRef={journalHeading} />
      {closed && <Text role="status">{t('session.closed')}</Text>}
      {closed && told && (
        <Button component={Link} w="fit-content" to={told.href}>
          {t('session.openEpisode', { number: told.episode })}
        </Button>
      )}
      <QueryFeedback
        pending={saved.isPending}
        error={saved.isError}
        cause={saved.error}
        retry={() => void saved.refetch()}
      />
      {saved.data && (
        <>
          {saved.data.revision > 0 ? (
            <Paper p="lg">
              <Stack>
                {saved.data.lastEncounter && (
                  <div>
                    <Title order={2} size="h4">
                      {t('session.last')}
                    </Title>
                    <Button
                      component={Link}
                      variant="subtle"
                      to={`/campaign/${campaign.id}/combat/${saved.data.lastEncounter.id}`}
                    >
                      {saved.data.lastEncounter.name}
                    </Button>
                  </div>
                )}
                {promises ? (
                  <promises.SessionPromises campaignId={campaign.id} readOnly />
                ) : (
                  <JournalField
                    label={t('session.pending')}
                    value={saved.data.pendingReward || t('session.noRewards')}
                  />
                )}
                <JournalField label={t('session.scene')} value={saved.data.nextScene} />
                <JournalField label={t('session.note')} value={saved.data.privateNote} />
                <OldRecap saved={saved.data} />
              </Stack>
            </Paper>
          ) : (
            <Text>{t('session.empty')}</Text>
          )}
          {/* After a close that told the episode, reading it is next and this one steps back. */}
          <Button w="fit-content" variant={closed && told ? 'default' : 'filled'} onClick={enter}>
            {t('session.close')}
          </Button>
        </>
      )}
    </Stack>
  )
}

function JournalField({ label, value }: { label: string; value: string }) {
  return (
    value && (
      <div>
        <Title order={2} size="h4">
          {label}
        </Title>
        <Text className="user-copy" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
          {value}
        </Text>
      </div>
    )
  )
}

/**
 * RYT-258 (T1): the recap written before summaries lived in the episodes. The journal keeps it
 * whole and never writes it again; the DM may take it back.
 */
function OldRecap({ saved }: { saved: SessionContinuity }) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const { state } = useAuth()
  const cache = useQueryClient()
  const save = useSaveSessionContinuity(campaign.id)
  const [asking, setAsking] = useState(false)
  if (!saved.sharedRecap) return null
  const remove = () =>
    save.mutate(
      {
        encounterId: saved.lastEncounter?.id ?? null,
        pendingReward: saved.pendingReward,
        privateNote: saved.privateNote,
        nextScene: saved.nextScene,
        sharedRecap: '',
        revision: saved.revision,
      },
      {
        onSuccess: () => {
          setAsking(false)
          void cache.invalidateQueries({ queryKey: chroniclesScope(state.user!.id, campaign.id) })
        },
      },
    )
  return (
    <div>
      <JournalField label={t('session.recap')} value={saved.sharedRecap} />
      <Button variant="subtle" color="gray" px={0} mih={44} onClick={() => setAsking(true)}>
        {t('session.removeRecap')}
      </Button>
      <Modal
        opened={asking}
        onClose={() => setAsking(false)}
        title={t('session.removeRecapTitle')}
        closeButtonProps={{ 'aria-label': t('common.close'), size: 44 }}
        centered
      >
        <Stack gap="md">
          <Text>{t('session.removeRecapBody')}</Text>
          {save.isError && (
            <Alert color="red" role="alert">
              {t('session.error')}
            </Alert>
          )}
          <Group justify="flex-end" gap="sm">
            <Button variant="default" mih={44} data-autofocus onClick={() => setAsking(false)}>
              {t('action.cancel')}
            </Button>
            <Button
              variant="light"
              color="red"
              mih={44}
              aria-disabled={save.isPending || undefined}
              onClick={() => !save.isPending && remove()}
            >
              {t('session.removeRecap')}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </div>
  )
}

function EncounterReview({ id }: { id: string }) {
  const campaign = useCampaign()
  const { state } = useAuth()
  const { t } = useTranslation()
  const detail = useQuery(combatStateQuery(state.user!.id, campaign.id, id))
  const encounter = detail.data?.encounter
  return (
    <>
      <QueryFeedback
        pending={detail.isPending}
        error={detail.isError}
        cause={detail.error}
        retry={() => void detail.refetch()}
      />
      {encounter &&
        (encounter.summary ? (
          <CombatSummary encounter={encounter} combatants={detail.data!.combatants} />
        ) : (
          <Text>
            {t(`combat.status.${encounter.status}`)} ·{' '}
            {t('combat.round', { round: encounter.round })}
          </Text>
        ))}
    </>
  )
}

function PlannedReward({
  id,
  pending,
  onAdd,
}: {
  id: string
  pending: string
  onAdd: (reward: string) => void
}) {
  const campaign = useCampaign()
  const { state } = useAuth()
  const { t } = useTranslation()
  const promises = usePromiseTools()
  const plan = useQuery(encounterPlanQuery(state.user!.id, campaign.id, id))
  const reward = plan.data?.reward.trim()
  // RYT-211: with promises the planned reward becomes one ("Promise this"), not text to append.
  if (reward && promises)
    return (
      <Stack gap="xs">
        <JournalField label={t('session.planned')} value={reward} />
        <promises.PromiseThis campaignId={campaign.id} text={reward} encounterId={id} />
      </Stack>
    )
  if (!reward || pending.includes(reward)) return null
  const combined = [pending.trim(), reward].filter(Boolean).join('\n')
  return (
    <Stack gap="xs">
      <JournalField label={t('session.planned')} value={reward} />
      <Button
        variant="light"
        w="fit-content"
        disabled={combined.length > 2000}
        onClick={() => onAdd(combined)}
      >
        {t('session.addReward')}
      </Button>
    </Stack>
  )
}

function CloseSession({
  saved,
  requestedEncounter,
  onReload,
  onExit,
}: {
  saved: SessionContinuity
  requestedEncounter: string | null
  onReload: () => Promise<void>
  onExit: (completed: boolean, told?: ClosedEpisode) => void
}) {
  const { t } = useTranslation()
  // RYT-258 (H5): the close always ends in the episode, where its summary lives.
  const [chapter, setChapter] = useState<ChapterStepDraft | null>(null)
  const campaign = useCampaign()
  const cache = useQueryClient()
  const { state } = useAuth()
  const save = useSaveSessionContinuity(campaign.id)
  const promises = usePromiseTools()
  const [base] = useState(saved)
  const [step, setStep] = useState(0)
  const [encounterId, setEncounter] = useState(requestedEncounter ?? base.lastEncounter?.id ?? '')
  const [pendingReward, setReward] = useState(base.pendingReward)
  const [privateNote, setNote] = useState(base.privateNote)
  const [nextScene, setScene] = useState(base.nextScene)
  const [giving, setGiving] = useState(false)
  const [delivered, setDelivered] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const list = useQuery({ ...encountersQuery(state.user!.id, campaign.id), enabled: step === 0 })
  const catalogue = useQuery({ ...catalogueQuery(state.user!.id, campaign.id), enabled: giving })
  // In the same frame, so the keyboard is never on nothing while a step replaces another.
  useLayoutEffect(() => {
    heading.current?.focus()
  }, [step])
  const initialEncounter = requestedEncounter ?? base.lastEncounter?.id ?? ''
  const unchanged = [
    encounterId === initialEncounter,
    pendingReward === base.pendingReward && !delivered,
    privateNote === base.privateNote && nextScene === base.nextScene,
  ][step]
  const last = step === 3
  const stale = save.error?.message === 'stale'
  const continuity = {
    encounterId: encounterId || null,
    pendingReward: pendingReward.trim(),
    privateNote: privateNote.trim(),
    nextScene: nextScene.trim(),
    sharedRecap: null,
    revision: base.revision,
  }
  // The journal saves first, once, so a failed episode never costs the DM their notes.
  const [journalSaved, setJournalSaved] = useState(false)
  const saveJournal = async () => {
    if (journalSaved) return true
    try {
      await save.mutateAsync(continuity)
      setJournalSaved(true)
      return true
    } catch {
      return false
    }
  }
  const titles = ['session.combat', 'session.rewards', 'session.prepare'] as const
  return (
    <Stack maw={760} className="session-closing">
      <PageHead
        eyebrow={t('session.close')}
        title={
          step < 3
            ? t(titles[step]!)
            : chapter
              ? t('cover.episode', { number: chapter.episode })
              : t('session.chapter')
        }
        headingRef={heading}
      />
      <Text size="sm" c="dimmed">
        {t('session.progress', { current: step + 1 })}
      </Text>
      {!last && (
        <Paper p="md">
          <Stack>
            {step === 0 && (
              <>
                <QueryFeedback
                  pending={list.isPending}
                  error={list.isError}
                  cause={list.error}
                  retry={() => void list.refetch()}
                />
                <NativeSelect
                  label={t('session.encounter')}
                  value={encounterId}
                  onChange={(e) => setEncounter(e.currentTarget.value)}
                  data={[
                    { value: '', label: t('session.none') },
                    ...(list.data ?? []).map((e) => ({ value: e.id, label: e.name })),
                  ]}
                />
                {encounterId && <EncounterReview id={encounterId} />}
              </>
            )}
            {step === 1 && (
              <>
                {encounterId && (
                  <PlannedReward id={encounterId} pending={pendingReward} onAdd={setReward} />
                )}
                {promises ? (
                  <promises.SessionPromises
                    campaignId={campaign.id}
                    encounterId={encounterId || null}
                  />
                ) : (
                  <Textarea
                    label={t('session.pending')}
                    maxLength={2000}
                    value={pendingReward}
                    onChange={(e) => setReward(e.currentTarget.value)}
                    autosize
                    minRows={2}
                  />
                )}
                <Button variant="light" w="fit-content" onClick={() => setGiving(true)}>
                  {t('session.distribute')}
                </Button>
                {delivered && <Text role="status">{t('session.delivered')}</Text>}
                {giving && (
                  <QueryFeedback
                    pending={catalogue.isPending}
                    error={catalogue.isError}
                    cause={catalogue.error}
                    retry={() => void catalogue.refetch()}
                  />
                )}
                {giving && catalogue.data && (
                  <LootDrawer
                    campaignId={campaign.id}
                    items={catalogue.data.filter((item) => !item.archived)}
                    onClose={() => setGiving(false)}
                    onDelivered={() => setDelivered(true)}
                  />
                )}
              </>
            )}
            {step === 2 && (
              <>
                <Textarea
                  label={t('session.note')}
                  description={t('session.private')}
                  maxLength={2000}
                  autosize
                  minRows={3}
                  value={privateNote}
                  onChange={(e) => setNote(e.currentTarget.value)}
                />
                <Textarea
                  label={t('session.scene')}
                  maxLength={2000}
                  value={nextScene}
                  onChange={(e) => setScene(e.currentTarget.value)}
                  autosize
                  minRows={1}
                />
              </>
            )}
          </Stack>
        </Paper>
      )}
      {last && (
        <Suspense fallback={null}>
          <SessionChapterStep
            draft={chapter}
            onDraft={setChapter}
            saveJournal={saveJournal}
            // The journal is saved with what the earlier steps said: it is not edited after that.
            onBack={journalSaved ? undefined : () => setStep(2)}
            onDone={(told) => {
              void cache.invalidateQueries(sessionContinuityQuery(state.user!.id, campaign.id))
              onExit(true, told)
            }}
          />
        </Suspense>
      )}
      {save.isError && (
        <Alert color="red" role="alert">
          {t('session.error')}{' '}
          {stale && (
            <Button variant="subtle" onClick={() => void onReload()}>
              {t('session.reload')}
            </Button>
          )}
        </Alert>
      )}
      {!last && (
        <Group className="session-actions">
          <Button variant="subtle" onClick={() => (step === 0 ? onExit(false) : setStep(step - 1))}>
            {t('session.back')}
          </Button>
          {unchanged && (
            <Button
              variant="default"
              onClick={() => {
                if (step === 0) setEncounter(base.lastEncounter?.id ?? '')
                setStep(step + 1)
              }}
            >
              {t('session.skip')}
            </Button>
          )}
          <Button onClick={() => setStep(step + 1)}>{t('session.next')}</Button>
        </Group>
      )}
    </Stack>
  )
}
