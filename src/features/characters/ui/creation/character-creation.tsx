import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from 'react'
import {
  Alert,
  Button,
  Group,
  Paper,
  Progress,
  Stack,
  Text,
  Title,
  UnstyledButton,
} from '@mantine/core'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Save } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CopyArtPrompt } from '@/shared/ui/copy-art-prompt'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '@/features/auth'
import { showsData, useCampaign, useCampaignView, useIsRealDm } from '@/features/campaigns'
import { useSrdLibrary } from '@/features/glossary'
import { classDefFor } from '../../domain/class-catalog'
import { useClassCatalog, useOriginCatalog } from '../class-catalog'
import { speciesDefFor } from '../../domain/origin-catalog'
import { CharacterPortrait, startingKitStatusQuery } from '@/features/inventory'
import { sheetQuery, useSheetAction } from '../../api'
import {
  buildGaps,
  creationSteps,
  initialDraft,
  normalizeDraft,
  stepApplies,
  stepGaps,
  suggestedHpFor,
  validateAll,
  validateStep,
  type ClassLoss,
  type CreationStep,
} from '../../domain/creation'
import type { SheetDraft, SheetRow } from '../../domain/sheet'
import { useFaceEmblemOf } from '../class-emblem'
import { syncProgression } from '../../domain/progression'
import { BlankSheet } from './blank-sheet'
import { CreationChooserPanel } from './chooser'
import { isCreationMode } from './modes'
import { QuickBuild } from './quick-build'
import { CreationStepView, type Session } from './steps'
import { useGapText } from './gap-text'
import { useKitReview } from './use-kit-review'
import { useKitClaim, type CreatedState } from './use-create-sheet'
import { useCharacterLabels } from '../labels'
import { LeaveDialog } from '../leave-guard'
import { refusalJustSaid } from '@/shared/ui/refusal'
import { useLeaveGuard } from '@/shared/ui/use-leave-guard'
import { useResourceNames } from '../resource-names'
import { useSubmitGuard } from '../use-submit-guard'
import { LibraryWait } from './library-wait'
import { tabRow } from '@/shared/ui/tab-row'
import { footRoom } from '@/shared/ui/foot-room'

const fromRow = (sheet: SheetRow): SheetDraft =>
  sheet.build
    ? {
        build: sheet.build,
        level: sheet.level,
        maxHp: sheet.max_hp,
        armorClass: sheet.armor_class,
        equipmentHp: sheet.equipment_hp,
      }
    : initialDraft()

/**
 * The question about choices left open. It appears below a long step, so it is scrolled into view
 * and focused each time the button asks (as an order's refusal is): without that, a newcomer taps
 * the button and sees nothing happen. Focus scrolls without animation, so reduced motion holds.
 */
function GapAlert({ round, children }: { round: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    ref.current?.focus()
  }, [round])
  return (
    <Alert color="yellow" role="alert" ref={ref} tabIndex={-1} className="wizard-gap-alert">
      {children}
    </Alert>
  )
}

