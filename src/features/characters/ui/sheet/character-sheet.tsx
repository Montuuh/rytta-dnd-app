import { slotsLeft } from '../../domain/sorcery'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { ActionIcon, Alert, Button, Group, Stack, Text, Title, Tooltip } from '@mantine/core'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ChevronRight,
  History as HistoryIcon,
  MessageCircleQuestion,
  Pencil,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { config } from '@/shared/lib/config'
import { useAuth } from '@/features/auth'
import { useAiTools } from '@/shared/ui/ai-tools-context'
import {
  campaignsQuery,
  isBelowPartyLevel,
  type LoadedQuery,
  showsData,
  StaleLine,
  useCampaign,
  useCampaignView,
  useIsRealDm,
} from '@/features/campaigns'
import {
  DiceModeChoice,
  DiceProvider,
  RecentRolls,
  RollHint,
  RollPoint,
  RollResultSlot,
  attackSpecs,
} from '@/features/dice'
import { useGlossary, useSrdLibrary } from '@/features/glossary'
import {
  attacks,
  carriedTenths,
  stackName,
  inventoryQuery,
  proficiencyBonus,
  SheetAttacks,
  useCampaignPortraits,
  weaponMasters,
} from '@/features/inventory'
import { RestRequestDialog, type RecoveryView } from '@/features/rest'
import { NoteSlot } from '@/shared/ui/note-slot'
import { localizedName } from '@/shared/lib/translations'
import { RefreshControl } from '@/shared/ui/refresh-control'
import { newRequestId } from '@/shared/lib/request-id'
import { useCheckedAt } from '@/shared/lib/use-checked-at'
import { charactersQuery, playLockQuery, sheetQuery, useSheetAction } from '../../api'
import { syncChanges, syncProgression } from '../../domain/progression'
import { LeaveDialog } from '../leave-guard'
import { useLeaveGuard } from '@/shared/ui/use-leave-guard'
import { deathWords } from './hp-tone'
import { useResourceNames, useTrackerLabel } from '../resource-names'
import { useSubmitGuard } from '../use-submit-guard'
import { tarotPackRef } from '../../domain/tarot'
import { TarotBlock } from './tarot-block'
import { useTarotGlance } from './tarot-glance'
import {
  acBreakdown,
  finalAbilities,
  hasTwoWeaponStyle,
  initiativeBreakdown,
  restRecovery,
  signed,
  skillBonus,
  slotsFor,
  speedBreakdown,
  spellcasting,
} from '../../domain/rules'
import type { CastPlan } from '../../domain/casting'
import type { Build, SheetBlock, SheetDraft, SheetRow, Spell, Vitals } from '../../domain/sheet'
import { skillKeys } from '../../domain/srd'
import {
  abilityChanges,
  attunedTo,
  trainedAs,
  wornBuild,
  actingCurses,
  wornOf,
  type Worn,
} from '../../domain/worn'
import { WornView } from '../equipment/parts'
import { Gems } from '../equipment/gems'
import { classDefFor } from '../../domain/class-catalog'
import { missingItems } from '../../domain/missing'
import { useClassCatalog } from '../class-catalog'
import { CreationChooser } from '../creation/chooser'
import type { CreatedState } from '../creation/use-create-sheet'
import { KitClaimSheet, MissingCard, QuietLine, QuietSlot } from './missing-card'
import { kitLineInput, useSheetKit } from './use-sheet-kit'
import { kitLineState, type KitLine } from '../../domain/kit-line'
import { useGold } from '../creation/use-kit-review'
import { LevelUpPrompt } from '../level-up/level-up-prompt'
import { LevelUpSheet, type LevelUpSnapshot } from '../level-up/level-up-sheet'
import { useCharacterLabels } from '../labels'
import { AbilityStrip } from './abilities'
import { ActiveNow } from './active-now'
import { CastDialog, type CastHeld, type CastTarget } from './cast-dialog'
import { ConditionsBlock, FeaturesBlock, NotesBlock, SkillsBlock, SpellsBlock } from './blocks'
import { EditLine } from './edit-line'
import { SheetHero } from './hero'
import { HistoryBlock } from './history-block'
import { LibraryPicker, type LibraryTab } from './library'
import type { PanelNotice, PanelProps } from './panel-types'
import { PersonaliseDrawer } from './personalise'
import { ResourcesBlock } from './resources-block'
import { PartyFace } from '../party-face'
import { SheetMenu } from './sheet-menu'
import { EmptyPage } from '@/shared/ui/empty-page'
import { BlockSheet, UseMeter } from './widgets'
import { BookGlyph } from '@/shared/ui/glyphs/drawings/book'
import { HalfHeartGlyph } from '@/shared/ui/glyphs/drawings/half-heart'
import { HourglassGlyph } from '@/shared/ui/glyphs/drawings/hourglass'
import { LaurelsGlyph } from '@/shared/ui/glyphs/drawings/laurels'
import { LeatherArmorGlyph } from '@/shared/ui/glyphs/drawings/leather-armor'
import { QuillGlyph } from '@/shared/ui/glyphs/drawings/quill'
import { SparklesGlyph } from '@/shared/ui/glyphs/drawings/sparkles'
import { SwordGlyph } from '@/shared/ui/glyphs/drawings/sword'
import { WandGlyph } from '@/shared/ui/glyphs/drawings/wand'
import { CampfireGlyph } from '@/shared/ui/glyphs/drawings/campfire'
import { BedGlyph } from '@/shared/ui/glyphs/drawings/bed'
import '@/shared/ui/page-card.css'
import '@/shared/ui/rows.css'
import './panel.css'
import './blocks.css'

type TileKey = 'resources' | 'tarot' | 'equipment' | SheetBlock | 'history'
const tileGlyphs = {
  resources: HourglassGlyph,
  tarot: SparklesGlyph,
  skills: LaurelsGlyph,
  attacks: SwordGlyph,
  equipment: LeatherArmorGlyph,
  features: BookGlyph,
  conditions: HalfHeartGlyph,
  spells: WandGlyph,
  notes: QuillGlyph,
  history: HistoryIcon,
} satisfies Record<TileKey, LucideIcon>
/** The speed parts that say the character is slowed by what it carries. */
const burdenKeys = new Set([
  'panel.mod.encumbered',
  'panel.mod.heavyEncumbered',
  'panel.mod.overCapacity',
])

