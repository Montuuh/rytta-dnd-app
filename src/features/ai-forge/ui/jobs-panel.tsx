import {
  Alert,
  Button,
  Checkbox,
  Group,
  Loader,
  NumberInput,
  Stack,
  Text,
  Textarea,
} from '@mantine/core'
import { notifications } from '@mantine/notifications'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '@/features/auth'
import { useForgedEncounter } from '@/features/combat'
import { emptyQuestDraft, questLimits, useSaveQuest, type QuestDraft } from '@/features/quests'
import { jobMeta, markAdded, rememberJob } from '@/shared/lib/ai-jobs'
import { ContentSheet } from '@/shared/ui/content-sheet'
import { useImportLauncher } from '@/shared/ui/import-launcher-context'
import { adventureSchema, type Adventure } from '../domain/forge'
import { ForgeError, forgeJob, loadJobs, type JobRow } from '../data/repository'
import { aiErrorKey } from './error-text'
import './forge.css'

/** The "in preparation" notice; it goes away when a review opens above it. */
const submittedToast = 'ai-job-submitted'

const jobsKey = (userId: string, campaignId: string) =>
  ['private', userId, 'campaign', campaignId, 'ai-jobs'] as const

const usd = (value: number, language: string) =>
  new Intl.NumberFormat(language, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 2,
  }).format(value)

type Piece =
  | { id: string; kind: 'quest'; name: string; draft: QuestDraft }
  | { id: string; kind: 'npc'; name: string; draft: QuestDraft }
  | { id: string; kind: 'loot'; name: string; draft: QuestDraft }
  | {
      id: string
      kind: 'encounter'
      name: string
      creatures: { ref: string; count: number }[]
      known: boolean
    }

