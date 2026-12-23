import { Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { notifications } from '@mantine/notifications'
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
  clearCloseCopy,
  closeUnsaved,
  losesOnLeaving,
  LastSummaryPage,
  readCloseCopy,
  resumeJournal,
  SessionChapterStep,
  writeCloseCopy,
  type ChapterStepDraft,
  type ClosedEpisode,
} from '@/features/chronicles'
import { LootDrawer, catalogueQuery } from '@/features/inventory'
import {
  CloseNextDate,
  CloseNextLine,
  dayIn,
  NextSessionError,
  nextSessionKey,
  useFinishGame,
  useSetNextSession,
  whenText,
  type NextSessionReason,
} from '@/features/next-session'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { footRoom } from '@/shared/ui/foot-room'
import { Modal } from '@/shared/ui/overlays'
import { PageHead } from '@/shared/ui/page-head'
import { usePromiseTools } from '@/shared/ui/promise-context'
import { UnsavedDialog } from '@/shared/ui/unsaved-dialog'
import { useKeptNotice, useWaysOut, type WayOut } from '@/shared/ui/use-ways-out'
import { PartBoundary } from '@/shared/ui/part-boundary'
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

/** RYT-263: the next date the DM chose while closing, over the one there was then. */
type ChosenDate = NonNullable<NonNullable<ReturnType<typeof readCloseCopy>>['next']>

/**
 * Sends the chosen date once the game is finished. It stands apart from the close: a failure undoes
 * nothing, and it is said wherever the DM has gone meanwhile.
 */
function useChosenDate(campaignId: string) {
  const { t, i18n } = useTranslation()
  const set = useSetNextSession(campaignId)
  const [chosen, setChosen] = useState<ChosenDate | null>(null)
  const [saved, setSaved] = useState('')
  const [failure, setFailure] = useState<NextSessionReason | null>(null)
  const here = useRef(false)
  useEffect(() => {
    here.current = true
    return () => {
      here.current = false
    }
  }, [])
  const reset = (date: ChosenDate | null) => {
    setChosen(date)
    setSaved('')
    setFailure(null)
  }
  /** Answers whether it was kept. A second try repeats the request: the date is never set twice. */
  const deliver = async (date: ChosenDate) => {
    try {
      const state = await set.mutateAsync(date)
      const message = t('next.saved', { when: whenText(state.next ?? date.draft, i18n) })
      if (!here.current) notifications.show({ message })
      setFailure(null)
      setSaved(message)
      return true
    } catch (error) {
      if (!here.current)
        notifications.show({
          color: 'red',
          autoClose: false,
          message: t('next.error.afterClose'),
        })
      setFailure(error instanceof NextSessionError ? error.reason : 'unavailable')
      return false
    }
  }
  return {
    send: (date: ChosenDate) => {
      reset(date)
      void deliver(date)
    },
    retry: async () => chosen !== null && !set.isPending && deliver(chosen),
    forget: () => reset(null),
    saved,
    sending: set.isPending,
    failure,
  }
}

