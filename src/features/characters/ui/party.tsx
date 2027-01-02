import { useCallback, useRef, useState, type ReactNode } from 'react'
import {
  Input,
  Alert,
  Button,
  Group,
  Modal,
  NumberInput,
  Paper,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core'
import { useForm } from '@mantine/form'
import { useQuery } from '@tanstack/react-query'
import { Plus, UserPlus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { KitNotices } from './kit-notices'
import { Link, useSearchParams } from 'react-router'
import { useAuth } from '@/features/auth'
import {
  membersQuery,
  PartyLevelControl,
  partySuggested,
  showsData,
  StaleLine,
  useCampaign,
  useCampaignView,
} from '@/features/campaigns'
import { GpInput, useCampaignPortraits } from '@/features/inventory'
import { TradeHistory } from '@/features/trades'
import { MAX_GP, roundGp } from '@/shared/lib/money'
import { newRequestId } from '@/shared/lib/request-id'
import { firstRead } from '@/shared/lib/first-read'
import { useCheckedAt } from '@/shared/lib/use-checked-at'
import { EmptyPage } from '@/shared/ui/empty-page'
import { focusWhenReady } from '@/shared/ui/focus-when-ready'
import { PageHead } from '@/shared/ui/page-head'
import { PullToRefresh } from '@/shared/ui/pull-to-refresh'
import { RefreshControl } from '@/shared/ui/refresh-control'
import { StepRow } from '@/shared/ui/step-row'
import {
  characterRosterQuery,
  charactersQuery,
  partyOverviewQuery,
  sheetSummariesQuery,
  useCharacterAction,
  useOwnRoster,
} from '../api'
import { resourceSchema, type Character } from '../domain/character'
import { partyTeammates } from '../domain/party'
import type { ResourceError } from './party-counters'
import { DmLine } from './party-line'
import { HeroPlate, TeammateCard } from './party-plates'
import { PlayerAssignmentEditor } from './player-assignment'
import { ArchiveDialog, FirstCharacter, RosterLink } from './roster'
import { useBackToClose } from '@/shared/ui/use-back-to-close'
import { ReasonAudience } from '@/shared/ui/reason-audience'

const fields = ['gold', 'water_units', 'rations', 'exhaustion'] as const
type Editor = { kind: 'create' } | { kind: 'resources'; character: Character }
type PartyEditor = Editor | { kind: 'assignment'; character: Character }

/** `lead`: what the campaign puts over the characters (RYT-258, "La última vez"). `stash`: what the DM
 * finds after them (RYT-273). */
export function CharacterParty({ lead, stash }: { lead?: ReactNode; stash?: ReactNode }) {
  const { t } = useTranslation()
  const { state } = useAuth()
  const campaign = useCampaign()
  const portraits = useCampaignPortraits(campaign.id)
  const { playerPreview, previewUserId } = useCampaignView()
  const dm = campaign.role === 'dm'
  const filterUserId = dm ? undefined : (previewUserId ?? state.user!.id)
  const query = useQuery(charactersQuery(state.user!.id, campaign.id, filterUserId))
  const members = useQuery({ ...membersQuery(state.user!.id, campaign.id), enabled: dm })
  const summaries = useQuery(sheetSummariesQuery(state.user!.id, campaign.id))
  const overview = useQuery(partyOverviewQuery(state.user!.id, campaign.id))
  const [pulls, setPulls] = useState(0)
  const checkedAt = useCheckedAt(
    campaign.id,
    Math.max(query.dataUpdatedAt, overview.dataUpdatedAt),
    query.isError || overview.isError,
  )
  // RYT-044: the Player's roster feeds the manager entry point; the DM's shows the reserve.
  const own = useOwnRoster(campaign.id, dm ? null : (filterUserId ?? null))
  const dmRoster = useQuery({ ...characterRosterQuery(state.user!.id, campaign.id), enabled: dm })
  // RYT-232: `?level=set` (the switcher's "Set party level") opens the strip's stepper once.
  const [params, setParams] = useSearchParams()
  const levelOnArrival = dm && !playerPreview && params.get('level') === 'set'
  const levelFocused = useCallback(
    () =>
      setParams(
        (current) => {
          const next = new URLSearchParams(current)
          next.delete('level')
          return next
        },
        { replace: true },
      ),
    [setParams],
  )
  const characters = query.data ?? []
  // RYT-097: a Player sees every assigned teammate; a Player still choosing a first character
  // has no teammates panel yet (RYT-044 onboarding).
  const showTeammates = !dm && characters.length > 0
  const teammates = overview.data
    ? partyTeammates(overview.data, new Set(characters.map((character) => character.id)))
    : null
  const opener = useRef<HTMLElement | null>(null)
  const fallback = useRef<string | null>(null)
  const [editor, setEditor] = useState<PartyEditor | null>(null)
  const open = (next: PartyEditor, target: HTMLElement) => {
    opener.current = target
    fallback.current = 'character' in next ? `character-${next.character.id}` : null
    setEditor(next)
  }
  const close = () => {
    setEditor(null)
    requestAnimationFrame(() => {
      if (opener.current?.isConnected) opener.current.focus()
      else if (fallback.current) document.getElementById(fallback.current)?.focus()
    })
  }
  const [notice, setNotice] = useState<
    'characters.saved' | 'characters.assignmentSaved' | 'characters.created' | null
  >(null)
  const [shareError, setShareError] = useState(false)
  const [resourceError, setResourceError] = useState<ResourceError>(null)
  // RYT-044: the DM archives unassigned characters from their line's menu.
  const [archiving, setArchiving] = useState<Character | null>(null)
  const [archivedNotice, setArchivedNotice] = useState<string | null>(null)
  const archivedNoticeRef = useRef<HTMLDivElement>(null)
  // RYT-079: the DM marked the Player absent; their character is out of the party today.
  const benched = !dm && !playerPreview && Boolean(own.roster?.benched)
  // Whose emblem each one wears is told by either.
  const reading = firstRead(summaries) || firstRead(overview)
  const refresh = () => {
    void query.refetch()
    void overview.refetch()
  }
  const ownerName = (character: Character) =>
    members.data?.find((member) => member.user_id === character.user_id)?.display_name || null
  return (
    <Stack gap="lg">
      <PageHead
        title={t('characters.title')}
        actions={
          dm ? (
            // One wrapper: on phones each PageHead action takes the whole second row.
            <div className="party-head-actions">
              <RosterLink
                dm
                entries={(dmRoster.data ?? []).filter(
                  (entry) => entry.user_id && !entry.is_active && !entry.archived_at,
                )}
              />
              {/* RYT-097: the DM creates from the head; Players create from My characters. */}
              {/* The empty state below offers the same action: one create button per view. */}
              {(query.isError || query.data?.length !== 0) && (
                <Button
                  variant="default"
                  className="party-create"
                  leftSection={<Plus size={18} aria-hidden="true" />}
                  aria-label={t('party.newCharacterLabel')}
                  onClick={(event) => open({ kind: 'create' }, event.currentTarget)}
                >
                  {t('party.newCharacter')}
                </Button>
              )}
            </div>
          ) : (
            own.roster &&
            own.roster.entries.length > 0 && <RosterLink dm={false} entries={own.roster.entries} />
          )
        }
        refresh={
          <RefreshControl
            onRefresh={refresh}
            fetching={query.isFetching || overview.isFetching}
            updatedAt={checkedAt}
            asked={pulls}
          />
        }
      />
      {lead}
      <PullToRefresh
        onRefresh={() => {
          setPulls((count) => count + 1)
          refresh()
        }}
      />
      <StaleLine queries={[query, overview, summaries, members, dmRoster]} />
      {/* RYT-247: a Player's new character received its starting kit; the DM can undo it here. */}
      {dm && !playerPreview && query.data && (
        <KitNotices campaignId={campaign.id} characters={query.data} />
      )}
      {notice && <Alert role="status">{t(notice)}</Alert>}
      {archivedNotice && (
        <Alert
          ref={archivedNoticeRef}
          tabIndex={-1}
          role="status"
          withCloseButton
          closeButtonLabel={t('roster.dismiss')}
          onClose={() => {
            setArchivedNotice(null)
            // Back to the page's first action (the roster link) rather than the document body.
            requestAnimationFrame(() =>
              document.querySelector<HTMLElement>('.party-head-actions a, .roster-link')?.focus(),
            )
          }}
        >
          {archivedNotice}
        </Alert>
      )}
      {resourceError && (
        <Alert color="red" role="alert" withCloseButton onClose={() => setResourceError(null)}>
          {t(resourceError === 'stale' ? 'party.resourceStale' : 'characters.unavailable')}
        </Alert>
      )}
      {shareError && (
        <Alert color="red" role="alert" withCloseButton onClose={() => setShareError(false)}>
          {t('party.shareError')}
        </Alert>
      )}
      {query.isPending && <Text role="status">{t('common.loading')}</Text>}
      {!showsData(query) && (
        <Alert color="red" role="alert">
          {t('query.error')}{' '}
          <Button variant="subtle" onClick={() => void query.refetch()}>
            {t('common.retry')}
          </Button>
        </Alert>
      )}
      {benched && (
        <Alert role="status" className="party-benched">
          <Text>{t('characters.benched')}</Text>
          <Link to={`/campaign/${campaign.id}/party/roster`} className="party-benched-link">
            {t('characters.benchedLink')}
          </Link>
        </Alert>
      )}
      {showsData(query) &&
        query.data?.length === 0 &&
        !benched &&
        // RYT-044: a Player without characters is guided to create the first one.
        (!dm && !playerPreview ? (
          <FirstCharacter withArchived={(own.roster?.archived.length ?? 0) > 0} archivedLink />
        ) : dm ? (
          // RYT-112: the DM's empty party offers the two real next steps, like the Player's.
          <EmptyPage
            painting="empty-pages/party"
            title={t('party.dmEmptyTitle')}
            text={t('party.dmEmptyText')}
          >
            <Button
              leftSection={<Plus size={18} aria-hidden="true" />}
              onClick={(event) => open({ kind: 'create' }, event.currentTarget)}
            >
              {t('party.newCharacterLabel')}
            </Button>
            <Button
              component={Link}
              to={`/campaign/${campaign.id}/members`}
              variant="default"
              leftSection={<UserPlus size={18} aria-hidden="true" />}
            >
              {t('members.invite')}
            </Button>
          </EmptyPage>
        ) : (
          <Paper p="xl">
            <Text>{t('characters.emptyPlayer')}</Text>
          </Paper>
        ))}
      {showsData(query) && characters.length > 0 && dm && !playerPreview && (
        <PartyLevelControl
          campaignId={campaign.id}
          current={campaign.party_level}
          suggested={partySuggested(overview.data)}
          rows={overview.data}
          focusStepper={levelOnArrival}
          onStepperFocused={levelFocused}
        />
      )}
      {showsData(query) && characters.length > 0 && dm && (
        <div className="party-lines">
          <div className="party-dm-grid">
            {characters.map((character) => (
              <DmLine
                key={character.id}
                character={character}
                summary={summaries.data?.find((item) => item.character_id === character.id)}
                live={overview.data?.find((item) => item.id === character.id)}
                reading={reading}
                portrait={portraits.get(character.id)}
                owner={ownerName(character)}
                onAssign={(target) => open({ kind: 'assignment', character }, target)}
                onResources={(target) => open({ kind: 'resources', character }, target)}
                onArchive={(target) => {
                  opener.current = target
                  setArchiving(character)
                }}
                onShareError={() => setShareError(true)}
                onShareSaved={() => setShareError(false)}
                onResourceError={setResourceError}
              />
            ))}
            {stash && !playerPreview && <div className="party-stash">{stash}</div>}
          </div>
        </div>
      )}
      {showsData(query) && showTeammates && (
        <div className="party-player">
          <div className="party-player-own">
            {characters.map((character) => (
              <HeroPlate
                key={character.id}
                character={character}
                summary={summaries.data?.find((item) => item.character_id === character.id)}
                live={overview.data?.find((item) => item.id === character.id)}
                reading={reading}
                portrait={portraits.get(character.id)}
                sheetPath={`/campaign/${campaign.id}/party/${character.id}`}
                inventoryPath={
                  (campaign.player_modules ?? []).includes('inventory')
                    ? `/campaign/${campaign.id}/inventory`
                    : undefined
                }
              />
            ))}
          </div>
          <section className="party-mates" aria-labelledby="party-live-heading">
            <Title order={2} id="party-live-heading" className="party-section-title">
              {t('party.liveTitle')}
            </Title>
            {teammates && teammates.length > 0 ? (
              <ul className="party-mates-grid">
                {teammates.map((member) => (
                  <li key={member.id}>
                    <TeammateCard
                      member={member}
                      campaignId={campaign.id}
                      portrait={portraits.get(member.id)}
                    />
                  </li>
                ))}
              </ul>
            ) : teammates ? (
              <Text c="dimmed">{t('party.liveEmpty')}</Text>
            ) : overview.isError ? (
              <Alert color="red" role="alert">
                {t('query.error')}{' '}
                <Button variant="subtle" onClick={() => void overview.refetch()}>
                  {t('common.retry')}
                </Button>
              </Alert>
            ) : (
              <Text role="status">{t('common.loading')}</Text>
            )}
          </section>
        </div>
      )}
      <TradeHistory />
      {archiving && (
        <ArchiveDialog
          entry={archiving}
          onClose={() => {
            setArchiving(null)
            focusWhenReady(() => opener.current)
          }}
          onArchived={(text) => {
            setArchiving(null)
            setArchivedNotice(text)
            // The line is gone; continue from the outcome message once it is on the page.
            focusWhenReady(() => archivedNoticeRef.current)
          }}
        />
      )}
      {editor?.kind === 'assignment' && (
        <PlayerAssignmentEditor
          character={editor.character}
          campaignId={campaign.id}
          close={close}
          complete={() => {
            close()
            setNotice('characters.assignmentSaved')
          }}
        />
      )}
      {editor && editor.kind !== 'assignment' && (
        <CharacterEditor
          editor={editor}
          campaignId={campaign.id}
          close={close}
          complete={(kind) => {
            close()
            setNotice(kind === 'resources' ? 'characters.saved' : 'characters.created')
          }}
        />
      )}
    </Stack>
  )
}

function CharacterEditor({
  editor,
  campaignId,
  close,
  complete,
}: {
  editor: Editor
  campaignId: string
  close: () => void
  complete: (kind: Editor['kind']) => void
}) {
  const { t } = useTranslation()
  const action = useCharacterAction(campaignId)
  const [requestId] = useState(() => newRequestId())
  // RYT-211: why the gold changed, optional; the server keeps it in the gold journal.
  const [goldReason, setGoldReason] = useState('')
  const form = useForm({
    initialValues: {
      name: '',
      ...('character' in editor
        ? editor.character.character_resources
        : { gold: 0, water_units: 0, rations: 0, exhaustion: 0, revision: 0 }),
    },
    validate: {
      name: (value) => (editor.kind === 'create' && !value.trim() ? t('hub.invalidName') : null),
      ...Object.fromEntries(
        fields.map((field) => [
          field,
          (value: unknown) =>
            editor.kind === 'resources' && !resourceSchema.shape[field].safeParse(value).success
              ? t('characters.invalid')
              : null,
        ]),
      ),
    },
  })
  const title = t(editor.kind === 'create' ? 'characters.create' : 'characters.edit')
  useBackToClose(true, () => {
    if (!action.isPending) close()
  })
  return (
    <Modal
      opened
      onClose={() => {
        if (!action.isPending) close()
      }}
      title={title}
      yOffset="2dvh"
      returnFocus
      closeButtonProps={{ 'aria-label': t('action.cancel'), size: 44 }}
    >
      <form
        onSubmit={form.onSubmit((values) => {
          const options = { onSuccess: () => complete(editor.kind) }
          if (editor.kind === 'create')
            action.mutate({ kind: 'create', name: values.name }, options)
          else
            action.mutate(
              {
                kind: 'resources',
                characterId: editor.character.id,
                values,
                requestId,
                ...(goldReason.trim() &&
                Number(values.gold) !== editor.character.character_resources.gold
                  ? { goldReason: goldReason.trim() }
                  : {}),
              },
              options,
            )
        })}
      >
        <Stack gap="xs">
          {'character' in editor && (
            <Text fw={600} className="user-copy">
              {editor.character.name}
            </Text>
          )}
          {editor.kind === 'create' && (
            <TextInput
              data-autofocus
              required
              label={t('characters.name')}
              maxLength={100}
              {...form.getInputProps('name')}
            />
          )}
          {editor.kind === 'resources' &&
            fields.map((field, index) => {
              const gold = field === 'gold'
              const maxVal = gold ? MAX_GP : 2147483647
              const label = t(`characters.${field}`)
              const step = (delta: number) => {
                const raw = Number(form.values[field])
                // Gold keeps its copper (12.5 + 1 = 13.5); the counters are whole.
                const current = Number.isFinite(raw) ? (gold ? raw : Math.trunc(raw)) : 0
                const next = Math.min(maxVal, Math.max(0, current + delta))
                form.setFieldValue(field, gold ? roundGp(next) : next)
              }
              const box = {
                id: field,
                'data-autofocus': index === 0 || undefined,
                required: true,
                variant: 'unstyled',
                className: 'amount-field',
                classNames: { input: 'amount-input' },
              } as const
              return (
                <Input.Wrapper
                  key={field}
                  id={field}
                  label={label}
                  required
                  error={form.errors[field]}
                >
                  <StepRow
                    less={{
                      label: t('characters.decrease', { field: label }),
                      off: action.isPending || Number(form.values[field]) <= 0,
                      onStep: () => step(-1),
                    }}
                    more={{
                      label: t('characters.increase', { field: label }),
                      off: action.isPending || Number(form.values[field]) >= maxVal,
                      onStep: () => step(1),
                    }}
                  >
                    {gold ? (
                      <GpInput
                        {...box}
                        max={maxVal}
                        value={typeof form.values.gold === 'number' ? form.values.gold : null}
                        // An emptied field stays empty ('') so validation asks for a value.
                        onChange={(value) => form.setFieldValue('gold', (value ?? '') as number)}
                      />
                    ) : (
                      <NumberInput
                        {...box}
                        min={0}
                        max={maxVal}
                        allowDecimal={false}
                        hideControls
                        {...form.getInputProps(field)}
                        error={undefined}
                      />
                    )}
                  </StepRow>
                </Input.Wrapper>
              )
            })}
          {editor.kind === 'resources' && (
            <TextInput
              label={t('gold.reason.goldLabel')}
              // RYT-254 (Q2): the character's Player reads this reason in their news.
              description={
                <ReasonAudience>
                  {t('economy.reasonSeen', { count: 1, name: editor.character.name })}
                </ReasonAudience>
              }
              inputWrapperOrder={['label', 'input', 'description', 'error']}
              maxLength={200}
              value={goldReason}
              onChange={(event) => setGoldReason(event.currentTarget.value)}
            />
          )}
          {action.isError && (
            <Alert role="alert" color="red">
              {t(
                action.error.message === 'stale'
                  ? 'characters.stale'
                  : action.error.message === 'cents'
                    ? 'inventory.error.cents'
                    : 'characters.unavailable',
              )}
            </Alert>
          )}
          <Group justify="flex-end">
            <Button variant="subtle" disabled={action.isPending} onClick={close}>
              {t('action.cancel')}
            </Button>
            <Button
              type="submit"
              loading={action.isPending}
              disabled={action.error?.message === 'stale'}
            >
              {editor.kind === 'resources' ? t('characters.save') : title}
            </Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  )
}