export function CharacterCreationPage() {
  const { t } = useTranslation()
  const { characterId = '' } = useParams()
  const { state } = useAuth()
  const campaign = useCampaign()
  const { playerPreview } = useCampaignView()
  const query = useQuery(sheetQuery(state.user!.id, campaign.id, characterId))
  const [params] = useSearchParams()
  const mode = params.get('mode')
  const sheetPath = `/campaign/${campaign.id}/party/${characterId}`
  const back = (
    <Button
      component={Link}
      to={sheetPath}
      variant="subtle"
      leftSection={<ArrowLeft size={18} aria-hidden="true" />}
      className="sheet-back"
    >
      {t('sheet.title')}
    </Button>
  )
  if (query.isPending)
    return (
      <Stack>
        {back}
        <Text role="status">{t('common.loading')}</Text>
      </Stack>
    )
  // What is being written stays when a later reading fails.
  if (!showsData(query))
    return (
      <Stack>
        {back}
        <Alert color="red" role="alert">
          {t('query.error')}{' '}
          <Button variant="subtle" onClick={() => void query.refetch()}>
            {t('common.retry')}
          </Button>
        </Alert>
      </Stack>
    )
  if (!query.data)
    return (
      <Stack>
        {back}
        <Paper p="xl">
          <Text>{t('sheet.notFound')}</Text>
        </Paper>
      </Stack>
    )
  const canEdit =
    !playerPreview && (campaign.role === 'dm' || query.data.character.user_id === state.user!.id)
  if (!canEdit)
    return (
      <Stack>
        {back}
        <Paper p="xl">
          <Text>{t('wizard.readOnly')}</Text>
        </Paper>
      </Stack>
    )
  const { sheet, character } = query.data
  // A finished sheet opens the wizard only on purpose (`mode=full`, from "Edit the sheet"). Back
  // from the new sheet lands on the creation URL again: it goes forward to the sheet instead.
  if (sheet.status === 'complete' && sheet.build && mode !== 'full')
    return <Navigate to={sheetPath} replace />
  // RYT-072: a sheet never started offers the three doors; quick and blank have their own flows.
  if (!sheet.build && sheet.status === 'draft') {
    if (mode === 'quick')
      return <QuickBuild sheet={sheet} name={character.name} sheetPath={sheetPath} />
    if (mode === 'blank')
      return <BlankSheet sheet={sheet} name={character.name} sheetPath={sheetPath} />
    if (!isCreationMode(mode))
      return (
        <Stack>
          {back}
          <CreationChooserPanel name={character.name} characterPath={sheetPath} />
        </Stack>
      )
  }
  return (
    <Wizard
      key={query.data.sheet.character_id}
      name={query.data.character.name}
      sheet={query.data.sheet}
      sheetPath={sheetPath}
      reload={async () => (await query.refetch()).data?.sheet}
    />
  )
}