export function CharacterSheetPage() {
  const { t } = useTranslation()
  const { characterId = '' } = useParams()
  const { state } = useAuth()
  const campaign = useCampaign()
  const realDm = useIsRealDm()
  const { playerPreview, previewUserId } = useCampaignView()
  const userId = state.user!.id
  const client = useQueryClient()
  const query = useQuery(sheetQuery(userId, campaign.id, characterId))
  const checkedAt = useCheckedAt(campaign.id, query.dataUpdatedAt, query.isError)
  const lock = useQuery({
    ...playLockQuery(userId, campaign.id, characterId),
    enabled: Boolean(query.data?.sheet.build),
  })
  // Exhaustion stays a DM resource on characters; reuse the Party query for it.
  const resources = useQuery(
    charactersQuery(
      userId,
      campaign.id,
      campaign.role === 'dm' ? undefined : playerPreview ? (previewUserId ?? userId) : userId,
    ),
  )
  const portraits = useCampaignPortraits(campaign.id)
  const [chooser, setChooser] = useState(false)
  const party = `/campaign/${campaign.id}/party`
  const back = (
    <Button
      component={Link}
      to={party}
      variant="subtle"
      leftSection={<ArrowLeft size={18} aria-hidden="true" />}
      className="sheet-back"
    >
      {t('sheet.back')}
    </Button>
  )
  if (query.isPending)
    return (
      <Stack>
        {back}
        <Title order={1}>{t('sheet.title')}</Title>
        <Text role="status">{t('common.loading')}</Text>
      </Stack>
    )
  if (!showsData(query))
    return (
      <Stack>
        {back}
        <Title order={1}>{t('sheet.title')}</Title>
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
        <Title order={1}>{t('sheet.title')}</Title>
        <EmptyPage painting="empty-pages/party" title={t('sheet.notFound')} />
      </Stack>
    )
  const { character, sheet, vitals } = query.data
  // RYT-028: a DM previewing a Player keeps DM write access; the RPCs still authorize server-side.
  // RYT-079: an absent character is read-only for its Player until the DM marks it present.
  const canEdit = realDm || (character.user_id === userId && !character.absent)
  const absentOwner = !realDm && character.user_id === userId && character.absent
  const characterPath = `${party}/${character.id}`
  if (sheet.status === 'draft' || !sheet.build)
    return (
      <Stack gap="lg">
        {back}
        <section className="page-card sheet-draft" aria-labelledby="sheet-name">
          <PartyFace
            campaignId={campaign.id}
            characterId={character.id}
            name={character.name}
            path={portraits.get(character.id)}
            size={112}
          />
          <div className="sheet-draft-words">
            <Title order={1} id="sheet-name" className="user-copy">
              {character.name}
            </Title>
            <Text>
              {canEdit ? t('sheet.draftHint', { name: character.name }) : t('sheet.draftWaiting')}
            </Text>
            {canEdit &&
              (sheet.build ? (
                <Button component={Link} to={`${characterPath}/create?mode=full`}>
                  {t('sheet.continueCta')}
                </Button>
              ) : (
                <Button onClick={() => setChooser(true)}>{t('sheet.createForCharacter')}</Button>
              ))}
          </div>
        </section>
        <CreationChooser
          opened={chooser}
          onClose={() => setChooser(false)}
          name={character.name}
          characterPath={characterPath}
        />
      </Stack>
    )
  const exhaustion = resources.data?.find((item) => item.id === character.id)?.character_resources
    .exhaustion
  return (
    <SheetPanel
      key={character.id}
      back={back}
      character={character}
      sheet={sheet}
      build={sheet.build}
      vitals={vitals}
      canEdit={canEdit}
      absentOwner={absentOwner}
      ownSheet={character.user_id === userId}
      locked={Boolean(lock.data?.locked)}
      inEncounter={Boolean(lock.data?.in_encounter)}
      exhaustion={exhaustion}
      characterPath={characterPath}
      loaded={[query, lock, resources]}
      refresh={{
        // The party level may have moved too: the level-up prompt follows it.
        run: () => {
          void query.refetch()
          void client.invalidateQueries({ queryKey: campaignsQuery(userId).queryKey })
        },
        fetching: query.isFetching,
        updatedAt: query.dataUpdatedAt,
        checkedAt,
      }}
    />
  )
}

const fromSheet = (sheet: SheetRow, build: Build, name: string): SheetDraft => ({
  name,
  build,
  level: sheet.level,
  maxHp: sheet.max_hp,
  armorClass: sheet.armor_class,
})

