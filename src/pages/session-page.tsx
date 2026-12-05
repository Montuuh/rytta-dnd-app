import { Suspense, useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Alert,
  Button,
  Checkbox,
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
  sharedRecapQuery,
  useSaveSessionContinuity,
} from '@/features/combat'
import { SessionChapterStep, useLiveTools, type ChapterStepDraft } from '@/features/chronicles'
import { LootDrawer, catalogueQuery } from '@/features/inventory'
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
  return campaign.role === 'dm' ? <DmJournal key={campaign.id} /> : <PlayerRecap />
}

function PlayerRecap() {
  const campaign = useCampaign()
  const { state } = useAuth()
  const { t } = useTranslation()
  const recap = useQuery(sharedRecapQuery(state.user!.id, campaign.id))
  return (
    <Stack>
      <PageHead title={t('session.playerTitle')} />
      <QueryFeedback
        pending={recap.isPending}
        error={recap.isError}
        cause={recap.error}
        retry={() => void recap.refetch()}
      />
      {recap.isSuccess && (
        <Paper p="lg">
          <Text className="user-copy" style={{ whiteSpace: 'pre-wrap' }}>
            {recap.data || t('session.noRecap')}
          </Text>
        </Paper>
      )}
    </Stack>
  )
}

function DmJournal() {
  const campaign = useCampaign()
  const promises = usePromiseTools()
  const { t } = useTranslation()
  const saved = useContinuity()
  const [params, setParams] = useSearchParams()
  const journalHeading = useRef<HTMLHeadingElement>(null)
  const [closed, setClosed] = useState(false)
  // RYT-218: the chapter draft the close made, to open from the journal.
  const [drafted, setDrafted] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const encounterId = params.get('encounter')
  const editing = params.has('close') || Boolean(encounterId)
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
        onExit={(completed, chapter) => {
          setClosed(completed)
          setDrafted(chapter ?? null)
          setParams({}, { replace: true })
          requestAnimationFrame(() => journalHeading.current?.focus())
        }}
      />
    )
  return (
    <Stack>
      <PageHead title={t('session.journal')} headingRef={journalHeading} />
      {closed && <Text role="status">{t('session.closed')}</Text>}
      {closed && drafted && (
        <Button
          component={Link}
          w="fit-content"
          to={`/campaign/${campaign.id}/chronicles/book?c=${drafted}`}
        >
          {t('session.openDraft')}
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
                <JournalField label={t('session.recap')} value={saved.data.sharedRecap} />
              </Stack>
            </Paper>
          ) : (
            <Text>{t('session.empty')}</Text>
          )}
          {/* After a close with a draft, the draft is the next step and this one steps back. */}
          <Button
            w="fit-content"
            variant={closed && drafted ? 'default' : 'filled'}
            onClick={enter}
          >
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
  onExit: (completed: boolean, chapter?: string) => void
}) {
  const { t } = useTranslation()
  // RYT-218 (S8 A): with an open chronicle session the close gains a fourth step, Chapter.
  const liveTools = useLiveTools()
  const liveSession = liveTools?.dm ? (liveTools.live.data?.session ?? null) : null
  const steps = liveSession ? 4 : 3
  const [chapter, setChapter] = useState<ChapterStepDraft | null>(null)
  const [chapterId] = useState(() => crypto.randomUUID())
  const closing = liveTools?.close
  const campaign = useCampaign()
  const { state } = useAuth()
  const save = useSaveSessionContinuity(campaign.id)
  const promises = usePromiseTools()
  const [base] = useState(saved)
  const [step, setStep] = useState(0)
  const [encounterId, setEncounter] = useState(requestedEncounter ?? base.lastEncounter?.id ?? '')
  const [pendingReward, setReward] = useState(base.pendingReward)
  const [privateNote, setNote] = useState(base.privateNote)
  const [nextScene, setScene] = useState(base.nextScene)
  const [sharedRecap, setRecap] = useState(base.sharedRecap)
  const [sharing, setSharing] = useState(Boolean(base.sharedRecap))
  const [giving, setGiving] = useState(false)
  const [delivered, setDelivered] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const list = useQuery({ ...encountersQuery(state.user!.id, campaign.id), enabled: step === 0 })
  const catalogue = useQuery({ ...catalogueQuery(state.user!.id, campaign.id), enabled: giving })
  useEffect(() => {
    heading.current?.focus()
  }, [])
  const initialEncounter = requestedEncounter ?? base.lastEncounter?.id ?? ''
  const unchanged = [
    encounterId === initialEncounter,
    pendingReward === base.pendingReward && !delivered,
    privateNote === base.privateNote &&
      nextScene === base.nextScene &&
      sharedRecap === base.sharedRecap &&
      sharing === Boolean(base.sharedRecap),
    true,
  ][step]
  const last = step === steps - 1
  const stale = save.error?.message === 'stale'
  const go = (next: number) => {
    if (next === 3 && liveSession && !chapter)
      setChapter({ episode: liveSession.episode, title: '', skip: [] })
    setStep(next)
    requestAnimationFrame(() => heading.current?.focus())
  }
  const continuity = {
    encounterId: encounterId || null,
    pendingReward: pendingReward.trim(),
    privateNote: privateNote.trim(),
    nextScene: nextScene.trim(),
    sharedRecap: sharing ? sharedRecap.trim() : '',
    revision: base.revision,
  }
  // The journal saves first; a retried chapter close answers the same draft (S8 A).
  const [journalSaved, setJournalSaved] = useState(false)
  const finish = () => {
    if (journalSaved) return draft()
    save.mutate(continuity, {
      onSuccess: () => {
        setJournalSaved(true)
        if (step === 3 && liveSession && chapter) draft()
        else onExit(true)
      },
    })
  }
  const draft = () => {
    if (!closing || !liveSession || !chapter) return onExit(true)
    closing.mutate(
      {
        sessionId: liveSession.id,
        chapterId,
        draft: {
          episode: chapter.episode,
          title: chapter.title.trim(),
          played_on: new Intl.DateTimeFormat('en-CA').format(new Date()),
          skip: chapter.skip,
        },
      },
      { onSuccess: (closed) => onExit(true, closed.chapter?.id ?? chapterId) },
    )
  }
  const busy = save.isPending || Boolean(closing?.isPending)
  const titles = [
    'session.combat',
    'session.rewards',
    'session.prepare',
    'session.chapter',
  ] as const
  return (
    <Stack maw={760} className="session-closing">
      <PageHead eyebrow={t('session.close')} title={t(titles[step]!)} headingRef={heading} />
      <Text size="sm" c="dimmed">
        {t(steps === 4 ? 'session.progressFour' : 'session.progress', { current: step + 1 })}
      </Text>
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
              <Checkbox
                label={t('session.share')}
                checked={sharing}
                onChange={(e) => setSharing(e.currentTarget.checked)}
              />
              {sharing && (
                <Textarea
                  label={t('session.recap')}
                  description={t('session.audience')}
                  maxLength={2000}
                  value={sharedRecap}
                  onChange={(e) => setRecap(e.currentTarget.value)}
                  autosize
                  minRows={2}
                />
              )}
            </>
          )}
          {step === 3 && chapter && (
            <Suspense fallback={null}>
              <SessionChapterStep draft={chapter} onDraft={setChapter} />
            </Suspense>
          )}
        </Stack>
      </Paper>
      {closing?.isError && (
        <Alert color="red" role="alert">
          {t('session.chapterError')}
        </Alert>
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
      <Group className="session-actions">
        <Button
          variant="subtle"
          disabled={busy}
          onClick={() => (step === 0 ? onExit(false) : go(step - 1))}
        >
          {t('session.back')}
        </Button>
        {unchanged && (
          <Button
            variant="default"
            disabled={busy}
            onClick={() => {
              // The Chapter step's skip closes the journal and leaves the notes' session open.
              if (step === 3) {
                if (journalSaved) onExit(true)
                else save.mutate(continuity, { onSuccess: () => onExit(true) })
              } else if (last) finish()
              else {
                if (step === 0) setEncounter(base.lastEncounter?.id ?? '')
                go(step + 1)
              }
            }}
          >
            {t(
              step === 3
                ? 'session.closeWithoutChapter'
                : last
                  ? 'session.skipClose'
                  : 'session.skip',
            )}
          </Button>
        )}
        <Button loading={busy} onClick={() => (last ? finish() : go(step + 1))}>
          {t(
            last
              ? save.isError && !stale
                ? 'session.retry'
                : closing?.isError
                  ? 'session.retryDraft'
                  : step === 3
                    ? 'session.finishDraft'
                    : 'session.finish'
              : 'session.next',
          )}
        </Button>
      </Group>
    </Stack>
  )
}