function Wizard({
  name,
  sheet,
  sheetPath,
  reload,
}: {
  name: string
  sheet: SheetRow
  sheetPath: string
  reload: () => Promise<SheetRow | undefined>
}) {
  const faceEmblem = useFaceEmblemOf()
  const { t } = useTranslation()
  const navigate = useNavigate()
  const campaign = useCampaign()
  const realDm = useIsRealDm()
  const action = useSheetAction(campaign.id)
  const library = useSrdLibrary()
  const catalog = useClassCatalog()
  const origins = useOriginCatalog()
  // RYT-164 (P4 A): finishing adds class features from the campaign's packs, so it waits for
  // them, and finishes by itself once they arrive.
  const [libraryWait, setLibraryWait] = useState<null | ((created: CreatedState | null) => void)>(
    null,
  )
  const waitRef = useRef<HTMLDivElement>(null)
  const names = useResourceNames()
  const submit = useSubmitGuard()
  const gapText = useGapText()
  const labels = useCharacterLabels()
  const kits = useKitClaim(sheet.character_id)
  const [draft, setDraft] = useState(() => fromRow(sheet))
  const [spellsSeeded, setSpellsSeeded] = useState(false)
  const [revision, setRevision] = useState(sheet.revision)
  const [displayName, setDisplayName] = useState(name)
  const [renamed, setRenamed] = useState(name)
  // Resume a draft at the first step that still needs input.
  const [index, setIndex] = useState(() => {
    if (sheet.status === 'complete' || !sheet.build) return 0
    const initial = fromRow(sheet)
    const steps = creationSteps.filter((step) => stepApplies(step, initial.build))
    const pending = steps.findIndex(
      (step) =>
        validateStep(
          step,
          initial,
          classDefFor(catalog, initial.build.classKey),
          speciesDefFor(origins, initial.build.speciesKey),
        ).length > 0,
    )
    return pending === -1 ? steps.length - 1 : pending
  })
  const [attempt, setAttempt] = useState<{ complete: boolean; exiting: boolean } | null>(null)
  const [gapAsk, setGapAsk] = useState(false)
  // Each press of the button that asks counts, so the notice is brought back into view each time.
  const [gapRound, setGapRound] = useState(0)
  const [acked, setAcked] = useState<ReadonlySet<string>>(() => new Set())
  const [scores, setScores] = useState<Session['scores']>({})
  const [classLoss, setClassLoss] = useState<ClassLoss | null>(null)
  const [savedNotice, setSavedNotice] = useState(false)
  const [leaving, setLeaving] = useState<string | null>(null)
  const [baseline, setBaseline] = useState(() => JSON.stringify([fromRow(sheet), name]))
  const heading = useRef<HTMLHeadingElement>(null)
  const editing = sheet.status === 'complete'
  const steps = creationSteps.filter((step) => stepApplies(step, draft.build))
  const current: CreationStep = steps[Math.min(index, steps.length - 1)]!
  const last = index >= steps.length - 1
  const issuesRef = useRef<HTMLDivElement>(null)
  useEffect(() => heading.current?.focus(), [index])
  const dirty = JSON.stringify([draft, displayName]) !== baseline
  useLeaveGuard(dirty, setLeaving)

  // The maximum HP follows the suggestion until the player types another number: a change of
  // level, Constitution or hit die moves it too (a class change always re-suggests, in the step).
  const update: Dispatch<SetStateAction<SheetDraft>> = (change) =>
    setDraft((previous) => {
      const next = typeof change === 'function' ? change(previous) : change
      const followed = previous.maxHp === suggestedHpFor(previous)
      return followed && next.maxHp === previous.maxHp
        ? { ...next, maxHp: suggestedHpFor(next) }
        : next
    })

  // Blocking problems are derived from the draft, so a fixed problem disappears at once.
  const issuesFor = (mode: { complete: boolean; exiting: boolean }) =>
    mode.complete
      ? validateAll(
          draft,
          classDefFor(catalog, draft.build.classKey),
          speciesDefFor(origins, draft.build.speciesKey),
        )
      : validateStep(
          current,
          draft,
          classDefFor(catalog, draft.build.classKey),
          speciesDefFor(origins, draft.build.speciesKey),
        ).filter((issue) => !mode.exiting || issue === 'emptyName' || issue === 'tooLarge')
  const issues = attempt ? issuesFor(attempt) : []
  useEffect(() => {
    if (issues.length > 0) issuesRef.current?.scrollIntoView({ block: 'nearest' })
  }, [issues.length])

  // Choices left open are named before moving on and again on the review step; the player may
  // continue anyway (the domain accepts the incomplete build, as the blank sheet does).
  const gapKey = (step: CreationStep, kind: string) => `${step}:${kind}`
  const reviewGaps = editing
    ? []
    : buildGaps(draft.build, classDefFor(catalog, draft.build.classKey), draft.level).filter(
        ({ step }) => stepApplies(step, draft.build),
      )
  const stepOpen = editing
    ? []
    : stepGaps(current, draft.build, classDefFor(catalog, draft.build.classKey), draft.level).map(
        (gap) => ({ step: current, gap }),
      )
  // A step asks once; finishing asks again for whatever is still open, whatever was said before.
  const openGaps = last
    ? reviewGaps
    : stepOpen.filter(({ step, gap }) => !acked.has(gapKey(step, gap.kind)))

  // RYT-247 (S9): the starting kit of the class and background chosen here, claimed on finishing a
  // new character. A class or background typed by hand has none.
  // A sheet being edited settled its kit when it was created, so nothing is previewed.
  const known = (key: string) => (!editing && key && key !== 'custom' ? key : null)
  const review = useKitReview({
    classKey: known(draft.build.classKey),
    backgroundKey: known(draft.build.backgroundKey),
    // The spells step chooses spells here, so the kit review leaves them out.
    classDef: null,
  })
  // What the server says about that kit, for the read-only step of a sheet being edited.
  const { state: auth } = useAuth()
  const kitStatus = useQuery({
    ...startingKitStatusQuery(auth.user?.id ?? '', campaign.id, sheet.character_id),
    enabled: editing && !!auth.user,
  })
  const kit = {
    review,
    classLabel: labels.className(draft.build),
    backgroundLabel: labels.backgroundName(draft.build),
    settled: editing,
    status: kitStatus.data ?? null,
  }

  const save = (
    complete: boolean,
    then: (created: CreatedState | null) => void,
    exiting = false,
  ) => {
    const mode = { complete, exiting }
    setAttempt(mode)
    setSavedNotice(false)
    if (issuesFor(mode).length > 0) return
    const trimmed = displayName.trim()
    if (complete && !trimmed) return
    if (complete && !library) {
      setLibraryWait(() => then)
      requestAnimationFrame(() => waitRef.current?.focus())
      return
    }
    setLibraryWait(null)
    void submit
      .run(async () => {
        // RYT-071: finishing adds the class resources and features of the class and level.
        const payload = normalizeDraft(
          complete && library
            ? {
                ...draft,
                build: syncProgression(
                  { ...draft.build, origin: draft.build.origin ?? 'full' },
                  draft.level,
                  library.features,
                  names,
                ),
              }
            : draft,
        )
        if (!editing && trimmed && trimmed !== renamed) {
          const renameKey = `rename:${trimmed}`
          await action.mutateAsync({
            kind: 'rename',
            characterId: sheet.character_id,
            name: trimmed,
            requestId: submit.idFor(renameKey),
          })
          submit.done(renameKey)
          setRenamed(trimmed)
        }
        const key = `save:${revision}:${complete}:${JSON.stringify(payload)}`
        // RYT-247: a new character's kit is remembered before the save, so a reload in between
        // still finds it due on the sheet, and claimed after it with one request id per choice.
        const request = complete && !editing ? review.request() : null
        const kitKey = `kit:${JSON.stringify(request?.choice ?? null)}`
        if (request) kits.remember(request.choice, submit.idFor(kitKey))
        const next = await action.mutateAsync({
          kind: 'save',
          characterId: sheet.character_id,
          expectedRevision: revision,
          draft: payload,
          complete,
          requestId: submit.idFor(key),
        })
        submit.done(key)
        setRevision(typeof next === 'number' ? next : revision + 1)
        setBaseline(JSON.stringify([draft, displayName]))
        let created: CreatedState | null = null
        if (complete && !editing) {
          created = request?.choice
            ? await kits.send(request.choice, submit.idFor(kitKey))
            : { created: true, kit: null, kitError: null }
          if (created.kit) submit.done(kitKey)
        }
        then(created)
      })
      .catch(() => undefined)
  }
  // The library arrived while finishing waited for it: finish now, as the player asked.
  useEffect(() => {
    if (!libraryWait || !library) return
    const then = libraryWait
    setLibraryWait(null)
    save(true, then)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [library, libraryWait])
  const advance = (skipGaps = false) => {
    if (refusalJustSaid()) return
    if (!skipGaps && openGaps.length > 0) {
      setGapRound((round) => round + 1)
      return setGapAsk(true)
    }
    if (skipGaps) {
      const keys = openGaps.map(({ step, gap }) => gapKey(step, gap.kind))
      setAcked((previous) => new Set([...previous, ...keys]))
    }
    setGapAsk(false)
    if (last) save(true, (created) => void navigate(sheetPath, { replace: true, state: created }))
    else
      save(false, () => {
        setSavedNotice(!editing)
        setIndex((position) => position + 1)
        setAttempt(null)
      })
  }
  const goTo = (position: number) => {
    if (refusalJustSaid()) return
    setAttempt(null)
    setGapAsk(false)
    setIndex(position)
  }
  const session: Session = {
    scores,
    remember: (method, value) => setScores((previous) => ({ ...previous, [method]: value })),
    classLoss,
    setClassLoss,
    editing,
    // RYT-130: a finished sheet changes level by leveling up, unless the DM edits it.
    levelLocked: editing && !realDm,
    name: displayName,
    setName: setDisplayName,
    gaps: reviewGaps,
    goTo: (step) => {
      const position = steps.indexOf(step)
      if (position >= 0) goTo(position)
    },
    kit,
    spellsSeeded,
    seedSpells: () => setSpellsSeeded(true),
  }
  return (
    <Stack gap="md" className="creation-wizard">
      <Group justify="space-between" gap="xs">
        <Button
          component={Link}
          to={sheetPath}
          variant="subtle"
          leftSection={<ArrowLeft size={18} aria-hidden="true" />}
          className="sheet-back"
        >
          {t('sheet.title')}
        </Button>
        {!(last && editing) && (
          <Button
            variant="default"
            leftSection={<Save size={16} aria-hidden="true" />}
            disabled={action.isPending}
            onClick={() => save(false, () => void navigate(sheetPath), true)}
          >
            {t('wizard.exit')}
          </Button>
        )}
      </Group>
      <div className="wizard-head">
        {/* RYT-074: the portrait can be set from the wizard too. */}
        <CharacterPortrait
          campaignId={campaign.id}
          characterId={sheet.character_id}
          name={displayName || name}
          path={sheet.portrait_path ?? null}
          size={64}
          editable
          emblem={faceEmblem(draft.build.classKey)}
        />
        <div>
          <Text className="eyebrow user-copy" mb={4}>
            {t(editing ? 'wizard.editTitle' : 'wizard.title', { name })}
          </Text>
          <Title order={1} ref={heading} tabIndex={-1}>
            {t(`wizard.step.${current}`)}
          </Title>
          <Text size="sm" c="dimmed" mt={4}>
            {t('wizard.progress', { current: index + 1, total: steps.length })}
          </Text>
          <Progress
            value={((index + 1) / steps.length) * 100}
            size="sm"
            mt="xs"
            aria-hidden="true"
          />
        </div>
      </div>
      {/* RYT-154: the portrait prompt, once the class and origin are known (last step). */}
      {index === steps.length - 1 && (
        <CopyArtPrompt
          subject={{
            kind: 'character',
            name: displayName || name,
            traits: [
              draft.build.speciesKey === 'custom'
                ? draft.build.speciesLabel
                : draft.build.speciesKey,
              draft.build.classKey,
            ],
          }}
        />
      )}
      {editing && (
        <nav aria-label={t('wizard.progress', { current: index + 1, total: steps.length })}>
          <div ref={tabRow} className="key-strip">
            {steps.map((step, position) => (
              <UnstyledButton
                key={step}
                aria-current={position === index ? 'step' : undefined}
                disabled={action.isPending}
                onClick={() => goTo(position)}
              >
                {t(`wizard.step.${step}`)}
              </UnstyledButton>
            ))}
          </div>
        </nav>
      )}
      {issues.length > 0 && (
        <Alert color="red" role="alert" ref={issuesRef}>
          <Stack gap={4}>
            {issues.map((issue) => (
              <Text key={issue} size="sm">
                {t(`wizard.issue.${issue}` as 'wizard.issue.chooseClass')}
              </Text>
            ))}
          </Stack>
        </Alert>
      )}
      <CreationStepView step={current} draft={draft} setDraft={update} session={session} />
      {gapAsk && openGaps.length > 0 && (
        <GapAlert round={gapRound}>
          <Stack gap="xs" align="flex-start">
            <Text size="sm" fw={600}>
              {t(last ? 'wizard.gap.finishTitle' : 'wizard.gap.title')}
            </Text>
            {openGaps.map(({ step, gap }) => (
              <Text key={gapKey(step, gap.kind)} size="sm">
                {gapText(gap)}
              </Text>
            ))}
            <Button variant="default" onClick={() => advance(true)}>
              {t(last ? 'wizard.gap.finishAnyway' : 'wizard.gap.continue')}
            </Button>
          </Stack>
        </GapAlert>
      )}
      {libraryWait && <LibraryWait ref={waitRef} ready={library !== null} />}
      {action.isError && (
        <Alert color="red" role="alert">
          <Stack gap="xs" align="flex-start">
            <Text size="sm">
              {t(
                action.error.message === 'stale'
                  ? 'sheet.stale'
                  : action.error.message === 'forbidden'
                    ? 'sheet.forbidden'
                    : action.error.message === 'level-up'
                      ? 'levelUp.error.useLevelUp'
                      : 'sheet.unavailable',
              )}
            </Text>
            {action.error.message === 'stale' && (
              <Button
                variant="light"
                onClick={async () => {
                  const fresh = await reload()
                  if (!fresh) return
                  const restored = fromRow(fresh)
                  setDraft(restored)
                  setBaseline(JSON.stringify([restored, displayName]))
                  setRevision(fresh.revision)
                  action.reset()
                }}
              >
                {t('hub.refresh')}
              </Button>
            )}
          </Stack>
        </Alert>
      )}
      <div aria-live="polite">
        {savedNotice && (
          <Text size="sm" c="dimmed">
            {t('wizard.draftSaved')}
          </Text>
        )}
      </div>
      <Group
        justify="space-between"
        wrap="nowrap"
        className="wizard-actions"
        data-page-foot=""
        ref={footRoom}
      >
        <Button
          variant="default"
          disabled={index === 0 || action.isPending}
          onClick={() => goTo(index - 1)}
        >
          {t('wizard.back')}
        </Button>
        <Button
          loading={
            action.isPending ||
            kits.claim.isPending ||
            (last && !editing && review.preview.isLoading)
          }
          onClick={() => {
            // Moving on closes the class-change notice: it was said once.
            if (current === 'class') setClassLoss(null)
            advance()
          }}
        >
          {t(last ? (editing ? 'wizard.saveChanges' : 'wizard.finish') : 'wizard.next')}
        </Button>
      </Group>
      <LeaveDialog
        target={leaving}
        onKeep={() => setLeaving(null)}
        onDiscard={(target) => {
          setLeaving(null)
          void navigate(target)
        }}
      />
    </Stack>
  )
}