function SheetPanel({
  back,
  character,
  sheet,
  build: savedBuild,
  vitals,
  canEdit,
  absentOwner,
  ownSheet,
  locked,
  inEncounter,
  exhaustion,
  characterPath,
  loaded,
  refresh,
}: {
  back: ReactNode
  character: { id: string; name: string; user_id: string | null }
  sheet: SheetRow
  build: Build
  vitals: Vitals
  canEdit: boolean
  absentOwner: boolean
  /** The viewer plays this character (the rest preview speaks to them). */
  ownSheet: boolean
  locked: boolean
  /** The character fights a live encounter (the DM's own concentration tracker is separate). */
  inEncounter: boolean
  exhaustion: number | undefined
  characterPath: string
  /** RYT-161: the page's own queries, for the line that says a refresh failed. */
  loaded: LoadedQuery[]
  refresh: { run: () => void; fetching: boolean; updatedAt: number; checkedAt: number }
}) {
  const { t, i18n } = useTranslation()
  const { state } = useAuth()
  const campaign = useCampaign()
  const realDm = useIsRealDm()
  // RYT-194 (P13 A): the Oracle reads only its member's own characters, so it is offered there.
  const openOracle = useAiTools()?.openOracle
  const client = useQueryClient()
  const action = useSheetAction(campaign.id)
  // RYT-134: a cast keeps its own error and pending state, shown inside its dialog.
  const castAction = useSheetAction(campaign.id)
  const submit = useSubmitGuard()
  const resourceNames = useResourceNames()
  const trackerLabel = useTrackerLabel()
  const labels = useCharacterLabels()
  const library = useSrdLibrary()
  const inventory = useQuery(inventoryQuery(state.user!.id, campaign.id, character.id))
  // RYT-133: whose roll is whose, for the characters this account can see.
  const partyList = useQuery(charactersQuery(state.user!.id, campaign.id))
  const rollerNames = useMemo(
    () => new Map((partyList.data ?? []).map((item) => [item.id, item.name])),
    [partyList.data],
  )
  const definitions = useMemo(
    () => new Map((inventory.data?.definitions ?? []).map((d) => [d.id, d])),
    [inventory.data?.definitions],
  )
  const stacks = inventory.data?.stacks
  const worn = useMemo(() => wornOf(stacks ?? [], definitions), [stacks, definitions])
  const equipped = worn.slots
  const carried = useMemo(() => carriedTenths(stacks ?? [], definitions), [stacks, definitions])
  const [draft, setDraft] = useState<SheetDraft | null>(null)
  // The saved sheet this draft started from. The page keeps reading the server while editing, so
  // the revision alone would let a draft replace another device's changes without a word.
  const [base, setBase] = useState<SheetDraft | null>(null)
  const [conflict, setConflict] = useState(false)
  const conflictAt = useRef(0)
  const [nameAsked, setNameAsked] = useState(false)
  const [menu, setMenu] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const [notice, setNotice] = useState<PanelNotice | null>(null)
  const [open, setOpen] = useState<TileKey | null>(null)
  // A place of the figure is open over the sheet of the equipment.
  const [placeOpen, setPlaceOpen] = useState(false)
  const [personalise, setPersonalise] = useState(false)
  // RYT-110: Mantine closes every open overlay on Escape; the sheet stays while Font of Magic is up.
  const [fontOpen, setFontOpen] = useState(false)
  const [libraryTab, setLibraryTab] = useState<LibraryTab | null>(null)
  const [lastLibraryTab, setLastLibraryTab] = useState<LibraryTab>('spells')
  const [rest, setRest] = useState<'short' | 'long' | null>(null)
  const [leaving, setLeaving] = useState<string | null>(null)
  const navigate = useNavigate()
  const [cancelAsk, setCancelAsk] = useState(false)
  const [syncInfo, setSyncInfo] = useState<string | null>(null)
  const [levelUp, setLevelUp] = useState<{
    token: number
    opened: boolean
    snapshot: LevelUpSnapshot
  } | null>(null)
  const [optimistic, setOptimistic] = useState<Vitals | null>(null)
  const [cast, setCast] = useState<{ token: number; target: CastTarget; opened: boolean } | null>(
    null,
  )
  const [castNote, setCastNote] = useState<{ text: string; spellId: string } | null>(null)
  const [announce, setAnnounce] = useState('')
  const castOpener = useRef<HTMLElement | null>(null)
  const castBusy = useRef(false)
  const inFlight = useRef(false)
  const queued = useRef<{
    values: Vitals
    done?: PanelNotice
    marker?: { value: string | null }
    say?: string
  } | null>(null)
  const latestRevision = useRef<number | null>(null)
  // A slot or pip tap failed while a cast was waiting for it.
  const tapFailed = useRef(false)
  // What this render shows and what the server last said, for a cast that resumes after waiting:
  // its closure is from before the wait. Declared before the effect below so both are current
  // in the same commit, when the reload that lands clears `latestRevision`.
  const live = useRef({ vitals, shown: vitals })
  useEffect(() => {
    live.current = { vitals, shown: optimistic ?? vitals }
  })
  // A blow may be read while one's own write is on its way: what came then is looked at when the write ends.
  const [writesEnded, setWritesEnded] = useState(0)
  // Server play state caught up with the last write: drop the local copy.
  useEffect(() => {
    if (!optimistic || inFlight.current || queued.current) return
    if (latestRevision.current === null || vitals.revision >= latestRevision.current) {
      latestRevision.current = null
      setOptimistic(null)
    }
  }, [vitals.revision, optimistic, writesEnded])
  const shownVitals = optimistic ?? vitals
  const restOpener = useRef<HTMLElement | null>(null)
  const pencil = useRef<HTMLButtonElement>(null)
  const editing = draft !== null
  // RYT-130: the DM raised the party level above this finished character; its Player levels up.
  const levelUpDue =
    !realDm && ownSheet && canEdit && isBelowPartyLevel(sheet.level, campaign.party_level)
  const openLevelUp = () =>
    setLevelUp((previous) => ({
      token: (previous?.token ?? 0) + 1,
      opened: true,
      snapshot: {
        level: sheet.level,
        maxHp: sheet.max_hp,
        build: savedBuild,
        revision: sheet.revision,
      },
    }))
  // RYT-247: what the creation left in the router state, kept for this visit only; the state is
  // dropped at once so a reload or Back never shows the line again. It may arrive after the sheet
  // opened (the creation page leaves as soon as the sheet is complete, before its kit is claimed).
  const location = useLocation()
  const from = location.state as Partial<CreatedState> | null
  const [created, setCreated] = useState<{
    key: string
    gold: number | null
    error: CreatedState['kitError']
    at: number | null
  } | null>(null)
  if (from?.created && created?.key !== location.key)
    setCreated({
      key: location.key,
      gold: from.kit?.gold ?? null,
      error: from.kitError ?? null,
      at: from.kit ? (from.at ?? null) : null,
    })
  useEffect(() => {
    if (from?.created)
      void navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
  }, [from?.created, location.pathname, location.search, navigate])
  const classCatalog = useClassCatalog()
  // The lines need the campaign's classes, the inventory and the kit's status. Until all three are
  // read neither the card nor the level up prompt shows, so one never takes the other's place.
  const glossary = useGlossary()
  const kit = useSheetKit({
    campaignId: campaign.id,
    characterId: character.id,
    build: savedBuild,
    canEdit,
    ownedHere: character.user_id === null || ownSheet,
  })
  // RYT-247: after a kit arrives the lines wait for reads newer than the claim (items, equipment,
  // armour class and kit status), so they never speak from the sheet as it was before the kit.
  const kitAt = kit.outcome && 'kit' in kit.outcome ? kit.outcome.at : (created?.at ?? null)
  const freshAfterKit =
    kitAt === null ||
    (inventory.dataUpdatedAt >= kitAt && kit.readAt >= kitAt && refresh.updatedAt >= kitAt)
  const kitFetching = inventory.isFetching || kit.fetching || refresh.fetching
  // Read once more if they are still older (a read that fails is not retried in a loop: the
  // stale line says so and the lines wait for the next refresh).
  const askedAfterKit = useRef<number | null>(null)
  useEffect(() => {
    if (freshAfterKit || kitFetching || askedAfterKit.current === kitAt) return
    askedAfterKit.current = kitAt
    void inventory.refetch()
    kit.refetch()
    refresh.run()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freshAfterKit, kitFetching, kitAt])
  const settled =
    (classCatalog !== null || !glossary || glossary.indexError || glossary.loadError !== null) &&
    !inventory.isPending &&
    kit.known &&
    !kit.creationInFlight &&
    freshAfterKit
  const classDef = classDefFor(classCatalog, savedBuild.classKey) ?? null
  const [kitOpen, setKitOpen] = useState(false)
  const gold = useGold()
  // A claim made from the sheet is said aloud.
  const kitOutcome = kit.outcome
  useEffect(() => {
    if (!kitOutcome || !('kit' in kitOutcome)) return
    say(t('sheet.kit.arrived', { amount: gold.amount(kitOutcome.kit.gold) }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kitOutcome])
  // RYT-247: the line under the name, from `kitLineState` only. Whether it offers to ask again
  // does not depend on what is missing, so the card can leave its own kit line out first.
  const lineSheet = { ready: settled, encumbered: false, missingCount: 0 }
  const troubleRetry = (() => {
    const first = kitLineState(kitLineInput(kit, created, lineSheet))
    return first.kind === 'trouble' && first.retry !== null
  })()
  // A Player without the inventory module has nowhere to equip: no weapon line for them.
  const inventoryOpen =
    campaign.role === 'dm' || (campaign.player_modules ?? []).includes('inventory')
  const missing =
    canEdit && settled
      ? missingItems({
          build: savedBuild,
          level: sheet.level,
          classDef,
          inventory:
            inventory.data && inventoryOpen
              ? {
                  hands: (['main_hand', 'off_hand'] as const).flatMap((slot) => {
                    const held = equipped.get(slot)
                    return held ? [{ category: held.definition.category }] : []
                  }),
                }
              : null,
          // While the line under the name offers the claim again the card does not offer it too.
          kit: { claimable: kit.claimable && !troubleRetry },
          levelUpDue:
            levelUpDue && campaign.party_level !== null ? { level: sheet.level + 1 } : null,
        })
      : []
  // Level up alone keeps its own prompt, as before; with anything else the card holds it.
  const onlyLevelUp = missing.length === 1 && missing[0]!.kind === 'levelUp'
  const saved = fromSheet(sheet, savedBuild, character.name)
  const shown = draft ?? saved
  const build = shown.build
  const shownName = shown.name ?? character.name
  const dirty = draft !== null && JSON.stringify(draft) !== JSON.stringify(base ?? saved)
  const askLeave = useCallback((route: string) => {
    // The guard stops the click before the menu hears it; the dialog then returns focus here.
    if (document.activeElement?.closest('[role="menu"]')) menuButton.current?.focus()
    setMenu(false)
    setLeaving(route)
  }, [])
  useLeaveGuard(dirty, askLeave)
  // RYT-247: a "Te falta" line that opened the library may leave while it is open. On closing,
  // focus goes to the line in its place, else the card's heading, else the quiet line or the name.
  const libraryFrom = useRef<{ kind: string; index: number } | null>(null)
  /** Where focus goes once the library has left the page, for a line that opened it. Runs once,
   * from the sheet's exit-transition callback or, when no transition plays (reduced motion), from
   * the first frame in which the library is gone. */
  const returnFromLibrary = () => {
    const from = libraryFrom.current
    if (!from || document.querySelector('.library-sheet [role="dialog"]')) return false
    libraryFrom.current = null
    const lines = [...document.querySelectorAll<HTMLElement>('.missing-card .missing-line')]
    const target =
      lines.find((line) => line.dataset.kind === from.kind) ??
      lines[from.index] ??
      document.querySelector<HTMLElement>('#missing-card-title') ??
      document.querySelector<HTMLElement>('.quiet-now .quiet-line[tabindex]') ??
      document.querySelector<HTMLElement>('.quiet-now .quiet-line button') ??
      document.querySelector<HTMLElement>('#sheet-name')
    target?.focus()
    return true
  }
  const closeLibrary = () => {
    setLibraryTab(null)
    if (!libraryFrom.current) return
    // Without a transition the exit callback may never come: watch for the library to be gone.
    let frames = 0
    const watch = () => {
      if (returnFromLibrary() || !libraryFrom.current || ++frames > 240) return
      requestAnimationFrame(watch)
    }
    requestAnimationFrame(watch)
  }
  const openLibrary = (tab: LibraryTab) => {
    setLastLibraryTab(tab)
    setLibraryTab(tab)
  }
  const focusAfter = useRef<'sheet' | 'pencil' | null>(null)
  useEffect(() => {
    // Its name heads the fields that can now change; a field itself would raise the keyboard.
    if (focusAfter.current === 'sheet' && editing) document.getElementById('sheet-name')?.focus()
    if (focusAfter.current === 'pencil' && !editing) pencil.current?.focus()
    focusAfter.current = null
  }, [editing])
  const startEditing = () => {
    setNotice(null)
    action.reset()
    setConflict(false)
    setNameAsked(false)
    focusAfter.current = 'sheet'
    setBase(saved)
    setDraft(saved)
    say(t('panel.editing'))
  }
  // The pencil comes back when editing ends; focus returns to it instead of the page.
  const stopEditing = () => {
    focusAfter.current = 'pencil'
    setAnnounce('')
    setDraft(null)
  }

  // RYT-071: class resources and features follow class and level on every save, once the
  // glossary index is there (without it, nothing is added or dropped).
  const progress = (next: SheetDraft): SheetDraft => {
    const synced = library
      ? syncProgression(next.build, next.level, library.features, resourceNames)
      : next.build
    return {
      ...next,
      build: synced,
      armorClass: acBreakdown(wornBuild(synced, worn), equipped, next.level, worn.carried).total,
    }
  }
  const validName = shownName.trim().length > 0
  /** From here on the draft answers to the sheet as the server has it now. */
  const rebase = () => {
    const fresh = client.getQueryData(
      sheetQuery(state.user!.id, campaign.id, character.id).queryKey,
    )
    if (fresh?.sheet.build) setBase(fromSheet(fresh.sheet, fresh.sheet.build, fresh.character.name))
  }
  const warnConflict = () => {
    rebase()
    conflictAt.current = Date.now()
    setConflict(true)
  }
  const saveDraft = () => {
    if (!draft || action.isPending || submit.busy) return
    if (!validName) return setNameAsked(true)
    // The second tap of a double tap is not the answer to a warning it could not have read.
    if (conflict && Date.now() - conflictAt.current < 1000) return
    const now = JSON.stringify(saved)
    // Equal to the draft: this draft did arrive, only its answer was lost.
    if (now !== JSON.stringify(base) && now !== JSON.stringify(progress(draft))) {
      action.reset()
      return warnConflict()
    }
    setConflict(false)
    void save(draft, 'sheet.saved', stopEditing)
  }
  const save = async (next: SheetDraft, done?: PanelNotice, then?: () => void) => {
    // One write at a time: controls stay focusable while saving and taps wait for the result.
    // The guard is a ref, so a double tap cannot slip a second request in before the next render.
    if (action.isPending || submit.busy) return
    const nextName = (next.name ?? character.name).trim()
    if (!nextName) return
    const progressed = progress(next)
    // A save that also brought class features or resources up to date says so (legacy sheets).
    const changes = syncChanges(next.build, progressed.build)
    const synced =
      JSON.stringify([progressed.build.features, progressed.build.trackers]) !==
      JSON.stringify([next.build.features, next.build.trackers])
    const sheetChanged =
      JSON.stringify({
        build: progressed.build,
        level: progressed.level,
        maxHp: progressed.maxHp,
        armorClass: progressed.armorClass,
      }) !==
      JSON.stringify({
        build: saved.build,
        level: saved.level,
        maxHp: saved.maxHp,
        armorClass: saved.armorClass,
      })
    const nameChanged = nextName !== character.name
    try {
      const finished = await submit.run(async () => {
        setNotice(null)
        setSyncInfo(null)
        if (sheetChanged || !nameChanged) {
          const key = `save:${sheet.revision}:${JSON.stringify(progressed)}`
          await action.mutateAsync({
            kind: 'save',
            characterId: character.id,
            expectedRevision: sheet.revision,
            draft: progressed,
            complete: true,
            requestId: submit.idFor(key),
          })
          submit.done(key)
          // Should the name fail now, the sheet's own change is not another device's.
          if (nameChanged) rebase()
        }
        if (nameChanged) {
          const key = `rename:${nextName}`
          await action.mutateAsync({
            kind: 'rename',
            characterId: character.id,
            name: nextName,
            requestId: submit.idFor(key),
          })
          submit.done(key)
        }
        return true
      })
      if (!finished) return
      if (synced) {
        const featureNames = changes.addedFeatures.map((feature) => feature.name)
        const featureLine =
          featureNames.length > 0 && featureNames.length <= 4
            ? featureNames.join(', ')
            : featureNames.length > 4
              ? `${featureNames.slice(0, 3).join(', ')} (+${featureNames.length - 3})`
              : null
        const lines = [
          ...changes.changed.map(
            ({ tracker, from }) => `${trackerLabel(tracker)}: ${from} → ${tracker.max}`,
          ),
          ...changes.added.map((tracker) => `${trackerLabel(tracker)} (${tracker.max})`),
          ...(featureLine
            ? [featureLine]
            : changes.features > 0
              ? [t('panel.syncedFeatures', { count: changes.features })]
              : []),
        ]
        setSyncInfo(lines.length ? lines.join('; ') : null)
      }
      setNotice(synced ? 'panel.synced' : (done ?? 'sheet.saved'))
      then?.()
    } catch (error) {
      // Mutation state exposes error feedback inside the panel alert.
      if (draft && error instanceof Error && error.message === 'stale') warnConflict()
    }
  }
  // Said once the write has succeeded, and again even when the words repeat: the region is
  // emptied first so a screen reader announces the same sentence a second time.
  const say = (text: string) => {
    setAnnounce('')
    window.setTimeout(() => setAnnounce(text), 60)
  }
  const commit: PanelProps['commit'] = (values, done, marker) => {
    setNotice(null)
    setCastNote(null)
    setOptimistic(values)
    const saying = marker
      ? marker.value === null
        ? t(marker.undoable ? 'cast.marker.endedUndo' : 'cast.marker.ended', {
            name: shownVitals.concentration ?? '',
          })
        : t('cast.marker.set', { name: marker.value })
      : undefined
    // A marker change still waiting for its turn is not lost when a newer tap replaces the write.
    queued.current = {
      values,
      done,
      marker: marker ?? queued.current?.marker,
      say: saying ?? queued.current?.say,
    }
    pump()
  }
  // One play-state write at a time; the newest tap waits and is sent on the fresh revision, so
  // quick taps (two slots, three pips) all count. The sheet shows the tapped state meanwhile.
  const pump = () => {
    if (inFlight.current || castBusy.current || !queued.current) return
    const { values, done, marker, say: saying } = queued.current
    queued.current = null
    inFlight.current = true
    const revision = latestRevision.current ?? values.revision
    action
      .mutateAsync({
        kind: 'vitals',
        characterId: character.id,
        values: { ...values, revision },
        requestId: newRequestId(),
        ...(marker ? { concentration: marker } : {}),
      })
      .then((next) => {
        latestRevision.current = typeof next === 'number' ? next : revision + 1
        if (!queued.current) setNotice(done ?? null)
        if (saying) say(saying)
      })
      .catch(() => {
        queued.current = null
        latestRevision.current = null
        setOptimistic(null)
        // A cast waiting on this tap reads `live` on its next poll, which can wake before the
        // commit that refreshes it: the failed tap must already be gone from what it plans on.
        live.current = { ...live.current, shown: live.current.vitals }
        tapFailed.current = true
      })
      .finally(() => {
        inFlight.current = false
        pump()
        setWritesEnded((ended) => ended + 1)
      })
  }
  // A cast waits for a slot or pip tap that is still on its way (it needs that write's revision),
  // for a few seconds; after that the dialog says another change is still saving.
  const whenIdle = async () => {
    for (let waited = 0; (inFlight.current || queued.current) && waited < 5000; waited += 50)
      await new Promise((resolve) => window.setTimeout(resolve, 50))
    if (inFlight.current || queued.current) throw new Error('busy')
  }
  // RYT-134: a cast is one write that spends the slot and sets the marker together, on the
  // revision this sheet last saw. The submission (what it sends, the revision, the request id) is
  // kept in `held` until it succeeds or is refused, so a retry after a lost reply resends exactly
  // it and the server replays it instead of spending a second slot.
  const applyCast = async (
    first: CastPlan,
    held: CastHeld,
    replan: (fresh: Vitals) => CastPlan | null,
  ) => {
    if (!cast) return
    const { spell, name } = cast.target
    const noteOf = (plan: CastPlan) => {
      const left = (level: number) => slotsLeft(build, shown.level, plan.vitals)[level - 1]!
      return [
        plan.spent !== null
          ? t('cast.done.slot', {
              name,
              level: plan.spent,
              left: left(plan.spent),
              max: slotsFor(build.casterKind, shown.level)[plan.spent - 1]!,
            })
          : spell.level === 0
            ? t('cast.done.noSlot', { name })
            : t('cast.done.ritual', { name }),
        // The spell just named is the one concentrated on: the note names it once.
        plan.concentration
          ? plan.concentration.value === name
            ? t('cast.done.concentratingHere')
            : t('cast.done.concentrating', { name: plan.concentration.value })
          : null,
      ]
        .filter(Boolean)
        .join(' ')
    }
    // Nothing to spend or mark (a ritual): there is nothing to write either.
    if (first.spent === null && !first.concentration) {
      const text = noteOf(first)
      setCastNote({ text, spellId: spell.id })
      say(text)
      return
    }
    if (!held.current) {
      tapFailed.current = false
      await whenIdle()
      // The tap it waited for failed: what the dialog showed is no longer true, so nothing is sent.
      if (tapFailed.current) {
        tapFailed.current = false
        throw new Error('tap')
      }
      // The wait may have changed what the sheet is: the tap it waited for landed (or failed).
      // The plan is built again on the state and revision as they are now, never on the ones
      // the dialog saw when it opened.
      const fresh = live.current.shown
      const plan = replan(fresh)
      if (!plan) throw new Error('stale')
      held.current = {
        plan,
        base: fresh,
        revision: latestRevision.current ?? live.current.vitals.revision,
        requestId: newRequestId(),
      }
    }
    const sent = held.current
    const text = noteOf(sent.plan)
    castBusy.current = true
    try {
      const next = await castAction.mutateAsync({
        kind: 'vitals',
        characterId: character.id,
        values: { ...sent.plan.vitals, revision: sent.revision },
        requestId: sent.requestId,
        ...(sent.plan.concentration ? { concentration: sent.plan.concentration } : {}),
      })
      held.current = null
      latestRevision.current = typeof next === 'number' ? next : sent.revision + 1
      setOptimistic({ ...sent.plan.vitals, revision: latestRevision.current })
      setNotice(null)
      setCastNote({ text, spellId: spell.id })
      say(text)
    } catch (error) {
      // The sheet reloads after a stale answer; what the write started from is gone.
      if (error instanceof Error && error.message === 'stale') {
        latestRevision.current = null
        setOptimistic(null)
        live.current = { ...live.current, shown: live.current.vitals }
      }
      throw error
    } finally {
      castBusy.current = false
      pump()
    }
  }
  const startCast = (spell: Spell, name: string, opener: HTMLElement) => {
    castOpener.current = opener
    setCastNote(null)
    if (spell.level === 0 && !spell.concentration) {
      // Nothing to spend or mark, so nothing is saved: say that, so the tap is never silent.
      const text = t('cast.done.cantrip', { name })
      setCastNote({ text, spellId: spell.id })
      say(text)
      return
    }
    castAction.reset()
    setCast((previous) => ({
      token: (previous?.token ?? 0) + 1,
      target: { spell, name },
      opened: true,
    }))
  }
  const change: PanelProps['change'] = (update, done) => {
    // Any edit of the sheet (a spell prepared or not, a new spell) retires the last cast's note.
    setCastNote(null)
    if (draft) setDraft((current) => (current ? update(current) : current))
    else void save(update(saved), done)
  }
  // RYT-290: every number counts what is worn. While editing, the scores and bonuses shown are the sheet's
  // own, which are the ones being written.
  const full = wornBuild(build, worn)
  const ac = acBreakdown(full, equipped, shown.level, worn.carried)
  const speed = speedBreakdown(full, shown.level, { equipped, carriedTenths: carried })
  const lineState = kitLineState(
    kitLineInput(kit, created, {
      ready: settled,
      missingCount: missing.length,
      encumbered: speed.parts.some((part) => !!part.labelKey && burdenKeys.has(part.labelKey)),
    }),
  )
  // `unchanged` keeps whatever the line showed before the reader pressed.
  const [lastLine, setLastLine] = useState<KitLine>({ kind: 'nothing' })
  if (
    lineState.kind !== 'unchanged' &&
    !(kitOpen && lineState.kind === 'trouble' && kit.run?.origin === 'list') &&
    JSON.stringify(lineState) !== JSON.stringify(lastLine)
  )
    setLastLine(lineState)
  // While the claim sheet is open it says why its claim failed; the line behind waits until the
  // sheet closes, so the failure is never said twice.
  const sheetOwnsFailure = kitOpen && lineState.kind === 'trouble' && kit.run?.origin === 'list'
  const shownLine = lineState.kind === 'unchanged' || sheetOwnsFailure ? lastLine : lineState
  // The line's place, held at one height for the whole visit once a line can come, so nothing
  // under it moves when it arrives, changes or waits.
  const lineCanComeNow =
    canEdit &&
    !editing &&
    config.VITE_DATA_MODE === 'supabase' &&
    (kit.kept || kit.creationInFlight || !!created || kit.claimable || !!kit.run)
  // Once held in this visit it stays held: the creation forgets its kept claim a moment before
  // its router state reaches the sheet, and the place must not close in between.
  const [lineHeld, setLineHeld] = useState(false)
  if (lineCanComeNow && !lineHeld) setLineHeld(true)
  const lineCanCome = lineCanComeNow || (lineHeld && canEdit && !editing)
  // Focus follows the line when it asks to and the control the reader used is gone; a control
  // the reader holds stays focused. Before paint, so focus never rests on the page in between;
  // with a dialog open (the claim sheet closing) it waits for the dialog to leave.
  const lineKey = JSON.stringify(shownLine)
  const focusedLine = useRef<string | null>(null)
  const dialogWatch = useRef<MutationObserver | null>(null)
  useLayoutEffect(() => {
    if (focusedLine.current === lineKey) return
    focusedLine.current = lineKey
    const wants =
      shownLine.kind === 'ready' || shownLine.kind === 'missing'
        ? shownLine.focus
          ? ['.quiet-now .quiet-line[tabindex]', '.quiet-now .quiet-line button']
          : null
        : shownLine.kind === 'trouble' && shownLine.focus
          ? shownLine.focus === 'button'
            ? ['.quiet-now .quiet-line button', '.quiet-now .quiet-line[tabindex]']
            : ['.quiet-now .quiet-line[tabindex]']
          : null
    if (!wants) return
    const place = () => {
      const active = document.activeElement
      if (
        active instanceof HTMLElement &&
        active.isConnected &&
        active !== document.body &&
        active.id !== 'main-content' &&
        active.matches('button, a[href], input, select, textarea, [role="button"]') &&
        !active.closest('[role="dialog"]')
      )
        return
      for (const selector of [...wants, '#missing-card-title', '#sheet-name']) {
        const target = document.querySelector<HTMLElement>(selector)
        if (target) return target.focus()
      }
    }
    dialogWatch.current?.disconnect()
    if (!document.querySelector('[role="dialog"]')) return place()
    // The moment the dialog leaves the page, before the next frame is painted.
    const watch = new MutationObserver(() => {
      if (document.querySelector('[role="dialog"]')) return
      watch.disconnect()
      place()
    })
    dialogWatch.current = watch
    watch.observe(document.body, { childList: true, subtree: true })
  })
  useEffect(() => () => dialogWatch.current?.disconnect(), [])
  const init = initiativeBreakdown(full, shown.level)
  const monkLevel = build.classKey === 'monk' ? shown.level : 0
  const attackList = attacks(finalAbilities(full), proficiencyBonus(shown.level), equipped, {
    monkLevel,
    includeUnarmed: true,
    unarmedName: t('inventory.attacks.unarmed'),
    nameOf: (entry) => stackName(entry.stack, entry.definition, i18n.language),
    trained: trainedAs(build),
    twoWeaponStyle: hasTwoWeaponStyle(build),
  })
  const props: PanelProps = {
    campaignId: campaign.id,
    characterId: character.id,
    name: shownName,
    build: editing ? build : full,
    changes: editing ? [] : abilityChanges(build, worn),
    level: shown.level,
    maxHp: shown.maxHp,
    armorClass: draft || inventory.data ? ac.total : sheet.armor_class,
    ac,
    speed,
    init,
    equipped,
    carriedTenths: carried,
    attacks: attackList,
    sheet,
    vitals: shownVitals,
    canEdit,
    editing,
    pending: action.isPending,
    locked,
    inEncounter,
    levelLocked: !realDm,
    commit,
    say,
    onCast: startCast,
    castNote,
    change,
    onStartEdit: canEdit && !editing && !action.isPending ? startEditing : undefined,
  }
  const hidden = new Set(build.layout?.hidden ?? [])
  const caster = build.casterKind !== 'none' || build.spells.length > 0
  const tiles: TileKey[] = [
    'resources' as const,
    // RYT-188: a Tarot Master keeps the cards in hand beside the class resources.
    ...(tarotPackRef(build.classKey) ? (['tarot'] as const) : []),
    ...(
      ['skills', 'attacks', 'equipment', 'features', 'conditions', 'spells', 'notes'] as const
    ).filter((key) =>
      key === 'equipment' ? inventoryOpen : !hidden.has(key) && (key !== 'spells' || caster),
    ),
    'history' as const,
  ]
  const tileTitle = (key: TileKey) =>
    key === 'resources'
      ? t('panel.resourcesTitle')
      : key === 'tarot'
        ? t('tarot.tile')
        : key === 'history'
          ? t('panel.history')
          : key === 'equipment'
            ? t('worn.party.short')
            : t(`panel.block.${key}`)
  const glance = useGlance(props, exhaustion, {
    worn,
    attuned: attunedTo(stacks ?? [], definitions).length,
    pending: (stacks ?? []).some((stack) => stack.attunement === 'pending'),
  })
  const detail: Record<TileKey, ReactNode> = {
    resources: (
      <ResourcesBlock
        {...props}
        onPersonalise={() => setPersonalise(true)}
        onFontOfMagic={setFontOpen}
      />
    ),
    tarot: tarotPackRef(build.classKey) ? <TarotBlock {...props} /> : null,
    skills: <SkillsBlock {...props} />,
    attacks: (
      <>
        <RollHint />
        <SheetAttacks
          lines={attackList}
          mastery={weaponMasters.has(build.classKey)}
          renderRoll={(line, part, content) => {
            const specs = attackSpecs(line)
            const spec =
              part === 'hit' ? specs.hit : part === 'damage' ? specs.damage : specs.versatile
            return (
              <RollPoint
                spec={editing ? null : spec}
                formula={part === 'versatile' ? 'none' : 'replace'}
                describe={
                  part === 'hit'
                    ? t('inventory.attacks.toHit', { value: signed(line.attack) })
                    : undefined
                }
              >
                {content}
              </RollPoint>
            )
          }}
        />
      </>
    ),
    equipment: (
      <WornView
        campaignId={campaign.id}
        characterId={character.id}
        canEdit={canEdit && !editing}
        dm={realDm}
        onPlaceOpen={setPlaceOpen}
      />
    ),
    features: <FeaturesBlock {...props} onLibrary={() => openLibrary('features')} />,
    conditions: <ConditionsBlock {...props} exhaustion={exhaustion} />,
    spells: <SpellsBlock {...props} onLibrary={() => openLibrary('spells')} />,
    notes: (
      <>
        <NotesBlock {...props} />
        {openOracle && character.user_id === state.user?.id && !editing && (
          <Button
            variant="light"
            className="sheet-ask"
            leftSection={<MessageCircleQuestion size={18} aria-hidden="true" />}
            onClick={() => openOracle({ about: 'character' })}
          >
            {t('aiOracle.openCharacter')}
          </Button>
        )}
      </>
    ),
    history: <HistoryBlock campaignId={campaign.id} characterId={character.id} build={build} />,
  }
  const subtitle = [
    t('sheet.classLevel', { class: labels.className(build), level: shown.level }) +
      (build.subclass ? ` (${build.subclass})` : ''),
    // An origin left open is not printed as "Unset, Unset".
    [
      build.speciesKey || build.speciesLabel.trim() ? labels.speciesName(build) : '',
      build.backgroundKey || build.backgroundLabel.trim() ? labels.backgroundName(build) : '',
    ]
      .filter(Boolean)
      .join(', '),
  ]
    .filter(Boolean)
    .join('\n')
  const errorKey =
    action.error?.message === 'stale'
      ? 'sheet.stale'
      : action.error?.message === 'locked'
        ? 'panel.lockedError'
        : action.error?.message === 'forbidden'
          ? 'sheet.forbidden'
          : action.error?.message === 'absent'
            ? 'cast.error.absent'
            : action.error?.message === 'concentration'
              ? 'cast.error.concentration'
              : action.error?.message === 'level-up'
                ? 'levelUp.error.useLevelUp'
                : action.error?.message === 'kit-locked'
                  ? 'sheet.kit.locked'
                  : 'sheet.unavailable'
  // What a save changed on class resources is said in the open sheet too, where the player is
  // looking, and lists what moved.
  const syncedNote =
    notice === 'panel.synced' ? (
      <Alert color="blue" role="status" mb="md" className="panel-synced">
        {t('panel.synced')}
        {syncInfo ? ` ${syncInfo}.` : ''}
      </Alert>
    ) : null
  const errorText =
    editing && conflict ? t('panel.staleDraft') : action.isError ? t(errorKey) : null
  // With a sheet open the error shows inside it instead (never behind, never twice).
  const pageError = open === null && !personalise && libraryTab === null ? errorText : null
  const errorAlert =
    action.isError || syncedNote ? (
      <>
        {action.isError && (
          <Alert color="red" role="alert" mb="md">
            {errorText}
          </Alert>
        )}
        {syncedNote}
      </>
    ) : null
  const closeRest = () => {
    setRest(null)
    setCastNote(null)
    requestAnimationFrame(() => restOpener.current?.focus())
  }
  // RYT-080: what this character would get back; the DM asks for the group without one.
  const recovery = rest ? restRecovery(shownVitals, build, shown.maxHp, shown.level, rest) : null
  // RYT-290: what waits for a rest to be attuned.
  const waiting = definitions.get(
    (stacks ?? []).find((stack) => stack.attunement === 'pending')?.definition_id ?? '',
  )
  const restPreview: RecoveryView | null =
    recovery && ownSheet
      ? {
          ...recovery,
          // A long rest ends concentration on the server.
          concentration:
            rest === 'long' && recovery.canRest
              ? (shownVitals.concentration ?? undefined)
              : undefined,
          attuned: recovery.canRest && waiting ? localizedName(waiting, i18n.language) : undefined,
          trackers: recovery.trackers.map((tracker) => ({
            id: tracker.id,
            label: tracker.key
              ? t(`panel.resource.${tracker.key}` as 'panel.resource.monk-focus', {
                  defaultValue: tracker.name,
                })
              : tracker.name,
            before: tracker.before,
            after: tracker.after,
          })),
        }
      : null
  return (
    <DiceProvider campaignId={campaign.id} characterId={character.id} canRoll={canEdit && !editing}>
      <Stack gap="md" className="character-sheet panel-sheet" data-editing={editing || undefined}>
        <Group gap="xs" className="sheet-header">
          {back}
          <Group gap="xs" wrap="nowrap" className="sheet-header-actions">
            <RefreshControl
              onRefresh={refresh.run}
              fetching={refresh.fetching}
              updatedAt={refresh.checkedAt}
            />
            <NoteSlot place="head" />
            {canEdit && !editing && (
              <Tooltip label={t('panel.edit')} events={{ hover: true, focus: true, touch: true }}>
                <ActionIcon
                  ref={pencil}
                  size={44}
                  variant="default"
                  aria-label={t('panel.edit')}
                  onClick={() => {
                    if (!action.isPending) startEditing()
                  }}
                >
                  <Pencil size={20} aria-hidden="true" />
                </ActionIcon>
              </Tooltip>
            )}
            {canEdit && (
              <SheetMenu
                name={character.name}
                opened={menu}
                onChange={setMenu}
                trigger={menuButton}
                wizardPath={`${characterPath}/create?mode=full`}
                onPersonalise={editing ? undefined : () => setPersonalise(true)}
              />
            )}
          </Group>
        </Group>
        <StaleLine queries={[...loaded, inventory, partyList]} />
        <StaleLine queries={[inventory]} missing text={t('sheet.inventoryMissing')} />
        {pageError && !editing && (
          <Alert color="red" role="alert">
            {pageError}
          </Alert>
        )}
        <div aria-live="polite" className="visually-hidden-live">
          {action.isPending ? t('sheet.saving') : notice ? t(notice) : ''}
        </div>
        <div aria-live="polite" className="visually-hidden-live">
          {announce}
        </div>
        {levelUpDue && !editing && campaign.party_level !== null && onlyLevelUp && (
          <LevelUpPrompt
            name={character.name}
            level={sheet.level}
            party={campaign.party_level}
            locked={locked}
            onStart={openLevelUp}
          />
        )}
        <div className="panel-layout">
          <div className="panel-main">
            <SheetHero
              {...props}
              exhaustion={exhaustion}
              name={shownName}
              subtitle={subtitle}
              note={canEdit ? null : absentOwner ? t('sheet.absentReadOnly') : t('sheet.readOnly')}
              ready={
                canEdit && !editing ? (
                  <QuietSlot
                    reserve={lineCanCome}
                    name={character.name}
                    burdenHref={
                      inventoryOpen
                        ? `/campaign/${campaign.id}/inventory?character=${character.id}`
                        : null
                    }
                  >
                    <QuietLine
                      name={character.name}
                      line={shownLine}
                      busy={kit.busy}
                      burdenHref={
                        inventoryOpen
                          ? `/campaign/${campaign.id}/inventory?character=${character.id}`
                          : null
                      }
                      onRetry={(reason) => void kit.retry(reason)}
                      onMissing={() => {
                        const target = document.querySelector<HTMLElement>(
                          '#missing-card-title, [data-levelup-prompt-cta]',
                        )
                        target?.scrollIntoView({ block: 'start' })
                        target?.focus({ preventScroll: true })
                      }}
                    />
                  </QuietSlot>
                ) : null
              }
            />
            {canEdit && !editing && (
              <>
                {/* Demo sheets are read-only: nothing there can be done. */}
                {!onlyLevelUp && config.VITE_DATA_MODE === 'supabase' && (
                  <MissingCard
                    items={missing}
                    actions={{
                      inventoryHref: `/campaign/${campaign.id}/inventory?character=${character.id}&view=equipment`,
                      onLibrary: (kind) => {
                        libraryFrom.current = {
                          kind,
                          index: missing.findIndex((item) => item.kind === kind),
                        }
                        openLibrary('spells')
                      },
                      onOrigin: props.onStartEdit,
                      onLevelUp: openLevelUp,
                      levelUpLocked: locked,
                      onKit: () => {
                        kit.clearOutcome()
                        setKitOpen(true)
                      },
                      kitBusy: kit.busy,
                    }}
                  />
                )}
              </>
            )}
          </div>
          <div className="panel-side">
            {canEdit && !editing && <DiceModeChoice campaignId={campaign.id} />}
            <AbilityStrip {...props} />
            {!editing && (
              <ActiveNow
                build={full}
                raw={build}
                worn={worn}
                level={shown.level}
                curses={actingCurses(stacks ?? [], definitions)}
              />
            )}
            {open === null && <RollResultSlot where="page" />}
            <RecentRolls campaignId={campaign.id} names={rollerNames} />
            <section className="panel-tiles-wrap page-card" aria-labelledby="panel-tiles-title">
              <h2 id="panel-tiles-title" className="visually-hidden">
                {t('panel.blocks')}
              </h2>
              <ul className="panel-tiles rows">
                {tiles.map((key) => {
                  const Icon = tileGlyphs[key]
                  return (
                    <li key={key} className="rows-line">
                      <button
                        type="button"
                        className="rows-press panel-tile"
                        aria-haspopup="dialog"
                        onClick={() => setOpen(key)}
                      >
                        <Icon size={24} className="panel-tile-glyph" aria-hidden="true" />
                        <span className="panel-tile-words">
                          <span className="panel-tile-title">{tileTitle(key)}</span>
                          <span className="panel-tile-glance">{glance[key]}</span>
                        </span>
                        <ChevronRight size={18} className="panel-tile-go" aria-hidden="true" />
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          </div>
        </div>
        {canEdit && !editing && (
          <div className="panel-dock" role="group" aria-label={t('sheet.rest')}>
            <div className="panel-dock-keys btn-split">
              {(['short', 'long'] as const).map((kind) => (
                <Button
                  key={kind}
                  variant="default"
                  className="panel-dock-rest"
                  leftSection={
                    kind === 'short' ? (
                      <CampfireGlyph size={20} aria-hidden="true" />
                    ) : (
                      <BedGlyph size={20} aria-hidden="true" />
                    )
                  }
                  aria-disabled={action.isPending || locked || editing || undefined}
                  aria-describedby={locked ? 'panel-rest-locked' : undefined}
                  onClick={(event) => {
                    if (action.isPending || locked || editing) return
                    restOpener.current = event.currentTarget
                    setRest(kind)
                  }}
                >
                  {t(kind === 'short' ? 'sheet.shortRest' : 'sheet.longRest')}
                </Button>
              ))}
            </div>
            {locked && (
              <Text size="sm" c="dimmed" id="panel-rest-locked" className="panel-dock-note">
                {t('panel.restLocked')}
              </Text>
            )}
          </div>
        )}
        <BlockSheet
          opened={open !== null}
          closeOnEscape={
            libraryTab === null && !personalise && !cast?.opened && !fontOpen && !placeOpen
          }
          onClose={() => {
            setOpen(null)
            setCastNote(null)
          }}
          title={open ? tileTitle(open) : ''}
          alert={errorAlert}
        >
          {open && detail[open]}
          {open !== null && <RollResultSlot where="sheet" />}
        </BlockSheet>
        <PersonaliseDrawer
          opened={personalise}
          onClose={() => setPersonalise(false)}
          props={props}
          alert={errorAlert}
        />
        <LibraryPicker
          opened={libraryTab !== null}
          onClose={closeLibrary}
          onExited={() => void returnFromLibrary()}
          tab={libraryTab ?? lastLibraryTab}
          onTab={openLibrary}
          props={props}
          alert={errorAlert}
        />
        {/* Kept while open: the reads after the claim say the kit is no longer due before the claim
            answers, and the sheet must not vanish under the reader's busy button. */}
        {(kit.claimable || kitOpen) && (
          <KitClaimSheet
            opened={kitOpen}
            onClose={() => setKitOpen(false)}
            name={character.name}
            classKey={savedBuild.classKey || null}
            backgroundKey={savedBuild.backgroundKey || null}
            classDef={classDef}
            classLabel={labels.className(savedBuild)}
            backgroundLabel={labels.backgroundName(savedBuild)}
            kit={kit}
          />
        )}
        <LeaveDialog
          target={leaving}
          onKeep={() => setLeaving(null)}
          onDiscard={(target) => {
            setLeaving(null)
            setDraft(null)
            void navigate(target)
          }}
        />
        <LeaveDialog
          target={cancelAsk ? 'cancel' : null}
          title={t('panel.cancelTitle')}
          body={t('panel.cancelBody')}
          discardLabel={t('panel.discardChanges')}
          onKeep={() => setCancelAsk(false)}
          onDiscard={() => {
            setCancelAsk(false)
            action.reset()
            stopEditing()
          }}
        />
        {levelUp && (
          <LevelUpSheet
            key={levelUp.token}
            opened={levelUp.opened}
            onClose={() => setLevelUp((current) => current && { ...current, opened: false })}
            onAgain={levelUpDue && !locked ? openLevelUp : null}
            campaignId={campaign.id}
            characterId={character.id}
            characterName={character.name}
            snapshot={levelUp.snapshot}
          />
        )}
        {cast && (
          <CastDialog
            key={cast.token}
            opened={cast.opened}
            target={cast.target}
            build={full}
            level={shown.level}
            vitals={shownVitals}
            onClose={() => setCast((current) => current && { ...current, opened: false })}
            apply={applyCast}
            returnTo={() =>
              castOpener.current?.isConnected
                ? castOpener.current
                : document.querySelector<HTMLElement>('[data-cast-note]')
            }
          />
        )}
        <RestRequestDialog
          kind={rest}
          preview={restPreview}
          canRest={shownVitals.current_hp > 0}
          opener={restOpener}
          onClose={closeRest}
        />
        <Text size="sm" c="dimmed" className="srd-license">
          {t('srd.license')}
        </Text>
        {editing && (
          <EditLine
            pending={action.isPending}
            error={nameAsked && !validName ? t('creation.nameRequired') : pageError}
            onCancel={() => {
              // A dirty draft asks first, as leaving the page does.
              if (dirty) return setCancelAsk(true)
              action.reset()
              stopEditing()
            }}
            onSave={saveDraft}
          />
        )}
      </Stack>
    </DiceProvider>
  )
}

/** One-line glances for the tiles: enough to read at the table without opening anything. */
function useGlance(
  props: PanelProps,
  exhaustion: number | undefined,
  things: { worn: Worn; attuned: number; pending: boolean },
): Record<TileKey, ReactNode> {
  const { t, i18n } = useTranslation()
  const trackerLabel = useTrackerLabel()
  const tarot = useTarotGlance(props)
  const { build, level, vitals } = props
  const meter = (key: string, label: string, left: number, max: number) => (
    <span key={key} className="glance-meter">
      <span className="glance-meter-label user-copy">{label}</span>
      <UseMeter left={left} max={max} />
      <span className="glance-meter-value">
        {left}/{max}
      </span>
    </span>
  )
  const slots = slotsFor(build.casterKind, level)
  const slotMax = slots.reduce((sum, count) => sum + count, 0)
  const slotLeft = slotsLeft(build, level, vitals).reduce((sum, count) => sum + count, 0)
  const resourceLines = [
    // Once-per-turn marks stay inside the sheet; the glance shows pools.
    ...build.trackers
      .filter((tracker) => !tracker.per)
      .slice(0, 4)
      .map((tracker) => {
        const used = Math.min(tracker.max, vitals.tracker_uses[tracker.id] ?? 0)
        return meter(tracker.id, trackerLabel(tracker), tracker.max - used, tracker.max)
      }),
    ...(slotMax > 0 ? [meter('slots', t('sheet.slots'), slotLeft, slotMax)] : []),
    meter('dice', t('sheet.hitDice'), level - Math.min(level, vitals.hit_dice_spent), level),
  ]
  const skills = skillKeys
    .filter((skill) => build.skills[skill])
    .map((skill) => ({ skill, bonus: skillBonus(build, level, skill) }))
    .sort((a, b) => b.bonus - a.bonus)
  const topSkills = skills
    .slice(0, 2)
    .map(({ skill, bonus }) => `${t(`srd.skill.${skill}`)} ${signed(bonus)}`)
    .join(', ')
  const casting = spellcasting(build, level)
  // The weapon is in the line of the attacks already.
  const on = [...things.worn.slots.entries()]
    .filter(([slot]) => slot !== 'main_hand')
    .map(([, entry]) => stackName(entry.stack, entry.definition, i18n.language))
  const wornSummary =
    on.length === 0
      ? things.worn.slots.size > 0
        ? stackName(
            things.worn.slots.get('main_hand')!.stack,
            things.worn.slots.get('main_hand')!.definition,
            i18n.language,
          )
        : t('worn.nothing')
      : on.length > 2
        ? t('worn.row.more', { names: on.slice(0, 2).join(', '), count: on.length - 2 })
        : on.join(', ')
  const firstNotes = build.notes.split('\n').find((line) => line.trim())
  const weaponAttacks = props.attacks.filter((line) => !line.unarmed)
  const attackSummary = (weaponAttacks.length ? weaponAttacks : props.attacks.slice(0, 1))
    .slice(0, 2)
    .map((line) => `${line.name} ${signed(line.attack)}`)
    .join(', ')
  return {
    resources: <span className="glance-meters">{resourceLines}</span>,
    tarot,
    skills:
      skills.length === 0
        ? t('panel.noSkills')
        : skills.length > 2
          ? t('panel.glance.skillsMore', { list: topSkills, count: skills.length - 2 })
          : topSkills,
    attacks: attackSummary || t('panel.glance.attacks'),
    equipment: (
      <span className="glance-worn">
        <span className="user-copy">{wornSummary}</span>
        <Gems attuned={things.attuned} pending={things.pending} />
      </span>
    ),
    features:
      build.features.length === 0
        ? t('sheet.noFeatures')
        : t('panel.glance.features', { count: build.features.length }),
    conditions:
      vitals.conditions.length > 0
        ? vitals.conditions.map((key) => t(`srd.condition.${key}`)).join(', ')
        : exhaustion
          ? t('sheet.exhaustion', { value: exhaustion })
          : vitals.current_hp === 0
            ? deathWords(t, vitals)
            : t('sheet.noConditions'),
    spells: casting
      ? t('panel.glance.spells', {
          dc: casting.saveDc,
          attack: signed(casting.attack),
          count: build.spells.length,
        })
      : t('panel.glance.spellsOnly', { count: build.spells.length }),
    notes: firstNotes ? (
      <span className="user-copy">{firstNotes.slice(0, 80)}</span>
    ) : (
      t('panel.glance.noNotes')
    ),
    history: t('panel.glance.history'),
  }
}