function DateFailure({
  date,
  onSaved,
}: {
  date: ReturnType<typeof useChosenDate>
  onSaved: () => void
}) {
  const { t } = useTranslation()
  const campaign = useCampaign()
  const { failure } = date
  // Asked again it would be refused for the same reason: the DM sees to the date instead.
  const settled = failure === 'stale' || failure === 'date'
  return (
    <Alert color="red" role="alert">
      <Text size="sm">
        {t('next.error.afterClose')}
        {settled && ` ${t(failure === 'stale' ? 'next.error.stale' : 'next.error.past')}`}
      </Text>
      <Group gap="sm" mt="sm">
        {!settled && (
          <Button
            variant="default"
            mih={44}
            aria-disabled={date.sending || undefined}
            onClick={() => void date.retry().then((kept) => kept && onSaved())}
          >
            {t('common.retry')}
          </Button>
        )}
        <Button
          component={Link}
          to={`/campaign/${campaign.id}/next-session`}
          variant="default"
          mih={44}
        >
          {t(failure === 'stale' ? 'next.error.see' : 'next.set')}
        </Button>
      </Group>
    </Alert>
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
  // The episode the close told, to open from the journal.
  const [told, setTold] = useState<ClosedEpisode>(null)
  const nextDate = useChosenDate(campaign.id)
  const [reloadKey, setReloadKey] = useState(0)
  const userId = useAuth().state.user!.id
  const encounterId = params.get('encounter')
  const editing = params.has('close') || Boolean(encounterId)
  // Back from the close, by its buttons or the browser's: the journal takes the keyboard in the
  // same frame the close leaves.
  const wasEditing = useRef(editing)
  useLayoutEffect(() => {
    const returning = wasEditing.current && !editing
    wasEditing.current = editing
    if (!returning) return
    journalHeading.current?.focus()
    // The question that closed it may still hand the keyboard back to a button that is gone.
    focusWhenReady(() => journalHeading.current, { leaving: '[role="dialog"]' })
  }, [editing])
  const enter = () => {
    setClosed(false)
    nextDate.forget()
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
          if (!result.isSuccess) return
          clearCloseCopy(userId, campaign.id)
          setReloadKey((value) => value + 1)
        }}
        onExit={(completed, episode, date) => {
          setClosed(completed)
          setTold(episode ?? null)
          setParams({}, { replace: true })
          if (date) nextDate.send(date)
        }}
        onDate={nextDate.send}
      />
    )
  return (
    <Stack>
      <PageHead title={t('session.journal')} headingRef={journalHeading} />
      {closed && (
        <div role="status">
          <Text>{t('session.closed')}</Text>
          {nextDate.saved && <Text>{nextDate.saved}</Text>}
        </div>
      )}
      {closed && nextDate.failure && (
        <DateFailure date={nextDate} onSaved={() => journalHeading.current?.focus()} />
      )}
      {closed && told && (
        <Button component={Link} w="fit-content" className="session-told" to={told.href}>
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
            <JournalExample />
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

/** RYT-262 (B10): what finishing a game keeps, under the names the journal gives it. */
function JournalExample() {
  const { t } = useTranslation()
  const promises = usePromiseTools()
  const lines = [
    [t('session.last'), t('session.example.last')],
    [t(promises ? 'promises.session.title' : 'session.pending'), t('session.example.pending')],
    [t('session.scene'), t('session.example.scene')],
    [t('session.note'), t('session.example.note')],
    [t('cover.lastTime'), t('session.example.lastTime')],
  ] as const
  return (
    <section className="session-example" aria-labelledby="session-example">
      <h2 id="session-example">{t('session.example')}</h2>
      <dl>
        {lines.map(([label, text]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
    </section>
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
  onDate,
}: {
  saved: SessionContinuity
  requestedEncounter: string | null
  onReload: () => Promise<void>
  /** The chosen date goes with the exit: the close itself never waits for it. */
  onExit: (completed: boolean, told?: ClosedEpisode, date?: ChosenDate | null) => void
  onDate: (date: ChosenDate) => void
}) {
  const { t, i18n } = useTranslation()
  const campaign = useCampaign()
  const cache = useQueryClient()
  const { state } = useAuth()
  const save = useSaveSessionContinuity(campaign.id)
  const promises = usePromiseTools()
  const userId = state.user!.id
  // What this device kept of a close that was left half written, over what the server had then.
  const [copy] = useState(() => readCloseCopy(userId, campaign.id))
  const [restored, setRestored] = useState(copy?.at ?? null)
  const [fresh] = useState(() => ({
    encounterId: requestedEncounter ?? saved.lastEncounter?.id ?? '',
    pendingReward: saved.pendingReward,
    privateNote: saved.privateNote,
    nextScene: saved.nextScene,
    revision: saved.revision,
  }))
  const [first] = useState(() => resumeJournal(copy, fresh))
  const [base, setBase] = useState(first.base)
  const [step, setStep] = useState(copy?.step ?? 0)
  const [encounterId, setEncounter] = useState(requestedEncounter ?? first.journal.encounterId)
  const [pendingReward, setReward] = useState(first.journal.pendingReward)
  const [privateNote, setNote] = useState(first.journal.privateNote)
  const [nextScene, setScene] = useState(first.journal.nextScene)
  // RYT-258 (H5): the close always ends in the episode, where its summary lives.
  const [chapter, setChapter] = useState<ChapterStepDraft | null>(copy?.chapter ?? null)
  // RYT-263 (F7): sent after everything else. One kept until its day went by is not offered again.
  const [nextDate, setNextDate] = useState<ChosenDate | null>(() => {
    const kept = copy?.next
    return kept && kept.draft.day >= dayIn(Date.now(), kept.draft.zone) ? kept : null
  })
  const [giving, setGiving] = useState(false)
  const [delivered, setDelivered] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const list = useQuery({ ...encountersQuery(state.user!.id, campaign.id), enabled: step === 0 })
  const catalogue = useQuery({ ...catalogueQuery(state.user!.id, campaign.id), enabled: giving })
  // In the same frame, so the keyboard is never on nothing while a step replaces another.
  useLayoutEffect(() => {
    heading.current?.focus()
  }, [step])
  const unchanged = [
    encounterId === base.encounterId,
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
  const [journalSaved, setJournalSaved] = useState(first.journalSaved)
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

  const ending = useFinishGame(campaign.id)
  const finishGame = () =>
    ending.mutateAsync().then(
      () => true,
      () => false,
    )

  // ---------- Nothing typed is lost on the way ----------
  const written = {
    base,
    journal: { encounterId, pendingReward, privateNote, nextScene },
    journalSaved,
    chapter,
    next: nextDate,
  }
  const unsaved = closeUnsaved(written)
  const snapshot = JSON.stringify([step, written])
  const [safe, setSafe] = useState(true)
  // Saved, or gone on in the editor: what follows on screen is not kept again.
  const over = useRef(false)
  useEffect(() => {
    if (over.current) return
    if (unsaved) setSafe(writeCloseCopy(userId, campaign.id, { ...written, step, at: Date.now() }))
    else clearCloseCopy(userId, campaign.id)
    // `snapshot` is everything the copy holds.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot, unsaved, userId, campaign.id])
  const forget = () => {
    over.current = true
    clearCloseCopy(userId, campaign.id)
  }
  const holding = losesOnLeaving({ unsaved, stored: safe })
  /** A way out that would lose the text, and what it does after a yes. */
  const [leaving, setLeaving] = useState<{ way: WayOut; go: () => void } | null>(null)
  const ways = useWaysOut(holding, (way, go) => setLeaving({ way, go }))
  useKeptNotice(
    () => unsaved && safe && !over.current && readCloseCopy(userId, campaign.id) !== null,
  )
  const finish = (go: () => void) => {
    forget()
    void ways.leave(go)
  }
  const leave = () => {
    if (!leaving) return
    setLeaving(null)
    // Choosing a Player may be given up: the text stays until the page is really gone.
    if (leaving.way === 'view') void ways.leave(leaving.go, true)
    else finish(leaving.go)
  }
  // "Descartarlo" drops what came back; written on since, it takes a yes.
  const words = JSON.stringify([written.journal, chapter?.typed?.text ?? null, nextDate?.draft])
  const [cameBack] = useState(words)
  const [restarting, setRestarting] = useState(false)
  const startOver = () => {
    setRestarting(false)
    setBase(fresh)
    setEncounter(fresh.encounterId)
    setReward(fresh.pendingReward)
    setNote(fresh.privateNote)
    setScene(fresh.nextScene)
    setChapter(null)
    setNextDate(null)
    setJournalSaved(false)
    setRestored(null)
    if (step !== 0) setStep(0)
    else heading.current?.focus()
  }

  const titles = ['session.combat', 'session.rewards', 'session.prepare'] as const
  /** Beside the buttons of every step, which stay in sight. */
  const trouble = (save.isError || ending.isError) && (
    <div role="alert">
      {t(save.isError ? 'session.error' : 'session.finishError')}{' '}
      {stale && (
        <Button variant="default" mih={44} onClick={() => void onReload()}>
          {t('session.reload')}
        </Button>
      )}
    </div>
  )
  return (
    <Stack maw={760} className="session-closing">
      <PageHead
        note={false}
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
      {restored !== null && (
        <Group className="session-back" role="status">
          <Text size="sm">
            {t('book.draftBack', {
              time: new Intl.DateTimeFormat(i18n.language, { timeStyle: 'short' }).format(restored),
            })}
          </Text>
          <Button
            variant="default"
            size="compact-md"
            mih={44}
            onClick={() => (words === cameBack ? startOver() : setRestarting(true))}
          >
            {t('book.discard')}
          </Button>
        </Group>
      )}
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
        <PartBoundary look="panel">
          <Suspense fallback={null}>
            <SessionChapterStep
              draft={chapter}
              onDraft={setChapter}
              saveJournal={saveJournal}
              finishGame={finishGame}
              // The journal is saved with what the earlier steps said: it is not edited after that.
              onBack={journalSaved ? undefined : () => setStep(2)}
              safe={safe}
              unkept={holding}
              onHandedOver={(go) =>
                // The game is closed all the same: the date goes, and a notice says how it went.
                finish(() => {
                  go()
                  if (nextDate) onDate(nextDate)
                })
              }
              onDone={(told) => {
                // The journal, and the characters who were absent and are back.
                void cache.invalidateQueries({
                  queryKey: ['private', userId, 'campaign', campaign.id],
                })
                // Tonight's date ends with the game, also where nobody is looking at it now.
                void cache.invalidateQueries({
                  queryKey: nextSessionKey(userId, campaign.id),
                  refetchType: 'all',
                })
                finish(() => onExit(true, told, nextDate))
              }}
              after={
                <PartBoundary look="line" name={t('next.title')}>
                  <Suspense fallback={<div style={{ minHeight: '10.5rem' }} />}>
                    <CloseNextDate value={nextDate} onChange={setNextDate} />
                  </Suspense>
                </PartBoundary>
              }
              trouble={trouble}
              foot={
                <PartBoundary fallback={null}>
                  <Suspense fallback={null}>
                    <CloseNextLine value={nextDate} />
                  </Suspense>
                </PartBoundary>
              }
            />
          </Suspense>
        </PartBoundary>
      )}
      {!last && (
        <div className="session-foot" ref={footRoom}>
          {holding && <p role="status">{t('cover.write.noCopy')}</p>}
          {trouble}
          <div className="session-actions">
            <Button
              variant="subtle"
              onClick={() => {
                if (step > 0) setStep(step - 1)
                else if (holding) setLeaving({ way: 'back', go: () => onExit(false) })
                else onExit(false)
              }}
            >
              {t('session.back')}
            </Button>
            {unchanged && (
              <Button variant="default" onClick={() => setStep(step + 1)}>
                {t('session.skip')}
              </Button>
            )}
            <Button onClick={() => setStep(step + 1)}>{t('session.next')}</Button>
          </div>
        </div>
      )}
      <UnsavedDialog
        opened={leaving !== null || restarting}
        body={t(restarting ? 'session.restartLoses' : 'cover.write.leaveLoses')}
        onStay={() => {
          setLeaving(null)
          setRestarting(false)
          ways.stay()
        }}
        onGo={restarting ? startOver : leave}
      />
    </Stack>
  )
}