const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`

/** An adventure as pieces to accept or drop, each one going to its own place (P19 A). */
function piecesOf(
  adventure: Adventure,
  labels: { wants: string; knows: string; loot: (session: string) => string },
  known: (creatures: { ref: string; count: number }[]) => boolean,
) {
  return adventure.sessions.map((session, at) => {
    const pieces: Piece[] = []
    const quest = (title: string, summary: string, note: string): QuestDraft => ({
      ...emptyQuestDraft(),
      title: clip(title, questLimits.title),
      summary: clip(summary, questLimits.summary),
      note: clip(note, questLimits.note),
    })
    session.quests.forEach((hook, i) =>
      pieces.push({
        id: `${at}-q${i}`,
        kind: 'quest',
        name: hook.title,
        draft: quest(hook.title, hook.summary, hook.body),
      }),
    )
    session.npcs.forEach((npc, i) =>
      pieces.push({
        id: `${at}-n${i}`,
        kind: 'npc',
        name: npc.name,
        draft: quest(
          npc.name,
          npc.look,
          `${labels.wants}: ${npc.wants}\n${labels.knows}: ${npc.knows}`,
        ),
      }),
    )
    session.encounters.forEach((encounter, i) =>
      pieces.push({
        id: `${at}-e${i}`,
        kind: 'encounter',
        name: encounter.title,
        creatures: encounter.creatures,
        known: known(encounter.creatures),
      }),
    )
    if (session.loot.length) {
      const title = labels.loot(session.title)
      pieces.push({
        id: `${at}-l`,
        kind: 'loot',
        name: title,
        draft: quest(
          title,
          '',
          session.loot.map((line) => `${line.quantity} × ${line.name}`).join('\n'),
        ),
      })
    }
    return { title: session.title, summary: session.summary, pieces }
  })
}

function AdventureReview({
  campaignId,
  jobId,
  adventure,
  open,
  onClose,
  onClosed,
}: {
  campaignId: string
  jobId: string
  adventure: Adventure
  open: boolean
  onClose: () => void
  onClosed: () => void
}) {
  const { t } = useTranslation()
  const encounters = useForgedEncounter(campaignId)
  const saveQuest = useSaveQuest(campaignId)
  const labels = {
    wants: t('aiForge.npc.wants'),
    knows: t('aiForge.npc.knows'),
    loot: (session: string) => t('aiForge.adventure.lootTitle', { session }),
  }
  const sessions = piecesOf(
    adventure,
    labels,
    (creatures) => encounters.resolve(creatures) !== null,
  )
  const all = sessions.flatMap((session) => session.pieces)
  const [ticked, setTicked] = useState<Set<string>>(
    () =>
      new Set(
        all.filter((piece) => piece.kind !== 'encounter' || piece.known).map((piece) => piece.id),
      ),
  )
  // Pieces added in an earlier review stay ticked and locked (kept on this device).
  const [done, setDone] = useState<Set<string>>(() => new Set(jobMeta(jobId)?.added ?? []))
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  const chosen = all.filter((piece) => ticked.has(piece.id) && !done.has(piece.id))
  // Only an encounter needs the bestiary catalog; quests, NPCs and loot can be added at once.
  const waiting = chosen.some((piece) => piece.kind === 'encounter') && !encounters.ready

  const add = async () => {
    setSaving(true)
    setFailed(null)
    let added = 0
    for (const piece of chosen) {
      try {
        if (piece.kind === 'encounter') {
          if (!(await encounters.create(piece.name, piece.creatures))) throw new Error('unknown')
        } else
          await saveQuest.mutateAsync({
            id: crypto.randomUUID(),
            revision: null,
            draft: piece.draft,
          })
        added++
        markAdded(jobId, [piece.id])
        setDone((current) => new Set(current).add(piece.id))
      } catch {
        setFailed(piece.name)
        break
      }
    }
    setSaving(false)
    // A partial add keeps the sheet open with its own alert; the notice confirms a complete one.
    if (added === chosen.length) {
      notifications.show({ message: t('aiForge.adventure.added', { count: added }) })
      onClose()
    }
  }

  return (
    <ContentSheet
      open={open}
      onClose={() => {
        if (!saving) onClose()
      }}
      onClosed={onClosed}
      title={adventure.title || t('aiForge.adventure.title')}
      tall
      footer={
        <Group justify="flex-end">
          <Button disabled={!chosen.length} loading={saving || waiting} onClick={() => void add()}>
            {t('aiForge.adventure.add', { count: chosen.length })}
          </Button>
        </Group>
      }
    >
      <Stack gap="md">
        <Text size="sm">{adventure.premise}</Text>
        {failed && (
          <Alert color="red" role="alert">
            {t('aiForge.adventure.failed', { name: failed })}
          </Alert>
        )}
        {sessions.map((session, at) => (
          <section key={at} className="afg-session" aria-labelledby={`afg-session-${at}`}>
            <h3 id={`afg-session-${at}`}>
              {t('aiForge.adventure.session', { n: at + 1, title: session.title })}
            </h3>
            <Text size="sm" c="dimmed">
              {session.summary}
            </Text>
            {session.pieces.map((piece) => {
              const blocked = piece.kind === 'encounter' && !piece.known
              return (
                <Checkbox
                  key={piece.id}
                  className="afg-piece"
                  checked={ticked.has(piece.id) || done.has(piece.id)}
                  disabled={blocked || done.has(piece.id) || saving}
                  onChange={(event) => {
                    const on = event.currentTarget.checked
                    setTicked((current) => {
                      const next = new Set(current)
                      if (on) next.add(piece.id)
                      else next.delete(piece.id)
                      return next
                    })
                  }}
                  label={piece.name}
                  description={
                    blocked
                      ? t('aiForge.adventure.missing')
                      : t(`aiForge.adventure.${piece.kind === 'npc' ? 'npc' : piece.kind}`)
                  }
                  aria-label={t('aiForge.adventure.tick', { name: piece.name })}
                />
              )
            })}
          </section>
        ))}
      </Stack>
    </ContentSheet>
  )
}

/**
 * RYT-195 (ADR 062, P18 A, P20 A, P21 A): the DM Center's adventures and long imports. A new
 * adventure runs as a batch job at half price; the list checks open jobs and reviews ready ones.
 */
export function JobsPanel({ campaignId, partyLevel }: { campaignId: string; partyLevel: number }) {
  const { t, i18n } = useTranslation()
  const language: 'es' | 'en' = i18n.resolvedLanguage === 'en' ? 'en' : 'es'
  const { state } = useAuth()
  const userId = state.user?.id ?? ''
  const cache = useQueryClient()
  const importer = useImportLauncher()
  const [composing, setComposing] = useState(false)
  const [premise, setPremise] = useState('')
  const [sessions, setSessions] = useState<number>(3)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [review, setReview] = useState<{ jobId: string; adventure: Adventure } | null>(null)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [opening, setOpening] = useState<string | null>(null)
  const jobs = useQuery({
    queryKey: jobsKey(userId, campaignId),
    queryFn: ({ signal }) => loadJobs(campaignId, signal),
    enabled: Boolean(userId),
    refetchInterval: (query) =>
      query.state.data?.some((job) => job.state === 'reserved') ? 60_000 : false,
  })
  const open = (jobs.data ?? []).filter((job) => job.state === 'reserved')

  // Open jobs are asked about every minute; the server settles one as soon as it ends.
  const openRef = useRef(open)
  useEffect(() => {
    openRef.current = open
  })
  const openKey = open.map((job) => job.id).join(',')
  useEffect(() => {
    if (!openKey) return
    const controller = new AbortController()
    const tick = async () => {
      for (const job of openRef.current.slice(0, 3))
        await forgeJob(job.assistant, 'poll', job.id, campaignId, {}, controller.signal).catch(
          () => null,
        )
      await cache.invalidateQueries({ queryKey: jobsKey(userId, campaignId) })
    }
    const timer = window.setInterval(() => void tick(), 60_000)
    void tick()
    return () => {
      controller.abort()
      window.clearInterval(timer)
    }
  }, [openKey, campaignId, userId, cache])

  const submit = async () => {
    setSubmitting(true)
    setError(null)
    const requestId = crypto.randomUUID()
    try {
      await forgeJob(
        'forge',
        'submit',
        requestId,
        campaignId,
        {
          kind: 'adventure',
          target: 'campaign',
          language,
          request: premise.trim(),
          fields: { sessions, partyLevel },
        },
        new AbortController().signal,
      )
      rememberJob(requestId, { title: premise.trim(), kind: 'adventure', campaignId })
      setComposing(false)
      setPremise('')
      notifications.show({ id: submittedToast, message: t('aiForge.jobs.submitted') })
      await cache.invalidateQueries({ queryKey: jobsKey(userId, campaignId) })
    } catch (failure) {
      setError(failure instanceof ForgeError ? failure.code : 'unavailable')
    } finally {
      setSubmitting(false)
    }
  }

  const openJob = async (job: JobRow) => {
    if (opening) return
    setError(null)
    setOpening(job.id)
    notifications.hide(submittedToast)
    try {
      const read = await forgeJob(
        job.assistant,
        'poll',
        job.id,
        campaignId,
        {},
        new AbortController().signal,
      )
      if (read.state !== 'done') throw new ForgeError('unavailable')
      if (job.assistant === 'importer') {
        const entries = (read.result as { entries?: unknown[] } | null)?.entries ?? []
        importer?.review?.(entries, jobMeta(job.id)?.title ?? t('aiForge.jobs.kind.import'))
        return
      }
      const parsed = adventureSchema.safeParse(read.result)
      if (!parsed.success) throw new ForgeError('bad_output')
      setReview({ jobId: job.id, adventure: parsed.data })
      setReviewOpen(true)
    } catch (failure) {
      setError(failure instanceof ForgeError ? failure.code : 'unavailable')
    } finally {
      setOpening(null)
    }
  }

  return (
    <section className="afg-jobs" aria-labelledby="afg-jobs-title">
      <Group justify="space-between" wrap="wrap" gap="xs">
        <h2 id="afg-jobs-title" className="dm-subheading">
          {t('aiForge.jobs.title')}
        </h2>
        {!composing && (
          <Button variant="light" onClick={() => setComposing(true)}>
            {t('aiForge.jobs.new')}
          </Button>
        )}
      </Group>
      {composing && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            if (premise.trim() && !submitting) void submit()
          }}
        >
          <Stack gap="sm">
            <Textarea
              data-autofocus
              label={t('aiForge.jobs.premise')}
              placeholder={t('aiForge.jobs.premiseHint')}
              value={premise}
              onChange={(event) => setPremise(event.currentTarget.value)}
              autosize
              minRows={3}
              maxRows={8}
              maxLength={2000}
            />
            <NumberInput
              label={t('aiForge.jobs.sessions')}
              value={sessions}
              onChange={(value) => setSessions(Math.min(8, Math.max(1, Number(value) || 1)))}
              min={1}
              max={8}
              clampBehavior="strict"
              allowDecimal={false}
              className="tw:max-w-40"
            />
            <Text size="sm" c="dimmed">
              {t('aiForge.jobs.party', { level: partyLevel })} {t('aiForge.jobs.wait')}
            </Text>
            <Group justify="space-between" gap="xs">
              <Button variant="subtle" onClick={() => setComposing(false)} disabled={submitting}>
                {t('action.cancel')}
              </Button>
              <Button type="submit" loading={submitting} disabled={!premise.trim()}>
                {t('aiForge.jobs.prepare')}
              </Button>
            </Group>
          </Stack>
        </form>
      )}
      {error && (
        <Alert color="red" role="alert">
          {error === 'bad_output' ? t('aiForge.adventure.unreadable') : t(aiErrorKey(error))}
        </Alert>
      )}
      {jobs.isPending && (
        <Group gap="xs" role="status" className="afg-step">
          <Loader size="xs" aria-hidden="true" />
          <Text size="sm">{t('aiForge.jobs.loading')}</Text>
        </Group>
      )}
      {jobs.isError && !jobs.data && (
        <Alert color="red" role="alert">
          <Group justify="space-between" gap="xs">
            <Text size="sm">{t('aiForge.jobs.loadFailed')}</Text>
            <Button variant="default" loading={jobs.isFetching} onClick={() => void jobs.refetch()}>
              {t('common.retry')}
            </Button>
          </Group>
        </Alert>
      )}
      {jobs.data && jobs.data.length === 0 && !composing && (
        <Text size="sm" c="dimmed">
          {t('aiForge.jobs.empty')}
        </Text>
      )}
      {jobs.data && jobs.data.length > 0 && (
        <ul className="tw:m-0 tw:list-none tw:p-0" aria-label={t('aiForge.jobs.list')}>
          {jobs.data.map((job) => {
            const meta = jobMeta(job.id)
            const name =
              meta?.title ||
              t(`aiForge.jobs.kind.${job.kind === 'import' ? 'import' : 'adventure'}`)
            return (
              <li key={job.id} className="afg-job">
                <div className="tw:min-w-0 tw:flex-1">
                  <Text fw={600} truncate>
                    {name}
                  </Text>
                  <Text size="sm" className="afg-job-state">
                    {t(`aiForge.jobs.state.${job.state}`)} · {usd(job.cost_usd, language)}
                  </Text>
                  {(job.state === 'failed' || job.state === 'expired') && (
                    <Text size="sm" c="dimmed">
                      {t(
                        job.kind === 'import'
                          ? 'aiForge.jobs.againImport'
                          : 'aiForge.jobs.againAdventure',
                      )}
                    </Text>
                  )}
                </div>
                {job.state === 'settled' &&
                  (job.has_result ? (
                    <Button
                      variant="default"
                      loading={opening === job.id}
                      disabled={opening !== null && opening !== job.id}
                      onClick={() => void openJob(job)}
                      aria-label={t('aiForge.jobs.reviewNamed', { name })}
                    >
                      {t('aiForge.jobs.review')}
                    </Button>
                  ) : (
                    <Text size="sm" c="dimmed">
                      {t('aiForge.jobs.gone')}
                    </Text>
                  ))}
              </li>
            )
          })}
        </ul>
      )}
      {review && (
        <AdventureReview
          key={review.jobId}
          campaignId={campaignId}
          jobId={review.jobId}
          adventure={review.adventure}
          open={reviewOpen}
          onClose={() => setReviewOpen(false)}
          onClosed={() => setReview(null)}
        />
      )}
    </section>
  )
}
